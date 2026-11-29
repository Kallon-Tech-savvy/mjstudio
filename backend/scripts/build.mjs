import { cp, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
await rm(new URL('dist/', root), { recursive: true, force: true });
const result = spawnSync(process.execPath, [
  fileURLToPath(new URL('node_modules/typescript/bin/tsc', root)), '-p', 'tsconfig.json',
], { cwd: fileURLToPath(root), stdio: 'inherit' });
if (result.status !== 0) process.exit(result.status ?? 1);
await cp(new URL('src/db/migrations/', root), new URL('dist/db/migrations/', root), { recursive: true });

await import("./build-vercel.mjs");
