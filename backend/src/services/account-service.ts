import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, ValidationError } from '../errors.js';
import { logger } from '../logging/logger.js';
import { accountEmail, hashAccountPassword, lockAccountIdentity } from './account-identity.js';
import { inTransaction, type Database, type Transaction } from './service-common.js';
import type { RateLimitProvider } from './container.js';
import type { PasswordVerifier } from './photographer-auth-service.js';

export const accountEmailSchema = z.string().trim().email().max(254);
export const newPasswordSchema = z.string().min(12, 'Use at least 12 characters.').max(128, 'Use at most 128 characters.');
export const accountTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Open the complete link from your email.');
export const signupDetailsSchema = z.object({
  token: accountTokenSchema,
  displayName: z.string().trim().min(1).max(100),
  studioName: z.string().trim().min(1).max(200),
  password: newPasswordSchema,
}).strict();
export type AccountPurpose = 'signup' | 'password_reset';
export type AccountEmailMessage =
  | { email: string; purpose: AccountPurpose; token: string; expiresInHours?: number }
  | { email: string; purpose: 'application_alert'; studioName: string }
  | { email: string; purpose: 'password_changed' }
  | { email: string; purpose: 'email_change'; token: string }
  | { email: string; purpose: 'email_changed'; newEmail: string }
  | { email: string; purpose: 'studio_invitation'; token: string; studioName: string; role: string }
  | { email: string; purpose: 'inquiry_alert'; studioName: string; linkName: string; kind: 'new' | 'paused'; limit?: number }
  | { email: string; purpose: 'gallery_invitation'; token: string; galleryId: string; studioName: string; galleryName: string };
export interface AccountEmailDelivery {
  assertConfigured(): void;
  send(message: AccountEmailMessage): Promise<void>;
}
type ActionRow = { id: string; email: string; user_id: string | null; expires_at: Date };
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
const APPROVED_SIGNUP_SECONDS = 7 * 24 * 3600;
const invalidLink = () => new NotFoundError('ACCOUNT_LINK_INVALID', 'This link has expired or has already been used. Open the email again or request a new link.');

export class AccountService {
  constructor(private readonly database: Database, private readonly mail: AccountEmailDelivery, private readonly limits: RateLimitProvider, private readonly passwords?: PasswordVerifier, private readonly signupMode: 'open' | 'approval' = 'open') {}

  async request(email: string, purpose: AccountPurpose) {
    const parsed = accountEmailSchema.safeParse(email);
    if (!parsed.success) throw new ValidationError('INVALID_ACCOUNT_DETAILS', 'Enter a valid email address.');
    this.mail.assertConfigured();
    const normalized = accountEmail(parsed.data);
    await this.limits.assertAllowed(`account-email:${normalized}`, 'account-email');
    if (purpose === 'signup' && this.signupMode === 'approval') {
      // Same answer whether or not the studio was approved, so this cannot be
      // used to find out who applied or who was admitted.
      const approved = await this.database.query("SELECT 1 FROM signup_applications WHERE lower(email) = $1 AND status = 'approved'", [normalized]);
      if (!approved.rows[0]) return { accepted: true };
      return this.issue(normalized, purpose, APPROVED_SIGNUP_SECONDS);
    }
    return this.issue(normalized, purpose, purpose === 'signup' ? 1800 : 900);
  }

  /** Send the signup link to an email the operator has approved. Skips the per-email limit; the operator is trusted. */
  async issueApprovedSignupLink(email: string) {
    this.mail.assertConfigured();
    return this.issue(accountEmail(email), 'signup', APPROVED_SIGNUP_SECONDS);
  }

  private async issue(normalized: string, purpose: AccountPurpose, ttlSeconds: number) {
    const token = randomBytes(32).toString('base64url');
    const id = randomUUID();
    await inTransaction(this.database, async transaction => {
      await lockAccountIdentity(transaction, normalized);
      const existing = await transaction.query<{ id: string }>('SELECT id FROM users WHERE lower(email) = $1', [normalized]);
      // Bind reset requests to the account that existed at issuance. A request
      // for an unknown email must never reset a subsequently created account.
      const userId = purpose === 'password_reset' ? existing.rows[0]?.id ?? null : null;
      await transaction.query(
        `INSERT INTO account_action_tokens (id, email, purpose, user_id, token_hash, expires_at)
         VALUES ($1,$2,$3,$4,$5,clock_timestamp() + make_interval(secs => $6))`,
        [id, normalized, purpose, userId, tokenHash(token), ttlSeconds]);
    });
    try { await this.mail.send({ email: normalized, purpose, token, ...(ttlSeconds > 3600 ? { expiresInHours: Math.round(ttlSeconds / 3600) } : {}) }); }
    catch (error) {
      await this.database.query('UPDATE account_action_tokens SET consumed_at = clock_timestamp() WHERE id = $1 AND consumed_at IS NULL', [id]);
      throw error;
    }
    // Same request response and delivery attempt for known and unknown emails.
    return { accepted: true };
  }

  private async action(token: string, purpose: AccountPurpose | 'email_change', queryable: Pick<Database, 'query'> = this.database, lock = false): Promise<ActionRow> {
    if (!accountTokenSchema.safeParse(token).success) throw invalidLink();
    const result = await queryable.query<ActionRow>(
      `SELECT id,email,user_id,expires_at FROM account_action_tokens
        WHERE token_hash = $1 AND purpose = $2 AND consumed_at IS NULL
          AND expires_at > clock_timestamp() ${lock ? 'FOR UPDATE' : ''}`, [tokenHash(token), purpose]);
    if (!result.rows[0]) throw invalidLink();
    return result.rows[0];
  }

  async inspect(token: string, purpose: AccountPurpose) {
    const action = await this.action(token, purpose);
    let state: 'ready' | 'existing_account' | 'no_reset_account' = 'ready';
    if (purpose === 'signup') {
      const account = await this.database.query(
        `SELECT 1 FROM users u JOIN studio_members sm ON sm.user_id = u.id WHERE lower(u.email) = $1 LIMIT 1`, [action.email]);
      if (account.rows[0]) state = 'existing_account';
    } else {
      const account = action.user_id ? await this.database.query('SELECT 1 FROM users WHERE id = $1 AND lower(email) = $2', [action.user_id, action.email]) : { rows: [] };
      if (!account.rows[0]) state = 'no_reset_account';
    }
    // Possession of the emailed secret is required to see this email context.
    return { email: action.email, purpose, expiresAt: action.expires_at, state };
  }

  async create(input: z.infer<typeof signupDetailsSchema>) {
    const parsed = signupDetailsSchema.safeParse(input);
    if (!parsed.success) throw new ValidationError('INVALID_ACCOUNT_DETAILS', 'Enter your name, studio name and a password of 12–128 characters.');
    const data = parsed.data;
    const preliminary = await this.action(data.token, 'signup');
    const passwordHash = await hashAccountPassword(data.password);
    const outcome = await inTransaction(this.database, async transaction => {
      await lockAccountIdentity(transaction, preliminary.email);
      const action = await this.action(data.token, 'signup', transaction, true);
      if (this.signupMode === 'approval') {
        // Defence in depth: a link alone is not enough, the studio must still be approved.
        const approved = await transaction.query("SELECT 1 FROM signup_applications WHERE lower(email) = $1 AND status = 'approved'", [action.email]);
        if (!approved.rows[0]) throw new ForbiddenError('This studio has not been approved yet.', 'SIGNUP_NOT_APPROVED');
      }
      const existing = await transaction.query<{ id: string }>('SELECT id FROM users WHERE lower(email) = $1 FOR UPDATE', [action.email]);
      let userId = existing.rows[0]?.id;
      if (userId) {
        const memberships = await transaction.query('SELECT 1 FROM studio_members WHERE user_id = $1 LIMIT 1', [userId]);
        if (memberships.rows[0]) {
          await this.consume(transaction, action.email);
          return 'existing' as const;
        }
        // Finish an orphaned account only after proving email ownership. Never
        // claim/reassign any existing studio or keep its old password/sessions.
        await transaction.query('UPDATE users SET password_hash=$2,display_name=$3,email_verified_at=clock_timestamp(),updated_at=NOW() WHERE id=$1', [userId, passwordHash, data.displayName]);
        await transaction.query('UPDATE photographer_sessions SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL', [userId]);
      } else {
        userId = randomUUID();
        await transaction.query('INSERT INTO users (id,email,password_hash,display_name,email_verified_at) VALUES ($1,$2,$3,$4,clock_timestamp())', [userId, action.email, passwordHash, data.displayName]);
      }
      const studioId = randomUUID();
      await transaction.query('INSERT INTO studios (id,name) VALUES ($1,$2)', [studioId, data.studioName]);
      await transaction.query("INSERT INTO studio_members (id,studio_id,user_id,role) VALUES ($1,$2,$3,'owner')", [randomUUID(), studioId, userId]);
      await this.consume(transaction, action.email);
      return 'created' as const;
    });
    if (outcome === 'existing') throw new ConflictError('ACCOUNT_EXISTS', 'This account already has a studio. Sign in or recover your password.');
    return { created: true };
  }

  async resetPassword(token: string, password: string) {
    if (!newPasswordSchema.safeParse(password).success) throw new ValidationError('INVALID_ACCOUNT_DETAILS', 'Use a password of 12–128 characters.');
    const preliminary = await this.action(token, 'password_reset');
    const passwordHash = await hashAccountPassword(password);
    const email = await inTransaction(this.database, async transaction => {
      await lockAccountIdentity(transaction, preliminary.email);
      const action = await this.action(token, 'password_reset', transaction, true);
      if (!action.user_id) throw invalidLink();
      const user = await transaction.query('SELECT id FROM users WHERE id=$1 AND lower(email)=$2 FOR UPDATE', [action.user_id, action.email]);
      if (!user.rows[0]) throw invalidLink();
      await transaction.query('UPDATE users SET password_hash=$2,email_verified_at=COALESCE(email_verified_at,clock_timestamp()),updated_at=NOW() WHERE id=$1', [action.user_id, passwordHash]);
      await transaction.query('UPDATE photographer_sessions SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL', [action.user_id]);
      await this.consume(transaction, action.email);
      return action.email;
    });
    let notificationSent = false;
    try { await this.mail.send({ email, purpose: 'password_changed' }); notificationSent = true; }
    catch { logger.warn({ event: 'account.password_changed_notification_failed' }, 'Password changed; confirmation email delivery failed.'); }
    return { changed: true, notificationSent };
  }

  /**
   * Ask to move the signed-in account to a new address. Needs the current
   * password. The link goes to the NEW address only, and the response is the
   * same whether or not that address is already in use, so this cannot be used
   * to discover which emails have accounts.
   */
  async requestEmailChange(user: { userId: string; email: string }, newEmailInput: string, password: string) {
    const parsed = accountEmailSchema.safeParse(newEmailInput);
    if (!parsed.success) throw new ValidationError('INVALID_ACCOUNT_DETAILS', 'Enter a valid email address.');
    if (!this.passwords) throw new UnauthorizedError('Email change is unavailable.');
    this.mail.assertConfigured();
    const next = accountEmail(parsed.data);
    if (next === accountEmail(user.email)) throw new ValidationError('INVALID_ACCOUNT_DETAILS', 'That is already your email address.');
    await this.limits.assertAllowed(`email-change:${user.userId}`, 'email-change');
    const verified = await this.passwords.verify(user.email, password);
    if (!verified || verified.userId !== user.userId) throw new UnauthorizedError('Your password is incorrect.', 'INVALID_CREDENTIALS');
    const token = randomBytes(32).toString('base64url');
    const id = randomUUID();
    const issued = await inTransaction(this.database, async transaction => {
      await lockAccountIdentity(transaction, next);
      const taken = await transaction.query('SELECT 1 FROM users WHERE lower(email) = $1', [next]);
      if (taken.rows[0]) return false;
      await transaction.query("UPDATE account_action_tokens SET consumed_at = clock_timestamp() WHERE user_id = $1 AND purpose = 'email_change' AND consumed_at IS NULL", [user.userId]);
      await transaction.query(
        `INSERT INTO account_action_tokens (id, email, purpose, user_id, token_hash, expires_at)
         VALUES ($1,$2,'email_change',$3,$4,clock_timestamp() + make_interval(secs => 3600))`,
        [id, next, user.userId, tokenHash(token)]);
      return true;
    });
    if (issued) {
      try { await this.mail.send({ email: next, purpose: 'email_change', token }); }
      catch (error) {
        await this.database.query('UPDATE account_action_tokens SET consumed_at = clock_timestamp() WHERE id = $1 AND consumed_at IS NULL', [id]);
        throw error;
      }
    }
    return { accepted: true };
  }

  /** Apply the change. Only the signed-in user the token was issued to can confirm it. Other sessions end. */
  async confirmEmailChange(userId: string, token: string, keepSessionToken?: string) {
    const preliminary = await this.action(token, 'email_change');
    if (preliminary.user_id !== userId) throw invalidLink();
    const previous = await inTransaction(this.database, async transaction => {
      await lockAccountIdentity(transaction, preliminary.email);
      const action = await this.action(token, 'email_change', transaction, true);
      if (action.user_id !== userId) throw invalidLink();
      const taken = await transaction.query('SELECT 1 FROM users WHERE lower(email) = $1 AND id <> $2', [action.email, userId]);
      if (taken.rows[0]) throw invalidLink();
      const current = await transaction.query<{ email: string }>('SELECT email FROM users WHERE id = $1 FOR UPDATE', [userId]);
      if (!current.rows[0]) throw invalidLink();
      await transaction.query('UPDATE users SET email = $2, email_verified_at = clock_timestamp(), updated_at = NOW() WHERE id = $1', [userId, action.email]);
      await this.consume(transaction, action.email);
      // Sign out every other device; only the session that proved the change stays.
      await transaction.query(
        'UPDATE photographer_sessions SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL AND ($2::text IS NULL OR token_hash <> $2)',
        [userId, keepSessionToken ? tokenHash(keepSessionToken) : null]);
      return { old: current.rows[0].email, next: action.email };
    });
    // Tell the old address, so a hijacked session cannot move the account silently.
    try { await this.mail.send({ email: previous.old, purpose: 'email_changed', newEmail: previous.next }); }
    catch { logger.warn({ event: 'account.email_changed_notification_failed' }, 'Email changed; notice to the previous address failed.'); }
    return { changed: true, email: previous.next };
  }

  private async consume(transaction: Transaction, email: string) {
    await transaction.query('UPDATE account_action_tokens SET consumed_at=clock_timestamp() WHERE email=$1 AND consumed_at IS NULL', [email]);
  }
}
