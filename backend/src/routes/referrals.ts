import { Router } from 'express';
import { z } from 'zod';
import { requirePhotographerAuth, type AuthenticatedRequest } from '../middleware/authentication.js';
import type { ApplicationServices } from '../services/container.js';
import { inquirySources } from '../services/catalog-service.js';
import { collectionEnvelope, successEnvelope } from '../utils/response.js';
import { parseInput, requireJsonBody } from '../http/validation.js';

const codeSchema = z.object({ code: z.string().regex(/^[A-Za-z0-9_-]{10,32}$/) });
const rangeSchema = z.object({ range: z.enum(['30', '90', '365']).transform(Number).optional().transform((v) => v ?? null) }).strict();
const linkParam = z.object({ linkId: z.string().uuid() });
const createSchema = z.object({ name: z.string().trim().min(1).max(80), source: z.enum(inquirySources) }).strict();
const inquirySchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().email().max(320).optional().or(z.literal('')),
  phone: z.string().trim().max(40).optional(),
  message: z.string().trim().max(2000).optional(),
  website: z.string().max(200).optional(), // honeypot: real visitors never see or fill it
}).strict();

/** Studio side: manage referral links and read inquiries (owner/admin). */
export function referralsRouter(services: ApplicationServices) {
  const router = Router();
  const auth = requirePhotographerAuth(services);
  router.get('/links', auth, async (req: AuthenticatedRequest, res, next) => {
    try { res.set('Cache-Control', 'no-store').json(collectionEnvelope(await services.referrals.listLinks(req.user!))); }
    catch (error) { next(error); }
  });
  router.post('/links', auth, async (req: AuthenticatedRequest, res, next) => {
    try {
      requireJsonBody(req.body);
      const input = parseInput(createSchema, req.body, 'INVALID_REFERRAL_LINK');
      res.status(201).set('Cache-Control', 'no-store').json(successEnvelope(await services.referrals.createLink(req.user!, input)));
    } catch (error) { next(error); }
  });
  router.delete('/links/:linkId', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { linkId } = parseInput(linkParam, req.params); res.set('Cache-Control', 'no-store').json(successEnvelope(await services.referrals.revokeLink(req.user!, linkId))); }
    catch (error) { next(error); }
  });
  router.get('/analytics', auth, async (req: AuthenticatedRequest, res, next) => {
    try { res.set('Cache-Control', 'no-store').json(successEnvelope(await services.referrals.analytics(req.user!, parseInput(rangeSchema, req.query, 'INVALID_RANGE').range))); }
    catch (error) { next(error); }
  });
  router.get('/inquiries', auth, async (req: AuthenticatedRequest, res, next) => {
    try { res.set('Cache-Control', 'no-store').json(collectionEnvelope(await services.referrals.listInquiries(req.user!))); }
    catch (error) { next(error); }
  });
  router.delete('/inquiries/:inquiryId', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { inquiryId } = parseInput(z.object({ inquiryId: z.string().uuid() }), req.params); res.set('Cache-Control', 'no-store').json(successEnvelope(await services.referrals.removeInquiry(req.user!, inquiryId))); }
    catch (error) { next(error); }
  });
  return router;
}

/** Public side: view the form's studio name and submit an inquiry. Nothing else. */
export function publicInquiryRouter(services: ApplicationServices) {
  const router = Router();
  router.get('/inquiry/:code', async (req, res, next) => {
    try {
      const { code } = parseInput(codeSchema, req.params, 'REFERRAL_LINK_NOT_FOUND');
      await services.rateLimits.assertAllowed(`public-inquiry-view:${req.ip}`, 'public-inquiry-view');
      res.set('Cache-Control', 'no-store').json(successEnvelope(await services.referrals.inspect(code)));
    } catch (error) { next(error); }
  });
  router.post('/inquiry/:code', async (req, res, next) => {
    try {
      const { code } = parseInput(codeSchema, req.params, 'REFERRAL_LINK_NOT_FOUND');
      requireJsonBody(req.body);
      await services.rateLimits.assertAllowed(`public-inquiry:${req.ip}:${code}`, 'public-inquiry');
      await services.rateLimits.assertAllowed(`public-inquiry-link:${code}`, 'public-inquiry-link');
      const { website, ...input } = parseInput(inquirySchema, req.body, 'INVALID_INQUIRY');
      // A filled honeypot is a bot: answer as if it worked, store nothing.
      if (website) { res.status(201).set('Cache-Control', 'no-store').json(successEnvelope({ received: true })); return; }
      res.status(201).set('Cache-Control', 'no-store').json(successEnvelope(await services.referrals.submit(code, input)));
    } catch (error) { next(error); }
  });
  return router;
}
