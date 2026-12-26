import { createHash, randomBytes, randomInt, randomUUID, scrypt as callbackScrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { ClientContext, PhotographerContext } from '../auth/context.js';
import { ensureGalleryPermission } from '../application/policies/gallery.policy.js';
import { ConflictError, ForbiddenError, NotFoundError, ServiceUnavailableError, UnauthorizedError, ValidationError } from '../errors.js';
import { canAccessGalleryBySession } from '../application/policies/client-gallery.policy.js';
import type { AccountEmailDelivery } from './account-service.js';
import { inTransaction, resolveGalleryMembership, type Database, type Transaction } from './service-common.js';

const scrypt = promisify(callbackScrypt);
const hashCredential = (value: string) => createHash('sha256').update(value).digest('hex');
const hashPin = async (pin: string, salt = randomBytes(16).toString('hex')) => {
  const derived = await scrypt(pin, salt, 64) as Buffer;
  return `${salt}:${derived.toString('hex')}`;
};
const verifyPin = async (pin: string, storedHash: string) => {
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = await scrypt(pin, salt, expected.length) as Buffer;
  return expected.length === actual.length && timingSafeEqual(expected, actual);
};

export type AccessCredentialDelivery = {
  deliver(input: { galleryId: string; secretToken: string; pin: string }): Promise<void>;
  resend(input: { galleryId: string; accessId: string }): Promise<void>;
};
export type PinAttemptLimiter = { assertAllowed(key: string): Promise<void> };

export const shareChannels = ['copy_link', 'qr_code', 'whatsapp', 'text_message', 'email_draft', 'native_share'] as const;
export type ShareChannel = (typeof shareChannels)[number];

export class GalleryAccessService {
  constructor(
    private readonly database: Database,
    private readonly delivery: AccessCredentialDelivery,
    private readonly createId: () => string = randomUUID,
    private readonly mail?: AccountEmailDelivery,
  ) {}

  async create(actor: PhotographerContext, galleryId: string, input: { permission: 'view' | 'view_download'; expiresAt?: Date | null }) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.access.create');
    return this.issue(actor, galleryId, input.permission, input.expiresAt ?? null, false);
  }

  async get(actor: PhotographerContext, galleryId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.access.view');
    const result = await this.database.query(
      `SELECT id, gallery_id AS "galleryId", client_id AS "clientId", permission, expires_at AS "expiresAt", revoked_at AS "revokedAt", created_at AS "createdAt"
         FROM gallery_access WHERE gallery_id = $1 ORDER BY created_at DESC`, [galleryId]);
    return result.rows;
  }

  async reset(actor: PhotographerContext, galleryId: string, permission: 'view' | 'view_download', expiresAt?: Date | null) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.access.reset');
    return this.issue(actor, galleryId, permission, expiresAt ?? null, true);
  }

  async revoke(actor: PhotographerContext, galleryId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.access.revoke');
    return inTransaction(this.database, async (transaction) => {
      const access = await transaction.query('SELECT id FROM gallery_access WHERE gallery_id = $1 AND revoked_at IS NULL FOR UPDATE', [galleryId]);
      const row = access.rows[0];
      if (!row) throw new NotFoundError('INVALID_GALLERY_ACCESS', 'Active gallery access not found.');
      await transaction.query('UPDATE gallery_access SET revoked_at = NOW(), updated_at = NOW() WHERE id = $1', [row.id]);
      await transaction.query('UPDATE client_sessions SET revoked_at = NOW(), updated_at = NOW() WHERE gallery_access_id = $1 AND revoked_at IS NULL', [row.id]);
      await this.recordEvent(transaction, actor, galleryId, 'client_access_revoked', { accessId: row.id });
      return { revoked: true };
    });
  }

  /**
   * Emergency stop: turn off every active client link and live client session
   * in the studio. Owner-only, because it affects every client at once. It
   * changes nothing else (galleries, photographs and downloads' history stay).
   * One history entry is written per gallery so each gallery's own history shows it.
   */
  async revokeAllForStudio(actor: PhotographerContext) {
    if (actor.role !== 'owner') throw new ForbiddenError('Only the studio owner can turn off every client link.');
    return inTransaction(this.database, async (transaction) => {
      const active = await transaction.query(
        `SELECT ga.id, ga.gallery_id AS "galleryId"
           FROM gallery_access ga JOIN galleries g ON g.id = ga.gallery_id
          WHERE g.studio_id = $1 AND ga.revoked_at IS NULL
          ORDER BY ga.id FOR UPDATE OF ga`, [actor.studioId]);
      const ids = active.rows.map((row: { id: string }) => row.id);
      if (ids.length > 0) {
        await transaction.query('UPDATE gallery_access SET revoked_at = NOW(), updated_at = NOW() WHERE id = ANY($1::uuid[])', [ids]);
        await transaction.query('UPDATE client_sessions SET revoked_at = NOW(), updated_at = NOW() WHERE gallery_access_id = ANY($1::uuid[]) AND revoked_at IS NULL', [ids]);
        for (const row of active.rows as { id: string; galleryId: string }[]) {
          await this.recordEvent(transaction, actor, row.galleryId, 'client_access_revoked', { accessId: row.id, scope: 'studio' });
        }
      }
      return { revokedLinks: ids.length };
    });
  }

  /**
   * Email the client their private link. Credentials cannot be recovered from
   * their hashes, so this issues a fresh link and PIN (the old ones stop working
   * only if the email was handed to the provider). The PIN is returned to the
   * photographer to share another way; it is never emailed.
   */
  async resend(actor: PhotographerContext, galleryId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.access.reset');
    if (!this.mail) throw new ServiceUnavailableError('Client invitation email is not configured.');
    this.mail.assertConfigured();
    const details = await this.database.query<{ client_email: string | null; gallery_name: string; studio_name: string }>(
      `SELECT c.email AS client_email, g.name AS gallery_name, s.name AS studio_name
         FROM galleries g JOIN clients c ON c.id = g.client_id JOIN studios s ON s.id = g.studio_id
        WHERE g.id = $1 AND g.studio_id = $2`, [galleryId, actor.studioId]);
    const row = details.rows[0];
    if (!row) throw new NotFoundError('GALLERY_NOT_FOUND', 'Gallery not found.');
    if (!row.client_email) throw new ValidationError('CLIENT_EMAIL_REQUIRED', 'Add an email address to this client before sending an invitation.');
    const email = row.client_email.trim().toLowerCase();
    const current = await this.database.query<{ permission: 'view' | 'view_download'; expires_at: Date | null }>(
      `SELECT permission, expires_at FROM gallery_access
        WHERE gallery_id = $1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())`, [galleryId]);
    const keep = current.rows[0];
    const mail = this.mail;
    const issued = await this.issue(actor, galleryId, keep?.permission ?? 'view', keep?.expires_at ?? null, Boolean(keep), async (transaction, credentials) => {
      // Sent before commit: if the provider refuses, the previous link keeps working.
      await mail.send({ email, purpose: 'gallery_invitation', token: credentials.secretToken, galleryId, studioName: row.studio_name, galleryName: row.gallery_name });
      await transaction.query(
        `INSERT INTO studio_access_events (id, studio_id, actor_user_id, event_type, gallery_id, subject_email)
         VALUES ($1,$2,$3,'client_invitation_sent',$4,$5)`, [randomUUID(), actor.studioId, actor.userId, galleryId, email]);
    });
    const [name = '', domain = ''] = email.split('@');
    return { sent: true, accessId: issued.id, pin: issued.pin, permission: issued.permission, expiresAt: issued.expiresAt, sentTo: `${name.slice(0, 1)}***@${domain}` };
  }

  /**
   * Note which channel the owner used to hand over the current client link.
   * Only the channel and access id are stored, never the link or PIN, and it
   * says nothing about whether the client received or opened it.
   */
  async recordShare(actor: PhotographerContext, galleryId: string, channel: ShareChannel) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.access.reset');
    return inTransaction(this.database, async (transaction) => {
      const access = await transaction.query(
        'SELECT id FROM gallery_access WHERE gallery_id = $1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())', [galleryId]);
      const row = access.rows[0];
      if (!row) throw new NotFoundError('INVALID_GALLERY_ACCESS', 'Active gallery access not found.');
      await this.recordEvent(transaction, actor, galleryId, 'client_link_shared', { channel, accessId: row.id });
      return { recorded: true };
    });
  }

  /** Who did what to this gallery's client access and team sharing, newest first. */
  async history(actor: PhotographerContext, galleryId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.access.view');
    const result = await this.database.query(
      `SELECT e.id, e.event_type AS "eventType", e.created_at AS "occurredAt",
              u.display_name AS "actorName", su.display_name AS "subjectName",
              e.subject_email AS "subjectEmail", e.role, e.details
         FROM studio_access_events e
         LEFT JOIN users u ON u.id = e.actor_user_id
         LEFT JOIN users su ON su.id = e.subject_user_id
        WHERE e.gallery_id = $1 AND e.studio_id = $2
        ORDER BY e.created_at DESC, e.id LIMIT 100`, [galleryId, actor.studioId]);
    return result.rows;
  }

  /**
   * How much of the gallery the client has downloaded. Counts only, never who or which
   * device. Same authority as the access history, so a studio sees it only for its own gallery.
   */
  async downloadSummary(actor: PhotographerContext, galleryId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.access.view');
    const result = await this.database.query<{ total: string; distinct_photos: string; last_24h: string; last_at: Date | null; photo_count: string }>(
      `SELECT (SELECT count(*) FROM photo_downloads pd JOIN gallery_access ga ON ga.id = pd.gallery_access_id WHERE ga.gallery_id = $1) AS total,
              (SELECT count(DISTINCT pd.photo_id) FROM photo_downloads pd JOIN gallery_access ga ON ga.id = pd.gallery_access_id WHERE ga.gallery_id = $1) AS distinct_photos,
              (SELECT count(*) FROM photo_downloads pd JOIN gallery_access ga ON ga.id = pd.gallery_access_id WHERE ga.gallery_id = $1 AND pd.created_at > NOW() - interval '24 hours') AS last_24h,
              (SELECT max(pd.created_at) FROM photo_downloads pd JOIN gallery_access ga ON ga.id = pd.gallery_access_id WHERE ga.gallery_id = $1) AS last_at,
              (SELECT count(*) FROM photos WHERE gallery_id = $1 AND deleted_at IS NULL AND status = 'active') AS photo_count`, [galleryId]);
    const row = result.rows[0];
    return { totalDownloads: Number(row.total), distinctPhotos: Number(row.distinct_photos), downloadsLast24Hours: Number(row.last_24h), lastDownloadedAt: row.last_at, photoCount: Number(row.photo_count) };
  }

  /** Individual download records without exposing client identity, session IDs or device details. */
  async downloadHistory(actor: PhotographerContext, galleryId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.access.view');
    const result = await this.database.query<{ id: string; filename: string; downloadedAt: Date }>(
      `SELECT pd.id, p.filename, pd.created_at AS "downloadedAt"
         FROM photo_downloads pd
         JOIN gallery_access ga ON ga.id = pd.gallery_access_id
         JOIN photos p ON p.id = pd.photo_id AND p.gallery_id = ga.gallery_id
        WHERE ga.gallery_id = $1
        ORDER BY pd.created_at DESC, pd.id DESC
        LIMIT 100`, [galleryId]);
    return result.rows;
  }

  private async recordEvent(transaction: Transaction, actor: PhotographerContext, galleryId: string, eventType: string, details: Record<string, unknown>, bySystem = false) {
    // Hashes, tokens and PINs never go in the log: only ids, permission and dates.
    await transaction.query(
      `INSERT INTO studio_access_events (id, studio_id, actor_user_id, event_type, gallery_id, details)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
      [randomUUID(), actor.studioId, bySystem ? null : actor.userId, eventType, galleryId, JSON.stringify(details)]);
  }

  private async issue(actor: PhotographerContext, galleryId: string, permission: 'view' | 'view_download', expiresAt: Date | null, replace: boolean,
    beforeCommit?: (transaction: Transaction, credentials: { secretToken: string; pin: string }) => Promise<void>) {
    if (expiresAt && expiresAt <= new Date()) throw new ValidationError('INVALID_GALLERY_ACCESS', 'Access expiration must be in the future.');
    const secretToken = randomBytes(32).toString('base64url');
    const pin = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const pinHash = await hashPin(pin);
    const grantId = this.createId();
    await inTransaction(this.database, async (transaction) => {
      const gallery = await transaction.query('SELECT id, client_id FROM galleries WHERE id = $1 AND studio_id = $2 FOR UPDATE', [galleryId, actor.studioId]);
      if (!gallery.rows[0]) throw new NotFoundError('GALLERY_NOT_FOUND', 'Gallery not found.');
      const current = await transaction.query<{ id: string; expires_at: Date | null; permission: 'view' | 'view_download' }>(
        'SELECT id, expires_at, permission FROM gallery_access WHERE gallery_id = $1 AND revoked_at IS NULL FOR UPDATE', [galleryId]);
      let hasCurrentGrant = Boolean(current.rows[0]);
      let replacedAccess: { id: string; expires_at: Date | null; permission: 'view' | 'view_download' } | null = null;
      if (current.rows[0]?.expires_at && new Date(current.rows[0].expires_at) <= new Date()) {
        await transaction.query('UPDATE gallery_access SET revoked_at = NOW(), updated_at = NOW() WHERE id = $1', [current.rows[0].id]);
        await transaction.query('UPDATE client_sessions SET revoked_at = NOW(), updated_at = NOW() WHERE gallery_access_id = $1 AND revoked_at IS NULL', [current.rows[0].id]);
        hasCurrentGrant = false;
        // The lapse is recorded by the system, not attributed to whoever noticed it.
        await this.recordEvent(transaction, actor, galleryId, 'client_access_expired', { accessId: current.rows[0].id, expiredAt: current.rows[0].expires_at }, true);
      }
      if (replace) {
        if (!hasCurrentGrant) throw new NotFoundError('INVALID_GALLERY_ACCESS', 'Active gallery access not found.');
        replacedAccess = current.rows[0];
        await transaction.query('UPDATE gallery_access SET revoked_at = NOW(), updated_at = NOW() WHERE id = $1', [current.rows[0].id]);
        await transaction.query('UPDATE client_sessions SET revoked_at = NOW(), updated_at = NOW() WHERE gallery_access_id = $1 AND revoked_at IS NULL', [current.rows[0].id]);
      } else if (hasCurrentGrant) {
        throw new ConflictError('INVALID_GALLERY_ACCESS', 'Gallery already has active access; reset it instead.');
      }
      await transaction.query(
        'INSERT INTO gallery_access (id, gallery_id, secret_token_hash, pin_hash, permission, expires_at, client_id) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [grantId, galleryId, hashCredential(secretToken), pinHash, permission, expiresAt, gallery.rows[0].client_id],
      );
      await this.recordEvent(transaction, actor, galleryId, replace ? 'client_access_replaced' : 'client_access_issued', {
        accessId: grantId,
        ...(replacedAccess ? {
          previousAccessId: replacedAccess.id,
          oldPermission: replacedAccess.permission,
          oldExpiresAt: replacedAccess.expires_at,
        } : {}),
        permission,
        newPermission: permission,
        expiresAt,
        newExpiresAt: expiresAt,
      });
      if (beforeCommit) await beforeCommit(transaction, { secretToken, pin });
    });
    // Credentials are returned only in this authenticated issuance response.
    // Persist only hashes; the frontend must show the plaintext once and never log it.
    return { id: grantId, galleryId, permission, expiresAt, secretToken, pin };
  }
}

export class ClientSessionService {
  constructor(private readonly database: Database, private readonly pinAttemptLimiter: PinAttemptLimiter, private readonly createId: () => string = randomUUID) {}

  async create(secretToken: string, pin: string, abuseKey: string) {
    await this.pinAttemptLimiter.assertAllowed(abuseKey);
    await this.pinAttemptLimiter.assertAllowed(`secret:${secretToken}`);
    const grant = await this.database.query<{ id: string; pin_hash: string; gallery_id: string }>(
      `SELECT ga.id, ga.pin_hash, ga.gallery_id FROM gallery_access ga JOIN galleries g ON g.id = ga.gallery_id AND g.client_id = ga.client_id
        WHERE ga.secret_token_hash = $1 AND ga.revoked_at IS NULL AND g.publication_status = 'published'
          AND g.archived_at IS NULL AND (g.expires_at IS NULL OR g.expires_at > NOW())
          AND (ga.expires_at IS NULL OR ga.expires_at > NOW())`, [hashCredential(secretToken)]);
    const access = grant.rows[0];
    if (!access || !(await verifyPin(pin, access.pin_hash))) {
      throw new NotFoundError('INVALID_GALLERY_ACCESS', 'Gallery access could not be verified.');
    }
    const sessionToken = randomBytes(32).toString('base64url');
    const sessionId = this.createId();
    const sessionExpiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);
    const created = await inTransaction(this.database, async (transaction) => {
      // Match issuance's gallery-then-grant lock order. A concurrent expiry,
      // archive or unpublish must finish before we authorize a new session.
      const gallery = await transaction.query(
        `SELECT id FROM galleries WHERE id = $1 AND publication_status = 'published'
          AND archived_at IS NULL AND (expires_at IS NULL OR expires_at > NOW()) FOR SHARE`,
        [access.gallery_id]);
      if (!gallery.rows[0]) throw new NotFoundError('INVALID_GALLERY_ACCESS', 'Gallery access could not be verified.');
      const current = await transaction.query(
        `SELECT ga.id FROM gallery_access ga JOIN galleries g ON g.id = ga.gallery_id AND g.client_id = ga.client_id
          WHERE ga.id = $1 AND ga.revoked_at IS NULL AND g.publication_status = 'published'
            AND g.archived_at IS NULL AND (g.expires_at IS NULL OR g.expires_at > NOW())
            AND (ga.expires_at IS NULL OR ga.expires_at > NOW()) FOR UPDATE OF ga`,
        [access.id]);
      if (!current.rows[0]) throw new NotFoundError('INVALID_GALLERY_ACCESS', 'Gallery access could not be verified.');
      await transaction.query(
        'INSERT INTO client_sessions (id, gallery_access_id, session_token_hash, expires_at) VALUES ($1, $2, $3, $4)',
        [sessionId, access.id, hashCredential(sessionToken), sessionExpiresAt],
      );
      return true;
    });
    if (!created) throw new ForbiddenError('INVALID_GALLERY_ACCESS');
    return { sessionId, sessionToken, expiresAt: sessionExpiresAt, galleryId: access.gallery_id };
  }

  async resolve(sessionToken: string): Promise<ClientContext> {
    const result = await this.database.query<{
      session_id: string; access_id: string; gallery_id: string; permission: 'view' | 'view_download'; session_expires_at: Date | null; access_expires_at: Date | null;
    }>(
      `SELECT cs.id AS session_id, ga.id AS access_id, ga.gallery_id, ga.permission,
              cs.expires_at AS session_expires_at, ga.expires_at AS access_expires_at
         FROM client_sessions cs
         JOIN gallery_access ga ON ga.id = cs.gallery_access_id
         JOIN galleries g ON g.id = ga.gallery_id AND g.client_id = ga.client_id
        WHERE cs.session_token_hash = $1 AND cs.revoked_at IS NULL AND ga.revoked_at IS NULL
          AND g.archived_at IS NULL AND g.publication_status = 'published'
          AND (g.expires_at IS NULL OR g.expires_at > NOW())
          AND (cs.expires_at IS NULL OR cs.expires_at > NOW())
          AND (ga.expires_at IS NULL OR ga.expires_at > NOW())`, [hashCredential(sessionToken)]);
    const row = result.rows[0];
    if (!row) throw new UnauthorizedError('Client session is invalid or expired.');
    await this.database.query('UPDATE client_sessions SET last_seen_at = NOW() WHERE id = $1', [row.session_id]);
    return {
      sessionId: row.session_id,
      clientSessionId: row.session_id,
      galleryAccessId: row.access_id,
      galleryId: row.gallery_id,
      permission: row.permission,
      isAuthenticated: true,
      expiresAt: row.session_expires_at?.toISOString(),
    };
  }

  async revoke(sessionId: string, sessionToken: string) {
    const result = await this.database.query(
      'UPDATE client_sessions SET revoked_at = NOW(), updated_at = NOW() WHERE id = $1 AND session_token_hash = $2 AND revoked_at IS NULL RETURNING id',
      [sessionId, hashCredential(sessionToken)],
    );
    if (!result.rows[0]) throw new NotFoundError('INVALID_GALLERY_ACCESS', 'Session not found.');
    return { revoked: true };
  }

  async assertGallery(context: ClientContext, galleryId: string) {
    canAccessGalleryBySession(context, galleryId);
    const current = await this.database.query(
      `SELECT 1 FROM client_sessions cs JOIN gallery_access ga ON ga.id = cs.gallery_access_id
        JOIN galleries g ON g.id = ga.gallery_id AND g.client_id = ga.client_id
        WHERE cs.id = $1 AND ga.id = $2 AND ga.gallery_id = $3 AND cs.revoked_at IS NULL AND ga.revoked_at IS NULL
          AND g.publication_status = 'published' AND g.archived_at IS NULL AND (g.expires_at IS NULL OR g.expires_at > NOW())
          AND (cs.expires_at IS NULL OR cs.expires_at > NOW()) AND (ga.expires_at IS NULL OR ga.expires_at > NOW())`,
      [context.clientSessionId, context.galleryAccessId, galleryId]);
    if (!current.rows[0]) throw new UnauthorizedError('Client session is invalid or expired.');
  }
}