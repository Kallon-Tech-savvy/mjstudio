import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createServerlessApp, deploymentOrigins } from '../src/infrastructure/serverless-app.js';

function runtime() {
  const app = express();
  app.get('/api/health', (_request, response) => response.json({ status: 'ok' }));
  return app;
}

describe('Vercel API startup', () => {
  it('exports a safe handler even when deployment configuration is malformed', async () => {
    vi.resetModules();
    vi.stubEnv('DATABASE_URL', 'invalid-private-configuration');
    try {
      const { default: app } = await import('../src/index.js');
      const response = await request(app).get('/api/health').expect(503);
      expect(response.body.error.code).toBe('DEPLOYMENT_NOT_READY');
      expect(JSON.stringify(response.body)).not.toContain('invalid-private-configuration');
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it('shares startup between concurrent requests and reuses the warm app', async () => {
    const initialize = vi.fn(async () => runtime());
    const app = createServerlessApp(initialize, vi.fn());
    const responses = await Promise.all([request(app).get('/api/health'), request(app).get('/api/health')]);
    expect(responses.map(response => response.status)).toEqual([200, 200]);
    await request(app).get('/api/health').expect(200);
    expect(initialize).toHaveBeenCalledTimes(1);
  });

  it('fails safely, bounds retry attempts and recovers after configuration readiness changes', async () => {
    let now = 0;
    const initialize = vi.fn().mockRejectedValueOnce(new Error('postgres://private-secret@private-host/db')).mockResolvedValue(runtime());
    const onFailure = vi.fn();
    const app = createServerlessApp(initialize, onFailure, () => now);
    const failed = await request(app).get('/api/health').expect(503);
    expect(failed.headers['cache-control']).toBe('no-store');
    expect(failed.headers['retry-after']).toBe('15');
    expect(failed.body.error.code).toBe('DEPLOYMENT_NOT_READY');
    expect(JSON.stringify(failed.body)).not.toContain('private-secret');
    await request(app).get('/api/health').expect(503);
    expect(initialize).toHaveBeenCalledTimes(1);
    now = 15_000;
    await request(app).get('/api/health').expect(200);
    expect(initialize).toHaveBeenCalledTimes(2);
    expect(onFailure).toHaveBeenCalledTimes(1);
  });

  it('keeps APIs distinct from SPA routes', async () => {
    const app = createServerlessApp(async () => runtime(), vi.fn());
    await request(app).get('/api/missing').expect(404);
  });

  it('trusts only configured origins and the platform deployment hostname', () => {
    expect(deploymentOrigins({ frontendOrigins: 'https://studio.example, https://studio.example', appBaseUrl: 'https://custom.example/gallery', deploymentHostname: 'mjstudio-preview.vercel.app' })).toEqual([
      'https://studio.example', 'https://custom.example', 'https://mjstudio-preview.vercel.app',
    ]);
    for (const hostname of ['evil.example', 'good.vercel.app@evil.example', 'good.vercel.app/other']) {
      expect(() => deploymentOrigins({ frontendOrigins: '', deploymentHostname: hostname })).toThrow();
    }
  });
});
