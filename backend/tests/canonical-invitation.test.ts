import request from 'supertest';
import { expect, it, vi } from 'vitest';
vi.mock('../src/config/env.js', () => ({ env: { NODE_ENV: 'test', APP_BASE_URL: 'https://canonical.example.test', FRONTEND_ORIGINS: '' } }));
import { createApp } from '../src/app.js';
import { buildPhotographerContext } from '../src/auth/context.js';
import { unavailableServices } from '../src/services/container.js';

it('issues and resets private invitations on the canonical origin rather than a deployment or forged host', async () => {
  const services = unavailableServices();
  services.auth.resolve = vi.fn(async () => buildPhotographerContext());
  services.rateLimits.assertAllowed = vi.fn(async () => undefined);
  const galleryId = '11111111-1111-4111-8111-111111111111';
  const credentials = { id: 'grant', galleryId, permission: 'view_download' as const, expiresAt: null, secretToken: 's'.repeat(43), pin: '123456' };
  services.galleryAccess.create = vi.fn(async () => credentials);
  services.galleryAccess.reset = vi.fn(async () => credentials);
  const app = createApp(services, { allowedOrigins: ['https://preview.example.test'] });
  for (const action of ['access','access/reset']) {
    const response = await request(app).post(`/api/galleries/${galleryId}/${action}`).set('Origin','https://preview.example.test').set('Host','untrusted.example.test').set('Cookie','__Host-mj_session=synthetic').send({ permission: 'view_download' });
    expect(response.status).toBe(action === 'access' ? 201 : 200);
    const url = new URL(response.body.data.clientAccessUrl);
    expect(url.origin).toBe('https://canonical.example.test');
    expect(url.searchParams.has('secret')).toBe(false);
    expect(new URLSearchParams(url.hash.slice(1)).get('secret')).toBe(credentials.secretToken);
    expect(response.headers['cache-control']).toBe('no-store');
  }
});

it('does not cache private upload failures or reveal provider configuration', async () => {
  const services = unavailableServices();
  services.auth.resolve = vi.fn(async () => buildPhotographerContext());
  const app = createApp(services, { allowedOrigins: ['https://preview.example.test'] });
  const response = await request(app).post('/api/galleries/11111111-1111-4111-8111-111111111111/photos')
    .set('Origin', 'https://preview.example.test').set('Cookie','__Host-mj_session=synthetic')
    .send({ filename: 'synthetic.jpg', mimeType: 'image/jpeg' });
  expect(response.status).toBe(503);
  expect(response.headers['cache-control']).toBe('private, no-store');
});
