import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';

if (process.env.DATABASE_URL) throw new Error('Run artifact verification without a database connection.');
const root = new URL('../', import.meta.url);
const api = new URL('.vercel/output/functions/api.func/', root);
const expected = (await readdir(new URL('backend/src/db/migrations/', root))).filter(name => name.endsWith('.sql')).sort();
const actual = (await readdir(new URL('migrations/', api))).filter(name => name.endsWith('.sql')).sort();
assert.deepEqual(actual, expected, 'The deployed API must contain all migration assets.');
for (const name of expected) {
  assert.equal(await readFile(new URL(`migrations/${name}`, api), 'utf8'),
    await readFile(new URL(`backend/src/db/migrations/${name}`, root), 'utf8'));
}
assert.deepEqual((await readdir(api)).sort(), ['.vc-config.json', 'index.mjs', 'migrations', 'node_modules', 'package-lock.json', 'package.json']);
assert.equal((await readFile(new URL('package.json', api), 'utf8')).includes('"type": "module"'), true);
const output = JSON.parse(await readFile(new URL('.vercel/output/config.json', root), 'utf8'));
const [headerRoute, apiRoute] = output.routes;
assert.equal(headerRoute.continue, true, 'Security headers must not end routing.');
assert.equal(new RegExp(`^${headerRoute.src}$`).test('/api/auth/me'), false, 'API responses keep their own headers.');
assert.equal(new RegExp(`^${headerRoute.src}$`).test('/photographer/login'), true);
assert.equal(apiRoute.dest, '/api');
for (const [name, value] of [['X-Content-Type-Options', 'nosniff'], ['X-Frame-Options', 'DENY'], ['Referrer-Policy', 'no-referrer']]) assert.equal(headerRoute.headers[name], value);
assert.match(headerRoute.headers['Permissions-Policy'], /camera=\(\)/);
assert.match(headerRoute.headers['Content-Security-Policy'], /frame-ancestors 'none'/);
const { default: app } = await import(new URL('index.mjs', api));
const server = app.listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const response = await fetch(`http://127.0.0.1:${address.port}/api/auth/me`);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal((await response.json()).error.code, 'DEPLOYMENT_NOT_READY');
  const readiness = await fetch(`http://127.0.0.1:${address.port}/api/readiness`);
  assert.equal(readiness.status, 503);
  const report = (await readiness.json()).data;
  assert.equal(report.status, 'not_ready');
  assert.equal(report.api, 'unavailable');
  assert.equal(report.checks.database, 'unconfigured');
  assert.equal(report.checks.photoStorage, 'unconfigured');
  assert.equal(report.checks.imageProcessing, 'unconfigured');
  console.log('Packaged API loads with production dependencies and returns safe setup JSON; migration assets match source.');
} finally {
  server.closeAllConnections();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
