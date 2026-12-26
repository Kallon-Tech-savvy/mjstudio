import { accountEmailSchema, accountTokenSchema, newPasswordSchema, signupDetailsSchema } from '../services/account-service.js';
import { parseInput } from '../http/validation.js';
import { Router } from 'express';
import { z } from 'zod';
import { UnauthorizedError, ValidationError } from '../errors.js';
import { PHOTOGRAPHER_COOKIE, requirePhotographerAuth, type AuthenticatedRequest } from '../middleware/authentication.js';
import type { ApplicationServices } from '../services/container.js';
import { successEnvelope } from '../utils/response.js';

const loginSchema = z.object({
  email: z.string().trim().email({ message: 'Email is required.' }),
  rememberMe: z.boolean().default(false),
  password: z.string().min(8, 'Password must be at least 8 characters long.'),
});

export function validateLoginPayload(input: unknown) {
  const parsed = loginSchema.safeParse(input);

  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? 'Invalid credentials.';
    throw new ValidationError('INVALID_CREDENTIALS', message);
  }

  return parsed.data;
}

export function authRouter(services: ApplicationServices) {
  const router = Router();
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  for (const [path, purpose] of [['/account/request','signup'],['/password/request','password_reset']] as const) {
    router.post(path, async (req, res, next) => {
      try {
        const { email } = parseInput(z.object({ email: accountEmailSchema }).strict(), req.body, 'INVALID_ACCOUNT_DETAILS');
        await services.rateLimits.assertAllowed(`account-request:${req.ip}`, 'account-request');
        res.status(202).json(successEnvelope(await services.accounts.request(email, purpose)));
      } catch (error) { next(error); }
    });
  }
  router.post('/signup/apply', async (req, res, next) => {
    try {
      await services.rateLimits.assertAllowed(`account-request:${req.ip}`, 'account-request');
      res.status(202).json(successEnvelope(await services.signups.apply(req.body)));
    } catch (error) { next(error); }
  });
  router.post('/account/inspect', async (req, res, next) => {
    try {
      const { token, purpose } = parseInput(z.object({ token: accountTokenSchema, purpose: z.enum(['signup','password_reset']) }).strict(), req.body, 'ACCOUNT_LINK_INVALID');
      await services.rateLimits.assertAllowed(`account-action:${req.ip}`, 'account-action');
      res.json(successEnvelope(await services.accounts.inspect(token, purpose)));
    } catch (error) { next(error); }
  });
  router.post('/account/complete', async (req, res, next) => {
    try {
      const input = parseInput(signupDetailsSchema, req.body, 'INVALID_ACCOUNT_DETAILS');
      await services.rateLimits.assertAllowed(`account-action:${req.ip}`, 'account-action');
      res.status(201).json(successEnvelope(await services.accounts.create(input)));
    } catch (error) { next(error); }
  });
  router.post('/invitation/inspect', async (req, res, next) => {
    try {
      const { token } = parseInput(z.object({ token: accountTokenSchema }).strict(), req.body, 'INVITATION_INVALID');
      await services.rateLimits.assertAllowed(`account-action:${req.ip}`, 'account-action');
      res.json(successEnvelope(await services.invitations.inspect(token)));
    } catch (error) { next(error); }
  });
  router.post('/invitation/accept', async (req, res, next) => {
    try {
      await services.rateLimits.assertAllowed(`account-action:${req.ip}`, 'account-action');
      res.status(201).json(successEnvelope(await services.invitations.accept(req.body)));
    } catch (error) { next(error); }
  });
  router.post('/password/reset', async (req, res, next) => {
    try {
      const { token, password } = parseInput(z.object({ token: accountTokenSchema, password: newPasswordSchema }).strict(), req.body, 'INVALID_ACCOUNT_DETAILS');
      await services.rateLimits.assertAllowed(`account-action:${req.ip}`, 'account-action');
      const result = await services.accounts.resetPassword(token, password);
      res.clearCookie(PHOTOGRAPHER_COOKIE, { httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
      res.json(successEnvelope(result));
    } catch (error) { next(error); }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const payload = validateLoginPayload(req.body);
      await services.rateLimits.assertAllowed(`login:${req.ip}`, 'login');
      const result = await services.auth.login(payload.email, payload.password, payload.rememberMe);
      res.cookie(PHOTOGRAPHER_COOKIE, result.sessionToken, {
        httpOnly: true, secure: true, sameSite: 'lax', path: '/', ...(payload.rememberMe ? { expires: result.expiresAt, maxAge: 7 * 24 * 60 * 60 * 1000 } : {}),
      });
      const { state } = result;
      const active = state.activeStudio;
      res.status(200).json(successEnvelope({
        user: { userId: state.userId, email: state.email, displayName: state.displayName, studioId: active?.studioId ?? null, role: active?.role ?? null },
        authenticated: true,
        studios: state.studios,
        selectionRequired: !active,
        isPlatformAdmin: services.signups.isPlatformAdmin(state.email),
      }));
    } catch (error) { next(error); }
  });

  router.post('/logout', async (req, res, next) => {
    try {
      const token = req.cookies?.[PHOTOGRAPHER_COOKIE];
      if (token) await services.auth.logout(token);
      res.clearCookie(PHOTOGRAPHER_COOKIE, { httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
      res.status(204).send();
    } catch (error) { next(error); }
  });

  router.get('/me', async (req, res, next) => {
    try {
      const token = req.cookies?.[PHOTOGRAPHER_COOKIE];
      if (!token) { res.json(successEnvelope({ user: null, authenticated: false, studios: [], selectionRequired: false })); return; }
      const state = await services.auth.resolveSession(token);
      const active = state.activeStudio;
      res.json(successEnvelope({
        user: { userId: state.userId, email: state.email, displayName: state.displayName, studioId: active?.studioId ?? null, role: active?.role ?? null },
        authenticated: true,
        studios: state.studios,
        selectionRequired: !active,
        isPlatformAdmin: services.signups.isPlatformAdmin(state.email),
      }));
    } catch (error) { next(error); }
  });

  router.patch('/me', async (req, res, next) => {
    try {
      const token = req.cookies?.[PHOTOGRAPHER_COOKIE];
      if (!token) throw new UnauthorizedError();
      const { displayName } = parseInput(z.object({ displayName: z.string().trim().min(1).max(100) }).strict(), req.body, 'INVALID_DISPLAY_NAME');
      res.json(successEnvelope(await services.auth.updateDisplayName(token, displayName)));
    } catch (error) { next(error); }
  });

  // Email change: needs a session. The link is sent to the NEW address only.
  router.post('/email/change', async (req, res, next) => {
    try {
      const token = req.cookies?.[PHOTOGRAPHER_COOKIE];
      if (!token) throw new UnauthorizedError();
      const { newEmail, password } = parseInput(z.object({ newEmail: accountEmailSchema, password: z.string().min(1).max(128) }).strict(), req.body, 'INVALID_ACCOUNT_DETAILS');
      const state = await services.auth.resolveSession(token);
      res.status(202).json(successEnvelope(await services.accounts.requestEmailChange({ userId: state.userId, email: state.email }, newEmail, password)));
    } catch (error) { next(error); }
  });
  router.post('/email/confirm', async (req, res, next) => {
    try {
      const sessionToken = req.cookies?.[PHOTOGRAPHER_COOKIE];
      if (!sessionToken) throw new UnauthorizedError();
      const { token } = parseInput(z.object({ token: accountTokenSchema }).strict(), req.body, 'ACCOUNT_LINK_INVALID');
      await services.rateLimits.assertAllowed(`account-action:${req.ip}`, 'account-action');
      const state = await services.auth.resolveSession(sessionToken);
      res.json(successEnvelope(await services.accounts.confirmEmailChange(state.userId, token, sessionToken)));
    } catch (error) { next(error); }
  });

  router.get('/studios', async (req, res, next) => {
    try {
      const token = req.cookies?.[PHOTOGRAPHER_COOKIE];
      if (!token) throw new UnauthorizedError();
      const state = await services.auth.resolveSession(token);
      res.json(successEnvelope({ studios: state.studios, activeStudioId: state.activeStudioId }));
    } catch (error) { next(error); }
  });

  router.post('/studio/select', async (req, res, next) => {
    try {
      const { studioId } = parseInput(z.object({ studioId: z.string().uuid() }).strict(), req.body, 'INVALID_STUDIO_SELECTION');
      const token = req.cookies?.[PHOTOGRAPHER_COOKIE];
      if (!token) throw new UnauthorizedError();
      const user = await services.auth.selectStudio(token, studioId);
      res.json(successEnvelope({ user: { userId: user.userId, email: user.email, displayName: user.displayName, studioId: user.studioId, role: user.role } }));
    } catch (error) { next(error); }
  });

  router.get('/protected-check', requirePhotographerAuth(services), (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    res.json(successEnvelope({ user: { userId: user.userId, email: user.email, displayName: user.displayName, studioId: user.studioId, role: user.role } }));
  });

  return router;
}
