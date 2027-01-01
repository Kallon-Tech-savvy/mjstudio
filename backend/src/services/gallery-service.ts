import { createHash, randomUUID } from 'node:crypto';
import type { PhotographerContext } from '../auth/context.js';
import { ensureGalleryPermission, type GalleryPermission } from '../application/policies/gallery.policy.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors.js';
import { normalizeE164Phone } from '../utils/phone-number.js';
import { assertGalleryCanArchive, assertGalleryCanPublish, inTransaction, resolveGalleryMembership, validateGalleryName, type Database } from './service-common.js';
import type { InquirySource } from './catalog-service.js';

export type NewClientInput = { name: string; email?: string; phone?: string; preferredContactChannel?: 'none' | 'whatsapp' | 'email'; contactConsentStatus?: 'unknown' | 'opted_in' | 'opted_out'; contactConsentSource?: string; inquirySource?: InquirySource };
export type CreateGalleryInput = { requestId?: string; clientId?: string; newClient?: NewClientInput; name: string; expiresAt?: Date | null };
export type UpdateGalleryInput = { name?: string; expiresAt?: Date | null; selectionEnabled?: boolean; downloadsEnabled?: boolean; watermarkEnabled?: boolean; selectionLimit?: number | null };

export class GalleryService {
  constructor(private readonly database: Database, private readonly createId: () => string = randomUUID) {}

  async create(actor: PhotographerContext, input: CreateGalleryInput) {
    if (!actor) throw new ForbiddenError('Authenticated photographer required.');
    if (!['owner', 'admin'].includes(actor.role)) throw new ForbiddenError('Gallery creation is not permitted for this studio role.');
    if ((input.clientId === undefined) === (input.newClient === undefined)) throw new ValidationError('INVALID_GALLERY_DATA', 'Provide either an existing client or new client details.');
    const name = validateGalleryName(input.name);
    const newClientName = input.newClient?.name.trim();
    const newClientPhone = normalizeE164Phone(input.newClient?.phone);
    if (input.newClient && (!newClientName || newClientName.length > 200)) throw new ValidationError('INVALID_CLIENT_DATA', 'Client name must be between 1 and 200 characters.');
    return inTransaction(this.database, async (transaction) => {
      const membership = await transaction.query<{
        role: string;
        defaultSelectionEnabled?: boolean;
        defaultDownloadsEnabled?: boolean;
      }>(
        `SELECT sm.role,
                s.default_selection_enabled AS "defaultSelectionEnabled",
                s.default_downloads_enabled AS "defaultDownloadsEnabled"
           FROM studio_members sm
           JOIN studios s ON s.id = sm.studio_id
          WHERE sm.studio_id = $1 AND sm.user_id = $2
          FOR SHARE OF sm`,
        [actor.studioId, actor.userId],
      );
      if (!membership.rows[0]) throw new ForbiddenError('Studio membership is required.');
      if (!['owner', 'admin'].includes(membership.rows[0].role)) throw new ForbiddenError('Gallery creation is not permitted for this studio role.');
      const defaultSelection = membership.rows[0].defaultSelectionEnabled;
      const defaultDownloads = membership.rows[0].defaultDownloadsEnabled;
      const fingerprint = createHash('sha256').update(JSON.stringify({
        name, clientId: input.clientId ?? null,
        newClient: input.newClient ? { name: newClientName, email: input.newClient.email?.trim() || null, phone: newClientPhone, preferredContactChannel: input.newClient.preferredContactChannel ?? 'none', contactConsentStatus: input.newClient.contactConsentStatus ?? 'unknown', contactConsentSource: input.newClient.contactConsentSource?.trim() || null, inquirySource: input.newClient.inquirySource ?? null } : null,
        expiresAt: input.expiresAt?.toISOString() ?? null,
      })).digest('hex');
      if (input.requestId) {
        // Serialize matching attempts across processes; the receipt commits with the gallery.
        await transaction.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [JSON.stringify([actor.studioId, actor.userId, input.requestId])]);
        const previous = await transaction.query('SELECT fingerprint, gallery_id, response FROM gallery_creation_requests WHERE studio_id = $1 AND user_id = $2 AND request_id = $3', [actor.studioId, actor.userId, input.requestId]);
        if (previous.rows[0]) {
          if (previous.rows[0].fingerprint !== fingerprint) throw new ConflictError('CREATION_REQUEST_CONFLICT', 'This creation attempt was already used with different details.');
          const membership = await resolveGalleryMembership(transaction, actor, previous.rows[0].gallery_id);
          ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.view');
          return previous.rows[0].response;
        }
      }
      let clientId: string;
      if (input.newClient) {
        const channel = input.newClient.preferredContactChannel ?? 'none';
        const consent = input.newClient.contactConsentStatus ?? 'unknown';
        if (consent === 'opted_in' && (channel === 'none' || (channel === 'email' && !input.newClient.email) || (channel === 'whatsapp' && !newClientPhone))) throw new ValidationError('INVALID_CONTACT_CONSENT', 'An opted-in contact needs a preferred channel and matching contact detail.');
        clientId = this.createId();
        await transaction.query(
          `INSERT INTO clients (id, studio_id, name, email, phone, preferred_contact_channel, contact_consent_status, contact_consent_recorded_at, contact_consent_source, inquiry_source) VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $7 = 'unknown' THEN NULL ELSE NOW() END, $8, $9)`,
          [clientId, actor.studioId, newClientName, input.newClient.email?.trim() || null, newClientPhone, channel, consent, input.newClient.contactConsentSource?.trim() || null, input.newClient.inquirySource ?? null],
        );
      } else {
        const client = await transaction.query('SELECT id FROM clients WHERE id = $1 AND studio_id = $2 FOR SHARE', [input.clientId, actor.studioId]);
        if (!client.rows[0]) throw new NotFoundError('CLIENT_NOT_FOUND', 'Client not found in this studio.');
        clientId = input.clientId as string;
      }
      // New galleries expire after seven days unless the photographer chooses a date.
      // Keep the request fingerprint based on the caller's input above so an idempotent
      // retry does not conflict merely because this default timestamp has advanced.
      const expiresAt = input.expiresAt ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      if (expiresAt <= new Date()) throw new ValidationError('INVALID_GALLERY_DATA', 'Expiration must be in the future.');
      const galleryId = this.createId();
      if (typeof defaultSelection === 'boolean' && typeof defaultDownloads === 'boolean') {
        await transaction.query(
          `INSERT INTO galleries (id, studio_id, client_id, name, expires_at, selection_enabled, downloads_enabled)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [galleryId, actor.studioId, clientId, name, expiresAt, defaultSelection, defaultDownloads],
        );
      } else {
        await transaction.query(
          `INSERT INTO galleries (id, studio_id, client_id, name, expires_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [galleryId, actor.studioId, clientId, name, expiresAt],
        );
      }
      await transaction.query(
        `INSERT INTO gallery_members (id, gallery_id, user_id, role)
         VALUES ($1, $2, $3, 'owner')`,
        [this.createId(), galleryId, actor.userId],
      );
      const response = { id: galleryId, studioId: actor.studioId, clientId, name, workflowStatus: 'draft', publicationStatus: 'unpublished' };
      if (input.requestId) await transaction.query(
        'INSERT INTO gallery_creation_requests (studio_id, user_id, request_id, fingerprint, gallery_id, response) VALUES ($1, $2, $3, $4, $5, $6)',
        [actor.studioId, actor.userId, input.requestId, fingerprint, galleryId, JSON.stringify(response)],
      );
      return response;
    });
  }

  async get(actor: PhotographerContext, galleryId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.view');
    const result = await this.database.query(
      `SELECT g.id, g.studio_id AS "studioId", g.client_id AS "clientId", g.name,
              g.workflow_status AS "workflowStatus", g.publication_status AS "publicationStatus",
              g.selection_enabled AS "selectionEnabled", g.downloads_enabled AS "downloadsEnabled",
              g.watermark_enabled AS "watermarkEnabled", g.selection_limit AS "selectionLimit",
              g.expires_at AS "expiresAt", g.published_at AS "publishedAt", g.archived_at AS "archivedAt",
              c.name AS "clientName",
              CASE WHEN ga.approved_at IS NOT NULL THEN 'approved'
                   WHEN ga.sent_back_at IS NOT NULL THEN 'sent_back'
                   ELSE ga.selection_status END AS "selectionStatus",
              ga.selection_submitted_at AS "selectionSubmittedAt",
              COALESCE(ga.selected_count, 0)::int AS "selectedCount"
         FROM galleries g
         JOIN clients c ON c.id = g.client_id
         
LEFT JOIN LATERAL (
  SELECT cs.status AS selection_status,
         cs.submitted_at AS selection_submitted_at,
         cs.approved_at,
         cs.sent_back_at,
         (SELECT COUNT(*)::int FROM gallery_selection_items si
           WHERE si.gallery_selection_id = cs.selection_id AND si.selected = TRUE) AS selected_count
    FROM gallery_current_selections cs
   WHERE cs.gallery_id = g.id
) ga ON TRUE

        WHERE g.id = $1 AND g.studio_id = $2`,
      [galleryId, actor.studioId],
    );
    if (!result.rows[0]) throw new NotFoundError('GALLERY_NOT_FOUND', 'Gallery not found.');
    return result.rows[0];
  }

  async update(actor: PhotographerContext, galleryId: string, input: UpdateGalleryInput) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.update');
    if (input.name === undefined && input.expiresAt === undefined && input.selectionEnabled === undefined && input.downloadsEnabled === undefined && input.watermarkEnabled === undefined && input.selectionLimit === undefined) throw new ValidationError('INVALID_GALLERY_DATA', 'At least one editable gallery field is required.');
    if (input.expiresAt && input.expiresAt <= new Date()) throw new ValidationError('INVALID_GALLERY_DATA', 'Expiration must be in the future.');
    const result = await inTransaction(this.database, async (transaction) => {
      const previous = await transaction.query<{ watermark_enabled: boolean }>(
        'SELECT watermark_enabled FROM galleries WHERE id = $1 AND studio_id = $2 AND archived_at IS NULL FOR UPDATE',
        [galleryId, actor.studioId],
      );
      if (!previous.rows[0]) throw new ConflictError('INVALID_GALLERY_STATE', 'Archived galleries cannot be updated.');
      const updated = await transaction.query(
        `UPDATE galleries SET name = COALESCE($3, name), expires_at = CASE WHEN $4 THEN $5 ELSE expires_at END,
                selection_enabled = COALESCE($6, selection_enabled), downloads_enabled = COALESCE($7, downloads_enabled),
                watermark_enabled = COALESCE($8, watermark_enabled),
                selection_limit = CASE WHEN $9 THEN $10::int ELSE selection_limit END,
                updated_at = NOW()
          WHERE id = $1 AND studio_id = $2 AND archived_at IS NULL
          RETURNING id, name, expires_at AS "expiresAt", workflow_status AS "workflowStatus", publication_status AS "publicationStatus",
                    selection_enabled AS "selectionEnabled", downloads_enabled AS "downloadsEnabled", watermark_enabled AS "watermarkEnabled", selection_limit AS "selectionLimit"`,
        [galleryId, actor.studioId, input.name === undefined ? null : validateGalleryName(input.name), input.expiresAt !== undefined, input.expiresAt ?? null, input.selectionEnabled ?? null, input.downloadsEnabled ?? null, input.watermarkEnabled ?? null, input.selectionLimit !== undefined, input.selectionLimit ?? null],
      );
      if (!updated.rows[0]) throw new ConflictError('INVALID_GALLERY_STATE', 'Archived galleries cannot be updated.');
      if (input.watermarkEnabled !== undefined && input.watermarkEnabled !== previous.rows[0].watermark_enabled) {
        const photos = await transaction.query<{ photo_id: string; source_asset_id: string }>(
          `SELECT p.id AS photo_id, pa.id AS source_asset_id
             FROM photos p
             JOIN photo_assets pa ON pa.photo_id = p.id AND pa.type = 'original' AND pa.state = 'current' AND pa.upload_status = 'uploaded'
            WHERE p.gallery_id = $1 AND p.deleted_at IS NULL`,
          [galleryId],
        );
        if (photos.rows.length > 0) {
          for (const row of photos.rows) {
            await transaction.query(
              `INSERT INTO application_jobs (id, job_type, dedupe_key, payload, available_at)
               VALUES ($1, 'PROCESS_PHOTO_ASSETS', $2, $3::jsonb, NOW())
               ON CONFLICT (job_type, dedupe_key) DO UPDATE
                 SET payload = EXCLUDED.payload,
                     status = 'pending',
                     attempts = 0,
                     locked_until = NULL,
                     lock_token = NULL,
                     failed_at = NULL,
                     completed_at = NULL,
                     last_error = NULL,
                     available_at = NOW(),
                     updated_at = NOW()
               WHERE application_jobs.status IN ('completed', 'failed')`,
              [this.createId(), row.source_asset_id, JSON.stringify({ photoId: row.photo_id, sourceAssetId: row.source_asset_id, regenerate: true })],
            );
          }
        }
      }
      return updated.rows[0];
    });
    return result;
  }

  async publish(actor: PhotographerContext, galleryId: string) {
    return inTransaction(this.database, async (transaction) => {
      const locked = await transaction.query(
        `SELECT id, studio_id, workflow_status, publication_status, archived_at
           FROM galleries WHERE id = $1 AND studio_id = $2 FOR UPDATE`,
        [galleryId, actor.studioId],
      );
      const row = locked.rows[0];
      if (!row) throw new NotFoundError('GALLERY_NOT_FOUND', 'Gallery not found.');
      const membership = await resolveGalleryMembership(transaction, actor, galleryId);
      ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.publish');
      const readiness = await transaction.query(
        `SELECT EXISTS (
           SELECT 1 FROM photos p WHERE p.gallery_id = $1 AND p.deleted_at IS NULL
         ) AND NOT EXISTS (
           SELECT 1 FROM photos p WHERE p.gallery_id = $1 AND p.deleted_at IS NULL
             AND (p.status <> 'active'
               OR NOT EXISTS (SELECT 1 FROM photo_assets pa WHERE pa.photo_id = p.id AND pa.type = 'preview' AND pa.state = 'current' AND pa.upload_status = 'uploaded' AND pa.processing_status = 'ready')
               OR NOT EXISTS (SELECT 1 FROM photo_assets pa WHERE pa.photo_id = p.id AND pa.type = 'thumbnail' AND pa.state = 'current' AND pa.upload_status = 'uploaded' AND pa.processing_status = 'ready'))
         ) AS has_usable_photos,
         EXISTS (SELECT 1 FROM clients c WHERE c.id = g.client_id AND c.studio_id = g.studio_id) AS has_client,
         EXISTS (SELECT 1 FROM gallery_access ga WHERE ga.gallery_id = g.id AND ga.revoked_at IS NULL
                   AND (ga.expires_at IS NULL OR ga.expires_at > NOW())) AS has_active_access
         FROM galleries g WHERE g.id = $1`,
        [galleryId],
      );
      const deps = readiness.rows[0];
      assertGalleryCanPublish({
        archivedAt: row.archived_at,
        workflowStatus: row.workflow_status,
        publicationStatus: row.publication_status,
      }, {
        hasUsablePhotos: deps.has_usable_photos,
        hasClient: deps.has_client,
        hasActiveAccess: deps.has_active_access,
      });
      const updated = await transaction.query(
        `UPDATE galleries SET publication_status = 'published',
              workflow_status = CASE WHEN workflow_status = 'draft' THEN 'reviewing' ELSE workflow_status END,
              published_at = NOW(), updated_at = NOW()
          WHERE id = $1 RETURNING id, workflow_status AS "workflowStatus", publication_status AS "publicationStatus", published_at AS "publishedAt"`,
        [galleryId],
      );
      return updated.rows[0];
    });
  }

  async archive(actor: PhotographerContext, galleryId: string) {
    return inTransaction(this.database, async (transaction) => {
      const result = await transaction.query(
        `SELECT id, studio_id, archived_at FROM galleries WHERE id = $1 AND studio_id = $2 FOR UPDATE`,
        [galleryId, actor.studioId],
      );
      const row = result.rows[0];
      if (!row) throw new NotFoundError('GALLERY_NOT_FOUND', 'Gallery not found.');
      const membership = await resolveGalleryMembership(transaction, actor, galleryId);
      ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.archive');
      assertGalleryCanArchive({ archivedAt: row.archived_at });
      const updated = await transaction.query(
        `UPDATE galleries SET archived_at = NOW(), publication_status = 'revoked', updated_at = NOW()
          WHERE id = $1 RETURNING id, archived_at AS "archivedAt", publication_status AS "publicationStatus"`,
        [galleryId],
      );
      return updated.rows[0];
    });
  }
}

export function requiredGalleryPermission(value: string): GalleryPermission {
  const allowed: GalleryPermission[] = ['gallery.view', 'gallery.update', 'gallery.publish', 'gallery.archive', 'gallery.access.view', 'gallery.access.create', 'gallery.access.reset', 'gallery.access.revoke', 'photo.view', 'photo.create', 'photo.update', 'photo.delete', 'photo.reorder', 'photo.recommend', 'photo.upload', 'activity.view'];
  if (!allowed.includes(value as GalleryPermission)) throw new ValidationError('INVALID_PERMISSION', 'Unknown gallery permission.');
  return value as GalleryPermission;
}