import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { unavailableServices } from '../src/services/container.js';
import { PhotographerAuthService } from '../src/services/photographer-auth-service.js';
import { buildPhotographerContext } from '../src/auth/context.js';
import { galleryFiltersSchema, photoFiltersSchema, clientPhotoFiltersSchema } from '../src/services/catalog-filters.js';

function services() {
  const state = unavailableServices();
  state.rateLimits.assertAllowed = vi.fn(async () => undefined);
  state.auth.login = vi.fn(async (_email, _password, rememberMe = false) => {
    const context = buildPhotographerContext();
    const activeStudio = { studioId: context.studioId, name: 'Test Studio', membershipId: context.membershipId, role: context.role };
    return {
      sessionToken: 'synthetic-session-only',
      expiresAt: new Date(Date.now() + (rememberMe ? 30 * 24 : 8) * 3600_000),
      state: {
        userId: context.userId,
        email: context.email,
        displayName: context.displayName,
        activeStudioId: context.studioId,
        activeStudio,
        studios: [activeStudio],
      },
    };
  });
  return state;
}

describe('Photographer session preferences', () => {
  it('defaults to a Secure HttpOnly browser-session cookie and persists only by explicit choice', async () => {
    const state = services(); const app = createApp(state, { allowedOrigins: ['http://localhost:3000'] });
    for (const rememberMe of [undefined, false, true]) {
      const response = await request(app).post('/api/auth/login').set('Origin', 'http://localhost:3000')
        .send({ email: 'owner@example.test', password: 'synthetic-password', ...(rememberMe === undefined ? {} : { rememberMe }) }).expect(200);
      const cookie = response.headers['set-cookie'][0];
      expect(cookie).toContain('__Host-mj_session='); expect(cookie).toContain('HttpOnly'); expect(cookie).toContain('Secure');
      expect(cookie.includes('Expires=')).toBe(rememberMe === true);
      expect(JSON.stringify(response.body)).not.toContain('synthetic-session-only');
      expect(state.auth.login).toHaveBeenLastCalledWith('owner@example.test', 'synthetic-password', rememberMe === true);
    }
    await request(app).post('/api/auth/login').set('Origin', 'http://localhost:3000')
      .send({ email: 'owner@example.test', password: 'synthetic-password', rememberMe: 'false' }).expect(422);
  });

  it.each([false, true])('enforces the server-side lifetime when rememberMe=%s and stores only a token hash', async rememberMe => {
    const inserts: unknown[][] = [];
    const database = { query: vi.fn(async (sql: string, values: unknown[]) => {
      if (sql.includes('INSERT INTO photographer_sessions')) { inserts.push(values); return { rows: [{ id: 'session' }] }; }
      return { rows: [{ user_id: 'owner', email: 'owner@example.test', display_name: 'Owner', studio_id: 'studio', membership_id: 'member', role: 'owner' }] };
    }) };
    const transaction = { query: database.query, release: vi.fn() };
    const transactionalDatabase = { ...database, connect: async () => transaction };
    const auth = new PhotographerAuthService(transactionalDatabase as never, { verify: async () => ({ userId: 'owner' }) });
    const before = Date.now(); const result = await auth.login('owner@example.test', 'synthetic-password', rememberMe);
    const duration = (rememberMe ? 30 * 24 : 8) * 3600_000;
    expect(result.expiresAt.getTime() - before).toBeGreaterThanOrEqual(duration);
    expect(result.expiresAt.getTime() - before).toBeLessThan(duration + 1000);
    expect(inserts[0][2]).not.toBe(result.sessionToken);
    expect(String(inserts[0][2])).toMatch(/^[a-f0-9]{64}$/);
    await auth.logout(result.sessionToken);
    expect(database.query).toHaveBeenLastCalledWith(expect.stringContaining('revoked_at = NOW()'), [inserts[0][2]]);
  });
});

describe('Collection filter boundaries', () => {
  it('rejects unbounded/unknown filters and prevents caller-supplied SQL ordering', () => {
    expect(galleryFiltersSchema.safeParse({ sort: 'name; DROP TABLE users' }).success).toBe(false);
    expect(photoFiltersSchema.safeParse({ q: 'x'.repeat(201) }).success).toBe(false);
    expect(clientPhotoFiltersSchema.safeParse({ status: 'processing' }).success).toBe(false);
    expect(photoFiltersSchema.parse({ q: '  portrait_%  ', sort: 'name_asc' }).q).toBe('portrait_%');
  });
});

describe('Collection query HTTP validation', () => {
  it('rejects invalid sort/status values before querying collections', async () => {
    const state = services();
    state.auth.resolve = vi.fn(async () => buildPhotographerContext());
    state.catalog.listGalleries = vi.fn(async () => ({ items: [], total: 0 }));
    state.photos.list = vi.fn(async () => ({ items: [], total: 0 }));
    const app = createApp(state);
    await request(app).get('/api/galleries?sort=created_at%3BDROP').set('Cookie', '__Host-mj_session=fixture').expect(422);
    await request(app).get('/api/galleries/55555555-5555-4555-8555-555555555555/photos?status=hidden').set('Cookie', '__Host-mj_session=fixture').expect(422);
    expect(state.catalog.listGalleries).not.toHaveBeenCalled(); expect(state.photos.list).not.toHaveBeenCalled();
    await request(app).get('/api/galleries?q=literal_%25&visibility=published&sort=name_asc').set('Cookie', '__Host-mj_session=fixture').expect(200);
    expect(state.catalog.listGalleries).toHaveBeenCalledWith(expect.any(Object), 1, 20, { q: 'literal_%', visibility: 'published', sort: 'name_asc' });
  });
});
