import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { unavailableServices } from '../src/services/container.js';
import { PHOTOGRAPHER_COOKIE } from '../src/middleware/authentication.js';

const origin = 'https://studio.example.test';
const code = 'AbCdEfGhIjKl';

function appWith() {
  const services = unavailableServices();
  const assertAllowed = vi.fn(async () => undefined);
  services.rateLimits = { assertAllowed };
  services.auth = { resolve: vi.fn(async () => ({ userId: 'u', studioId: 's', role: 'owner' })) } as never;
  const submit = vi.fn(async () => ({ received: true }));
  const inspect = vi.fn(async () => ({ studioName: 'Studio' }));
  const createLink = vi.fn(async (_a: unknown, input: unknown) => input);
  Object.assign(services.referrals, { submit, inspect, createLink });
  return { app: createApp(services, { allowedOrigins: [origin] }), submit, inspect, createLink, assertAllowed };
}

describe('referral routes', () => {
  it('studio management requires a photographer session', async () => {
    const { app } = appWith();
    expect((await request(app).get('/api/referrals/links')).status).toBe(401);
    expect((await request(app).post('/api/referrals/links').set('Origin', origin).send({ name: 'x', source: 'other' })).status).toBe(401);
    expect((await request(app).get('/api/referrals/inquiries')).status).toBe(401);
    expect((await request(app).get('/api/referrals/analytics')).status).toBe(401);
    expect((await request(app).delete('/api/referrals/inquiries/11111111-1111-4111-8111-111111111111').set('Origin', origin)).status).toBe(401);
    expect((await request(app).delete('/api/referrals/links/11111111-1111-4111-8111-111111111111').set('Origin', origin)).status).toBe(401);
  });

  it('validates link creation against the fixed source list', async () => {
    const { app, createLink } = appWith();
    const cookie = `${PHOTOGRAPHER_COOKIE}=t`;
    expect((await request(app).post('/api/referrals/links').set('Cookie', cookie).set('Origin', origin).send({ name: 'Bio', source: 'instagram' })).status).toBe(201);
    expect(createLink).toHaveBeenCalledTimes(1);
    expect((await request(app).post('/api/referrals/links').set('Cookie', cookie).set('Origin', origin).send({ name: 'Bio', source: 'billboard' })).status).toBe(422);
    expect((await request(app).post('/api/referrals/links').set('Cookie', cookie).set('Origin', origin).send({ name: 'Bio', source: 'other', studioId: 'x' })).status).toBe(422);
    expect(createLink).toHaveBeenCalledTimes(1);
  });

  it('public submit is unauthenticated, rate limited twice, uncached and strict', async () => {
    const { app, submit, assertAllowed } = appWith();
    const res = await request(app).post(`/api/public/inquiry/${code}`).set('Origin', origin).send({ name: 'Ama', email: 'a@example.test', message: 'Hi' });
    expect(res.status).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(submit).toHaveBeenCalledWith(code, { name: 'Ama', email: 'a@example.test', message: 'Hi' });
    expect(assertAllowed).toHaveBeenCalledWith(expect.stringContaining(code), 'public-inquiry');
    expect(assertAllowed).toHaveBeenCalledWith(`public-inquiry-link:${code}`, 'public-inquiry-link');
    expect((await request(app).post(`/api/public/inquiry/${code}`).set('Origin', origin).send({ name: 'Ama', email: 'a@example.test', studioId: 'other' })).status).toBe(422);
    expect((await request(app).post(`/api/public/inquiry/${code}`).set('Origin', 'https://attacker.example').send({ name: 'Ama', email: 'a@example.test' })).status).toBe(403);
    expect((await request(app).post('/api/public/inquiry/short').set('Origin', origin).send({ name: 'Ama' })).status).toBe(422);
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('a filled honeypot looks successful but stores nothing', async () => {
    const { app, submit } = appWith();
    const res = await request(app).post(`/api/public/inquiry/${code}`).set('Origin', origin).send({ name: 'Bot', email: 'b@example.test', website: 'http://spam.example' });
    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({ received: true });
    expect(submit).not.toHaveBeenCalled();
  });

  it('the public form lookup is rate limited and returns only the studio name', async () => {
    const { app, inspect, assertAllowed } = appWith();
    const res = await request(app).get(`/api/public/inquiry/${code}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ studioName: 'Studio' });
    expect(inspect).toHaveBeenCalledWith(code);
    expect(assertAllowed).toHaveBeenCalledWith(expect.stringContaining('public-inquiry-view'), 'public-inquiry-view');
  });
});
