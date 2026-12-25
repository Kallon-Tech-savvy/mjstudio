import { createHash } from 'node:crypto';
import type { Database } from './service-common.js';
import { RateLimitError } from '../errors.js';
import type { RateLimitProvider } from './container.js';

const policies = {
  'account-request': { limit: 10, windowSeconds: 3600 },
  'account-email': { limit: 3, windowSeconds: 3600 },
  'email-change': { limit: 3, windowSeconds: 3600 },
  'account-action': { limit: 10, windowSeconds: 900 },
  login: { limit: 10, windowSeconds: 900 },
  'client-access': { limit: 8, windowSeconds: 900 },
  'access-reset': { limit: 5, windowSeconds: 3600 },
  download: { limit: 600, windowSeconds: 60 },
  feedback: { limit: 10, windowSeconds: 3600 },
  'selection-submit': { limit: 30, windowSeconds: 3600 },
  'public-inquiry': { limit: 5, windowSeconds: 3600 },
  'public-inquiry-link': { limit: 40, windowSeconds: 3600 },
  'public-inquiry-view': { limit: 120, windowSeconds: 3600 },
} as const;

export class PostgresRateLimitService implements RateLimitProvider {
  constructor(private readonly database: Database) {}

  async assertAllowed(key: string, scope: keyof typeof policies) {
    const policy = policies[scope];
    const digest = createHash('sha256').update(key).digest('hex');
    const result = await this.database.query<{ request_count: number }>(
      `INSERT INTO api_rate_limit_buckets (scope, subject_hash, bucket_start, request_count)
       VALUES ($1, $2, date_trunc('second', NOW()) - make_interval(secs => MOD(EXTRACT(EPOCH FROM NOW())::int, $3)), 1)
       ON CONFLICT (scope, subject_hash, bucket_start)
       DO UPDATE SET request_count = api_rate_limit_buckets.request_count + 1
       RETURNING request_count`,
      [scope, digest, policy.windowSeconds],
    );
    // Expired buckets are useless; sweep them occasionally so the table cannot grow forever.
    if (Math.random() < 0.01) {
      await this.database.query("DELETE FROM api_rate_limit_buckets WHERE bucket_start < NOW() - INTERVAL '2 days'").catch(() => undefined);
    }
    if ((result.rows[0]?.request_count ?? 0) > policy.limit) throw new RateLimitError();
  }
}