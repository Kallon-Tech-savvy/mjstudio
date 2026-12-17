import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { PHOTOGRAPHER_COOKIE } from '../src/middleware/authentication.js';
import { unavailableServices } from '../src/services/container.js';

const origin = 'https://studio.example.test';

function appWith() {
  const services = unavailableServices();
  const updateDisplayName = vi.fn(async (_token: string, name: string) => ({ displayName: name }));
  Object.assign(services.auth, { updateDisplayName, resolveSession: vi.fn(async () => ({ userId: 'u-1', email: 'me@example.test' })) });
  const requestEmailChange = vi.fn(async () => ({ accepted: true }));
  const confirmEmailChange = vi.fn(async () => ({ changed: true, email: 'new@example.test' }));
  Object.assign(services.accounts, { requestEmailChange, confirmEmailChange });
  Object.assign(services.rateLimits, { assertAllowed: vi.fn(async () => undefined) });
  return { app: createApp(services, { allowedOrigins: [origin] }), updateDisplayName, requestEmailChange, confirmEmailChange };
}

describe('PATCH /api/auth/me', () => {
  it('requires a session and a trusted origin', async () => {
    const { app, updateDisplayName } = appWith();
    expect((await request(app).patch('/api/auth/me').set('Origin', origin).send({ displayName: 'Ama' })).status).toBe(401);
    const cookie = `${PHOTOGRAPHER_COOKIE}=t`;
    expect((await request(app).patch('/api/auth/me').set('Cookie', cookie).set('Origin', 'https://evil.example.test').send({ displayName: 'Ama' })).status).toBeGreaterThanOrEqual(400);
    expect(updateDisplayName).not.toHaveBeenCalled();
  });

  it('accepts only a name: no email, role or other fields', async () => {
    const { app, updateDisplayName } = appWith();
    const cookie = `${PHOTOGRAPHER_COOKIE}=t`;
    const send = (body: unknown) => request(app).patch('/api/auth/me').set('Cookie', cookie).set('Origin', origin).send(body as object);
    expect((await send({ displayName: '  Ama Koroma ' })).status).toBe(200);
    expect(updateDisplayName).toHaveBeenCalledWith('t', 'Ama Koroma');
    expect((await send({ displayName: '' })).status).toBe(422);
    expect((await send({ displayName: 'x'.repeat(101) })).status).toBe(422);
    expect((await send({ displayName: 'Ama', email: 'a@b.test' })).status).toBe(422);
    expect((await send({ displayName: 'Ama', role: 'owner' })).status).toBe(422);
    expect(updateDisplayName).toHaveBeenCalledTimes(1);
  });
});

describe('email change routes', () => {
  const cookie = `${PHOTOGRAPHER_COOKIE}=t`;
  const token = 'A'.repeat(43);

  it('require a session', async () => {
    const { app, requestEmailChange, confirmEmailChange } = appWith();
    expect((await request(app).post('/api/auth/email/change').set('Origin', origin).send({ newEmail: 'n@example.test', password: 'x' })).status).toBe(401);
    expect((await request(app).post('/api/auth/email/confirm').set('Origin', origin).send({ token })).status).toBe(401);
    expect(requestEmailChange).not.toHaveBeenCalled();
    expect(confirmEmailChange).not.toHaveBeenCalled();
  });

  it('bind the request to the signed-in user, not to anything in the body', async () => {
    const { app, requestEmailChange, confirmEmailChange } = appWith();
    const post = (path: string, body: unknown) => request(app).post(path).set('Cookie', cookie).set('Origin', origin).send(body as object);
    expect((await post('/api/auth/email/change', { newEmail: 'n@example.test', password: 'pw' })).status).toBe(202);
    expect(requestEmailChange).toHaveBeenCalledWith({ userId: 'u-1', email: 'me@example.test' }, 'n@example.test', 'pw');
    expect((await post('/api/auth/email/change', { newEmail: 'n@example.test', password: 'pw', userId: 'someone-else' })).status).toBe(422);
    expect((await post('/api/auth/email/change', { newEmail: 'not-an-email', password: 'pw' })).status).toBe(422);
    expect((await post('/api/auth/email/confirm', { token })).status).toBe(200);
    expect(confirmEmailChange).toHaveBeenCalledWith('u-1', token, expect.any(String));
    expect((await post('/api/auth/email/confirm', { token: 'short' })).status).toBe(422);
    expect(requestEmailChange).toHaveBeenCalledTimes(1);
  });
});

describe('API security headers', () => {
  it('denies device sensors and payments on every API response', async () => {
    const { app } = appWith();
    const response = await request(app).get('/api/health');
    expect(response.headers['permissions-policy']).toContain('camera=()');
    expect(response.headers['permissions-policy']).toContain('geolocation=()');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });
});
