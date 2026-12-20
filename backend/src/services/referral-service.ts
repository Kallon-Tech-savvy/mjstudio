import { randomBytes, randomUUID } from 'node:crypto';
import type { PhotographerContext } from '../auth/context.js';
import { ForbiddenError, NotFoundError, RateLimitError, ValidationError } from '../errors.js';
import { normalizeE164Phone } from '../utils/phone-number.js';
import type { AccountEmailDelivery } from './account-service.js';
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
/** New inquiries a single studio accepts in 24 hours; bounds junk from a distributed flood. */
export const DAILY_INQUIRY_CAP = 200;
/**
 * New inquiries one link accepts in 24 hours. A flood through one leaked or
 * abused link stops there, so the studio's other links keep working for real
 * clients, and the studio can see which link is paused and turn it off.
 */
export const DAILY_LINK_INQUIRY_CAP = 50;

export class ReferralService {
  constructor(private readonly database: Database, private readonly mail?: AccountEmailDelivery) {}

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
    return { ...result.rows[0], inquiryCount: 0, paused: false };
  }

  async listLinks(actor: PhotographerContext) {
    assertManager(actor);
    const result = await this.database.query(
      `SELECT l.id, l.code, l.name, l.source, l.created_at AS "createdAt", l.revoked_at AS "revokedAt",
              (SELECT COUNT(*)::int FROM inquiries i WHERE i.referral_link_id = l.id) AS "inquiryCount",
              (SELECT COUNT(*)::int FROM inquiries i WHERE i.referral_link_id = l.id AND i.created_at > NOW() - INTERVAL '24 hours') >= ${DAILY_LINK_INQUIRY_CAP} AS "paused"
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

  /**
   * Which channels bring meaningful work. Aggregate counts only, no names or
   * contact details. Gallery counts include only galleries the caller can open
   * (studio membership AND gallery membership), so this never reveals more than
   * the client history does. Owner/admin only.
   */
  async analytics(actor: PhotographerContext, rangeDays: number | null = null) {
    assertManager(actor);
    // Clients and inquiries are counted if they arrived within the window; null means all time.
    const since = rangeDays ? new Date(Date.now() - rangeDays * 86_400_000) : null;
    const clients = await this.database.query(
      `SELECT COALESCE(c.inquiry_source, 'unrecorded') AS source,
              COUNT(*)::int AS clients,
              COUNT(*) FILTER (WHERE v.galleries > 1)::int AS "repeatClients",
              COUNT(*) FILTER (WHERE v.delivered > 0)::int AS "deliveredClients"
         FROM clients c
         LEFT JOIN LATERAL (
           SELECT COUNT(*) AS galleries, COUNT(dl.gallery_id) AS delivered
             FROM galleries g
             JOIN gallery_members gm ON gm.gallery_id = g.id AND gm.user_id = $1
             JOIN studio_members sm ON sm.studio_id = g.studio_id AND sm.user_id = $1
             LEFT JOIN gallery_deliveries dl ON dl.gallery_id = g.id AND dl.released_at IS NOT NULL
            WHERE g.studio_id = $2 AND g.client_id = c.id
         ) v ON TRUE
        WHERE c.studio_id = $2 AND ($3::timestamptz IS NULL OR c.created_at >= $3)
        GROUP BY 1`, [actor.userId, actor.studioId, since]);
    const inquiries = await this.database.query(
      `SELECT l.source, COUNT(*)::int AS inquiries
         FROM inquiries i JOIN referral_links l ON l.id = i.referral_link_id
        WHERE i.studio_id = $1 AND ($2::timestamptz IS NULL OR i.created_at >= $2) GROUP BY l.source`, [actor.studioId, since]);
    const rows = new Map<string, { source: string; inquiries: number; clients: number; repeatClients: number; deliveredClients: number }>();
    const row = (source: string) => {
      if (!rows.has(source)) rows.set(source, { source, inquiries: 0, clients: 0, repeatClients: 0, deliveredClients: 0 });
      return rows.get(source)!;
    };
    for (const r of clients.rows as Array<{ source: string; clients: number; repeatClients: number; deliveredClients: number }>) Object.assign(row(r.source), r);
    for (const r of inquiries.rows as Array<{ source: string; inquiries: number }>) row(r.source).inquiries = r.inquiries;
    const sources = [...rows.values()].sort((a, b) => b.deliveredClients - a.deliveredClients || b.clients - a.clients || a.source.localeCompare(b.source));
    const total = (key: 'inquiries' | 'clients' | 'repeatClients' | 'deliveredClients') => sources.reduce((sum, r) => sum + r[key], 0);
    return {
      totals: { inquiries: total('inquiries'), clients: total('clients'), repeatClients: total('repeatClients'), deliveredClients: total('deliveredClients') },
      sources,
    };
  }

  /**
   * Remove a junk inquiry. The client record it created goes too, but only when
   * nothing else depends on it: galleries and projects are never deleted this way.
   */
  async removeInquiry(actor: PhotographerContext, inquiryId: string) {
    assertManager(actor);
    return inTransaction(this.database, async (transaction) => {
      const found = await transaction.query<{ client_id: string }>(
        'DELETE FROM inquiries WHERE id = $1 AND studio_id = $2 RETURNING client_id', [inquiryId, actor.studioId]);
      if (!found.rows[0]) throw new NotFoundError('INQUIRY_NOT_FOUND', 'Inquiry not found.');
      const removed = await transaction.query(
        `DELETE FROM clients c WHERE c.id = $1 AND c.studio_id = $2
            AND NOT EXISTS (SELECT 1 FROM galleries g WHERE g.client_id = c.id)
            AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.client_id = c.id)
            AND NOT EXISTS (SELECT 1 FROM inquiries i WHERE i.client_id = c.id)
        RETURNING c.id`, [found.rows[0].client_id, actor.studioId]);
      return { removed: true, clientRemoved: removed.rows.length > 0 };
    });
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
    const outcome = await this.record(code, input);
    if (outcome.alert) await this.notifyOwners(outcome.alert);
    return { received: true };
  }

  private async record(code: string, input: InquiryInput): Promise<{ received: true; alert?: InquiryAlert }> {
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
      // One studio can only be flooded so far: a generic answer, nothing about why.
      const recent = await transaction.query<{ n: number }>(
        "SELECT COUNT(*)::int AS n FROM inquiries WHERE studio_id = $1 AND created_at > NOW() - INTERVAL '24 hours'", [row.studio_id]);
      const recentOnLink = await transaction.query<{ n: number }>(
        "SELECT COUNT(*)::int AS n FROM inquiries WHERE referral_link_id = $1 AND created_at > NOW() - INTERVAL '24 hours'", [row.id]);
      if (recentOnLink.rows[0].n >= DAILY_LINK_INQUIRY_CAP) throw new RateLimitError('This studio cannot take new messages right now. Please try again later.');
      if (recent.rows[0].n >= DAILY_INQUIRY_CAP) throw new RateLimitError('This studio cannot take new messages right now. Please try again later.');
      // The same email or phone is the same person: reuse the client instead of
      // creating another one. Their existing details and consent are never
      // changed by a public form, and the visitor sees the same answer either way.
      const existing = await transaction.query<{ id: string }>(
        `SELECT id FROM clients WHERE studio_id = $1 AND (($2::text IS NOT NULL AND lower(email) = $2) OR ($3::text IS NOT NULL AND phone = $3))
          ORDER BY created_at LIMIT 1`, [row.studio_id, email, phone]);
      let clientId = existing.rows[0]?.id;
      if (clientId) {
        // An identical message from the same person in the last day is a double submit.
        const duplicate = await transaction.query(
          `SELECT 1 FROM inquiries WHERE client_id = $1 AND created_at > NOW() - INTERVAL '24 hours'
              AND message IS NOT DISTINCT FROM $2 LIMIT 1`, [clientId, message]);
        if (duplicate.rows[0]) return { received: true as const };
      } else {
        clientId = randomUUID();
        await transaction.query(
          `INSERT INTO clients (id, studio_id, name, email, phone, preferred_contact_channel, contact_consent_status, inquiry_source)
           VALUES ($1,$2,$3,$4,$5,'none','unknown',$6)`, [clientId, row.studio_id, name, email, phone, row.source]);
      }
      // At most one "new message" email an hour per studio, so a flood cannot flood an inbox.
      const earlierThisHour = await transaction.query<{ n: number }>(
        "SELECT COUNT(*)::int AS n FROM inquiries WHERE studio_id = $1 AND created_at > NOW() - INTERVAL '1 hour'", [row.studio_id]);
      await transaction.query(
        'INSERT INTO inquiries (id, studio_id, referral_link_id, client_id, message) VALUES ($1,$2,$3,$4,$5)',
        [randomUUID(), row.studio_id, row.id, clientId, message]);
      const paused = recentOnLink.rows[0].n + 1 >= DAILY_LINK_INQUIRY_CAP;
      const first = earlierThisHour.rows[0].n === 0;
      return { received: true as const, alert: paused || first ? { studioId: row.studio_id as string, linkId: row.id as string, kind: paused ? 'paused' as const : 'new' as const } : undefined };
    });
  }

  /** Best effort: a mail problem must never change what the public visitor sees. */
  private async notifyOwners(alert: InquiryAlert) {
    if (!this.mail) return;
    try {
      const recipients = await this.database.query<{ email: string; studioName: string; linkName: string }>(
        `SELECT u.email, s.name AS "studioName", l.name AS "linkName"
           FROM studio_members m JOIN users u ON u.id = m.user_id JOIN studios s ON s.id = m.studio_id
           JOIN referral_links l ON l.id = $2
          WHERE m.studio_id = $1 AND m.role = 'owner' AND u.email IS NOT NULL`, [alert.studioId, alert.linkId]);
      for (const row of recipients.rows) {
        await this.mail.send({ email: row.email, purpose: 'inquiry_alert', studioName: row.studioName, linkName: row.linkName, kind: alert.kind, limit: DAILY_LINK_INQUIRY_CAP });
      }
    } catch { /* ignored on purpose */ }
  }
}

type InquiryAlert = { studioId: string; linkId: string; kind: 'new' | 'paused' };
