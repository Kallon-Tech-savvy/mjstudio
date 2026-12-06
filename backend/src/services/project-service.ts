import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { PhotographerContext } from '../auth/context.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors.js';
import { inTransaction, type Database } from './service-common.js';

export type ProjectStatus = 'active' | 'completed' | 'archived';
export type CreateProjectInput = { clientId: string; name: string };
export type UpdateProjectInput = { name?: string; status?: ProjectStatus };

type ProjectRow = {
  id: string;
  studioId: string;
  clientId: string;
  name: string;
  status: ProjectStatus;
  createdAt: Date;
  updatedAt: Date;
};

type ProjectEventType =
  | 'project_created'
  | 'project_renamed'
  | 'project_status_changed'
  | 'gallery_linked'
  | 'gallery_unlinked';

const ACTIVITY_LIMIT = 20;

export type ProjectDeliveryState = 'not_started' | 'in_progress' | 'delivered';

/**
 * A project is delivered only when every gallery the viewer can see has released its final
 * photographs. It is derived, never stored, and grants no access to any gallery.
 */
export function summarizeDelivery(galleries: Array<{ isReleased: boolean }>) {
  const total = galleries.length;
  const released = galleries.filter((gallery) => gallery.isReleased).length;
  const state: ProjectDeliveryState = total === 0 ? 'not_started' : released === total ? 'delivered' : 'in_progress';
  return { state, releasedCount: released, galleryCount: total };
}

export class ProjectService {
  constructor(private readonly database: Database, private readonly createId: () => string = randomUUID) {}

  async create(actor: PhotographerContext, input: CreateProjectInput) {
    const name = this.validateName(input.name);
    return inTransaction(this.database, async (transaction) => {
      await this.assertStudioManager(transaction, actor);
      const client = await transaction.query(
        'SELECT id FROM clients WHERE id = $1 AND studio_id = $2 FOR SHARE',
        [input.clientId, actor.studioId],
      );
      if (!client.rows[0]) throw new NotFoundError('CLIENT_NOT_FOUND', 'Client not found in this studio.');
      const result = await transaction.query<ProjectRow>(
        `INSERT INTO projects (id, studio_id, client_id, name)
         VALUES ($1, $2, $3, $4)
         RETURNING id, studio_id AS "studioId", client_id AS "clientId", name, status,
                   created_at AS "createdAt", updated_at AS "updatedAt"`,
        [this.createId(), actor.studioId, input.clientId, name],
      );
      await this.recordEvent(transaction, actor, result.rows[0].id, 'project_created', null, { name });
      return { ...result.rows[0], galleryCount: 0 };
    });
  }

  async list(actor: PhotographerContext, page: number, limit: number, clientId?: string) {
    this.validatePagination(page, limit);
    await this.assertStudioMember(this.database, actor);
    const offset = (page - 1) * limit;
    const visibility = `(sm.role IN ('owner', 'admin') OR EXISTS (
      SELECT 1 FROM galleries vg
      JOIN gallery_members vgm ON vgm.gallery_id = vg.id AND vgm.user_id = $1
      WHERE vg.project_id = p.id AND vg.studio_id = p.studio_id
    ))`;
    const [items, count] = await Promise.all([
      this.database.query(
        `SELECT p.id, p.studio_id AS "studioId", p.client_id AS "clientId", p.name, p.status,
                p.created_at AS "createdAt", p.updated_at AS "updatedAt",
                c.name AS "clientName",
                (SELECT COUNT(*)::int
                   FROM galleries g
                   JOIN gallery_members cgm ON cgm.gallery_id = g.id AND cgm.user_id = $1
                  WHERE g.project_id = p.id AND g.studio_id = p.studio_id) AS "galleryCount"
           FROM projects p
           JOIN clients c ON c.id = p.client_id AND c.studio_id = p.studio_id
           JOIN studio_members sm ON sm.studio_id = p.studio_id AND sm.user_id = $1
          WHERE p.studio_id = $2 AND ${visibility}
            AND ($5::uuid IS NULL OR p.client_id = $5)
          ORDER BY p.updated_at DESC, p.id
          LIMIT $3 OFFSET $4`,
        [actor.userId, actor.studioId, limit, offset, clientId ?? null],
      ),
      this.database.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
           FROM projects p
           JOIN studio_members sm ON sm.studio_id = p.studio_id AND sm.user_id = $1
          WHERE p.studio_id = $2 AND ${visibility}
            AND ($3::uuid IS NULL OR p.client_id = $3)`,
        [actor.userId, actor.studioId, clientId ?? null],
      ),
    ]);
    return { items: items.rows, total: Number(count.rows[0]?.count ?? 0) };
  }

  async get(actor: PhotographerContext, projectId: string) {
    const project = await this.database.query(
      `SELECT p.id, p.studio_id AS "studioId", p.client_id AS "clientId", p.name, p.status,
              p.created_at AS "createdAt", p.updated_at AS "updatedAt", c.name AS "clientName"
         FROM projects p
         JOIN clients c ON c.id = p.client_id AND c.studio_id = p.studio_id
         JOIN studio_members sm ON sm.studio_id = p.studio_id AND sm.user_id = $1
        WHERE p.id = $2 AND p.studio_id = $3
          AND (sm.role IN ('owner', 'admin') OR EXISTS (
            SELECT 1 FROM galleries vg
            JOIN gallery_members vgm ON vgm.gallery_id = vg.id AND vgm.user_id = $1
            WHERE vg.project_id = p.id AND vg.studio_id = p.studio_id
          ))`,
      [actor.userId, projectId, actor.studioId],
    );
    if (!project.rows[0]) throw new NotFoundError('PROJECT_NOT_FOUND', 'Project not found.');
    const galleries = await this.database.query(
      `SELECT g.id, g.name, g.workflow_status AS "workflowStatus",
              g.publication_status AS "publicationStatus", g.created_at AS "createdAt",
              (gd.released_at IS NOT NULL) AS "isReleased"
         FROM galleries g
         JOIN gallery_members gm ON gm.gallery_id = g.id AND gm.user_id = $1
         LEFT JOIN gallery_deliveries gd ON gd.gallery_id = g.id
        WHERE g.project_id = $2 AND g.studio_id = $3
        ORDER BY g.created_at DESC, g.id`,
      [actor.userId, projectId, actor.studioId],
    );
    const activity = await this.database.query(
      `SELECT e.id, e.event_type AS "eventType", e.gallery_id AS "galleryId", e.details,
              e.created_at AS "createdAt", u.display_name AS "actorName"
         FROM project_events e
         LEFT JOIN users u ON u.id = e.actor_user_id
        WHERE e.project_id = $1 AND e.studio_id = $2
          AND (e.gallery_id IS NULL OR EXISTS (
            SELECT 1 FROM galleries eg
            JOIN gallery_members egm ON egm.gallery_id = eg.id AND egm.user_id = $3
            WHERE eg.id = e.gallery_id AND eg.studio_id = e.studio_id
          ))
        ORDER BY e.created_at DESC, e.id DESC
        LIMIT $4`,
      [projectId, actor.studioId, actor.userId, ACTIVITY_LIMIT],
    );
    return {
      ...project.rows[0],
      galleries: galleries.rows,
      delivery: summarizeDelivery(galleries.rows),
      activity: activity.rows,
    };
  }

  async update(actor: PhotographerContext, projectId: string, input: UpdateProjectInput) {
    if (input.name === undefined && input.status === undefined) {
      throw new ValidationError('INVALID_PROJECT_DATA', 'At least one editable project field is required.');
    }
    const name = input.name === undefined ? undefined : this.validateName(input.name);
    return inTransaction(this.database, async (transaction) => {
      await this.assertStudioManager(transaction, actor);
      const before = await transaction.query(
        'SELECT name, status FROM projects WHERE id = $1 AND studio_id = $2 FOR UPDATE',
        [projectId, actor.studioId],
      );
      if (!before.rows[0]) throw new NotFoundError('PROJECT_NOT_FOUND', 'Project not found.');
      const result = await transaction.query(
        `UPDATE projects
            SET name = COALESCE($3, name), status = COALESCE($4, status), updated_at = NOW()
          WHERE id = $1 AND studio_id = $2
          RETURNING id, studio_id AS "studioId", client_id AS "clientId", name, status,
                    created_at AS "createdAt", updated_at AS "updatedAt"`,
        [projectId, actor.studioId, name ?? null, input.status ?? null],
      );
      if (!result.rows[0]) throw new NotFoundError('PROJECT_NOT_FOUND', 'Project not found.');
      if (name !== undefined && name !== before.rows[0].name) {
        await this.recordEvent(transaction, actor, projectId, 'project_renamed', null, { from: before.rows[0].name, to: name });
      }
      if (input.status !== undefined && input.status !== before.rows[0].status) {
        await this.recordEvent(transaction, actor, projectId, 'project_status_changed', null, { from: before.rows[0].status, to: input.status });
      }
      return result.rows[0];
    });
  }

  async linkGallery(actor: PhotographerContext, projectId: string, galleryId: string) {
    return inTransaction(this.database, async (transaction) => {
      await this.assertStudioManager(transaction, actor);
      const projectResult = await transaction.query(
        'SELECT id, client_id AS "clientId", status FROM projects WHERE id = $1 AND studio_id = $2 FOR UPDATE',
        [projectId, actor.studioId],
      );
      const project = projectResult.rows[0];
      if (!project) throw new NotFoundError('PROJECT_NOT_FOUND', 'Project not found.');
      if (project.status === 'archived') throw new ConflictError('PROJECT_ARCHIVED', 'Archived projects cannot receive galleries.');

      const galleryResult = await transaction.query(
        `SELECT g.id, g.client_id AS "clientId", g.project_id AS "projectId"
           FROM galleries g
           JOIN studio_members sm ON sm.studio_id = g.studio_id AND sm.user_id = $2
           JOIN gallery_members gm ON gm.gallery_id = g.id AND gm.user_id = $2
          WHERE g.id = $1 AND g.studio_id = $3 AND g.archived_at IS NULL
          FOR UPDATE OF g`,
        [galleryId, actor.userId, actor.studioId],
      );
      const gallery = galleryResult.rows[0];
      if (!gallery) throw new NotFoundError('GALLERY_NOT_FOUND', 'Gallery not found.');
      if (gallery.projectId && gallery.projectId !== projectId) {
        throw new ConflictError('GALLERY_ALREADY_ASSIGNED', 'This gallery already belongs to another project. Unlink it before moving it.');
      }
      if (gallery.clientId !== project.clientId) {
        throw new ConflictError('PROJECT_GALLERY_CLIENT_MISMATCH', 'A project can only contain galleries belonging to its client.');
      }
      const result = await transaction.query(
        'UPDATE galleries SET project_id = $3, updated_at = NOW() WHERE id = $1 AND studio_id = $2 RETURNING id',
        [galleryId, actor.studioId, projectId],
      );
      if (!result.rows[0]) throw new NotFoundError('GALLERY_NOT_FOUND', 'Gallery not found.');
      if (gallery.projectId !== projectId) {
        await this.recordEvent(transaction, actor, projectId, 'gallery_linked', galleryId, {});
      }
      return { projectId, galleryId };
    });
  }

  async unlinkGallery(actor: PhotographerContext, projectId: string, galleryId: string) {
    return inTransaction(this.database, async (transaction) => {
      await this.assertStudioManager(transaction, actor);
      const result = await transaction.query(
        `UPDATE galleries g SET project_id = NULL, updated_at = NOW()
          WHERE g.id = $1 AND g.studio_id = $2 AND g.project_id = $3
            AND EXISTS (SELECT 1 FROM studio_members sm WHERE sm.studio_id = g.studio_id AND sm.user_id = $4)
            AND EXISTS (SELECT 1 FROM gallery_members gm WHERE gm.gallery_id = g.id AND gm.user_id = $4)
          RETURNING g.id`,
        [galleryId, actor.studioId, projectId, actor.userId],
      );
      if (!result.rows[0]) throw new NotFoundError('PROJECT_GALLERY_NOT_FOUND', 'Linked gallery not found in this project.');
      await this.recordEvent(transaction, actor, projectId, 'gallery_unlinked', galleryId, {});
      return { projectId, galleryId, unlinked: true };
    });
  }

  /** Runs inside the caller's transaction so a change and its history commit or fail together. */
  private async recordEvent(
    transaction: Pick<PoolClient, 'query'>,
    actor: PhotographerContext,
    projectId: string,
    eventType: ProjectEventType,
    galleryId: string | null,
    details: Record<string, string>,
  ) {
    await transaction.query(
      `INSERT INTO project_events (id, project_id, studio_id, actor_user_id, event_type, gallery_id, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [this.createId(), projectId, actor.studioId, actor.userId, eventType, galleryId, JSON.stringify(details)],
    );
  }

  private async assertStudioMember(queryable: Pick<Database, 'query'>, actor: PhotographerContext) {
    const result = await queryable.query(
      'SELECT role FROM studio_members WHERE studio_id = $1 AND user_id = $2',
      [actor.studioId, actor.userId],
    );
    if (!result.rows[0]) throw new ForbiddenError('Studio membership is required.');
    return result.rows[0] as { role: string };
  }

  private async assertStudioManager(queryable: Pick<PoolClient, 'query'>, actor: PhotographerContext) {
    const membership = await queryable.query(
      'SELECT role FROM studio_members WHERE studio_id = $1 AND user_id = $2 FOR SHARE',
      [actor.studioId, actor.userId],
    );
    if (!membership.rows[0]) throw new ForbiddenError('Studio membership is required.');
    if (!['owner', 'admin'].includes(membership.rows[0].role)) {
      throw new ForbiddenError('Project management is restricted to studio owners and admins.');
    }
  }

  private validateName(value: string) {
    const name = value.trim();
    if (!name || name.length > 200) throw new ValidationError('INVALID_PROJECT_DATA', 'Project name must be between 1 and 200 characters.');
    return name;
  }

  private validatePagination(page: number, limit: number) {
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new ValidationError('INVALID_PAGINATION', 'page must be >= 1 and limit must be between 1 and 100.');
    }
  }
}
