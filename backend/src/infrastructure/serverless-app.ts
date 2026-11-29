import express, { type Express } from 'express';
import type { DeploymentReadiness } from './deployment-readiness.js';

/** One initialization per warm instance, with bounded retries after a setup failure. */
export function createServerlessApp(
  initialize: () => Promise<Express>,
  onFailure: (error: unknown) => void,
  now: () => number = Date.now,
  readiness?: (initialized: boolean) => DeploymentReadiness | Promise<DeploymentReadiness>,
) {
  const app = express();
  app.disable('x-powered-by');
  let startup: Promise<Express> | undefined;
  let retryAt = 0;

  app.use(async (request, response, next) => {
    if (!startup) {
      if (now() < retryAt) {
        await unavailable();
        return;
      }
      startup = Promise.resolve().then(initialize).catch((error: unknown) => {
        startup = undefined;
        retryAt = now() + 15_000;
        onFailure(error);
        throw error;
      });
    }
    try {
      const runtime = await startup;
      if (await sendReadiness(true)) return;
      runtime(request, response, next);
    } catch {
      await unavailable();
    }

    async function sendReadiness(initialized = false) {
      if (!readiness || request.method !== 'GET' || request.path !== '/api/readiness') return false;
      let report: DeploymentReadiness;
      try { report = await readiness(initialized); }
      catch {
        response.set('Cache-Control', 'no-store');
        response.set('Retry-After', '15');
        response.status(503).json({ error: { code: 'READINESS_UNAVAILABLE', message: 'Service readiness could not be verified. Please try again shortly.' } });
        return true;
      }
      const isReady = initialized && report.status === 'ready';
      response.set('Cache-Control', 'no-store');
      if (!isReady) response.set('Retry-After', '15');
      response.status(isReady ? 200 : 503).json({ data: { ...report, status: isReady ? 'ready' : 'not_ready', api: initialized ? 'ready' : 'unavailable' } });
      return true;
    }

    async function unavailable() {
      if (await sendReadiness()) return;
      response.set('Cache-Control', 'no-store');
      response.set('Retry-After', '15');
      response.status(503).json({
        error: {
          code: 'DEPLOYMENT_NOT_READY',
          message: 'The API is starting or its database setup is incomplete. Please try again shortly. The studio can check deployment logs for setup details.',
        },
      });
    }
  });
  return app;
}

/** Trust configured origins and the platform-assigned deployment, never request headers. */
export function deploymentOrigins(config: {
  frontendOrigins: string;
  appBaseUrl?: string;
  deploymentHostname?: string;
}) {
  const origins = config.frontendOrigins.split(',').map(value => value.trim()).filter(Boolean);
  if (config.appBaseUrl) origins.push(new URL(config.appBaseUrl).origin);
  if (config.deploymentHostname) {
    const url = new URL(`https://${config.deploymentHostname}`);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash || !url.hostname.endsWith('.vercel.app')) {
      throw new Error('Invalid Vercel deployment hostname.');
    }
    origins.push(url.origin);
  }
  return [...new Set(origins)];
}
