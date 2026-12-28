import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { ForbiddenError, UnauthorizedError } from '../errors.js';
import { PHOTOGRAPHER_COOKIE } from '../middleware/authentication.js';
import { parseInput } from '../http/validation.js';
import type { ApplicationServices } from '../services/container.js';
import { successEnvelope } from '../utils/response.js';

const idParam = z.object({ id: z.string().uuid() });

/** Platform operators only. A studio owner or admin is not an operator. */
export function adminRouter(services: ApplicationServices) {
  const router = Router();
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.use(async (req: Request, res: Response, next: NextFunction) => {
    try {
      const token = req.cookies?.[PHOTOGRAPHER_COOKIE];
      if (!token) throw new UnauthorizedError();
      const state = await services.auth.resolveSession(token);
      if (!services.signups.isPlatformAdmin(state.email)) throw new ForbiddenError('Platform operators only.', 'PLATFORM_ADMIN_REQUIRED');
      res.locals.adminEmail = state.email;
      next();
    } catch (error) { next(error); }
  });

  router.get('/signup-applications', async (req, res, next) => {
    try {
      const { status } = parseInput(z.object({ status: z.enum(['pending', 'approved', 'denied']).optional() }).strict(), req.query, 'INVALID_FILTER');
      res.json(successEnvelope(await services.signups.list(status)));
    } catch (error) { next(error); }
  });
  router.post('/signup-applications/:id/approve', async (req, res, next) => {
    try {
      const { id } = parseInput(idParam, req.params, 'INVALID_ID');
      res.json(successEnvelope(await services.signups.approve(id, res.locals.adminEmail)));
    } catch (error) { next(error); }
  });
  router.post('/signup-applications/:id/deny', async (req, res, next) => {
    try {
      const { id } = parseInput(idParam, req.params, 'INVALID_ID');
      res.json(successEnvelope(await services.signups.deny(id, res.locals.adminEmail)));
    } catch (error) { next(error); }
  });
  router.post('/signup-applications/:id/retry-alert', async (req, res, next) => {
    try {
      const { id } = parseInput(idParam, req.params, 'INVALID_ID');
      res.json(successEnvelope(await services.signups.retryApplicationAlerts(id)));
    } catch (error) { next(error); }
  });
  router.post('/signup-applications/:id/resend', async (req, res, next) => {
    try {
      const { id } = parseInput(idParam, req.params, 'INVALID_ID');
      res.json(successEnvelope(await services.signups.resend(id)));
    } catch (error) { next(error); }
  });
  router.post('/invitations', async (req, res, next) => {
    try { res.status(201).json(successEnvelope(await services.signups.invite(req.body, res.locals.adminEmail))); }
    catch (error) { next(error); }
  });
  router.get('/studios', async (_req, res, next) => {
    try { res.json(successEnvelope(await services.signups.listStudios())); }
    catch (error) { next(error); }
  });
  for (const [action, status] of [['suspend', 'suspended'], ['reactivate', 'active']] as const) {
    router.post(`/studios/:id/${action}`, async (req, res, next) => {
      try {
        const { id } = parseInput(idParam, req.params, 'INVALID_ID');
        res.json(successEnvelope(await services.signups.setStudioStatus(id, status)));
      } catch (error) { next(error); }
    });
  }
  return router;
}
