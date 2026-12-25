import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('content security policy in production', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

  it('does not allow connections to localhost', async () => {
    vi.resetModules();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('APP_BASE_URL', 'https://studio.example.test');
    const { createApp } = await import('../src/app.js');
    const response = await request(createApp(undefined, { allowedOrigins: ['https://studio.example.test'] })).get('/api/health');
    expect(response.headers['content-security-policy']).not.toContain('localhost');
    expect(response.headers['strict-transport-security']).toContain('max-age=31536000');
  });

  it('keeps the localhost allowance for local development', async () => {
    vi.resetModules();
    vi.stubEnv('NODE_ENV', 'development');
    const { createApp } = await import('../src/app.js');
    const response = await request(createApp(undefined, { allowedOrigins: ['http://localhost:3000'] })).get('/api/health');
    expect(response.headers['content-security-policy']).toContain('http://localhost:3000');
  });
});
