import { Router } from 'express';
import { z } from 'zod';
import { requirePhotographerAuth, type AuthenticatedRequest } from '../middleware/authentication.js';
import type { ApplicationServices } from '../services/container.js';
import { collectionEnvelope, successEnvelope } from '../utils/response.js';
import { inquirySources } from '../services/catalog-service.js';
import { clientParamSchema, paginationSchema, parseInput, requireJsonBody } from '../http/validation.js';

const contactChannel = z.enum(['none', 'whatsapp', 'email']);
const consentStatus = z.enum(['unknown', 'opted_in', 'opted_out']);
const phoneInput = z.string().trim().max(40)
  .transform((value) => value.replace(/[\s().-]/g, ''))
  .refine((value) => value === '' || /^\+[1-9]\d{1,14}$/.test(value), { message: 'Enter a valid international phone number with its country code, for example +232XXXXXXXX.' })
  .transform((value) => value || undefined);
const phoneUpdateInput = z.string().trim().max(40)
  .transform((value) => value.replace(/[\s().-]/g, ''))
  .refine((value) => value === '' || /^\+[1-9]\d{1,14}$/.test(value), { message: 'Enter a valid international phone number with its country code, for example +232XXXXXXXX.' })
  .transform((value) => value || null);
const createSchema = z.object({ name: z.string().trim().min(1).max(200), email: z.string().trim().email().optional(), phone: phoneInput.optional(), preferredContactChannel: contactChannel.optional(), contactConsentStatus: consentStatus.optional(), contactConsentSource: z.string().trim().max(120).optional(), inquirySource: z.enum(inquirySources).nullable().optional() }).strict();
const updateSchema = z.object({ name: z.string().trim().min(1).max(200).optional(), email: z.union([z.string().trim().email(), z.null()]).optional(), phone: z.union([phoneUpdateInput, z.null()]).optional(), preferredContactChannel: contactChannel.optional(), contactConsentStatus: consentStatus.optional(), contactConsentSource: z.union([z.string().trim().max(120), z.null()]).optional(), inquirySource: z.enum(inquirySources).nullable().optional() }).strict().refine((value) => Object.keys(value).length > 0);

export function clientsRouter(services: ApplicationServices) {
  const router = Router();
  const auth = requirePhotographerAuth(services);
  router.post('/', auth, async (req: AuthenticatedRequest, res, next) => {
    try { requireJsonBody(req.body); const input = parseInput(createSchema, req.body, 'INVALID_CLIENT_DATA'); res.status(201).json(successEnvelope(await services.catalog.createClient(req.user!, input))); }
    catch (error) { next(error); }
  });
  router.get('/', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const page = parseInput(paginationSchema, req.query); const currentPage = page.page ?? 1; const limit = page.limit ?? 20; const result = await services.catalog.listClients(req.user!, currentPage, limit); res.json({ ...collectionEnvelope(result.items), meta: { count: result.items.length, total: result.total, page: currentPage, limit } }); }
    catch (error) { next(error); }
  });
  router.get('/:clientId', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { clientId } = parseInput(clientParamSchema, req.params); res.json(successEnvelope(await services.catalog.getClient(req.user!, clientId))); }
    catch (error) { next(error); }
  });
  router.get('/:clientId/history', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { clientId } = parseInput(clientParamSchema, req.params); res.set('Cache-Control', 'no-store').json(successEnvelope(await services.catalog.getClientHistory(req.user!, clientId))); }
    catch (error) { next(error); }
  });
  router.patch('/:clientId', auth, async (req: AuthenticatedRequest, res, next) => {
    try { const { clientId } = parseInput(clientParamSchema, req.params); requireJsonBody(req.body); const input = parseInput(updateSchema, req.body, 'INVALID_CLIENT_DATA'); res.json(successEnvelope(await services.catalog.updateClient(req.user!, clientId, input))); }
    catch (error) { next(error); }
  });
  return router;
}