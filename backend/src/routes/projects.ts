import { Router } from 'express';
import { z } from 'zod';
import { requirePhotographerAuth, type AuthenticatedRequest } from '../middleware/authentication.js';
import type { ApplicationServices } from '../services/container.js';
import { collectionEnvelope, successEnvelope } from '../utils/response.js';
import { parseInput, requireJsonBody, uuidSchema } from '../http/validation.js';

const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  clientId: uuidSchema.optional(),
}).strict();

const createSchema = z.object({
  clientId: uuidSchema,
  name: z.string().trim().min(1).max(200),
}).strict();

const updateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  status: z.enum(['active', 'completed', 'archived']).optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

const projectParamSchema = z.object({ projectId: uuidSchema });
const galleryLinkParamSchema = z.object({ projectId: uuidSchema, galleryId: uuidSchema });

export function projectsRouter(services: ApplicationServices) {
  const router = Router();
  const auth = requirePhotographerAuth(services);

  router.post('/', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      requireJsonBody(req.body);
      const input = parseInput(createSchema, req.body, 'INVALID_PROJECT_DATA');
      res.status(201).json(successEnvelope(await services.projects.create(req.user!, input)));
    } catch (error) { next(error); }
  });

  router.get('/', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const query = parseInput(paginationSchema, req.query);
      const result = await services.projects.list(req.user!, query.page, query.limit, query.clientId);
      res.json({ ...collectionEnvelope(result.items), meta: { count: result.items.length, total: result.total, page: query.page, limit: query.limit } });
    } catch (error) { next(error); }
  });

  router.get('/:projectId', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { projectId } = parseInput(projectParamSchema, req.params);
      res.json(successEnvelope(await services.projects.get(req.user!, projectId)));
    } catch (error) { next(error); }
  });

  router.patch('/:projectId', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { projectId } = parseInput(projectParamSchema, req.params);
      requireJsonBody(req.body);
      const input = parseInput(updateSchema, req.body, 'INVALID_PROJECT_DATA');
      res.json(successEnvelope(await services.projects.update(req.user!, projectId, input)));
    } catch (error) { next(error); }
  });

  router.put('/:projectId/galleries/:galleryId', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const params = parseInput(galleryLinkParamSchema, req.params);
      res.json(successEnvelope(await services.projects.linkGallery(req.user!, params.projectId, params.galleryId)));
    } catch (error) { next(error); }
  });

  router.delete('/:projectId/galleries/:galleryId', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const params = parseInput(galleryLinkParamSchema, req.params);
      res.json(successEnvelope(await services.projects.unlinkGallery(req.user!, params.projectId, params.galleryId)));
    } catch (error) { next(error); }
  });

  return router;
}
