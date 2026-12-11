import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { unavailableServices } from '../src/services/container.js';
import { PHOTOGRAPHER_COOKIE } from '../src/middleware/authentication.js';

const origin = 'https://studio.example.test';
const client = '33333333-3333-4333-8333-333333333333';

function appWith() {
  const services = unavailableServices();
  services.auth = { resolve: vi.fn(async () => ({ userId: 'u', studioId: 's', role: 'owner' })) } as never;
  const createClient = vi.fn(async (_actor: unknown, input: unknown) => input);
  const updateClient = vi.fn(async (_actor: unknown, _id: string, input: unknown) => input);
  Object.assign(services.catalog, { createClient, updateClient });
  return { app: createApp(services, { allowedOrigins: [origin] }), createClient, updateClient };
}
const cookie = `${PHOTOGRAPHER_COOKIE}=session-token`;

describe('client inquiry source routes', () => {
  it('accepts only listed sources, and null to clear', async () => {
    const { app, createClient, updateClient } = appWith();
    expect((await request(app).post('/api/clients').set('Cookie', cookie).set('Origin', origin).send({ name: 'Ama', inquirySource: 'instagram' })).status).toBe(201);
    expect(createClient).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ inquirySource: 'instagram' }));
    const bad = await request(app).post('/api/clients').set('Cookie', cookie).set('Origin', origin).send({ name: 'Ama', inquirySource: 'billboard' });
    expect(bad.status).toBe(422);
    expect(createClient).toHaveBeenCalledTimes(1);
    expect((await request(app).patch(`/api/clients/${client}`).set('Cookie', cookie).set('Origin', origin).send({ inquirySource: null })).status).toBe(200);
    expect(updateClient).toHaveBeenCalledWith(expect.anything(), client, { inquirySource: null });
    expect((await request(app).patch(`/api/clients/${client}`).set('Cookie', cookie).set('Origin', origin).send({ inquirySource: 'Instagram' })).status).toBe(422);
  });
});
