import { expect, it } from 'vitest';
import { assertDatabaseReady } from '../src/db/readiness.js';
import type { Database } from '../src/services/service-common.js';

it('preserves a database permission error instead of reporting missing migrations', async () => {
  const error = Object.assign(new Error('Synthetic permission denial'), { code: '42501' });
  const database = { query: async () => { throw error; } } as unknown as Pick<Database, 'query'>;
  await expect(assertDatabaseReady(database)).rejects.toBe(error);
});
