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
  APP_BASE_URL: z.preprocess(normalizeUrl, z.string().url().optional()),
  FRONTEND_ORIGINS: z.string().default(''),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  SUPABASE_STORAGE_BUCKET: z.string().min(1).optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  ACCOUNT_EMAIL_FROM: z.string().min(1).optional(),
  CRON_SECRET: z.string().min(32).optional(),
  SESSION_SECRET: z.string().min(32).optional(),
  /** 'approval': new studios need the operator's approval. 'open': anyone can sign up. */
  SIGNUP_MODE: z.enum(['open', 'approval']).default('approval'),
  /** Comma-separated emails of the platform operators who approve studios. */
  PLATFORM_ADMIN_EMAILS: z.string().default(''),
});

export const env = envSchema.parse(process.env);

export function getPlatformAdminEmails(config: typeof env = env): string[] {
  return config.PLATFORM_ADMIN_EMAILS.split(',').map(item => item.trim().toLowerCase()).filter(Boolean);
}

/** Validate production-only signup notification requirements at server initialization,
 * not when CLI tools or tests import the shared environment module. */
export function assertSignupNotificationConfiguration(config: typeof env = env): string[] {
  const adminEmails = getPlatformAdminEmails(config);
  if (config.NODE_ENV === 'production' && config.SIGNUP_MODE === 'approval') {
    if (adminEmails.length === 0 || adminEmails.some(email => !z.email().safeParse(email).success)) {
      throw new Error('Production signup approval requires valid PLATFORM_ADMIN_EMAILS.');
    }
    if (!config.RESEND_API_KEY || !config.ACCOUNT_EMAIL_FROM || !config.APP_BASE_URL) {
      throw new Error('Production signup approval requires RESEND_API_KEY, ACCOUNT_EMAIL_FROM and APP_BASE_URL.');
    }
  }
  return adminEmails;
}

export const isProduction = env.NODE_ENV === 'production';
