import { Router } from 'express';
import { requirePhotographerAuth, type AuthenticatedRequest } from '../middleware/authentication.js';
import type { ApplicationServices } from '../services/container.js';
import { collectionEnvelope, successEnvelope } from '../utils/response.js';
import { parseInput, requireJsonBody } from '../http/validation.js';
import { z } from 'zod';

const pageSchema = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) });
const updateStudioSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    defaultSelectionEnabled: z.boolean().optional(),
    defaultDownloadsEnabled: z.boolean().optional(),
    defaultLinkExpiryDays: z.number().int().min(1).max(365).nullable().optional(),
    defaultContactCountryCode: z
      .string()
      .trim()
      .regex(/^\+[1-9]\d{0,3}$/, 'Enter a valid country calling code starting with +.')
      .optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one studio setting is required.',
  });

export function studioRouter(services: ApplicationServices) {
  const router = Router();
  const auth = requirePhotographerAuth(services);
  router.get('/', auth, async (req: AuthenticatedRequest, res, next) => {
    try { res.json(successEnvelope(await services.catalog.getStudioSummary(req.user!))); }
    catch (error) { next(error); }
  });
  router.patch('/', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      requireJsonBody(req.body);
      const input = parseInput(updateStudioSchema, req.body, 'INVALID_STUDIO_SETTINGS');
      res.json(successEnvelope(await services.catalog.updateStudioSettings(req.user!, input)));
    } catch (error) { next(error); }
  });
  router.post('/access/revoke-all', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      requireJsonBody(req.body);
      parseInput(z.object({ confirm: z.literal('revoke-all') }).strict(), req.body, 'INVALID_GALLERY_ACCESS');
      res.set('Cache-Control', 'no-store').json(successEnvelope(await services.galleryAccess.revokeAllForStudio(req.user!)));
    } catch (error) { next(error); }
  });
  router.get('/members', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const query = pageSchema.parse(req.query);
      const result = await services.catalog.listStudioMembers(req.user!, query.page, query.limit);
      res.json({ ...collectionEnvelope(result.items), meta: { count: result.items.length, total: result.total, page: query.page, limit: query.limit } });
    } catch (error) { next(error); }
  });
  router.get('/invitations', auth, async (req: AuthenticatedRequest, res, next) => {
    try { res.json(collectionEnvelope(await services.invitations.list(req.user!))); }
    catch (error) { next(error); }
  });
  router.post('/invitations', auth, async (req: AuthenticatedRequest, res, next) => {
    try { res.status(201).json(successEnvelope(await services.invitations.create(req.user!, req.body))); }
    catch (error) { next(error); }
  });
  router.delete('/invitations/:invitationId', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const invitationId = z.string().uuid().parse(req.params.invitationId);
      res.json(successEnvelope(await services.invitations.revoke(req.user!, invitationId)));
    } catch (error) { next(error); }
  });
  return router;
}
