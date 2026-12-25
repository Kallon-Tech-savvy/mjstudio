import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { unavailableServices } from '../src/services/container.js';

const good = 'http://localhost:3000';
const evil = 'https://evil.example';
const uuid = '11111111-1111-4111-8111-111111111111';
const app = () => createApp(unavailableServices(), { allowedOrigins: [good] });

describe('cross-site request forgery', () => {
  const writes: Array<[string, string]> = [
    ['post', '/api/auth/login'],
    ['post', `/api/galleries/${uuid}/selection/approve`],
    ['post', `/api/galleries/${uuid}/selection/withdraw-approval`],
    ['patch', `/api/galleries/${uuid}`],
    ['delete', `/api/galleries/${uuid}`],
    ['post', `/api/client/galleries/${uuid}/selection/submit`],
    ['post', `/api/client/galleries/${uuid}/selection/reopen`],
    ['put', `/api/client/galleries/${uuid}/photos/${uuid}/selection`],
    ['post', `/api/client/galleries/${uuid}/photos/${uuid}/download`],
  ];
  it.each(writes)('%s %s is refused without a trusted Origin', async (method, path) => {
    const noOrigin = await (request(app()) as never as Record<string, (p: string) => request.Test>)[method](path).send({});
    expect(noOrigin.status).toBe(403);
    const wrongOrigin = await (request(app()) as never as Record<string, (p: string) => request.Test>)[method](path).set('Origin', evil).send({});
    expect(wrongOrigin.status).toBe(403);
  });

  it('does not grant CORS to a foreign site, including preflight', async () => {
    const preflight = await request(app()).options('/api/auth/login').set('Origin', evil).set('Access-Control-Request-Method', 'POST');
    expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
    const simple = await request(app()).get('/api/health').set('Origin', evil);
    expect(simple.headers['access-control-allow-origin']).toBeUndefined();
    expect(simple.headers['access-control-allow-credentials']).toBeUndefined();
  });
});

describe('unauthenticated access to studio data', () => {
  const reads = [
    '/api/galleries', `/api/galleries/${uuid}`, `/api/galleries/${uuid}/photos`, `/api/galleries/${uuid}/proofing`,
    `/api/galleries/${uuid}/selection`, `/api/galleries/${uuid}/feedback`, '/api/clients', '/api/projects', '/api/studio',
  ];
  it.each(reads)('GET %s requires a photographer session', async (path) => {
    const response = await request(app()).get(path);
    expect([401, 403]).toContain(response.status);
  });
  it('a client route refuses a request with no client session', async () => {
    expect([401, 403]).toContain((await request(app()).get(`/api/client/galleries/${uuid}`)).status);
    expect([401, 403]).toContain((await request(app()).get(`/api/client/galleries/${uuid}/photos`)).status);
  });
  it('rejects a forged or garbage session cookie', async () => {
    const response = await request(app()).get('/api/galleries').set('Cookie', 'session=forged; __Secure-mj_session=forged');
    expect([401, 403]).toContain(response.status);
  });
});

describe('malformed and hostile input', () => {
  it('refuses a body that is not JSON', async () => {
    const response = await request(app()).post('/api/auth/login').set('Origin', good).set('Content-Type', 'text/plain').send('email=a&password=b');
    expect(response.status).toBe(415);
  });
  it('rejects a body over the size limit', async () => {
    const response = await request(app()).post('/api/auth/login').set('Origin', good).send({ email: 'a@example.test', password: 'x'.repeat(2_000_000) });
    expect(response.status).toBe(413);
  });
  it('answers broken JSON with a client error and no internals', async () => {
    const response = await request(app()).post('/api/auth/login').set('Origin', good).set('Content-Type', 'application/json').send('{"email": ');
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(JSON.stringify(response.body)).not.toMatch(/SyntaxError|at .*\.(ts|js):\d+|node_modules/);
  });
  it.each([
    "1' OR '1'='1", '../../etc/passwd', '%2e%2e%2f', '<script>alert(1)</script>', 'x'.repeat(5000), '00000000-0000-0000-0000-00000000000g',
  ])('treats %s as an invalid gallery id, never a server error', async (id) => {
    const response = await request(app()).get(`/api/galleries/${encodeURIComponent(id)}`);
    expect(response.status).toBeLessThan(500);
  });
  it('rejects NUL characters before they reach the database', async () => {
    const inQuery = await request(app()).get(`/api/client/galleries/${uuid}/photos?q=%00`);
    expect(inQuery.status).toBe(422);
    const inBody = await request(app()).post('/api/auth/login').set('Origin', good).set('Content-Type', 'application/json').send('{"email": "a\\u0000b@example.test", "password": "x"}');
    expect(inBody.status).toBe(422);
    const inKey = await request(app()).post('/api/auth/login').set('Origin', good).set('Content-Type', 'application/json').send('{"bad\\u0000key": 1}');
    expect(inKey.status).toBe(422);
  });
  it('ignores prototype-pollution keys without crashing', async () => {
    const response = await request(app()).post('/api/auth/login').set('Origin', good).set('Content-Type', 'application/json')
      .send('{"__proto__": {"isAdmin": true}, "constructor": {"prototype": {"role": "owner"}}, "email": "a@example.test", "password": "x"}');
    expect(response.status).toBeLessThan(500);
    expect(({} as Record<string, unknown>).isAdmin).toBeUndefined();
  });
  it('does not reveal the framework, stack traces or SQL on unknown routes and errors', async () => {
    const missing = await request(app()).get('/api/does-not-exist');
    expect(missing.status).toBe(404);
    expect(missing.headers['x-powered-by']).toBeUndefined();
    expect(JSON.stringify(missing.body)).not.toMatch(/stack|SELECT |INSERT |pg_/i);
  });
});

describe('browser protections on every API response', () => {
  it('sets the standard security headers', async () => {
    const response = await request(app()).get('/api/health');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(response.headers['content-security-policy']).toContain("object-src 'none'");
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.headers['permissions-policy']).toContain('camera=()');
    expect(response.headers['x-powered-by']).toBeUndefined();
  });
});
