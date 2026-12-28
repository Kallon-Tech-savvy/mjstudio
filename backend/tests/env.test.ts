import { afterEach, describe, expect, it, vi } from 'vitest';

describe('env configuration', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('parses and validates the configured platform administrator recipients', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('PLATFORM_ADMIN_EMAILS', ' admin@example.test, ops@example.test ');
    const { env, getPlatformAdminEmails } = await import('../src/config/env.js');
    expect(env.PLATFORM_ADMIN_EMAILS).toBe(' admin@example.test, ops@example.test ');
    expect(getPlatformAdminEmails(env)).toEqual(['admin@example.test', 'ops@example.test']);
  });

  it('rejects production approval mode without working email notification configuration', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SIGNUP_MODE', 'approval');
    vi.stubEnv('PLATFORM_ADMIN_EMAILS', '');
    vi.stubEnv('RESEND_API_KEY', 're_test_valid_key');
    vi.stubEnv('ACCOUNT_EMAIL_FROM', 'MJ Studio <noreply@example.test>');
    vi.stubEnv('APP_BASE_URL', 'https://studio.example.test');
    const { assertSignupNotificationConfiguration } = await import('../src/config/env.js');
    expect(() => assertSignupNotificationConfiguration()).toThrow(/PLATFORM_ADMIN_EMAILS/);
  });

  it('accepts postgres connection strings with special characters in the credentials', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('PORT', '3001');
    vi.stubEnv('DATABASE_URL', 'postgresql://postgres:[mjstudio-23@12]@db.example.com:5432/postgres');
    vi.stubEnv('APP_BASE_URL', 'http://localhost:3001');
    vi.stubEnv('FRONTEND_ORIGINS', 'http://localhost:3000');
    vi.stubEnv('SESSION_SECRET', '12345678901234567890123456789012');

    const { env } = await import('../src/config/env.js');

    expect(env.DATABASE_URL).toContain('postgresql://postgres:');
    expect(env.DATABASE_URL).toContain('%5B');
    expect(env.DATABASE_URL).toContain('%40');
  });
});
