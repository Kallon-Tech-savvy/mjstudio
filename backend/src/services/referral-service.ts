import { randomBytes, randomUUID } from 'node:crypto';
import type { PhotographerContext } from '../auth/context.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../errors.js';
import { normalizeE164Phone } from '../utils/phone-number.js';
import { inquirySources, type InquirySource } from './catalog-service.js';
import { inTransaction, type Database } from './service-common.js';

export type InquiryInput = { name: string; email?: string | null; phone?: string | null; message?: string | null };

function assertManager(actor: PhotographerContext) {
  if (!['owner', 'admin'].includes(actor.role)) throw new ForbiddenError('Only studio owners and admins can manage referral links.');
}

/**
 * Referral links and the inquiries they collect. The public side can only
 * submit an inquiry; it never learns anything about the studio's clients or
 * galleries. Studio-side management is owner/admin only and studio-scoped.
 */
export class ReferralService {
  constructor(private readonly database: Database) {}

  async createLink(actor: PhotographerContext, input: { name: string; source: InquirySource }) {
    assertManager(actor);
    const name = input.name.trim();
    if (!name || name.length > 80) throw new ValidationError('INVALID_REFERRAL_LINK', 'Give the link a name of 1 to 80 characters.');
    if (!inquirySources.includes(input.source)) throw new ValidationError('INVALID_REFERRAL_LINK', 'Choose a source from the list.');
    const code = randomBytes(9).toString('base64url'); // 12 characters, unguessable but shareable
    const result = await this.database.query(
      `INSERT INTO referral_links (id, studio_id, created_by, code, name, source) VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, code, name, source, created_at AS "createdAt", revoked_at AS "revokedAt"`,
      [randomUUID(), actor.studioId, actor.userId, code, name, input.source]);
    return { ...result.rows[0], inquiryCount: 0 };
  }

  async listLinks(actor: PhotographerContext) {
    assertManager(actor);
    const result = await this.database.query(
      `SELECT l.id, l.code, l.name, l.source, l.created_at AS "createdAt", l.revoked_at AS "revokedAt",
              (SELECT COUNT(*)::int FROM inquiries i WHERE i.referral_link_id = l.id) AS "inquiryCount"
         FROM referral_links l WHERE l.studio_id = $1 ORDER BY l.created_at DESC, l.id LIMIT 200`, [actor.studioId]);
    return result.rows;
  }

  async revokeLink(actor: PhotographerContext, linkId: string) {
    assertManager(actor);
    const result = await this.database.query(
      `UPDATE referral_links SET revoked_at = COALESCE(revoked_at, NOW()) WHERE id = $1 AND studio_id = $2 RETURNING id`,
      [linkId, actor.studioId]);
    if (!result.rows[0]) throw new NotFoundError('REFERRAL_LINK_NOT_FOUND', 'Referral link not found.');
    return { revoked: true };
  }

  async listInquiries(actor: PhotographerContext) {
    assertManager(actor);
    const result = await this.database.query(
      `SELECT i.id, i.created_at AS "createdAt", i.message, c.id AS "clientId", c.name AS "clientName",
              c.email AS "clientEmail", c.phone AS "clientPhone", l.name AS "linkName", l.source
         FROM inquiries i JOIN clients c ON c.id = i.client_id JOIN referral_links l ON l.id = i.referral_link_id
        WHERE i.studio_id = $1 ORDER BY i.created_at DESC, i.id LIMIT 100`, [actor.studioId]);
    return result.rows;
  }

  /** Public: just enough to show the visitor whose form this is. Unknown and revoked look the same. */
  async inspect(code: string) {
    const result = await this.database.query(
      `SELECT s.name AS "studioName" FROM referral_links l JOIN studios s ON s.id = l.studio_id
        WHERE l.code = $1 AND l.revoked_at IS NULL`, [code]);
    if (!result.rows[0]) throw new NotFoundError('REFERRAL_LINK_NOT_FOUND', 'This link is no longer active.');
    return result.rows[0];
  }

  /** Public: records an inquiry as a new client tagged with the link's source. Consent stays 'unknown'. */
  async submit(code: string, input: InquiryInput) {
    const name = input.name.trim();
    const email = input.email?.trim().toLowerCase() || null;
    const phone = normalizeE164Phone(input.phone);
    const message = input.message?.trim() || null;
    if (!name || name.length > 200) throw new ValidationError('INVALID_INQUIRY', 'Please enter your name.');
    if (!email && !phone) throw new ValidationError('INVALID_INQUIRY', 'Please give an email address or phone number so the studio can reply.');
    if (message && message.length > 2000) throw new ValidationError('INVALID_INQUIRY', 'Please keep your message under 2000 characters.');
    return inTransaction(this.database, async (transaction) => {
      const link = await transaction.query(
        'SELECT id, studio_id, source FROM referral_links WHERE code = $1 AND revoked_at IS NULL FOR SHARE', [code]);
      const row = link.rows[0];
      if (!row) throw new NotFoundError('REFERRAL_LINK_NOT_FOUND', 'This link is no longer active.');
      const clientId = randomUUID();
      await transaction.query(
        `INSERT INTO clients (id, studio_id, name, email, phone, preferred_contact_channel, contact_consent_status, inquiry_source)
         VALUES ($1,$2,$3,$4,$5,'none','unknown',$6)`, [clientId, row.studio_id, name, email, phone, row.source]);
      await transaction.query(
        'INSERT INTO inquiries (id, studio_id, referral_link_id, client_id, message) VALUES ($1,$2,$3,$4,$5)',
        [randomUUID(), row.studio_id, row.id, clientId, message]);
      return { received: true };
    });
  }
}
