import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const normalizeUrl = (value: unknown) => {
  if (typeof value !== 'string' || value.trim() === '') {
    return value;
  }

  try { return new URL(value).toString(); }
  catch { return value; } // Let Zod report the field name without throwing a URL error containing input.
};

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3001),
  DATABASE_URL: z.preprocess(normalizeUrl, z.string().url().optional()),
  // Connections per server instance. Serverless runs many instances, so keep this small there.
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).optional(),
  // Optional. Cancels a runaway query after this many milliseconds. Sent as a connection
  // startup parameter, which some poolers reject: if yours does, set it on the database role instead.
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).optional(),
  APP_BASE_URL: z.preprocess(normalizeUrl, z.string().url().optional()),
  FRONTEND_ORIGINS: z.string().default(''),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  SUPABASE_STORAGE_BUCKET: z.string().min(1).optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  ACCOUNT_EMAIL_FROM: z.string().min(1).optional(),
  CRON_SECRET: z.string().min(32).optional(),
  SESSION_SECRET: z.string().min(32).optional(),
});

export const env = envSchema.parse(process.env);

export const isProduction = env.NODE_ENV === 'production';
