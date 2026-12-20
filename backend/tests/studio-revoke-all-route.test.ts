import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { unavailableServices } from '../src/services/container.js';

const origin = 'https://studio.example.test';

describe('studio-wide revoke route', () => {
  it('needs a studio session and never reaches the service without one', async () => {
    const services = unavailableServices();
    const revokeAllForStudio = vi.fn();
    Object.assign(services.galleryAccess, { revokeAllForStudio });
    const app = createApp(services, { allowedOrigins: [origin] });
    const body = { confirm: 'revoke-all' };
    expect((await request(app).post('/api/studio/access/revoke-all').set('Origin', origin).send(body)).status).toBe(401);
    expect((await request(app).post('/api/studio/access/revoke-all').set('Origin', 'https://attacker.example').send(body)).status).toBe(403);
    expect(revokeAllForStudio).not.toHaveBeenCalled();
  });
});
