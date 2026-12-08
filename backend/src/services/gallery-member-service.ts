import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { PhotographerContext } from '../auth/context.js';
import { ensureGalleryPermission } from '../application/policies/gallery.policy.js';
import { ConflictError, NotFoundError, ValidationError } from '../errors.js';
import { resolveGalleryMembership, inTransaction, type Database, type Transaction } from './service-common.js';

/** collaborator = editor (edits and reviews), uploader = assistant (adds photographs). */
export const shareableRoles = ['collaborator', 'uploader'] as const;
export type ShareableRole = (typeof shareableRoles)[number];
const grantSchema = z.object({ userId: z.string().uuid(), role: z.enum(shareableRoles) }).strict();
const changeSchema = z.object({ role: z.enum(shareableRoles) }).strict();
const invalid = () => new ValidationError('INVALID_GALLERY_MEMBER', 'Choose a studio member and a role of collaborator or uploader.');

export class GalleryMemberService {
  constructor(private readonly database: Database) {}

  async list(actor: PhotographerContext, galleryId: string) {
    const membership = await resolveGalleryMembership(this.database, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.members.manage');
    const result = await this.database.query(
      `SELECT gm.user_id AS "userId", u.display_name AS "displayName", u.email, gm.role, gm.created_at AS "sharedAt"
         FROM gallery_members gm
         JOIN users u ON u.id = gm.user_id
         JOIN studio_members sm ON sm.user_id = gm.user_id AND sm.studio_id = $2
        WHERE gm.gallery_id = $1
        ORDER BY (gm.role = 'owner') DESC, gm.created_at, gm.user_id`, [galleryId, actor.studioId]);
    return result.rows;
  }

  async grant(actor: PhotographerContext, galleryId: string, input: unknown) {
    const parsed = grantSchema.safeParse(input);
    if (!parsed.success) throw invalid();
    const { userId, role } = parsed.data;
    return inTransaction(this.database, async transaction => {
      await this.authorize(transaction, actor, galleryId);
      // Sharing never crosses studios: the person must already be a member here.
      const target = await transaction.query('SELECT 1 FROM studio_members WHERE studio_id = $1 AND user_id = $2', [actor.studioId, userId]);
      if (!target.rows[0]) throw new NotFoundError('STUDIO_MEMBER_NOT_FOUND', 'That person is not a member of your studio.');
      const existing = await transaction.query('SELECT 1 FROM gallery_members WHERE gallery_id = $1 AND user_id = $2', [galleryId, userId]);
      if (existing.rows[0]) throw new ConflictError('GALLERY_MEMBER_EXISTS', 'This person already has access to the gallery. Change their role instead.');
      await transaction.query('INSERT INTO gallery_members (id, gallery_id, user_id, role) VALUES ($1,$2,$3,$4)', [randomUUID(), galleryId, userId, role]);
      await this.record(transaction, actor, galleryId, 'gallery_shared', userId, role);
      return { userId, role };
    });
  }

  async changeRole(actor: PhotographerContext, galleryId: string, userId: string, input: unknown) {
    const parsed = changeSchema.safeParse(input);
    if (!parsed.success) throw invalid();
    return inTransaction(this.database, async transaction => {
      await this.authorize(transaction, actor, galleryId);
      const current = await this.target(transaction, galleryId, userId);
      if (current === parsed.data.role) return { userId, role: current };
      await transaction.query('UPDATE gallery_members SET role = $3, updated_at = NOW() WHERE gallery_id = $1 AND user_id = $2', [galleryId, userId, parsed.data.role]);
      await this.record(transaction, actor, galleryId, 'gallery_role_changed', userId, parsed.data.role);
      return { userId, role: parsed.data.role };
    });
  }

  async remove(actor: PhotographerContext, galleryId: string, userId: string) {
    await inTransaction(this.database, async transaction => {
      await this.authorize(transaction, actor, galleryId);
      const current = await this.target(transaction, galleryId, userId);
      await transaction.query('DELETE FROM gallery_members WHERE gallery_id = $1 AND user_id = $2', [galleryId, userId]);
      await this.record(transaction, actor, galleryId, 'gallery_unshared', userId, current);
    });
    return { removed: true };
  }

  /** Only the gallery owner manages sharing, and a studio role never replaces it. */
  private async authorize(transaction: Transaction, actor: PhotographerContext, galleryId: string) {
    const membership = await resolveGalleryMembership(transaction, actor, galleryId);
    ensureGalleryPermission(actor, membership, membership.galleryRole, 'gallery.members.manage');
  }

  private async target(transaction: Transaction, galleryId: string, userId: string): Promise<string> {
    const row = await transaction.query<{ role: string }>('SELECT role FROM gallery_members WHERE gallery_id = $1 AND user_id = $2 FOR UPDATE', [galleryId, userId]);
    if (!row.rows[0]) throw new NotFoundError('GALLERY_MEMBER_NOT_FOUND', 'That person does not have access to this gallery.');
    if (row.rows[0].role === 'owner') throw new ConflictError('GALLERY_OWNER_FIXED', 'The gallery owner cannot be changed or removed.');
    return row.rows[0].role;
  }

  private async record(transaction: Transaction, actor: PhotographerContext, galleryId: string, eventType: string, subjectUserId: string, role: string) {
    await transaction.query(
      `INSERT INTO studio_access_events (id, studio_id, actor_user_id, event_type, gallery_id, subject_user_id, role)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`, [randomUUID(), actor.studioId, actor.userId, eventType, galleryId, subjectUserId, role]);
  }
}
