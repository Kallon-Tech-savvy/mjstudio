import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { unavailableServices } from '../src/services/container.js';
import { PHOTOGRAPHER_COOKIE } from '../src/middleware/authentication.js';

const origin = 'https://studio.example.test';
const token = 'z'.repeat(43);
function appWith(overrides: Record<string, unknown> = {}) {
  const services = unavailableServices();
  services.rateLimits = { assertAllowed: vi.fn(async () => undefined) };
  Object.assign(services.invitations, overrides);
  return { services, app: createApp(services, { allowedOrigins: [origin] }) };
}

describe('studio invitation routes', () => {
  it('requires a photographer session for managing invitations', async () => {
    const { app } = appWith({ list: vi.fn(), create: vi.fn(), revoke: vi.fn() });
    expect((await request(app).get('/api/studio/invitations')).status).toBe(401);
    expect((await request(app).post('/api/studio/invitations').set('Origin', origin).send({ email: 'a@example.test', role: 'assistant' })).status).toBe(401);
    expect((await request(app).delete('/api/studio/invitations/11111111-1111-4111-8111-111111111111').set('Origin', origin)).status).toBe(401);
  });

  it('exposes inspect and accept without a session, rate limited, uncached and with a strict body', async () => {
    const inspect = vi.fn(async () => ({ email: 'a@example.test', role: 'assistant', studioName: 'Studio', expiresAt: new Date(), state: 'new_account' }));
    const accept = vi.fn(async () => ({ accepted: true, studioName: 'Studio', role: 'assistant' }));
    const { app, services } = appWith({ inspect, accept });
    const inspected = await request(app).post('/api/auth/invitation/inspect').set('Origin', origin).send({ token });
    expect(inspected.status).toBe(200);
    expect(inspected.headers['cache-control']).toBe('no-store');
    expect(inspect).toHaveBeenCalledWith(token);
    expect((await request(app).post('/api/auth/invitation/inspect').set('Origin', origin).send({ token, role: 'admin' })).status).toBeGreaterThanOrEqual(400);
    expect((await request(app).post('/api/auth/invitation/inspect').set('Origin', 'https://attacker.example').send({ token })).status).toBe(403);
    expect((await request(app).post('/api/auth/invitation/accept').set('Origin', origin).send({ token, displayName: 'A', password: 'synthetic-password-1' })).status).toBe(201);
    expect(services.rateLimits.assertAllowed).toHaveBeenCalledWith(expect.stringMatching(/^account-action:/), 'account-action');
    expect(PHOTOGRAPHER_COOKIE).toBeTruthy();
  });
});
