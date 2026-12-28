import { describe, expect, it, vi } from 'vitest';
import type { PhotographerContext } from '../src/auth/context.js';
import { FeedbackService } from '../src/services/client-workflow-services.js';
import { GalleryAccessService } from '../src/services/client-access-service.js';

const actor: PhotographerContext = {
  userId: 'user-1',
  studioId: 'studio-1',
  role: 'owner',
  sessionToken: 'session-token',
};

const membership = {
  id: 'gallery-1',
  studio_id: 'studio-1',
  role: 'owner',
  workflow_status: 'reviewing',
  publication_status: 'published',
  archived_at: null,
};

const createDatabase = (current: Array<{ id: string; expires_at: Date | null; permission: 'view' | 'view_download' }> = []) => {
  const statements: Array<{ sql: string; values?: unknown[] }> = [];
  const transaction = {
    query: vi.fn(async (sql: string, values?: unknown[]) => {
      statements.push({ sql, values });
      if (sql.includes('SELECT id, client_id FROM galleries')) return { rows: [{ id: 'gallery-1', client_id: 'client-1' }] };
      if (sql.includes('SELECT id, expires_at, permission FROM gallery_access')) return { rows: current };
      return { rows: [] };
    }),
    release: vi.fn(),
  };
  const database = {
    query: vi.fn(async (sql: string) => sql.includes('FROM galleries g') ? { rows: [membership] } : { rows: [] }),
    connect: vi.fn(async () => transaction),
  };
  return { database, transaction, statements };
};

describe('GalleryAccessService invitation response provenance', () => {
  it('creates a fresh grant on reset without reassigning any historical responses', async () => {
    const { database, transaction, statements } = createDatabase([{ id: 'previous-grant', expires_at: null, permission: 'view' }]);
    const service = new GalleryAccessService(database as never, { deliver: vi.fn(), resend: vi.fn() }, () => 'replacement-grant');

    await service.reset(actor, 'gallery-1', 'view_download');

    expect(statements.some(({ sql }) => sql.includes('INSERT INTO gallery_access'))).toBe(true);
    for (const table of ['gallery_selections', 'photo_selections', 'gallery_feedback', 'photo_feedback']) {
      expect(statements.some(({ sql }) => sql.includes(`UPDATE ${table} SET gallery_access_id`))).toBe(false);
    }
    expect(statements.some(({ sql }) => sql.includes('ORDER BY created_at DESC LIMIT 1'))).toBe(false);
    expect(statements[0].sql).toBe('BEGIN');
    expect(statements.at(-1)?.sql).toBe('COMMIT');
    expect(transaction.release).toHaveBeenCalledOnce();
  });

  it.each([
    { state: 'revoked', current: [] as Array<{ id: string; expires_at: Date | null; permission: 'view' | 'view_download' }> },
    { state: 'expired', current: [{ id: 'expired-grant', expires_at: new Date(0), permission: 'view' }] },
  ])('issues a fresh invitation after the previous grant was $state without carrying over responses', async ({ current }) => {
    const { database, statements } = createDatabase(current);
    const service = new GalleryAccessService(database as never, { deliver: vi.fn(), resend: vi.fn() }, () => 'replacement-grant');

    await service.create(actor, 'gallery-1', { permission: 'view_download' });

    expect(statements.some(({ sql }) => sql.includes('INSERT INTO gallery_access'))).toBe(true);
    expect(statements.some(({ sql }) => sql.includes('SELECT id FROM gallery_access'))).toBe(false);
    for (const table of ['gallery_selections', 'photo_selections', 'gallery_feedback', 'photo_feedback']) {
      expect(statements.some(({ sql }) => sql.includes(`UPDATE ${table} SET gallery_access_id`))).toBe(false);
    }
    expect(statements.at(-1)?.sql).toBe('COMMIT');
  });

  it('keeps feedback from revoked grants visible to the studio', async () => {
    let feedbackQuery = '';
    const database = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('FROM galleries g')) return { rows: [membership] };
        feedbackQuery = sql;
        return { rows: [{ id: 'feedback-1', message: 'Please keep this moment.' }] };
      }),
    };
    const service = new FeedbackService(database as never);

    await expect(service.listForStudio(actor, 'gallery-1')).resolves.toEqual([
      { id: 'feedback-1', message: 'Please keep this moment.' },
    ]);
    expect(feedbackQuery).toContain('WHERE ga.gallery_id = $1');
    expect(feedbackQuery).not.toContain('ga.revoked_at IS NULL');
  });
});
