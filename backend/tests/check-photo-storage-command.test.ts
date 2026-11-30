import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it.each([undefined, 'synthetic-private-invalid-url'])('storage diagnostic fails safely with missing or malformed configuration (%s)', databaseUrl => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'src/check-photo-storage.ts'], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env: { PATH: process.env.PATH, NODE_ENV: 'test', ...(databaseUrl ? { DATABASE_URL: databaseUrl } : {}) },
    encoding: 'utf8', timeout: 10_000,
  });
  expect(result.status).toBe(1);
  const output = result.stdout + result.stderr;
  expect(output).toContain(databaseUrl ? 'configuration_invalid' : 'unconfigured');
  expect(output).not.toContain('synthetic-private-invalid-url');
  expect(output).not.toContain('Error:');
});
