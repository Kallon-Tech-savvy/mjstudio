import { env } from '../config/env.js';
import { shareChannels } from '../services/client-access-service.js';
import { inquirySources } from '../services/catalog-service.js';
import { galleryFiltersSchema } from '../services/catalog-filters.js';
import { Router } from 'express';
import { z } from 'zod';
import { requirePhotographerAuth, type AuthenticatedRequest } from '../middleware/authentication.js';
import type { ApplicationServices } from '../services/container.js';
import { collectionEnvelope, successEnvelope } from '../utils/response.js';
import { galleryParamSchema, paginationSchema, parseInput, photoParamSchema, requireJsonBody } from '../http/validation.js';

const phoneInput = z.string().trim().max(40)
  .transform((value) => value.replace(/[\s().-]/g, ''))
  .refine((value) => value === '' || /^\+[1-9]\d{1,14}$/.test(value), { message: 'Enter a valid international phone number with its country code, for example +232XXXXXXXX.' })
  .transform((value) => value || undefined);
const newClientSchema = z.object({ name: z.string().trim().min(1).max(200), email: z.string().trim().email().max(320).optional(), phone: phoneInput.optional(), preferredContactChannel: z.enum(['none', 'whatsapp', 'email']).optional(), contactConsentStatus: z.enum(['unknown', 'opted_in', 'opted_out']).optional(), contactConsentSource: z.string().trim().max(120).optional(), inquirySource: z.enum(inquirySources).optional() }).strict().refine((value) => (value.contactConsentStatus ?? 'unknown') !== 'opted_in' || ((value.preferredContactChannel ?? 'none') !== 'none' && ((value.preferredContactChannel === 'email' && Boolean(value.email)) || (value.preferredContactChannel === 'whatsapp' && Boolean(value.phone)))), { message: 'An opted-in contact needs a preferred channel and matching contact detail.' });
const createSchema = z.object({ requestId: z.string().uuid().optional(), clientId: z.string().uuid().optional(), newClient: newClientSchema.optional(), name: z.string().trim().min(1).max(200), expiresAt: z.string().datetime().nullable().optional() }).strict()
  .refine((value) => (value.clientId !== undefined) !== (value.newClient !== undefined), { message: 'Provide either clientId or newClient.' });
const updateSchema = z.object({ selectionEnabled: z.boolean().optional(), downloadsEnabled: z.boolean().optional(), watermarkEnabled: z.boolean().optional(), selectionLimit: z.number().int().min(1).max(10000).nullable().optional(), name: z.string().trim().min(1).max(200).optional(), expiresAt: z.string().datetime().nullable().optional() }).strict().refine((value) => Object.keys(value).length > 0);
const sendBackSelectionSchema = z.object({ reason: z.string().trim().min(1).max(2000) }).strict();
const rejectEditingRequestSchema = z.object({ reason: z.string().trim().min(1).max(2000) }).strict();
const completeEditingRequestSchema = z.object({ versionId: z.string().uuid() }).strict();

function invitationResponse(credentials: Awaited<ReturnType<ApplicationServices['galleryAccess']['create']>>) {
  if (!env.APP_BASE_URL) return credentials;
  // Configuration is authority for shared links, never the request Host header.
  const link = new URL('/client/access', env.APP_BASE_URL);
  link.searchParams.set('galleryId', credentials.galleryId);
  link.hash = new URLSearchParams({ secret: credentials.secretToken }).toString();
  return { ...credentials, clientAccessUrl: link.toString() };
}

export function galleriesRouter(services: ApplicationServices) {
  const router = Router();
  const auth = requirePhotographerAuth(services);
  router.post('/', auth, async (req: AuthenticatedRequest, res, next) => {
    try { requireJsonBody(req.body); const input = parseInput(createSchema, req.body, 'INVALID_GALLERY_DATA'); res.status(201).json(successEnvelope(await services.galleries.create(req.user!, { ...input, expiresAt: input.expiresAt == null ? input.expiresAt : new Date(input.expiresAt) }))); }
    catch (error) { next(error); }
  });
  router.get('/', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { page, limit, ...filters } = parseInput(paginationSchema.extend(galleryFiltersSchema.shape), req.query);
      const result = await services.catalog.listGalleries(req.user!, page, limit, filters);
      res.json({ ...collectionEnvelope(result.items), meta: { count: result.items.length, total: result.total, page, limit } });
    } catch (error) { next(error); }
  });
  router.get('/:galleryId/selection', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      const gallery = await services.galleries.get(req.user!, galleryId);
      const items = gallery.selectionStatus === 'submitted'
        ? await services.catalog.listSelectedPhotos(req.user!, galleryId)
        : [];
      res.json(successEnvelope({
        id: gallery.selectionStatus === 'submitted' ? galleryId : null,
        status: gallery.selectionStatus ?? null,
        submittedAt: gallery.selectionSubmittedAt ?? null,
        items: items.map((item) => ({
          photoId: item.photoId,
          position: item.position,
          filename: item.filename,
          preview: item.preview,
        })),
      }));
    } catch (error) { next(error); }
  });
  router.post('/:galleryId/selection/approve', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      res.json(successEnvelope(await services.selections.approveSelection(req.user!, galleryId)));
    } catch (error) { next(error); }
  });
  router.post('/:galleryId/selection/send-back', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      requireJsonBody(req.body);
      const input = parseInput(sendBackSelectionSchema, req.body, 'INVALID_SELECTION_SEND_BACK');
      res.json(successEnvelope(await services.selections.sendBackSelection(req.user!, galleryId, input.reason)));
    } catch (error) { next(error); }
  });
  router.get('/:galleryId/editing-requests', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      res.json(collectionEnvelope(await services.editingRequests.listForStudio(req.user!, galleryId)));
    } catch (error) { next(error); }
  });
  router.post('/:galleryId/editing-requests/:requestId/approve', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      const { requestId } = parseInput(z.object({ requestId: z.string().uuid() }), req.params);
      res.json(successEnvelope(await services.editingRequests.approve(req.user!, galleryId, requestId)));
    } catch (error) { next(error); }
  });
  router.post('/:galleryId/editing-requests/:requestId/reject', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      const { requestId } = parseInput(z.object({ requestId: z.string().uuid() }), req.params);
      requireJsonBody(req.body);
      const input = parseInput(rejectEditingRequestSchema, req.body, 'INVALID_EDITING_REQUEST_REJECTION');
      res.json(successEnvelope(await services.editingRequests.reject(req.user!, galleryId, requestId, input.reason)));
    } catch (error) { next(error); }
  });
  router.post('/:galleryId/editing-requests/:requestId/complete', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      const { requestId } = parseInput(z.object({ requestId: z.string().uuid() }), req.params);
      requireJsonBody(req.body);
      const input = parseInput(completeEditingRequestSchema, req.body, 'INVALID_EDITING_REQUEST_COMPLETION');
      res.json(successEnvelope(await services.editingRequests.complete(req.user!, galleryId, requestId, input.versionId)));
    } catch (error) { next(error); }
  });
  router.get('/:galleryId/proofing', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      res.json(collectionEnvelope(await services.proofing.list(req.user!, galleryId)));
    } catch (error) { next(error); }
  });
  router.put('/:galleryId/selected-photos/:photoId/review', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId, photoId } = parseInput(
        z.object({ galleryId: z.string().uuid(), photoId: z.string().uuid() }),
        req.params,
      );
      requireJsonBody(req.body);
      const body = parseInput(
        z.object({
          status: z.enum(['approved', 'needs_revision']),
          note: z.string().trim().max(2000).nullable().optional(),
        }).strict(),
        req.body,
        'INVALID_PROOFING_REVIEW',
      );
      res.json(successEnvelope(await services.proofing.setReview(req.user!, galleryId, photoId, body.status, body.note)));
    } catch (error) { next(error); }
  });
  router.get('/:galleryId', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); res.json(successEnvelope(await services.galleries.get(req.user!, galleryId))); }
    catch (error) { next(error); }
  });
  router.get('/:galleryId/feedback', auth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const { galleryId } = parseInput(galleryParamSchema, req.params);
    const feedback = await services.feedback.listForStudio(req.user!, galleryId);
    res.json(successEnvelope(feedback));
  } catch (error) {
    next(error);
  }
});
  router.patch('/:galleryId', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params); requireJsonBody(req.body);
      const value = parseInput(updateSchema, req.body, 'INVALID_GALLERY_DATA');
      res.json(successEnvelope(await services.galleries.update(req.user!, galleryId, { ...value, expiresAt: value.expiresAt === undefined ? undefined : value.expiresAt === null ? null : new Date(value.expiresAt) })));
    } catch (error) { next(error); }
  });
  router.get('/:galleryId/members', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); res.json(collectionEnvelope(await services.galleryMembers.list(req.user!, galleryId))); }
    catch (error) { next(error); }
  });
  router.post('/:galleryId/members', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); requireJsonBody(req.body); res.status(201).json(successEnvelope(await services.galleryMembers.grant(req.user!, galleryId, req.body))); }
    catch (error) { next(error); }
  });
  router.patch('/:galleryId/members/:userId', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId, userId } = parseInput(galleryParamSchema.extend({ userId: z.string().uuid() }), req.params);
      requireJsonBody(req.body);
      res.json(successEnvelope(await services.galleryMembers.changeRole(req.user!, galleryId, userId, req.body)));
    } catch (error) { next(error); }
  });
  router.delete('/:galleryId/members/:userId', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId, userId } = parseInput(galleryParamSchema.extend({ userId: z.string().uuid() }), req.params);
      res.json(successEnvelope(await services.galleryMembers.remove(req.user!, galleryId, userId)));
    } catch (error) { next(error); }
  });
  router.post('/:galleryId/publish', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); res.json(successEnvelope(await services.galleries.publish(req.user!, galleryId))); }
    catch (error) { next(error); }
  });
  router.post('/:galleryId/archive', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); res.json(successEnvelope(await services.galleries.archive(req.user!, galleryId))); }
    catch (error) { next(error); }
  });
  router.post('/:galleryId/access', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params); requireJsonBody(req.body);
      const body = parseInput(z.object({ permission: z.enum(['view', 'view_download']), expiresAt: z.string().datetime().nullable().optional() }).strict(), req.body, 'INVALID_GALLERY_ACCESS');
      res.set('Cache-Control', 'no-store').status(201).json(successEnvelope(invitationResponse(await services.galleryAccess.create(req.user!, galleryId, { permission: body.permission, expiresAt: body.expiresAt == null ? body.expiresAt : new Date(body.expiresAt) }))));
    } catch (error) { next(error); }
  });
  router.get('/:galleryId/access', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); const result = await services.galleryAccess.get(req.user!, galleryId); res.json(collectionEnvelope(result)); }
    catch (error) { next(error); }
  });
  router.post('/:galleryId/access/reset', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params); requireJsonBody(req.body);
      await services.rateLimits.assertAllowed(`access-reset:${req.user!.userId}:${req.ip}`, 'access-reset');
      const body = parseInput(z.object({ permission: z.enum(['view', 'view_download']), expiresAt: z.string().datetime().nullable().optional() }).strict(), req.body, 'INVALID_GALLERY_ACCESS');
      res.set('Cache-Control', 'no-store').json(successEnvelope(invitationResponse(await services.galleryAccess.reset(req.user!, galleryId, body.permission, body.expiresAt == null ? body.expiresAt : new Date(body.expiresAt)))));
    } catch (error) { next(error); }
  });
  router.get('/:galleryId/access/history', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); res.set('Cache-Control', 'no-store').json(collectionEnvelope(await services.galleryAccess.history(req.user!, galleryId))); }
    catch (error) { next(error); }
  });
  router.get('/:galleryId/access/downloads', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); res.set('Cache-Control', 'no-store').json(successEnvelope(await services.galleryAccess.downloadSummary(req.user!, galleryId))); }
    catch (error) { next(error); }
  });
  router.get('/:galleryId/access/download-history', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); res.set('Cache-Control', 'no-store').json(collectionEnvelope(await services.galleryAccess.downloadHistory(req.user!, galleryId))); }
    catch (error) { next(error); }
  });
  router.post('/:galleryId/access/shared', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params); requireJsonBody(req.body);
      const body = parseInput(z.object({ channel: z.enum(shareChannels) }).strict(), req.body, 'INVALID_GALLERY_ACCESS');
      res.set('Cache-Control', 'no-store').json(successEnvelope(await services.galleryAccess.recordShare(req.user!, galleryId, body.channel)));
    } catch (error) { next(error); }
  });
  router.post('/:galleryId/access/revoke', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); res.json(successEnvelope(await services.galleryAccess.revoke(req.user!, galleryId))); }
    catch (error) { next(error); }
  });
  router.post('/:galleryId/access/resend', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      await services.rateLimits.assertAllowed(`access-reset:${req.user!.userId}:${req.ip}`, 'access-reset');
      res.set('Cache-Control', 'no-store').json(successEnvelope(await services.galleryAccess.resend(req.user!, galleryId)));
    } catch (error) { next(error); }
  });

  router.get('/:galleryId/portfolio-consent', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { galleryId } = parseInput(galleryParamSchema, req.params); res.set('Cache-Control', 'no-store').json(collectionEnvelope(await services.portfolioConsent.listForStudio(req.user!, galleryId))); }
    catch (error) { next(error); }
  });
  router.delete('/:galleryId/portfolio-consent/:photoId', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      const { photoId } = parseInput(photoParamSchema, req.params);
      res.set('Cache-Control', 'no-store').json(successEnvelope(await services.portfolioConsent.withdrawForStudio(req.user!, galleryId, photoId)));
    } catch (error) { next(error); }
  });
  router.get('/:galleryId/delivery', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      res.json(successEnvelope(await services.delivery.getDelivery(req.user!, galleryId)));
    } catch (error) { next(error); }
  });
  router.post('/:galleryId/delivery/prepare', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      res.json(successEnvelope(await services.delivery.prepareDelivery(req.user!, galleryId)));
    } catch (error) { next(error); }
  });
  router.post('/:galleryId/delivery/release', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const { galleryId } = parseInput(galleryParamSchema, req.params);
      res.json(successEnvelope(await services.delivery.releaseDelivery(req.user!, galleryId)));
    } catch (error) { next(error); }
  });
  return router;
}