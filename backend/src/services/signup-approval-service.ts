import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ConflictError, NotFoundError, ValidationError } from '../errors.js';
import { logger } from '../logging/logger.js';
import { accountEmail } from './account-identity.js';
import { accountEmailSchema, type AccountEmailDelivery, type AccountService } from './account-service.js';
import type { Database } from './service-common.js';

export const applicationSchema = z.object({
  email: accountEmailSchema,
  displayName: z.string().trim().min(1).max(100),
  studioName: z.string().trim().min(1).max(200),
  about: z.string().trim().max(500).default(''),
}).strict();
export const invitationSchema = z.object({
  email: accountEmailSchema,
  displayName: z.string().trim().max(100).default(''),
  studioName: z.string().trim().max(200).default(''),
}).strict();

export type ApplicationStatus = 'pending' | 'approved' | 'denied';
type Row = {
  id: string; email: string; display_name: string; studio_name: string; about: string;
  status: ApplicationStatus; source: 'application' | 'invitation';
  decided_by: string | null; decided_at: Date | null; created_at: Date;
};
const view = (row: Row) => ({
  id: row.id, email: row.email, displayName: row.display_name, studioName: row.studio_name, about: row.about,
  status: row.status, source: row.source, decidedBy: row.decided_by, decidedAt: row.decided_at, createdAt: row.created_at,
});
const COLUMNS = 'id,email,display_name,studio_name,about,status,source,decided_by,decided_at,created_at';

/**
 * Studio admission. Applicants can only apply; only platform operators
 * (PLATFORM_ADMIN_EMAILS) decide. Approving sends the signup link.
 */
export class SignupApprovalService {
  constructor(
    private readonly database: Database,
    private readonly accounts: Pick<AccountService, 'issueApprovedSignupLink'>,
    private readonly mail: AccountEmailDelivery,
    private readonly adminEmails: readonly string[],
  ) {}

  isPlatformAdmin(email: string) {
    return this.adminEmails.includes(accountEmail(email));
  }

  /** Same result whether the email is new, pending, approved or denied. Never reveals status. */
  async apply(input: unknown) {
    const parsed = applicationSchema.safeParse(input);
    if (!parsed.success) throw new ValidationError('INVALID_APPLICATION', 'Enter your email, name and studio name.');
    const data = parsed.data;
    const email = accountEmail(data.email);
    const taken = await this.database.query(
      'SELECT 1 FROM users u JOIN studio_members sm ON sm.user_id = u.id WHERE lower(u.email) = $1 LIMIT 1', [email]);
    if (!taken.rows[0]) {
      // Only an undecided or new application is written. Approved and denied rows are left alone.
      const result = await this.database.query<{ id: string }>(
        `INSERT INTO signup_applications (id,email,display_name,studio_name,about)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (lower(email)) DO UPDATE
           SET display_name = EXCLUDED.display_name, studio_name = EXCLUDED.studio_name, about = EXCLUDED.about, updated_at = NOW()
           WHERE signup_applications.status = 'pending'
         RETURNING id`, [randomUUID(), email, data.displayName, data.studioName, data.about]);
      if (result.rows[0]) await this.alertOperators(data.studioName);
    }
    return { accepted: true };
  }

  private async alertOperators(studioName: string) {
    for (const adminEmail of this.adminEmails) {
      try { await this.mail.send({ email: adminEmail, purpose: 'application_alert', studioName }); }
      catch { logger.warn({ event: 'signup.application_alert_failed' }, 'Application saved; operator alert failed.'); }
    }
  }

  async list(status?: ApplicationStatus) {
    const result = await this.database.query<Row>(
      `SELECT ${COLUMNS} FROM signup_applications WHERE ($1::text IS NULL OR status = $1) ORDER BY created_at DESC LIMIT 200`, [status ?? null]);
    return { applications: result.rows.map(view) };
  }

  async approve(id: string, decidedBy: string) {
    const result = await this.database.query<Row>(
      `UPDATE signup_applications SET status='approved', decided_by=$2, decided_at=NOW(), updated_at=NOW()
        WHERE id=$1 RETURNING ${COLUMNS}`, [id, decidedBy]);
    const row = result.rows[0];
    if (!row) throw new NotFoundError('APPLICATION_NOT_FOUND', 'Application not found.');
    // The decision stands even if the email fails; the operator can resend.
    return { application: view(row), emailSent: await this.sendLink(row.email) };
  }

  async deny(id: string, decidedBy: string) {
    const result = await this.database.query<Row>(
      `UPDATE signup_applications SET status='denied', decided_by=$2, decided_at=NOW(), updated_at=NOW()
        WHERE id=$1 RETURNING ${COLUMNS}`, [id, decidedBy]);
    if (!result.rows[0]) throw new NotFoundError('APPLICATION_NOT_FOUND', 'Application not found.');
    return { application: view(result.rows[0]) };
  }

  async resend(id: string) {
    const result = await this.database.query<Row>(`SELECT ${COLUMNS} FROM signup_applications WHERE id=$1`, [id]);
    const row = result.rows[0];
    if (!row) throw new NotFoundError('APPLICATION_NOT_FOUND', 'Application not found.');
    if (row.status !== 'approved') throw new ConflictError('APPLICATION_NOT_APPROVED', 'Only approved applications can be sent a link.');
    return { emailSent: await this.sendLink(row.email) };
  }

  /** Admit someone directly, without an application. */
  async invite(input: unknown, decidedBy: string) {
    const parsed = invitationSchema.safeParse(input);
    if (!parsed.success) throw new ValidationError('INVALID_APPLICATION', 'Enter a valid email address.');
    const email = accountEmail(parsed.data.email);
    const result = await this.database.query<Row>(
      `INSERT INTO signup_applications (id,email,display_name,studio_name,status,source,decided_by,decided_at)
       VALUES ($1,$2,$3,$4,'approved','invitation',$5,NOW())
       ON CONFLICT (lower(email)) DO UPDATE
         SET status='approved', decided_by=$5, decided_at=NOW(), updated_at=NOW()
       RETURNING ${COLUMNS}`, [randomUUID(), email, parsed.data.displayName, parsed.data.studioName, decidedBy]);
    return { application: view(result.rows[0]), emailSent: await this.sendLink(email) };
  }

  private async sendLink(email: string) {
    try { await this.accounts.issueApprovedSignupLink(email); return true; }
    catch { logger.warn({ event: 'signup.approval_link_failed' }, 'Approval saved; signup link email failed.'); return false; }
  }

  async listStudios() {
    const result = await this.database.query<{ id: string; name: string; status: string; created_at: Date; members: string }>(
      `SELECT s.id, s.name, s.status, s.created_at, (SELECT count(*) FROM studio_members sm WHERE sm.studio_id = s.id) AS members
         FROM studios s ORDER BY s.created_at DESC LIMIT 200`);
    return { studios: result.rows.map(r => ({ id: r.id, name: r.name, status: r.status, createdAt: r.created_at, members: Number(r.members) })) };
  }

  /** A suspended studio disappears from its members' sessions. Sessions already open are cut off at the next request. */
  async setStudioStatus(studioId: string, status: 'active' | 'suspended') {
    const result = await this.database.query('UPDATE studios SET status=$2 WHERE id=$1 RETURNING id', [studioId, status]);
    if (!result.rows[0]) throw new NotFoundError('STUDIO_NOT_FOUND', 'Studio not found.');
    return { studioId, status };
  }
}
