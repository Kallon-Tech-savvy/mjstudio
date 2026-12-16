import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { PHOTOGRAPHER_COOKIE } from '../src/middleware/authentication.js';
import { unavailableServices } from '../src/services/container.js';

const origin = 'https://studio.example.test';

function appWith() {
  const services = unavailableServices();
  const updateDisplayName = vi.fn(async (_token: string, name: string) => ({ displayName: name }));
  Object.assign(services.auth, { updateDisplayName });
  return { app: createApp(services, { allowedOrigins: [origin] }), updateDisplayName };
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
