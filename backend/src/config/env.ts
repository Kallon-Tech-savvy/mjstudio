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
  PLATFORM_ADMIN_EMAILS: z.string().default('').transform(value => value.split(',').map(item => item.trim()).filter(Boolean)).pipe(z.array(z.email())),
}).superRefine((config, context) => {
  if (config.NODE_ENV === 'production' && config.SIGNUP_MODE === 'approval') {
    if (config.PLATFORM_ADMIN_EMAILS.length === 0) {
      context.addIssue({ code: 'custom', path: ['PLATFORM_ADMIN_EMAILS'], message: 'At least one platform administrator email is required when production signup approval is enabled.' });
    }
    if (!config.RESEND_API_KEY || !config.ACCOUNT_EMAIL_FROM || !config.APP_BASE_URL) {
      context.addIssue({ code: 'custom', path: ['RESEND_API_KEY'], message: 'Resend API key, sender address and app base URL are required for production signup approval notifications.' });
    }
  }
});

export const env = envSchema.parse(process.env);

export const isProduction = env.NODE_ENV === 'production';
