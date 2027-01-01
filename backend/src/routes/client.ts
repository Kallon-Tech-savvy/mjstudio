import { clientPhotoFiltersSchema } from '../services/catalog-filters.js';
import { Router } from 'express';
import { z } from 'zod';
import { CLIENT_COOKIE, clientCookieName, clientCookiePath, clientRequestToken, requireClientAuth, type AuthenticatedRequest } from '../middleware/authentication.js';
import type { ApplicationServices } from '../services/container.js';
import { collectionEnvelope, successEnvelope } from '../utils/response.js';
import { galleryParamSchema, paginationSchema, parseInput, photoParamSchema, requireJsonBody } from '../http/validation.js';
import { NotFoundError } from '../errors.js';

const accessSchema = z.object({ secret: z.string().min(32).max(256), pin: z.string().regex(/^\d{6}$/) }).strict();
const selectionSchema = z.object({ selected: z.boolean() }).strict();
const feedbackSchema = z.object({ message: z.string().trim().min(1).max(5000) }).strict();
const editingRequestSchema = z.object({
  message: z.string().trim().min(1).max(5000),
  requestType: z.enum(['note', 'review', 'retouch']).optional(),
}).strict();

export function clientRouter(services: ApplicationServices) {
  const router = Router();
  const auth = requireClientAuth(services);

  router.post('/access/verify', async (req, res, next) => {
    try {
      requireJsonBody(req.body);
      const input = parseInput(accessSchema, req.body, 'INVALID_GALLERY_ACCESS');
      const abuseKey = req.ip || 'unknown';
      const session = await services.clientSessions.create(input.secret, input.pin, `${abuseKey}:${input.secret}`);
      res.cookie(clientCookieName(session.galleryId), session.sessionToken, { httpOnly: true, secure: true, sameSite: 'lax', path: clientCookiePath(session.galleryId), expires: session.expiresAt });
      res.status(201).json(successEnvelope({ authenticated: true, galleryId: session.galleryId, expiresAt: session.expiresAt }));
    } catch (error) {
      if (error instanceof Error && 'code' in error && ['FORBIDDEN', 'INVALID_GALLERY_ACCESS'].includes((error as { code: string }).code)) {
        next(new NotFoundError('INVALID_GALLERY_ACCESS', 'Gallery access could not be verified.'));
        return;
      }
      next(error);
    }
  });

  router.post('/logout', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const token = req.cookies?.[CLIENT_COOKIE]; if (token) await services.clientSessions.revoke(req.client!.clientSessionId, token); res.clearCookie(CLIENT_COOKIE, { httpOnly: true, secure: true, sameSite: 'lax', path: '/api/client' }); res.status(204).send(); }
    catch (error) { next(error); }
  });

  router.post('/galleries/:galleryId/logout', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      await services.clientSessions.assertGallery(req.client!, galleryId);
      await services.clientSessions.revoke(req.client!.clientSessionId, clientRequestToken(req));
      res.clearCookie(clientCookieName(galleryId), { httpOnly: true, secure: true, sameSite: 'lax', path: clientCookiePath(galleryId) });
      res.status(204).send();
    } catch (error) { next(error); }
  });

  router.get('/galleries/:galleryId', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); await services.clientSessions.assertGallery(req.client!, galleryId); res.json(successEnvelope(await services.catalog.getClientGallery(req.client!, galleryId))); }
    catch (error) { next(error); }
  });
  router.get('/galleries/:galleryId/photos/:photoId/representation/:derivative', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      const { photoId } = parseInput(photoParamSchema, req.params);
      const { derivative } = parseInput(z.object({ derivative: z.enum(['thumbnail', 'preview']) }).strict(), { derivative: req.params.derivative });
      await services.clientSessions.assertGallery(req.client!, galleryId);
      const representation = await services.clientPhotoRepresentations.read(req.client!, galleryId, photoId, derivative);
      res.set({
        'Cache-Control': 'private, no-store',
        'Content-Disposition': 'inline',
        'Content-Length': String(representation.body.length),
        'Content-Type': representation.mimeType,
        'X-Content-Type-Options': 'nosniff',
      });
      res.status(200).send(representation.body);
    } catch (error) { next(error); }
  });

  router.get('/galleries/:galleryId/photos/:photoId', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      const { photoId } = parseInput(photoParamSchema, req.params);
      await services.clientSessions.assertGallery(req.client!, galleryId);
      const photo = await services.catalog.getClientPhoto(req.client!, galleryId, photoId);
      res.json(successEnvelope(photo));
    } catch (error) { next(error); }
  });
  router.get('/galleries/:galleryId/selection', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); await services.clientSessions.assertGallery(req.client!, galleryId); res.json(successEnvelope(await services.selections.getSelection(req.client!))); }
    catch (error) { next(error); }
  });
  router.get('/galleries/:galleryId/photos', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      const { page, limit, ...filters } = parseInput(paginationSchema.extend(clientPhotoFiltersSchema.shape), req.query);
      await services.clientSessions.assertGallery(req.client!, galleryId);
      const result = await services.catalog.listClientPhotos(req.client!, galleryId, page, limit, filters);
      res.json({ ...collectionEnvelope(result.items), meta: { count: result.items.length, total: result.total, page, limit } });
    } catch (error) { next(error); }
  });
  router.put('/galleries/:galleryId/photos/:photoId/selection', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); const { photoId } = parseInput(photoParamSchema, req.params); requireJsonBody(req.body); const { selected } = parseInput(selectionSchema, req.body, 'INVALID_SELECTION'); await services.clientSessions.assertGallery(req.client!, galleryId); res.json(successEnvelope(await services.selections.setSelection(req.client!, photoId, selected))); }
    catch (error) { next(error); }
  });
  router.post('/galleries/:galleryId/selection/submit', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      await services.clientSessions.assertGallery(req.client!, galleryId);
      res.json(successEnvelope(await services.selections.submitSelection(req.client!)));
    } catch (error) { next(error); }
  });

  router.post('/galleries/:galleryId/selection/reopen', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      await services.clientSessions.assertGallery(req.client!, galleryId);
      res.json(successEnvelope(await services.selections.reopenSelection(req.client!)));
    } catch (error) { next(error); }
  });

  router.post('/galleries/:galleryId/photos/:photoId/download', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); const { photoId } = parseInput(photoParamSchema, req.params); await services.rateLimits.assertAllowed(`download:${req.client!.clientSessionId}:${req.ip}`, 'download'); await services.clientSessions.assertGallery(req.client!, galleryId); const capability = await services.downloads.create(req.client!, photoId); res.json(successEnvelope({ download_url: capability.url, expires_at: capability.expiresAt })); }
    catch (error) { next(error); }
  });
  router.post('/galleries/:galleryId/feedback', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); requireJsonBody(req.body); const { message } = parseInput(feedbackSchema, req.body, 'INVALID_FEEDBACK'); await services.rateLimits.assertAllowed(`feedback:${req.client!.clientSessionId}:${req.ip}`, 'feedback'); await services.clientSessions.assertGallery(req.client!, galleryId); res.status(201).json(successEnvelope(await services.feedback.createGalleryFeedback(req.client!, message))); }
    catch (error) { next(error); }
  });
  router.post('/galleries/:galleryId/photos/:photoId/feedback', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); const { photoId } = parseInput(photoParamSchema, req.params); requireJsonBody(req.body); const { message, requestType } = parseInput(feedbackSchema.extend({ requestType: z.enum(['note', 'review', 'retouch']).optional() }), req.body, 'INVALID_FEEDBACK'); await services.rateLimits.assertAllowed(`feedback:${req.client!.clientSessionId}:${req.ip}`, 'feedback'); await services.clientSessions.assertGallery(req.client!, galleryId); res.status(201).json(successEnvelope(await services.feedback.createPhotoFeedback(req.client!, photoId, message, requestType))); }
    catch (error) { next(error); }
  });

  router.post('/galleries/:galleryId/photos/:photoId/editing-requests', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      const { photoId } = parseInput(photoParamSchema, req.params);
      requireJsonBody(req.body);
      const input = parseInput(editingRequestSchema, req.body, 'INVALID_EDITING_REQUEST');
      await services.clientSessions.assertGallery(req.client!, galleryId);
      res.status(201).json(successEnvelope(await services.editingRequests.submit(
        req.client!, photoId, input.message, input.requestType ?? 'retouch',
      )));
    } catch (error) { next(error); }
  });

  router.get('/galleries/:galleryId/editing-requests', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      await services.clientSessions.assertGallery(req.client!, galleryId);
      res.json(collectionEnvelope(await services.editingRequests.listForClient(req.client!, galleryId)));
    } catch (error) { next(error); }
  });

  router.get('/galleries/:galleryId/portfolio-consent', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      await services.clientSessions.assertGallery(req.client!, galleryId);
      res.set('Cache-Control', 'no-store').json(collectionEnvelope(await services.portfolioConsent.listForClient(req.client!)));
    } catch (error) { next(error); }
  });
  router.put('/galleries/:galleryId/photos/:photoId/portfolio-consent', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      const { photoId } = parseInput(photoParamSchema, req.params);
      requireJsonBody(req.body);
      const { approved } = parseInput(z.object({ approved: z.boolean() }).strict(), req.body, 'INVALID_PORTFOLIO_CONSENT');
      await services.clientSessions.assertGallery(req.client!, galleryId);
      res.set('Cache-Control', 'no-store').json(successEnvelope(await services.portfolioConsent.setForClient(req.client!, photoId, approved)));
    } catch (error) { next(error); }
  });
  router.get('/galleries/:galleryId/delivery', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      await services.clientSessions.assertGallery(req.client!, galleryId);
      res.json(successEnvelope(await services.delivery.getClientDelivery(req.client!, galleryId)));
    } catch (error) { next(error); }
  });
  return router;
}