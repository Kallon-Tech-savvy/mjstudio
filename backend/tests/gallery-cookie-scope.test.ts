import request from 'supertest';
import { describe, it, expect, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { unavailableServices } from '../src/services/container.js';
import { buildClientContext } from '../src/auth/context.js';

const a = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const b = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const origin = 'http://localhost:3000';
const cookieName = (gallery: string) => `__Secure-mj_client_session_${gallery}`;
function fixture() {
  const services = unavailableServices();
  services.clientSessions.create = vi.fn(async (secret: string) => ({ sessionToken: secret === 'a'.repeat(32) ? 'session-a' : 'session-b', sessionId: 'fixture', galleryId: secret === 'a'.repeat(32) ? a : b, expiresAt: new Date(Date.now() + 60_000) }));
  services.clientSessions.resolve = vi.fn(async (token: string) => buildClientContext({ galleryId: token === 'session-a' ? a : b }));
  services.clientSessions.assertGallery = vi.fn(async (context, galleryId) => { if (context.galleryId !== galleryId) throw new Error('Wrong gallery'); });
  services.clientSessions.revoke = vi.fn(async () => ({ revoked: true }));
  services.catalog.getClientGallery = vi.fn(async (client) => ({ id: client.galleryId }));
  return { app: createApp(services, { allowedOrigins: [origin] }), services };
}

describe('Gallery-scoped client cookies', () => {
  it('keeps two gallery logins independent in the same browser', async () => {
    const f = fixture();
    const loginA = await request(f.app).post('/api/client/access/verify').set('Origin', origin).send({ secret: 'a'.repeat(32), pin: '123456' }).expect(201);
    const loginB = await request(f.app).post('/api/client/access/verify').set('Origin', origin).send({ secret: 'b'.repeat(32), pin: '654321' }).expect(201);
    expect(loginA.headers['set-cookie'].join(';')).toContain(`${cookieName(a)}=session-a`);
    expect(loginA.headers['set-cookie'].join(';')).toContain(`Path=/api/client/galleries/${a}`);
    expect(loginB.headers['set-cookie'].join(';')).toContain(`${cookieName(b)}=session-b`);
    const cookies = `${cookieName(a)}=session-a; ${cookieName(b)}=session-b`;
    expect((await request(f.app).get(`/api/client/galleries/${a}`).set('Cookie', cookies).expect(200)).body.data.id).toBe(a);
    expect((await request(f.app).get(`/api/client/galleries/${b}`).set('Cookie', cookies).expect(200)).body.data.id).toBe(b);
    const logout = await request(f.app).post(`/api/client/galleries/${a}/logout`).set('Origin', origin).set('Cookie', cookies).expect(204);
    expect(f.services.clientSessions.revoke).toHaveBeenCalledWith(expect.any(String), 'session-a');
    expect(logout.headers['set-cookie'].join(';')).toContain(`${cookieName(a)}=`);
    expect(logout.headers['set-cookie'].join(';')).not.toContain(`${cookieName(b)}=`);
  });
  it('does not use another gallery cookie as a fallback', async () => {
    const f = fixture();
    await request(f.app).get(`/api/client/galleries/${a}`).set('Cookie', `${cookieName(b)}=session-b`).expect(401);
    await request(f.app).get(`/api/client/galleries/${a}`).set('Cookie', '__Secure-mj_client_session=session-a').expect(401);
    expect(f.services.clientSessions.resolve).not.toHaveBeenCalled();
  });
});
