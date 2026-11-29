import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const migrationsDirectory = new URL('./migrations/', import.meta.url);

/** The same ordered SQL assets are used in source and compiled deployments. */
export async function migrationFiles() {
  const versions = (await readdir(migrationsDirectory)).filter((name) => name.endsWith('.sql')).sort();
  if (versions.length === 0) throw new Error('No packaged SQL migrations were found. Rebuild the backend.');
  return versions.map((version) => ({ version, path: fileURLToPath(new URL(version, migrationsDirectory)) }));
}
