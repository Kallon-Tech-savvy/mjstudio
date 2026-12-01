import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { inspectWorkerVault } from '../src/infrastructure/worker-vault-diagnostic.js';
import type { Database } from '../src/services/service-common.js';

it.each([
  [{ entry_count: 0, matches: false }, 'vault_missing'],
  [{ entry_count: 1, matches: true }, 'vault_match'],
  [{ entry_count: 1, matches: false }, 'vault_mismatch'],
  [{ entry_count: 2, matches: true }, 'vault_duplicated'],
])('reports only a safe Vault comparison category (%j)', async (row, expected) => {
  const database = { query: vi.fn(async () => ({ rows: [row] })) } as unknown as Database;
  expect(await inspectWorkerVault(database, 'synthetic-private-worker-secret')).toBe(expected);
});
it('does not send raw credentials as query parameters or return fingerprints', async () => {
  const secret = 'synthetic-private-worker-secret';
  const fingerprint = createHash('sha256').update(secret).digest('hex');
  const query = vi.fn(async () => ({ rows: [{ entry_count: 1, matches: false }] }));
  const result = await inspectWorkerVault({ query } as unknown as Database, secret);
  expect(JSON.stringify(query.mock.calls)).not.toContain(secret);
  expect(query.mock.calls[0]).toEqual([expect.stringContaining('bool_and'), [fingerprint]]);
  expect(result).not.toContain(fingerprint);
});
it('fails safely when Vault is absent, unreadable or returns no aggregate row', async () => {
  const query = vi.fn().mockRejectedValueOnce(new Error('private-database-detail')).mockResolvedValueOnce({ rows: [] });
  const db = { query } as unknown as Database;
  expect(await inspectWorkerVault(db, 'synthetic-private-worker-secret')).toBe('vault_unavailable');
  expect(await inspectWorkerVault(db, 'synthetic-private-worker-secret')).toBe('vault_unavailable');
});
