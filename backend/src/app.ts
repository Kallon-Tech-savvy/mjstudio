import cors from 'cors';
import express, { type Express, type RequestHandler } from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { sanitizeForLogging } from './logging/audit.js';
import { logger } from './logging/logger.js';
import { requireTrustedOrigin } from './middleware/authentication.js';
import { UnsupportedMediaTypeError } from './errors.js';
import { NotFoundError, ValidationError } from './errors.js';
import { errorHandler } from './middleware/error-handler.js';
import { requestIdMiddleware } from './middleware/request-id.js';
import { authRouter } from './routes/auth.js';
import { healthRouter } from './routes/health.js';
import { studioRouter } from './routes/studio.js';
import { clientsRouter } from './routes/clients.js';
import { galleriesRouter } from './routes/galleries.js';
import { projectsRouter } from './routes/projects.js';
import { photosRouter } from './routes/photos.js';
import { recommendationsRouter } from './routes/recommendations.js';
import { clientRouter } from './routes/client.js';
import { publicInquiryRouter, referralsRouter } from './routes/referrals.js';
import { unavailableServices, type ApplicationServices } from './services/container.js';
import { localPhotoStorageRouter } from './infrastructure/local-photo-storage-router.js';
import type { LocalDevelopmentPhotoStorage } from './infrastructure/local-photo-storage.js';

export function createApp(
  services: ApplicationServices = unavailableServices(),
  options: { allowedOrigins?: string[]; localPhotoStorage?: LocalDevelopmentPhotoStorage; photoJobEndpoint?: RequestHandler } = {},
): Express {
  const app = express();
  const allowedOrigins = options.allowedOrigins ?? env.FRONTEND_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean);

  app.use(requestIdMiddleware);
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  app.use((req, res, next) => {
    const startedAt = Date.now();
    res.on('finish', () => {
      logger.info({
        requestId: String(req.id ?? 'unknown'),
        method: req.method,
        path: sanitizeForLogging(req.path),
        statusCode: res.statusCode,
        durationMs: Date.now() - startedAt,
      }, 'request completed');
    });
    next();
  });
  app.use((_req, res, next) => {
    // The product never needs device sensors or payments; deny them if a page is ever compromised.
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
    next();
  });
  app.use(helmet({
    // contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], frameAncestors: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"] } },
     contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "https:", new URL(env.APP_BASE_URL ?? `http://localhost:${env.PORT}`).origin],
        fontSrc: ["'self'", "data:"],
        connectSrc: [
          "'self'",
          ...(env.SUPABASE_URL ? [new URL(env.SUPABASE_URL).origin] : []),
          ...(env.NODE_ENV === 'production' ? [] : ["http://localhost:3000"]),
          new URL(env.APP_BASE_URL ?? `http://localhost:${env.PORT}`).origin,
        ],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'same-site' },
    referrerPolicy: { policy: 'no-referrer' },
    hsts: env.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
  }));
  app.use(cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) callback(null, origin || false);
      else callback(new Error('CORS origin is not allowed.'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'X-Upload-Capability'],
  }));
  if (options.localPhotoStorage) {
    app.use('/api/local-photo-storage', localPhotoStorageRouter(options.localPhotoStorage, allowedOrigins));
  }
  app.use(express.json({ limit: '1mb', type: 'application/json' }));
  app.use(cookieParser());
  app.use((req, _res, next) => {
    if (['POST', 'PUT', 'PATCH'].includes(req.method) && req.headers['content-type'] && !req.is('application/json')) {
      next(new UnsupportedMediaTypeError());
      return;
    }
    next();
  });
  // Postgres cannot store a NUL character in text; it throws, which would surface as a 500.
  // Refuse such input everywhere (query string and JSON body) before it reaches a query.
  app.use((req, _res, next) => {
    const hasNul = (value: unknown, depth = 0): boolean => {
      if (typeof value === 'string') return value.includes('\u0000');
      if (depth > 12 || value === null || typeof value !== 'object') return false;
      return Object.entries(value as Record<string, unknown>).some(([key, item]) => key.includes('\u0000') || hasNul(item, depth + 1));
    };
    if (hasNul(req.query) || hasNul(req.body) || req.path.includes('\u0000') || req.originalUrl.includes('%00')) {
      next(new ValidationError('INVALID_INPUT', 'The request contains characters that are not allowed.'));
      return;
    }
    next();
  });
  app.use(requireTrustedOrigin(allowedOrigins));

  app.get('/api', (_req, res) => {
    res.json({ data: { name: 'MJ Creative Art API', status: 'ready' } });
  });

  if (options.photoJobEndpoint) app.get('/api/internal/photo-jobs', options.photoJobEndpoint);
  app.use('/api', healthRouter);
  app.use('/api/auth', authRouter(services));
  app.use('/api/studio', studioRouter(services));
  app.use('/api/clients', clientsRouter(services));
  app.use('/api/galleries', galleriesRouter(services));
  app.use('/api/projects', projectsRouter(services));
  app.use('/api', photosRouter(services));
  app.use('/api', recommendationsRouter(services));
  app.use('/api/client', clientRouter(services));
  app.use('/api/referrals', referralsRouter(services));
  app.use('/api/public', publicInquiryRouter(services));

  app.use('/api', (req, _res, next) => next(new NotFoundError('ROUTE_NOT_FOUND', `Route ${req.method} ${req.path} not found.`)));
  app.use(errorHandler);

  return app;
}
