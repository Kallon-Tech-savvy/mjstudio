import { inTransaction } from './service-common.js';
import { lockAccountIdentity } from './account-identity.js';
import { createHash, randomBytes, randomUUID, scrypt as callbackScrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { PhotographerContext } from '../auth/context.js';
import { ConflictError, ForbiddenError, UnauthorizedError, ValidationError } from '../errors.js';
import type { Database } from './service-common.js';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const scrypt = promisify(callbackScrypt);

export class PostgresScryptPasswordVerifier implements PasswordVerifier {
  constructor(private readonly database: Database) {}

  async verify(email: string, password: string, queryable: Pick<Database, 'query'> = this.database): Promise<{ userId: string } | null> {
    const result = await queryable.query<{ id: string; password_hash: string | null }>(
      'SELECT id, password_hash FROM users WHERE lower(email) = lower($1)', [email]);
    const row = result.rows[0];
    if (!row?.password_hash) return null;
    const [scheme, salt, digest] = row.password_hash.split('$');
    if (scheme !== 'scrypt' || !salt || salt.length > 256 || !digest || !/^(?:[a-f0-9]{64}|[a-f0-9]{128})$/i.test(digest)) return null;
    const expected = Buffer.from(digest, 'hex');
    const actual = await scrypt(password, salt, expected.length) as Buffer;
    return expected.length === actual.length && timingSafeEqual(expected, actual) ? { userId: row.id } : null;
  }
}

export interface PasswordVerifier {
  verify(email: string, password: string, queryable?: Pick<Database, 'query'>): Promise<{ userId: string } | null>;
}

export type StudioMembershipSummary = {
  studioId: string;
  name: string;
  membershipId: string;
  role: PhotographerContext['role'];
};

export type PhotographerSessionState = {
  userId: string;
  email: string;
  displayName: string;
  activeStudioId: string | null;
  activeStudio: StudioMembershipSummary | null;
  studios: StudioMembershipSummary[];
};

export class PhotographerAuthService {
  constructor(private readonly database: Database, private readonly passwords: PasswordVerifier, private readonly createId: () => string = randomUUID) {}

  async login(email: string, password: string, rememberMe = false) {
    const sessionToken = randomBytes(32).toString('base64url');
    const sessionId = this.createId();
    const expiresAt = new Date(Date.now() + (rememberMe === true ? 7 * 24 : 8) * 60 * 60 * 1000);
    await inTransaction(this.database, async transaction => {
      await lockAccountIdentity(transaction, email);
      const identity = await this.passwords.verify(email, password, transaction);
      if (!identity) throw new UnauthorizedError('Invalid email or password.', 'INVALID_CREDENTIALS');
      const memberships = await transaction.query<{ studio_id: string }>(
        'SELECT studio_id FROM studio_members WHERE user_id = $1 ORDER BY created_at, id', [identity.userId]);
      if (memberships.rows.length === 0) throw new ForbiddenError('This account is not a member of a studio.', 'STUDIO_MEMBERSHIP_REQUIRED');
      // Preserve the no-friction path for a single-studio user. Multiple studios
      // require an explicit choice; never infer the active workspace by age.
      const activeStudioId = memberships.rows.length === 1 ? memberships.rows[0].studio_id : null;
      const created = await transaction.query(
        `INSERT INTO photographer_sessions (id,user_id,token_hash,expires_at,active_studio_id)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [sessionId, identity.userId, hash(sessionToken), expiresAt, activeStudioId]);
      if (!created.rows[0]) throw new UnauthorizedError('Invalid email or password.');
    });
    const state = await this.resolveSession(sessionToken);
    // Keep the prior service contract for unambiguous single-studio callers.
    // Multi-studio logins intentionally have no resolved context until selection.
    const context: PhotographerContext | null = state.activeStudio
      ? {
          userId: state.userId,
          email: state.email,
          displayName: state.displayName,
          studioId: state.activeStudio.studioId,
          membershipId: state.activeStudio.membershipId,
          role: state.activeStudio.role,
        }
      : null;
    return { sessionToken, expiresAt, context, state };
  }

  /** Change your own display name. Only the signed-in user's own row is touched; email and role are not editable here. */
  async updateDisplayName(sessionToken: string, displayName: string) {
    const state = await this.resolveSession(sessionToken);
    const name = displayName.trim();
    if (!name || name.length > 100) throw new ValidationError('INVALID_DISPLAY_NAME', 'Name must be between 1 and 100 characters.');
    await this.database.query('UPDATE users SET display_name = $2, updated_at = NOW() WHERE id = $1', [state.userId, name]);
    return { displayName: name };
  }

  async resolveSession(sessionToken: string): Promise<PhotographerSessionState> {
    const result = await this.database.query<{
      user_id: string; email: string; display_name: string; active_studio_id: string | null;
    }>(
      `SELECT u.id AS user_id, u.email, u.display_name, ps.active_studio_id
         FROM photographer_sessions ps
         JOIN users u ON u.id = ps.user_id
        WHERE ps.token_hash = $1 AND ps.revoked_at IS NULL AND ps.expires_at > NOW()
        LIMIT 1`, [hash(sessionToken)]);
    const row = result.rows[0];
    if (!row) throw new UnauthorizedError('Authentication required.');
    const memberships = await this.database.query<{
      membership_id: string; studio_id: string; studio_name: string; role: PhotographerContext['role'];
    }>(
      `SELECT sm.id AS membership_id, sm.studio_id, s.name AS studio_name, sm.role
         FROM studio_members sm
         JOIN studios s ON s.id = sm.studio_id
        WHERE sm.user_id = $1 AND s.status = 'active'
        ORDER BY sm.created_at, sm.id`, [row.user_id]);
    const studios = memberships.rows.map(item => ({
      studioId: item.studio_id, name: item.studio_name, membershipId: item.membership_id, role: item.role,
    }));
    const activeStudio = studios.find(studio => studio.studioId === row.active_studio_id) ?? null;
    return {
      userId: row.user_id, email: row.email, displayName: row.display_name,
      activeStudioId: activeStudio?.studioId ?? null, activeStudio, studios,
    };
  }

  async resolve(sessionToken: string): Promise<PhotographerContext> {
    const state = await this.resolveSession(sessionToken);
    if (!state.activeStudio) {
      throw new ConflictError('STUDIO_SELECTION_REQUIRED', 'Choose a studio before continuing.');
    }
    return {
      userId: state.userId, email: state.email, displayName: state.displayName,
      studioId: state.activeStudio.studioId, membershipId: state.activeStudio.membershipId,
      role: state.activeStudio.role,
    };
  }

  async selectStudio(sessionToken: string, studioId: string): Promise<PhotographerContext> {
    const state = await this.resolveSession(sessionToken);
    const membership = state.studios.find(studio => studio.studioId === studioId);
    if (!membership) throw new ForbiddenError('You are not a member of this studio.', 'STUDIO_MEMBERSHIP_REQUIRED');
    const result = await this.database.query(
      `UPDATE photographer_sessions
          SET active_studio_id = $2
        WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW()
          AND EXISTS (
            SELECT 1 FROM studio_members
             WHERE user_id = photographer_sessions.user_id AND studio_id = $2
          )
        RETURNING id`, [hash(sessionToken), studioId]);
    if (!result.rows[0]) throw new UnauthorizedError('Authentication required.');
    return {
      userId: state.userId, email: state.email, displayName: state.displayName,
      studioId: membership.studioId, membershipId: membership.membershipId, role: membership.role,
    };
  }

  async logout(sessionToken: string) {
    await this.database.query('UPDATE photographer_sessions SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL', [hash(sessionToken)]);
  }
}
