import { photoFiltersSchema } from '../services/catalog-filters.js';
import { Router } from 'express';
import { z } from 'zod';
import { requirePhotographerAuth, type AuthenticatedRequest } from '../middleware/authentication.js';
import type { ApplicationServices } from '../services/container.js';
import { collectionEnvelope, successEnvelope } from '../utils/response.js';
import { galleryParamSchema, paginationSchema, parseInput, photoParamSchema, requireJsonBody } from '../http/validation.js';

const createSchema = z.object({ filename: z.string().trim().min(1).max(255), mimeType: z.string().trim().regex(/^image\/[a-z0-9.+-]+$/i).max(150), fileSize: z.number().int().min(1).max(50 * 1024 * 1024).optional(), contentHash: z.string().regex(/^[0-9a-f]{64}$/i).optional() }).strict();
const updateSchema = z.object({ filename: z.string().trim().min(1).max(255) }).strict();
const reorderSchema = z.object({ photoIds: z.array(z.string().uuid()).min(1).max(500) }).strict();

export function photosRouter(services: ApplicationServices) {
  const router = Router();
  const auth = requirePhotographerAuth(services);
  router.post('/galleries/:galleryId/photos', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); requireJsonBody(req.body); const input = parseInput(createSchema, req.body, 'INVALID_PHOTO_DATA'); const created = await services.photos.create(req.user!, galleryId, input); res.status('duplicate' in created ? 200 : 201).json(successEnvelope(created)); }
    catch (error) { next(error); }
  });
  router.get('/galleries/:galleryId/selected-photos', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      res.json(successEnvelope(await services.catalog.listSelectedPhotos(req.user!, galleryId)));
    } catch (error) { next(error); }
  });
  router.get('/galleries/:galleryId/photos', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      const { page, limit, ...filters } = parseInput(paginationSchema.extend(photoFiltersSchema.shape), req.query);
      const result = await services.photos.list(req.user!, galleryId, page, limit, filters);
      res.json({ ...collectionEnvelope(result.items), meta: { count: result.items.length, total: result.total, page, limit } });
    } catch (error) { next(error); }
  });
  router.put('/galleries/:galleryId/photos/reorder', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); requireJsonBody(req.body); const { photoIds } = parseInput(reorderSchema, req.body, 'INVALID_PHOTO_ORDER'); res.json(successEnvelope({ photoIds: await services.photos.reorder(req.user!, galleryId, photoIds) })); }
    catch (error) { next(error); }
  });
  router.get('/photos/:photoId', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { photoId } = parseInput(photoParamSchema, req.params); const galleryId = await services.photos.resolveGalleryId(req.user!, photoId); res.json(successEnvelope(await services.photos.get(req.user!, galleryId, photoId))); }
    catch (error) { next(error); }
  });
  router.patch('/photos/:photoId', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { photoId } = parseInput(photoParamSchema, req.params); requireJsonBody(req.body); const input = parseInput(updateSchema, req.body, 'INVALID_PHOTO_DATA'); const galleryId = await services.photos.resolveGalleryId(req.user!, photoId); res.json(successEnvelope(await services.photos.update(req.user!, galleryId, photoId, input))); }
    catch (error) { next(error); }
  });
  router.delete('/photos/:photoId', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { photoId } = parseInput(photoParamSchema, req.params); const galleryId = await services.photos.resolveGalleryId(req.user!, photoId); await services.photos.delete(req.user!, galleryId, photoId); res.status(204).send(); }
    catch (error) { next(error); }
  });
  router.post('/photos/:photoId/upload-complete', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { photoId } = parseInput(photoParamSchema, req.params); const galleryId = await services.photos.resolveGalleryId(req.user!, photoId); res.json(successEnvelope(await services.photos.uploadComplete(req.user!, galleryId, photoId))); }
    catch (error) { next(error); }
  });
  router.post('/photos/:photoId/final', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { photoId } = parseInput(photoParamSchema, req.params); const galleryId = await services.photos.resolveGalleryId(req.user!, photoId); res.status(201).json(successEnvelope(await services.photos.createFinal(req.user!, galleryId, photoId, { mimeType: String(req.body?.mimeType ?? ''), fileSize: Number.isSafeInteger(req.body?.fileSize) && req.body.fileSize > 0 ? req.body.fileSize : undefined }))); }
    catch (error) { next(error); }
  });
  router.post('/photos/:photoId/final/upload-complete', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { photoId } = parseInput(photoParamSchema, req.params); const galleryId = await services.photos.resolveGalleryId(req.user!, photoId); res.json(successEnvelope(await services.photos.completeFinal(req.user!, galleryId, photoId))); }
    catch (error) { next(error); }
  });
  router.post('/photos/:photoId/revisions', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { photoId } = parseInput(photoParamSchema, req.params);
      const galleryId = await services.photos.resolveGalleryId(req.user!, photoId);
      requireJsonBody(req.body);
      const input = parseInput(z.object({
        editingRequestId: z.string().uuid(),
        mimeType: z.string().trim().min(1),
        fileSize: z.number().int().positive().optional(),
      }).strict(), req.body, 'INVALID_REVISION_DATA');
      res.status(201).json(successEnvelope(await services.photos.createRevision(
        req.user!, galleryId, photoId, input,
      )));
    } catch (error) { next(error); }
  });
  router.post('/photos/:photoId/revisions/:versionId/upload-complete', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { photoId, versionId } = parseInput(z.object({
        photoId: z.string().uuid(),
        versionId: z.string().uuid(),
      }), req.params);
      const galleryId = await services.photos.resolveGalleryId(req.user!, photoId);
      requireJsonBody(req.body);
      const input = parseInput(z.object({ editingRequestId: z.string().uuid() }).strict(), req.body, 'INVALID_REVISION_COMPLETION');
      res.json(successEnvelope(await services.photos.completeRevision(
        req.user!, galleryId, photoId, { editingRequestId: input.editingRequestId, versionId },
      )));
    } catch (error) { next(error); }
  });
  router.delete('/photos/:photoId/final/upload', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { photoId } = parseInput(photoParamSchema, req.params); const galleryId = await services.photos.resolveGalleryId(req.user!, photoId); res.json(successEnvelope(await services.photos.cancelFinalUpload(req.user!, galleryId, photoId))); }
    catch (error) { next(error); }
  });
  return router;
}