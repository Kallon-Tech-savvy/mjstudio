import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { PhotographerContext } from '../auth/context.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors.js';
import { logger } from '../logging/logger.js';
import {
  accountEmailSchema, accountTokenSchema, newPasswordSchema, type AccountEmailDelivery,
} from './account-service.js';
import { accountEmail, hashAccountPassword, lockAccountIdentity } from './account-identity.js';
import { inTransaction, type Database, type Transaction } from './service-common.js';

export const invitableRoles = ['admin', 'photographer', 'assistant'] as const;
export type InvitableRole = (typeof invitableRoles)[number];
export const invitationInputSchema = z.object({ email: accountEmailSchema, role: z.enum(invitableRoles) }).strict();
export const invitationAcceptSchema = z.object({
  token: accountTokenSchema,
  displayName: z.string().trim().min(1).max(100).optional(),
  password: newPasswordSchema.optional(),
}).strict();

export const INVITATION_LIFETIME_SECONDS = 7 * 24 * 60 * 60;
export type InvitationStatus = 'pending' | 'accepted' | 'revoked' | 'expired';
export type StudioInvitation = {
  id: string; email: string; role: InvitableRole; status: InvitationStatus;
  createdAt: Date; expiresAt: Date; invitedByName: string | null;
};

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
const invalidInvitation = () => new NotFoundError('INVITATION_INVALID', 'This invitation has expired, been withdrawn or already been used. Ask the studio to send a new one.');

type InvitationRow = {
  id: string; studio_id: string; email: string; role: InvitableRole; expires_at: Date; studio_name: string;
};

export class StudioInvitationService {
  constructor(private readonly database: Database, private readonly mail: AccountEmailDelivery) {}

  async create(actor: PhotographerContext, input: unknown) {
    const parsed = invitationInputSchema.safeParse(input);
    if (!parsed.success) throw new ValidationError('INVALID_INVITATION', 'Enter a valid email address and choose a role.');
    const email = accountEmail(parsed.data.email);
    const role = parsed.data.role;
    this.mail.assertConfigured();
    const token = randomBytes(32).toString('base64url');
    const id = randomUUID();
    const studioName = await inTransaction(this.database, async transaction => {
      await lockAccountIdentity(transaction, email);
      await this.assertCanManage(transaction, actor, role);
      const member = await transaction.query(
        `SELECT 1 FROM users u JOIN studio_members sm ON sm.user_id = u.id
          WHERE lower(u.email) = $1 AND sm.studio_id = $2`, [email, actor.studioId]);
      if (member.rows[0]) throw new ConflictError('ALREADY_MEMBER', 'This person is already a member of your studio.');
      await this.expireStale(transaction, actor.studioId, email);
      try {
        await transaction.query(
          `INSERT INTO studio_invitations (id, studio_id, email, role, token_hash, invited_by, expires_at)
           VALUES ($1,$2,$3,$4,$5,$6, clock_timestamp() + make_interval(secs => $7))`,
          [id, actor.studioId, email, role, tokenHash(token), actor.userId, INVITATION_LIFETIME_SECONDS]);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictError('INVITATION_PENDING', 'An invitation for this email is already pending. Withdraw it before sending a new one.');
        }
        throw error;
      }
      await this.record(transaction, actor.studioId, actor.userId, 'invitation_created', id, email, role, null);
      const studio = await transaction.query<{ name: string }>('SELECT name FROM studios WHERE id = $1', [actor.studioId]);
      return studio.rows[0]?.name ?? 'your studio';
    });
    try { await this.mail.send({ email, purpose: 'studio_invitation', token, studioName, role }); }
    catch (error) {
      // An invitation nobody can receive must not stay open and block a retry.
      await inTransaction(this.database, async transaction => {
        const revoked = await transaction.query(
          'UPDATE studio_invitations SET revoked_at = clock_timestamp(), revoked_by = $2 WHERE id = $1 AND revoked_at IS NULL AND accepted_at IS NULL',
          [id, actor.userId]);
        if (revoked.rowCount) await this.record(transaction, actor.studioId, actor.userId, 'invitation_revoked', id, email, role, null);
      });
      throw error;
    }
    return { id, email, role, expiresAt: new Date(Date.now() + INVITATION_LIFETIME_SECONDS * 1000) };
  }

  async list(actor: PhotographerContext): Promise<StudioInvitation[]> {
    await this.assertCanManage(this.database, actor);
    const result = await this.database.query<{
      id: string; email: string; role: InvitableRole; created_at: Date; expires_at: Date;
      accepted_at: Date | null; revoked_at: Date | null; invited_by_name: string | null; expired: boolean;
    }>(
      `SELECT i.id, i.email, i.role, i.created_at, i.expires_at, i.accepted_at, i.revoked_at,
              u.display_name AS invited_by_name, (i.expires_at <= clock_timestamp()) AS expired
         FROM studio_invitations i LEFT JOIN users u ON u.id = i.invited_by
        WHERE i.studio_id = $1 ORDER BY i.created_at DESC, i.id LIMIT 100`, [actor.studioId]);
    return result.rows.map(row => ({
      id: row.id, email: row.email, role: row.role, createdAt: row.created_at, expiresAt: row.expires_at,
      invitedByName: row.invited_by_name,
      status: row.accepted_at ? 'accepted' : row.revoked_at ? 'revoked' : row.expired ? 'expired' : 'pending',
    }));
  }

  async revoke(actor: PhotographerContext, invitationId: string) {
    await inTransaction(this.database, async transaction => {
      const found = await transaction.query<{ email: string; role: InvitableRole; accepted_at: Date | null; revoked_at: Date | null }>(
        'SELECT email, role, accepted_at, revoked_at FROM studio_invitations WHERE id = $1 AND studio_id = $2 FOR UPDATE',
        [invitationId, actor.studioId]);
      const row = found.rows[0];
      if (!row) throw new NotFoundError('INVITATION_NOT_FOUND', 'Invitation not found.');
      await this.assertCanManage(transaction, actor, row.role);
      if (row.accepted_at || row.revoked_at) throw new ConflictError('INVITATION_NOT_PENDING', 'This invitation has already been used or withdrawn.');
      await transaction.query('UPDATE studio_invitations SET revoked_at = clock_timestamp(), revoked_by = $2 WHERE id = $1', [invitationId, actor.userId]);
      await this.record(transaction, actor.studioId, actor.userId, 'invitation_revoked', invitationId, row.email, row.role, null);
    });
    return { revoked: true };
  }

  async inspect(token: string) {
    const invitation = await this.open(this.database, token);
    const needsAccount = !(await this.hasStudioAccount(this.database, invitation.email));
    // Possession of the emailed secret is required to see this context.
    return {
      email: invitation.email, role: invitation.role, studioName: invitation.studio_name,
      expiresAt: invitation.expires_at, state: needsAccount ? 'new_account' as const : 'existing_account' as const,
    };
  }

  async accept(input: unknown) {
    const parsed = invitationAcceptSchema.safeParse(input);
    if (!parsed.success) throw new ValidationError('INVALID_INVITATION', 'Use a password of 12–128 characters and a name up to 100 characters.');
    const data = parsed.data;
    const preliminary = await this.open(this.database, data.token);
    const needsAccount = !(await this.hasStudioAccount(this.database, preliminary.email));
    if (needsAccount && (!data.displayName || !data.password)) {
      throw new ValidationError('INVALID_INVITATION', 'Enter your name and choose a password of 12–128 characters to join.');
    }
    const passwordHash = needsAccount && data.password ? await hashAccountPassword(data.password) : null;
    const outcome = await inTransaction(this.database, async transaction => {
      await lockAccountIdentity(transaction, preliminary.email);
      const invitation = await this.open(transaction, data.token, true);
      const existing = await transaction.query<{ id: string }>('SELECT id FROM users WHERE lower(email) = $1 FOR UPDATE', [invitation.email]);
      let userId = existing.rows[0]?.id;
      const hasStudio = userId
        ? (await transaction.query('SELECT 1 FROM studio_members WHERE user_id = $1 LIMIT 1', [userId])).rows.length > 0
        : false;
      if (!hasStudio) {
        // New or orphaned account: the emailed link proves the address, the
        // person chooses the credentials. Old sessions of an orphan are ended.
        if (!passwordHash || !data.displayName) throw new ValidationError('INVALID_INVITATION', 'Enter your name and choose a password of 12–128 characters to join.');
        if (userId) {
          await transaction.query('UPDATE users SET password_hash=$2, display_name=$3, email_verified_at=clock_timestamp(), updated_at=NOW() WHERE id=$1', [userId, passwordHash, data.displayName]);
          await transaction.query('UPDATE photographer_sessions SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL', [userId]);
        } else {
          userId = randomUUID();
          await transaction.query('INSERT INTO users (id,email,password_hash,display_name,email_verified_at) VALUES ($1,$2,$3,$4,clock_timestamp())', [userId, invitation.email, passwordHash, data.displayName]);
        }
      }
      if (!userId) throw invalidInvitation();
      const already = await transaction.query('SELECT 1 FROM studio_members WHERE studio_id = $1 AND user_id = $2', [invitation.studio_id, userId]);
      if (already.rows[0]) throw new ConflictError('ALREADY_MEMBER', 'You are already a member of this studio.');
      await transaction.query('INSERT INTO studio_members (id, studio_id, user_id, role) VALUES ($1,$2,$3,$4)', [randomUUID(), invitation.studio_id, userId, invitation.role]);
      await transaction.query('UPDATE studio_invitations SET accepted_at = clock_timestamp(), accepted_user_id = $2 WHERE id = $1', [invitation.id, userId]);
      await this.record(transaction, invitation.studio_id, userId, 'invitation_accepted', invitation.id, invitation.email, invitation.role, userId);
      return { studioName: invitation.studio_name, role: invitation.role };
    });
    logger.info({ event: 'studio.invitation_accepted' }, 'Studio invitation accepted.');
    return { accepted: true, ...outcome };
  }

  private async open(queryable: Pick<Database, 'query'>, token: string, lock = false): Promise<InvitationRow> {
    if (!accountTokenSchema.safeParse(token).success) throw invalidInvitation();
    const result = await queryable.query<InvitationRow>(
      `SELECT i.id, i.studio_id, i.email, i.role, i.expires_at, s.name AS studio_name
         FROM studio_invitations i JOIN studios s ON s.id = i.studio_id
        WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL
          AND i.expires_at > clock_timestamp() ${lock ? 'FOR UPDATE OF i' : ''}`, [tokenHash(token)]);
    if (!result.rows[0]) throw invalidInvitation();
    return result.rows[0];
  }

  private async hasStudioAccount(queryable: Pick<Database, 'query'>, email: string) {
    const result = await queryable.query(
      'SELECT 1 FROM users u JOIN studio_members sm ON sm.user_id = u.id WHERE lower(u.email) = $1 LIMIT 1', [email]);
    return result.rows.length > 0;
  }

  /** Owners and admins manage invitations; only an owner may invite an admin. */
  private async assertCanManage(queryable: Pick<Database, 'query'>, actor: PhotographerContext, role?: InvitableRole) {
    const membership = await queryable.query<{ role: string }>(
      'SELECT role FROM studio_members WHERE studio_id = $1 AND user_id = $2', [actor.studioId, actor.userId]);
    const current = membership.rows[0]?.role;
    if (!current) throw new ForbiddenError('Studio membership is required.');
    if (current !== 'owner' && current !== 'admin') throw new ForbiddenError('Inviting people is restricted to studio owners and admins.');
    if (role === 'admin' && current !== 'owner') throw new ForbiddenError('Only the studio owner can invite an admin.');
  }

  private async expireStale(transaction: Transaction, studioId: string, email: string) {
    const stale = await transaction.query<{ id: string; role: string }>(
      `UPDATE studio_invitations SET revoked_at = expires_at
        WHERE studio_id = $1 AND email = $2 AND accepted_at IS NULL AND revoked_at IS NULL
          AND expires_at <= clock_timestamp() RETURNING id, role`, [studioId, email]);
    for (const row of stale.rows) await this.record(transaction, studioId, null, 'invitation_expired', row.id, email, row.role, null);
  }

  private async record(
    transaction: Pick<Transaction, 'query'>, studioId: string, actorUserId: string | null, eventType: string,
    invitationId: string, email: string, role: string, subjectUserId: string | null,
  ) {
    await transaction.query(
      `INSERT INTO studio_access_events (id, studio_id, actor_user_id, event_type, invitation_id, subject_email, subject_user_id, role)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [randomUUID(), studioId, actorUserId, eventType, invitationId, email, subjectUserId, role]);
  }
}
