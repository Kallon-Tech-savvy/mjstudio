import { galleryFilters, photoFilters, clientPhotoFilters, galleryOrder, photoOrder, clientPhotoOrder, type GalleryFilters, type PhotoFilters, type ClientPhotoFilters } from './catalog-filters.js';
import type { PhotographerContext, ClientContext } from '../auth/context.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../errors.js';
import type { Database } from './service-common.js';
import { PhotoRepresentationService } from './photo-representation-service.js';
import { normalizeE164Phone } from '../utils/phone-number.js';
import type { PhotoStorage } from './photo-service.js';

export const MAX_PAGE_SIZE = 100;
export function validatePage(page: number, limit: number) {
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw new ValidationError('INVALID_PAGINATION', `page must be >= 1 and limit must be between 1 and ${MAX_PAGE_SIZE}.`);
  }
}

export const inquirySources = ['client_referral', 'partner_referral', 'whatsapp', 'instagram', 'facebook', 'walk_in', 'website', 'other'] as const;
export type InquirySource = (typeof inquirySources)[number];

export class CatalogService {
  constructor(
    private readonly database: Database,
    private readonly photoRepresentations?: PhotoRepresentationService,
  ) {}

  async listClients(actor: PhotographerContext, page: number, limit: number) {
    validatePage(page, limit);
    const offset = (page - 1) * limit;
    const [items, count] = await Promise.all([
      this.database.query(
        `SELECT id, name, email, phone, preferred_contact_channel AS "preferredContactChannel", contact_consent_status AS "contactConsentStatus", contact_consent_recorded_at AS "contactConsentRecordedAt", contact_consent_source AS "contactConsentSource", inquiry_source AS "inquirySource", created_at AS "createdAt"
           FROM clients WHERE studio_id = $1 ORDER BY created_at DESC, id LIMIT $2 OFFSET $3`, [actor.studioId, limit, offset]),
      this.database.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM clients WHERE studio_id = $1', [actor.studioId]),
    ]);
    return { items: items.rows, total: Number(count.rows[0]?.count ?? 0) };
  }

  async getClient(actor: PhotographerContext, clientId: string) {
    const result = await this.database.query(
      `SELECT id, name, email, phone, preferred_contact_channel AS "preferredContactChannel", contact_consent_status AS "contactConsentStatus", contact_consent_recorded_at AS "contactConsentRecordedAt", contact_consent_source AS "contactConsentSource", inquiry_source AS "inquirySource", created_at AS "createdAt", updated_at AS "updatedAt"
         FROM clients WHERE id = $1 AND studio_id = $2`, [clientId, actor.studioId]);
    if (!result.rows[0]) throw new NotFoundError('CLIENT_NOT_FOUND', 'Client not found.');
    return result.rows[0];
  }

  /**
   * What the studio has done with this client, newest first. It is derived from
   * existing records and grants nothing: only galleries this person can already
   * see (studio membership AND gallery membership) are included, and the
   * summary counts only those.
   */
  async getClientHistory(actor: PhotographerContext, clientId: string) {
    const client = await this.getClient(actor, clientId);
    const result = await this.database.query(
      `SELECT g.id, g.name, g.publication_status AS "publicationStatus", g.workflow_status AS "workflowStatus",
              g.created_at AS "createdAt", g.published_at AS "publishedAt", g.archived_at AS "archivedAt",
              sel.submitted_at AS "selectionSubmittedAt", dl.released_at AS "deliveredAt"
         FROM galleries g
         JOIN gallery_members gm ON gm.gallery_id = g.id AND gm.user_id = $1
         JOIN studio_members sm ON sm.studio_id = g.studio_id AND sm.user_id = $1
         LEFT JOIN LATERAL (
           SELECT cs.submitted_at FROM gallery_current_selections cs
            WHERE cs.gallery_id = g.id AND cs.status = 'submitted'
         ) sel ON TRUE
         LEFT JOIN gallery_deliveries dl ON dl.gallery_id = g.id
        WHERE g.studio_id = $2 AND g.client_id = $3
        ORDER BY g.created_at DESC, g.id`,
      [actor.userId, actor.studioId, clientId]);
    const engagements = result.rows as Array<{ createdAt: Date; deliveredAt: Date | null }>;
    const delivered = engagements.filter((row) => row.deliveredAt);
    return {
      summary: {
        galleryCount: engagements.length,
        deliveredCount: delivered.length,
        firstGalleryAt: engagements.length ? engagements[engagements.length - 1].createdAt : null,
        lastDeliveredAt: delivered.length ? new Date(Math.max(...delivered.map((row) => new Date(row.deliveredAt as Date).getTime()))) : null,
        // Returning client: more than one gallery created for them.
        isRepeatClient: engagements.length > 1,
        inquirySource: (client.inquirySource as InquirySource | null) ?? null,
      },
      engagements,
    };
  }

  async createClient(actor: PhotographerContext, input: { name: string; email?: string; phone?: string; preferredContactChannel?: 'none' | 'whatsapp' | 'email'; contactConsentStatus?: 'unknown' | 'opted_in' | 'opted_out'; contactConsentSource?: string; inquirySource?: InquirySource | null }) {
    if (!['owner', 'admin'].includes(actor.role)) throw new ForbiddenError('Client creation is not permitted for this studio role.');
    const name = input.name.trim();
    if (!name || name.length > 200) throw new ValidationError('INVALID_CLIENT_DATA', 'Client name must be between 1 and 200 characters.');
    const phone = normalizeE164Phone(input.phone);
    const channel = input.preferredContactChannel ?? 'none';
    const consent = input.contactConsentStatus ?? 'unknown';
    if (consent === 'opted_in' && (channel === 'none' || (channel === 'email' && !input.email) || (channel === 'whatsapp' && !phone))) throw new ValidationError('INVALID_CONTACT_CONSENT', 'An opted-in contact needs a preferred channel and matching contact detail.');
    const result = await this.database.query(
      `INSERT INTO clients (id, studio_id, name, email, phone, preferred_contact_channel, contact_consent_status, contact_consent_recorded_at, contact_consent_source, inquiry_source)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, CASE WHEN $6 = 'unknown' THEN NULL ELSE NOW() END, $7, $8)
       RETURNING id, name, email, phone, preferred_contact_channel AS "preferredContactChannel", contact_consent_status AS "contactConsentStatus", contact_consent_recorded_at AS "contactConsentRecordedAt", contact_consent_source AS "contactConsentSource", inquiry_source AS "inquirySource", created_at AS "createdAt"`,
      [actor.studioId, name, input.email?.trim() || null, phone, channel, consent, input.contactConsentSource?.trim() || null, input.inquirySource ?? null]);
    return result.rows[0];
  }

  async updateClient(actor: PhotographerContext, clientId: string, input: { name?: string; email?: string | null; phone?: string | null; preferredContactChannel?: 'none' | 'whatsapp' | 'email'; contactConsentStatus?: 'unknown' | 'opted_in' | 'opted_out'; contactConsentSource?: string | null; inquirySource?: InquirySource | null }) {
    if (!['owner', 'admin'].includes(actor.role)) throw new ForbiddenError('Client updates are not permitted for this studio role.');
    if (Object.values(input).every((value) => value === undefined)) throw new ValidationError('INVALID_CLIENT_DATA', 'At least one editable field is required.');
    if (input.name !== undefined && (!input.name.trim() || input.name.trim().length > 200)) throw new ValidationError('INVALID_CLIENT_DATA', 'Client name must be between 1 and 200 characters.');
    const existing = await this.getClient(actor, clientId);
    const channel = input.preferredContactChannel ?? existing.preferredContactChannel ?? 'none';
    const consent = input.contactConsentStatus ?? existing.contactConsentStatus ?? 'unknown';
    const email = input.email !== undefined ? input.email : existing.email;
    const phone = input.phone !== undefined ? normalizeE164Phone(input.phone) : existing.phone;
    if (consent === 'opted_in' && (channel === 'none' || (channel === 'email' && !email) || (channel === 'whatsapp' && !phone))) throw new ValidationError('INVALID_CONTACT_CONSENT', 'An opted-in contact needs a preferred channel and matching contact detail.');
    const result = await this.database.query(
      `UPDATE clients SET name = COALESCE($3, name), email = CASE WHEN $4 THEN $5 ELSE email END,
           phone = CASE WHEN $6 THEN $7 ELSE phone END,
           preferred_contact_channel = CASE WHEN $8 THEN $9 ELSE preferred_contact_channel END,
           contact_consent_status = CASE WHEN $10 THEN $11 ELSE contact_consent_status END,
           contact_consent_recorded_at = CASE WHEN $10 THEN CASE WHEN $11 = 'unknown' THEN NULL ELSE NOW() END ELSE contact_consent_recorded_at END,
           contact_consent_source = CASE WHEN $12 THEN $13 ELSE contact_consent_source END,
           inquiry_source = CASE WHEN $14 THEN $15 ELSE inquiry_source END, updated_at = NOW()
        WHERE id = $1 AND studio_id = $2 RETURNING id, name, email, phone, preferred_contact_channel AS "preferredContactChannel", contact_consent_status AS "contactConsentStatus", contact_consent_recorded_at AS "contactConsentRecordedAt", contact_consent_source AS "contactConsentSource", inquiry_source AS "inquirySource", updated_at AS "updatedAt"`,
      [clientId, actor.studioId, input.name?.trim() ?? null, input.email !== undefined, input.email?.trim() || null, input.phone !== undefined, phone, input.preferredContactChannel !== undefined, input.preferredContactChannel, input.contactConsentStatus !== undefined, input.contactConsentStatus, input.contactConsentSource !== undefined, input.contactConsentSource?.trim() || null, input.inquirySource !== undefined, input.inquirySource ?? null]);
    if (!result.rows[0]) throw new NotFoundError('CLIENT_NOT_FOUND', 'Client not found.');
    return result.rows[0];
  }

  async listGalleries(actor: PhotographerContext, page: number, limit: number, filters: GalleryFilters = {}) {
    validatePage(page, limit);
    const options = galleryFilters(filters);
    const offset = (page - 1) * limit;
    const [items, count] = await Promise.all([
      this.database.query(
        `SELECT g.id, g.client_id AS "clientId", g.project_id AS "projectId", g.name, g.workflow_status AS "workflowStatus",
                g.publication_status AS "publicationStatus", g.expires_at AS "expiresAt",
                g.published_at AS "publishedAt", g.created_at AS "createdAt",
                dl.released_at AS "deliveredAt",
                c.name AS "clientName",
                CASE WHEN ga.approved_at IS NOT NULL THEN 'approved'
                     WHEN ga.sent_back_at IS NOT NULL THEN 'sent_back'
                     ELSE ga.selection_status END AS "selectionStatus",
                ga.selection_submitted_at AS "selectionSubmittedAt",
                COALESCE(ga.selected_count, 0)::int AS "selectedCount"
           FROM galleries g
           JOIN clients c ON c.id = g.client_id
           JOIN gallery_members gm ON gm.gallery_id = g.id AND gm.user_id = $1
           JOIN studio_members sm ON sm.studio_id = g.studio_id AND sm.user_id = $1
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
           LEFT JOIN gallery_deliveries dl ON dl.gallery_id = g.id
          WHERE g.studio_id = $2 AND g.archived_at IS NULL
            AND strpos(lower(g.name || ' ' || c.name), lower($5)) > 0
            AND ($6 = 'all' OR g.publication_status = $6)
          ORDER BY ${galleryOrder[options.sort]} LIMIT $3 OFFSET $4`,
        [actor.userId, actor.studioId, limit, offset, options.q, options.visibility]),
      this.database.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM galleries g JOIN clients c ON c.id = g.client_id JOIN gallery_members gm ON gm.gallery_id = g.id AND gm.user_id = $1
          JOIN studio_members sm ON sm.studio_id = g.studio_id AND sm.user_id = $1
          WHERE g.studio_id = $2 AND g.archived_at IS NULL
            AND strpos(lower(g.name || ' ' || c.name), lower($3)) > 0
            AND ($4 = 'all' OR g.publication_status = $4)`, [actor.userId, actor.studioId, options.q, options.visibility]),
    ]);
    return { items: items.rows, total: Number(count.rows[0]?.count ?? 0) };
  }

  async listPhotos(actor: PhotographerContext, galleryId: string, page: number, limit: number, filters: PhotoFilters = {}) {
    validatePage(page, limit);
    const options = photoFilters(filters);
    const offset = (page - 1) * limit;
    const membership = await this.database.query(
      `SELECT 1 FROM galleries g JOIN gallery_members gm ON gm.gallery_id = g.id AND gm.user_id = $1
        JOIN studio_members sm ON sm.studio_id = g.studio_id AND sm.user_id = $1
       WHERE g.id = $2 AND g.studio_id = $3`, [actor.userId, galleryId, actor.studioId]);
    if (!membership.rows[0]) throw new NotFoundError('GALLERY_NOT_FOUND', 'Gallery not found.');
    const [items, count] = await Promise.all([
      this.database.query(
        `SELECT p.id, p.gallery_id AS "galleryId", p.filename, p.status, p.position, p.created_at AS "createdAt",
                thumb.storage_key AS "thumbnailStorageKey", thumb.width AS "thumbnailWidth",
                thumb.height AS "thumbnailHeight", thumb.mime_type AS "thumbnailMimeType",
                prev.storage_key AS "previewStorageKey", prev.width AS "previewWidth",
                prev.height AS "previewHeight", prev.mime_type AS "previewMimeType"
                ,
                CASE WHEN sel.approved_at IS NOT NULL
                  AND NOT EXISTS (
                    SELECT 1 FROM gallery_selection_items si
                    WHERE si.gallery_selection_id = sel.selection_id
                      AND si.photo_id = p.id AND si.selected = TRUE
                  )
                  THEN TRUE ELSE FALSE END AS "hiddenFromClient"
           FROM photos p
           LEFT JOIN photo_assets thumb ON thumb.photo_id = p.id AND thumb.type = 'thumbnail' AND thumb.state = 'current'
             AND thumb.upload_status = 'uploaded' AND thumb.processing_status = 'ready'
           LEFT JOIN photo_assets prev ON prev.photo_id = p.id AND prev.type = 'preview' AND prev.state = 'current'
             AND prev.upload_status = 'uploaded' AND prev.processing_status = 'ready'
           LEFT JOIN LATERAL (
             SELECT cs.approved_at, cs.selection_id
               FROM gallery_current_selections cs
              WHERE cs.gallery_id = p.gallery_id
           ) sel ON TRUE
          WHERE p.gallery_id = $1 AND p.deleted_at IS NULL
            AND strpos(lower(p.filename), lower($4)) > 0 AND ($5 = 'all' OR p.status = $5)
            AND ($6 = 'all' OR (
              EXISTS (SELECT 1 FROM gallery_deliveries released WHERE released.gallery_id = p.gallery_id AND released.released_at IS NOT NULL)
              AND NOT EXISTS (SELECT 1 FROM gallery_deliveries released
                JOIN gallery_delivery_items delivered ON delivered.delivery_id = released.id
               WHERE released.gallery_id = p.gallery_id AND released.released_at IS NOT NULL
                 AND delivered.photo_id = p.id AND delivered.status = 'ready')
            ))
          ORDER BY ${photoOrder[options.sort]} LIMIT $2 OFFSET $3`, [galleryId, limit, offset, options.q, options.status, options.selection]),
      this.database.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM photos p WHERE p.gallery_id = $1 AND p.deleted_at IS NULL AND strpos(lower(p.filename), lower($2)) > 0 AND ($3 = 'all' OR p.status = $3)
        AND ($4 = 'all' OR (
          EXISTS (SELECT 1 FROM gallery_deliveries released WHERE released.gallery_id = p.gallery_id AND released.released_at IS NOT NULL)
          AND NOT EXISTS (SELECT 1 FROM gallery_deliveries released
            JOIN gallery_delivery_items delivered ON delivered.delivery_id = released.id
           WHERE released.gallery_id = p.gallery_id AND released.released_at IS NOT NULL
             AND delivered.photo_id = p.id AND delivered.status = 'ready')
        ))`, [galleryId, options.q, options.status, options.selection]),
    ]);
    const resolvedItems = await Promise.all(items.rows.map(async (item) => {
      const base = {
        id: item.id,
        galleryId: item.galleryId,
        filename: item.filename,
        status: item.status,
        position: item.position,
        createdAt: item.createdAt,
        hiddenFromClient: item.hiddenFromClient,
      };
      if (!this.photoRepresentations) return base;
      const [thumbnail, preview] = await Promise.all([
        item.thumbnailStorageKey
          ? this.photoRepresentations.createView({
              storageKey: item.thumbnailStorageKey,
              width: item.thumbnailWidth,
              height: item.thumbnailHeight,
              mimeType: item.thumbnailMimeType,
            }, 600)
          : undefined,
        item.previewStorageKey
          ? this.photoRepresentations.createView({
              storageKey: item.previewStorageKey,
              width: item.previewWidth,
              height: item.previewHeight,
              mimeType: item.previewMimeType,
            }, 600)
          : undefined,
      ]);
      return {
        ...base,
        ...(thumbnail ? { thumbnail } : {}),
        ...(preview ? { preview } : {}),
      };
    }));
    return { items: resolvedItems, total: Number(count.rows[0]?.count ?? 0) };
  }

  async listSelectedPhotos(actor: PhotographerContext, galleryId: string) {
    if (!this.photoRepresentations) throw new Error('Photo representation service is not configured.');

    const membership = await this.database.query(
      `SELECT 1 FROM galleries g
         JOIN gallery_members gm ON gm.gallery_id = g.id AND gm.user_id = $1
         JOIN studio_members sm ON sm.studio_id = g.studio_id AND sm.user_id = $1
        WHERE g.id = $2 AND g.studio_id = $3 AND g.archived_at IS NULL`,
      [actor.userId, galleryId, actor.studioId],
    );
    if (!membership.rows[0]) throw new NotFoundError('GALLERY_NOT_FOUND', 'Gallery not found.');

    const result = await this.database.query(
      `SELECT p.id AS "photoId", p.position, p.filename,
              pa.storage_key AS "previewStorageKey", pa.width AS "previewWidth",
              pa.height AS "previewHeight", pa.mime_type AS "previewMimeType",
              COALESCE(r.status, 'pending') AS "reviewStatus",
              r.note AS "reviewNote", r.reviewed_at AS "reviewedAt"
         FROM gallery_current_selections cs
         JOIN gallery_selection_items si ON si.gallery_selection_id = cs.selection_id AND si.selected = TRUE
         JOIN photos p ON p.id = si.photo_id AND p.gallery_id = $1 AND p.deleted_at IS NULL AND p.status = 'active'
         JOIN photo_assets pa ON pa.photo_id = p.id AND pa.type = 'preview' AND pa.state = 'current'
           AND pa.upload_status = 'uploaded' AND pa.processing_status = 'ready'
         LEFT JOIN gallery_proofing_reviews r ON r.gallery_id = p.gallery_id AND r.photo_id = p.id
        WHERE cs.gallery_id = $1 AND cs.status = 'submitted'
        ORDER BY p.position, p.id`,
      [galleryId],
    );

    return Promise.all(result.rows.map(async (item) => ({
      photoId: item.photoId,
      position: item.position,
      filename: item.filename,
      reviewStatus: item.reviewStatus,
      reviewNote: item.reviewNote,
      reviewedAt: item.reviewedAt,
      preview: await this.photoRepresentations!.createView({
        storageKey: item.previewStorageKey,
        width: item.previewWidth,
        height: item.previewHeight,
        mimeType: item.previewMimeType,
      }, 600),
    })));
  }

  async getClientGallery(client: ClientContext, galleryId: string) {
    if (client.galleryId !== galleryId) throw new NotFoundError('GALLERY_NOT_FOUND', 'Gallery not found.');
    const result = await this.database.query(
      `SELECT g.id, g.name, g.selection_enabled AS "selectionEnabled", g.downloads_enabled AS "downloadsEnabled", g.watermark_enabled AS "watermarkEnabled", g.selection_limit AS "selectionLimit", g.expires_at AS "expiresAt", g.published_at AS "publishedAt", c.name AS "clientName",
              EXISTS (SELECT 1 FROM gallery_deliveries gd WHERE gd.gallery_id = g.id AND gd.released_at IS NOT NULL) AS "deliveryReleased"
         FROM galleries g JOIN clients c ON c.id = g.client_id
        WHERE g.id = $1 AND g.publication_status = 'published' AND g.archived_at IS NULL
          AND EXISTS (SELECT 1 FROM client_sessions cs JOIN gallery_access ga ON ga.id = cs.gallery_access_id
            WHERE cs.id = $2 AND ga.id = $3 AND ga.gallery_id = g.id AND cs.revoked_at IS NULL AND ga.revoked_at IS NULL
              AND (cs.expires_at IS NULL OR cs.expires_at > NOW()) AND (ga.expires_at IS NULL OR ga.expires_at > NOW()))
          AND (g.expires_at IS NULL OR g.expires_at > NOW())`, [galleryId, client.clientSessionId, client.galleryAccessId]);
    if (!result.rows[0]) throw new NotFoundError('GALLERY_NOT_FOUND', 'Gallery not found.');
    return { ...result.rows[0], permission: client.permission };
  }

  async getClientPhoto(client: ClientContext, galleryId: string, photoId: string) {
    if (client.galleryId !== galleryId) throw new NotFoundError('PHOTO_NOT_FOUND', 'Photo not found.');
    if (!this.photoRepresentations) throw new Error('Photo representation service is not configured.');

    const result = await this.database.query(
      `SELECT p.id, p.position, r.photo_id IS NOT NULL AS recommended,
              pa.storage_key AS "previewStorageKey", pa.width AS "previewWidth",
              pa.height AS "previewHeight", pa.mime_type AS "previewMimeType",
              thumbnail.storage_key AS "thumbnailStorageKey", thumbnail.width AS "thumbnailWidth",
              thumbnail.height AS "thumbnailHeight", thumbnail.mime_type AS "thumbnailMimeType"
         FROM photos p
         LEFT JOIN recommendations r ON r.photo_id = p.id AND r.gallery_id = p.gallery_id
         JOIN photo_assets pa ON pa.photo_id = p.id AND pa.type = 'preview' AND pa.state = 'current'
           AND pa.upload_status = 'uploaded' AND pa.processing_status = 'ready'
         LEFT JOIN photo_assets thumbnail ON thumbnail.photo_id = p.id AND thumbnail.type = 'thumbnail'
           AND thumbnail.state = 'current' AND thumbnail.upload_status = 'uploaded' AND thumbnail.processing_status = 'ready'
        WHERE p.id = $1 AND p.gallery_id = $2 AND p.deleted_at IS NULL AND p.status = 'active'
          AND (
            NOT EXISTS (SELECT 1 FROM gallery_deliveries released WHERE released.gallery_id = p.gallery_id AND released.released_at IS NOT NULL)
            OR EXISTS (SELECT 1 FROM gallery_deliveries released
              JOIN gallery_delivery_items delivered ON delivered.delivery_id = released.id
              WHERE released.gallery_id = p.gallery_id AND released.released_at IS NOT NULL
                AND delivered.photo_id = p.id AND delivered.status = 'ready')
          )
          AND (
            NOT EXISTS (
              SELECT 1 FROM gallery_current_selections cs
              WHERE cs.gallery_id = p.gallery_id AND cs.approved_at IS NOT NULL
            )
            OR EXISTS (
              SELECT 1 FROM gallery_current_selections cs
              JOIN gallery_selection_items si ON si.gallery_selection_id = cs.selection_id
              WHERE cs.gallery_id = p.gallery_id AND cs.approved_at IS NOT NULL
                AND si.photo_id = p.id AND si.selected = TRUE
            )
          )
          AND EXISTS (
            SELECT 1 FROM client_sessions cs
            JOIN gallery_access ga ON ga.id = cs.gallery_access_id
            JOIN galleries g ON g.id = ga.gallery_id
            WHERE cs.id = $3 AND ga.id = $4 AND ga.gallery_id = p.gallery_id
              AND cs.revoked_at IS NULL AND ga.revoked_at IS NULL
              AND g.publication_status = 'published' AND g.archived_at IS NULL
              AND (cs.expires_at IS NULL OR cs.expires_at > NOW())
              AND (ga.expires_at IS NULL OR ga.expires_at > NOW())
          )`,
      [photoId, galleryId, client.clientSessionId, client.galleryAccessId],
    );

    const item = result.rows[0];
    if (!item) throw new NotFoundError('PHOTO_NOT_FOUND', 'Photo not found.');

    return {
      photoId: item.id,
      position: item.position,
      recommended: item.recommended,
      thumbnail: item.thumbnailStorageKey ? this.photoRepresentations.createClientView(galleryId, photoId, 'thumbnail', {
        width: item.thumbnailWidth,
        height: item.thumbnailHeight,
        mimeType: item.thumbnailMimeType,
      }) : undefined,
      preview: this.photoRepresentations.createClientView(galleryId, photoId, 'preview', {
        width: item.previewWidth,
        height: item.previewHeight,
        mimeType: item.previewMimeType,
      }),
    };
  }

  async listClientPhotos(client: ClientContext, galleryId: string, page: number, limit: number, filters: ClientPhotoFilters = {}) {
    validatePage(page, limit);
    const options = clientPhotoFilters(filters);
    if (client.galleryId !== galleryId) throw new NotFoundError('GALLERY_NOT_FOUND', 'Gallery not found.');
    if (!this.photoRepresentations) throw new Error('Photo representation service is not configured.');
    const offset = (page - 1) * limit;
    const [items, count] = await Promise.all([
      this.database.query(
        `SELECT p.id, p.position, p.filename, p.average_color AS "averageColor", r.photo_id IS NOT NULL AS recommended,
                pa.storage_key AS "thumbnailStorageKey", pa.width AS "thumbnailWidth",
                pa.height AS "thumbnailHeight", pa.mime_type AS "thumbnailMimeType"
           FROM photos p LEFT JOIN recommendations r ON r.photo_id = p.id AND r.gallery_id = p.gallery_id
           JOIN photo_assets pa ON pa.photo_id = p.id AND pa.type = 'thumbnail' AND pa.state = 'current'
             AND pa.upload_status = 'uploaded' AND pa.processing_status = 'ready'
          WHERE p.gallery_id = $1 AND p.deleted_at IS NULL AND p.status = 'active'
          AND (
            NOT EXISTS (SELECT 1 FROM gallery_deliveries released WHERE released.gallery_id = p.gallery_id AND released.released_at IS NOT NULL)
            OR EXISTS (SELECT 1 FROM gallery_deliveries released
              JOIN gallery_delivery_items delivered ON delivered.delivery_id = released.id
              WHERE released.gallery_id = p.gallery_id AND released.released_at IS NOT NULL
                AND delivered.photo_id = p.id AND delivered.status = 'ready')
          )
          AND (
            NOT EXISTS (
              SELECT 1 FROM gallery_current_selections cs
              WHERE cs.gallery_id = p.gallery_id AND cs.approved_at IS NOT NULL
            )
            OR EXISTS (
              SELECT 1 FROM gallery_current_selections cs
              JOIN gallery_selection_items si ON si.gallery_selection_id = cs.selection_id
              WHERE cs.gallery_id = p.gallery_id AND cs.approved_at IS NOT NULL
                AND si.photo_id = p.id AND si.selected = TRUE
            )
          )
            AND EXISTS (SELECT 1 FROM client_sessions cs JOIN gallery_access ga ON ga.id = cs.gallery_access_id
              JOIN galleries g ON g.id = ga.gallery_id
              WHERE cs.id = $4 AND ga.id = $5 AND ga.gallery_id = p.gallery_id AND cs.revoked_at IS NULL AND ga.revoked_at IS NULL
                AND g.publication_status = 'published' AND g.archived_at IS NULL
                AND (g.expires_at IS NULL OR g.expires_at > NOW())
                AND (cs.expires_at IS NULL OR cs.expires_at > NOW()) AND (ga.expires_at IS NULL OR ga.expires_at > NOW()))
            AND strpos(lower(p.filename), lower($6)) > 0
          ORDER BY ${clientPhotoOrder[options.sort]} LIMIT $2 OFFSET $3`, [galleryId, limit, offset, client.clientSessionId, client.galleryAccessId, options.q]),
      this.database.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM photos p WHERE p.gallery_id = $1 AND p.deleted_at IS NULL AND p.status = 'active'
          AND (
            NOT EXISTS (SELECT 1 FROM gallery_deliveries released WHERE released.gallery_id = p.gallery_id AND released.released_at IS NOT NULL)
            OR EXISTS (SELECT 1 FROM gallery_deliveries released
              JOIN gallery_delivery_items delivered ON delivered.delivery_id = released.id
              WHERE released.gallery_id = p.gallery_id AND released.released_at IS NOT NULL
                AND delivered.photo_id = p.id AND delivered.status = 'ready')
          )
          AND (
            NOT EXISTS (
              SELECT 1 FROM gallery_current_selections cs
              WHERE cs.gallery_id = p.gallery_id AND cs.approved_at IS NOT NULL
            )
            OR EXISTS (
              SELECT 1 FROM gallery_current_selections cs
              JOIN gallery_selection_items si ON si.gallery_selection_id = cs.selection_id
              WHERE cs.gallery_id = p.gallery_id AND cs.approved_at IS NOT NULL
                AND si.photo_id = p.id AND si.selected = TRUE
            )
          )
          AND EXISTS (SELECT 1 FROM client_sessions cs JOIN gallery_access ga ON ga.id = cs.gallery_access_id
            JOIN galleries g ON g.id = ga.gallery_id
            WHERE cs.id = $2 AND ga.id = $3 AND ga.gallery_id = p.gallery_id AND cs.revoked_at IS NULL AND ga.revoked_at IS NULL
              AND g.publication_status = 'published' AND g.archived_at IS NULL
                AND (g.expires_at IS NULL OR g.expires_at > NOW())
              AND (cs.expires_at IS NULL OR cs.expires_at > NOW()) AND (ga.expires_at IS NULL OR ga.expires_at > NOW()))
          AND EXISTS (SELECT 1 FROM photo_assets pa WHERE pa.photo_id = p.id AND pa.type = 'thumbnail' AND pa.state = 'current'
            AND pa.upload_status = 'uploaded' AND pa.processing_status = 'ready')
          AND strpos(lower(p.filename), lower($4)) > 0`, [galleryId, client.clientSessionId, client.galleryAccessId, options.q]),
    ]);
    const resolvedItems = await Promise.all(items.rows.map(async (item) => ({
      photoId: item.id,
      filename: item.filename,
      position: item.position,
      recommended: item.recommended,
      averageColor: item.averageColor ?? undefined,
      thumbnail: this.photoRepresentations!.createClientView(galleryId, item.id, 'thumbnail', {
        width: item.thumbnailWidth,
        height: item.thumbnailHeight,
        mimeType: item.thumbnailMimeType,
      }),
    })));
    return { items: resolvedItems, total: Number(count.rows[0]?.count ?? 0) };
  }

  async getStudioSummary(actor: PhotographerContext) {
    const result = await this.database.query(
      `SELECT s.id,
              s.id AS "studioId",
              s.name,
              s.default_selection_enabled AS "defaultSelectionEnabled",
              s.default_downloads_enabled AS "defaultDownloadsEnabled",
              s.default_link_expiry_days AS "defaultLinkExpiryDays",
              s.default_contact_country_code AS "defaultContactCountryCode",
              s.updated_at AS "updatedAt",
              COUNT(DISTINCT sm_all.user_id)::int AS "memberCount"
         FROM studios s
         JOIN studio_members sm ON sm.studio_id = s.id AND sm.user_id = $1
         JOIN studio_members sm_all ON sm_all.studio_id = s.id
        WHERE s.id = $2
        GROUP BY s.id, s.name, s.default_selection_enabled, s.default_downloads_enabled,
                 s.default_link_expiry_days, s.default_contact_country_code, s.updated_at`,
      [actor.userId, actor.studioId],
    );
    if (!result.rows[0]) throw new NotFoundError('STUDIO_NOT_FOUND', 'Studio not found.');
    return result.rows[0];
  }

  async updateStudioSettings(
    actor: PhotographerContext,
    input: {
      name?: string;
      defaultSelectionEnabled?: boolean;
      defaultDownloadsEnabled?: boolean;
      defaultLinkExpiryDays?: number | null;
      defaultContactCountryCode?: string;
    },
  ) {
    if (!['owner', 'admin'].includes(actor.role)) {
      throw new ForbiddenError('Studio settings can only be updated by studio owners or admins.');
    }
    if (Object.values(input).every((value) => value === undefined)) {
      throw new ValidationError('INVALID_STUDIO_SETTINGS', 'At least one studio setting is required.');
    }
    const name = input.name === undefined ? null : input.name.trim();
    if (name !== null && (name.length < 1 || name.length > 200)) {
      throw new ValidationError('INVALID_STUDIO_SETTINGS', 'Studio name must be between 1 and 200 characters.');
    }
    const countryCode =
      input.defaultContactCountryCode === undefined ? null : input.defaultContactCountryCode.trim();
    if (countryCode !== null && !/^\+[1-9]\d{0,3}$/.test(countryCode)) {
      throw new ValidationError(
        'INVALID_STUDIO_SETTINGS',
        'Enter a valid country calling code starting with +, such as +232.',
      );
    }
    if (
      input.defaultLinkExpiryDays !== undefined &&
      input.defaultLinkExpiryDays !== null &&
      (!Number.isInteger(input.defaultLinkExpiryDays) ||
        input.defaultLinkExpiryDays < 1 ||
        input.defaultLinkExpiryDays > 365)
    ) {
      throw new ValidationError(
        'INVALID_STUDIO_SETTINGS',
        'Default link expiry must be between 1 and 365 days, or left blank.',
      );
    }
    const membership = await this.database.query<{ role: string }>(
      'SELECT role FROM studio_members WHERE studio_id = $1 AND user_id = $2',
      [actor.studioId, actor.userId],
    );
    if (!membership.rows[0] || !['owner', 'admin'].includes(membership.rows[0].role)) {
      throw new ForbiddenError('Studio settings can only be updated by studio owners or admins.');
    }
    const result = await this.database.query(
      `UPDATE studios
          SET name = COALESCE($2, name),
              default_selection_enabled = COALESCE($3, default_selection_enabled),
              default_downloads_enabled = COALESCE($4, default_downloads_enabled),
              default_link_expiry_days = CASE WHEN $5 THEN $6 ELSE default_link_expiry_days END,
              default_contact_country_code = COALESCE($7, default_contact_country_code),
              updated_at = NOW()
        WHERE id = $1
        RETURNING id,
                  id AS "studioId",
                  name,
                  default_selection_enabled AS "defaultSelectionEnabled",
                  default_downloads_enabled AS "defaultDownloadsEnabled",
                  default_link_expiry_days AS "defaultLinkExpiryDays",
                  default_contact_country_code AS "defaultContactCountryCode",
                  updated_at AS "updatedAt"`,
      [
        actor.studioId,
        name,
        input.defaultSelectionEnabled ?? null,
        input.defaultDownloadsEnabled ?? null,
        input.defaultLinkExpiryDays !== undefined,
        input.defaultLinkExpiryDays ?? null,
        countryCode,
      ],
    );
    if (!result.rows[0]) throw new NotFoundError('STUDIO_NOT_FOUND', 'Studio not found.');
    return result.rows[0];
  }

  async listStudioMembers(actor: PhotographerContext, page: number, limit: number) {
    validatePage(page, limit);
    const offset = (page - 1) * limit;
    const [items, count] = await Promise.all([
      this.database.query(
        `SELECT sm.id, sm.user_id AS "userId", u.email, u.display_name AS "displayName", sm.role
           FROM studio_members sm JOIN users u ON u.id = sm.user_id
          WHERE sm.studio_id = $1 ORDER BY sm.created_at, sm.id LIMIT $2 OFFSET $3`, [actor.studioId, limit, offset]),
      this.database.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM studio_members WHERE studio_id = $1', [actor.studioId]),
    ]);
    return { items: items.rows, total: Number(count.rows[0]?.count ?? 0) };
  }
}