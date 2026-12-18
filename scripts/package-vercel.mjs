import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const output = new URL('.vercel/output/', root);
const api = new URL('functions/api.func/', output);
await rm(output, { recursive: true, force: true });
await mkdir(api, { recursive: true });
await cp(new URL('mj_shoot-it/dist/', root), new URL('static/', output), { recursive: true });
await cp(new URL('backend/dist/vercel/', root), api, { recursive: true });
for (const name of ['package.json', 'package-lock.json']) {
  await cp(new URL(`backend/${name}`, root), new URL(name, api));
}
// Install runtime packages in the isolated function, without running dependency
// scripts or copying local env files, studio files or development dependencies.
const install = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', [
  'ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund',
], { cwd: fileURLToPath(api), stdio: 'inherit' });
if (install.status !== 0) process.exit(install.status ?? 1);
await writeFile(new URL('.vc-config.json', api), JSON.stringify({
  runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs',
}));
const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
};
await writeFile(new URL('config.json', output), JSON.stringify({
  version: 3,
  routes: [
    // Static pages only; API responses carry their own headers from the Express app.
    { src: '/((?!api(?:/|$)).*)', headers: securityHeaders, continue: true },
    { src: '/api(?:/.*)?', dest: '/api' },
    { handle: 'filesystem' },
    { src: '/.*', dest: '/index.html' },
  ],
}));
console.log('Packaged Vercel static frontend and isolated API function.');
