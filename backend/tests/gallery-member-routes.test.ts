import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { unavailableServices } from '../src/services/container.js';

const origin = 'https://studio.example.test';
const gallery = '11111111-1111-4111-8111-111111111111';
const user = '22222222-2222-4222-8222-222222222222';

describe('gallery sharing routes', () => {
  it('require a photographer session for every operation', async () => {
    const app = createApp(unavailableServices(), { allowedOrigins: [origin] });
    expect((await request(app).get(`/api/galleries/${gallery}/members`)).status).toBe(401);
    expect((await request(app).post(`/api/galleries/${gallery}/members`).set('Origin', origin).send({ userId: user, role: 'uploader' })).status).toBe(401);
    expect((await request(app).patch(`/api/galleries/${gallery}/members/${user}`).set('Origin', origin).send({ role: 'collaborator' })).status).toBe(401);
    expect((await request(app).delete(`/api/galleries/${gallery}/members/${user}`).set('Origin', origin)).status).toBe(401);
  });

  it('requires a photographer session to email a client invitation', async () => {
    const app = createApp(unavailableServices(), { allowedOrigins: [origin] });
    expect((await request(app).post(`/api/galleries/${gallery}/access/resend`).set('Origin', origin)).status).toBe(401);
    expect((await request(app).get(`/api/galleries/${gallery}/access/history`)).status).toBe(401);
  });
});
