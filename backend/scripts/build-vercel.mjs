import { cp, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
const output = new URL('dist/vercel/', root);
await mkdir(output, { recursive: true });
// Keep application modules in an explicit .mjs bundle. Services may otherwise
// relocate compiled .js files outside the package that declares type: module.
await build({
  absWorkingDir: fileURLToPath(root),
  entryPoints: ['src/index.ts'],
  outfile: fileURLToPath(new URL('index.mjs', output)),
  platform: 'node',
  target: 'node22',
  format: 'esm',
  bundle: true,
  packages: 'external',
  sourcemap: false,
});
// migration-files.ts resolves this relative to import.meta.url in the bundle.
await cp(new URL('src/db/migrations/', root), new URL('migrations/', output), { recursive: true });
