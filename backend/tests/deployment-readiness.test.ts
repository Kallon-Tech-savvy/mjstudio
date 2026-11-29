import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { deploymentReadiness, inspectDatabaseReadiness, type DeploymentChecks } from '../src/infrastructure/deployment-readiness.js';
import { PendingMigrationsError } from '../src/db/readiness.js';
import { createServerlessApp } from '../src/infrastructure/serverless-app.js';

const ready: DeploymentChecks = { database: 'ready', migrations: 'ready', photoStorage: 'ready', imageProcessing: 'ready' };
function runtime() {
  const app = express();
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  return app;
}

describe('Deployment readiness', () => {
  it('does not equate a running API with a usable photo service', async () => {
    const checks: DeploymentChecks = { ...ready, photoStorage: 'unconfigured', imageProcessing: 'unconfigured' };
    const app = createServerlessApp(async () => runtime(), vi.fn(), Date.now, () => deploymentReadiness(checks));
    await request(app).get('/api/health').expect(200);
    const response = await request(app).get('/api/readiness').expect(503);
    expect(response.body.data).toEqual({ status: 'not_ready', checks, api: 'ready' });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['retry-after']).toBe('15');
  });

  it('reports a failed dependency safely and preserves the startup retry cooldown', async () => {
    const checks: DeploymentChecks = { ...ready, database: 'unavailable', migrations: 'unknown' };
    const initialize = vi.fn().mockRejectedValue(new Error('postgres://private-password@private-host/db'));
    const app = createServerlessApp(initialize, vi.fn(), () => 0, () => deploymentReadiness(checks));
    const response = await request(app).get('/api/readiness').expect(503);
    expect(response.body.data.checks.database).toBe('unavailable');
    expect(JSON.stringify(response.body)).not.toMatch(/private-password|private-host/);
    await request(app).get('/api/readiness').expect(503);
    expect(initialize).toHaveBeenCalledTimes(1);
    const normal = await request(app).get('/api/auth/me').expect(503);
    expect(normal.body.error.code).toBe('DEPLOYMENT_NOT_READY');
  });

  it('only reports ready when every required dependency is ready', async () => {
    const checks = { ...ready };
    const app = createServerlessApp(async () => runtime(), vi.fn(), Date.now, () => deploymentReadiness(checks));
    const response = await request(app).get('/api/readiness').expect(200);
    expect(response.body.data.status).toBe('ready');
    expect(response.headers['retry-after']).toBeUndefined();
    checks.imageProcessing = 'unavailable';
    await request(app).get('/api/readiness').expect(503);
    checks.imageProcessing = 'ready';
    checks.migrations = 'pending';
    await request(app).get('/api/readiness').expect(503);
  });

  it('never reports ready after a failed initialization even if dependency states are ready', async () => {
    const app = createServerlessApp(async () => { throw new Error('Startup failed'); }, vi.fn(), Date.now, () => deploymentReadiness(ready));
    const response = await request(app).get('/api/readiness').expect(503);
    expect(response.body.data).toMatchObject({ status: 'not_ready', api: 'unavailable' });
  });

  it('refreshes database health on each probe and can recover without a cold start', async () => {
    const connect = vi.fn().mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(true);
    const migrations = vi.fn().mockResolvedValue(undefined);
    const app = createServerlessApp(async () => runtime(), vi.fn(), Date.now, async () => deploymentReadiness({ ...ready, ...await inspectDatabaseReadiness(connect, migrations) }));
    await request(app).get('/api/readiness').expect(200);
    const offline = await request(app).get('/api/readiness').expect(503);
    expect(offline.body.data.checks).toMatchObject({ database: 'unavailable', migrations: 'unknown' });
    await request(app).get('/api/readiness').expect(200);
    expect(connect).toHaveBeenCalledTimes(3);
    expect(migrations).toHaveBeenCalledTimes(2);
  });

  it('distinguishes missing migrations from an unreadable migration ledger', async () => {
    const connect = async () => true;
    expect(await inspectDatabaseReadiness(async () => false, async () => undefined)).toEqual({ database: 'unavailable', migrations: 'unknown' });
    expect(await inspectDatabaseReadiness(connect, async () => { throw new PendingMigrationsError(['synthetic.sql']); })).toEqual({ database: 'ready', migrations: 'pending' });
    expect(await inspectDatabaseReadiness(connect, async () => { throw new Error('Permission denied'); })).toEqual({ database: 'ready', migrations: 'unknown' });
  });

  it('keeps an unexpected inspection failure unavailable and private', async () => {
    const app = createServerlessApp(async () => runtime(), vi.fn(), Date.now, async () => { throw new Error('private-credential'); });
    const response = await request(app).get('/api/readiness').expect(503);
    expect(response.body.error.code).toBe('READINESS_UNAVAILABLE');
    expect(JSON.stringify(response.body)).not.toContain('private-credential');
  });

  it('exports diagnostics with malformed environment configuration without revealing values', async () => {
    vi.resetModules();
    vi.stubEnv('DATABASE_URL', 'invalid-private-configuration');
    try {
      const { default: app } = await import('../src/index.js');
      const response = await request(app).get('/api/readiness').expect(503);
      expect(response.body.data.status).toBe('not_ready');
      expect(response.body.data.checks.database).toBe('unavailable');
      expect(JSON.stringify(response.body)).not.toContain('invalid-private-configuration');
    } finally { vi.unstubAllEnvs(); vi.resetModules(); }
  });
});
