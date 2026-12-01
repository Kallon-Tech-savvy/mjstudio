import { createHash } from 'node:crypto';
import type { Database } from '../services/service-common.js';

export type WorkerVaultDiagnostic = 'vault_match' | 'vault_mismatch' | 'vault_missing' | 'vault_duplicated' | 'vault_unavailable';

/** Compare inside PostgreSQL; never return a Vault secret or fingerprint. */
export async function inspectWorkerVault(database: Pick<Database, 'query'>, secret: string): Promise<WorkerVaultDiagnostic> {
  try {
    const fingerprint = createHash('sha256').update(secret, 'utf8').digest('hex');
    const result = await database.query<{ entry_count: number; matches: boolean }>(
      `SELECT count(*)::int AS entry_count,
        COALESCE(bool_and(encode(sha256(convert_to(decrypted_secret, 'UTF8')), 'hex') = $1), false) AS matches
       FROM vault.decrypted_secrets WHERE name = 'mjstudio_cron_secret'`, [fingerprint]);
    const row = result.rows[0];
    if (!row) return 'vault_unavailable';
    if (row.entry_count === 0) return 'vault_missing';
    if (row.entry_count !== 1) return 'vault_duplicated';
    return row.matches ? 'vault_match' : 'vault_mismatch';
  } catch {
    // Vault may be absent or unreadable; never log raw database errors/parameters.
    return 'vault_unavailable';
  }
}
