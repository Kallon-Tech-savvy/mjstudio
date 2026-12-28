import { describe, expect, it } from 'vitest';
import { CatalogService } from '../src/services/catalog-service.js';
import type { ClientContext } from '../src/auth/context.js';

const client: ClientContext = {
  sessionId: 'session-1',
  isAuthenticated: true,
  clientSessionId: 'session-1',
  galleryAccessId: 'access-1',
  galleryId: 'gallery-1',
  permission: 'view_download',
};

describe('client gallery final-delivery visibility', () => {
  it('keeps unselected photographs in the photographer catalogue after release', async () => {
    const statements: string[] = [];
    const database = {
      query: async (sql: string) => {
        statements.push(sql);
        if (sql.includes('SELECT 1 FROM galleries')) return { rows: [{ id: 'gallery-1' }] };
        if (sql.includes('COUNT(*)::text AS count')) return { rows: [{ count: '1' }] };
        return { rows: [{ id: 'photo-unselected', galleryId: 'gallery-1', filename: 'not-in-final-set.jpg', status: 'active', position: 1 }] };
      },
    };
    const service = new CatalogService(database as any);

    const result = await service.listPhotos(
      { userId: 'photographer-1', studioId: 'studio-1', role: 'owner' } as any,
      'gallery-1', 1, 20, { selection: 'unselected' },
    );

    expect(result.total).toBe(1);
    expect(result.items.map((item) => item.id)).toEqual(['photo-unselected']);
    expect(statements[1]).toContain('gallery_delivery_items delivered');
    expect(statements[1]).toContain('NOT EXISTS');
    expect(statements[1]).toContain('released.released_at IS NOT NULL');
    expect(statements[2]).toContain('gallery_delivery_items delivered');
    expect(statements[2]).toContain('NOT EXISTS');
  });

  it('restricts individual photo retrieval to the released delivery set', async () => {
    let statement = '';
    const database = {
      query: async (sql: string) => {
        statement = sql;
        return { rows: [{ id: 'photo-1', position: 0, recommended: false, previewStorageKey: 'preview', thumbnailStorageKey: 'thumb' }] };
      },
    };
    const representations = {
      createView: async ({ storageKey }: { storageKey: string }) => ({ url: `https://assets.test/${storageKey}` }),
      createClientView: async (_galleryId: string, photoId: string, derivative: string) => ({ url: `/api/client/galleries/gallery-1/photos/${photoId}/representation/${derivative}`, width: 10, height: 10, mimeType: 'image/webp' }),
    };
    const service = new CatalogService(database as any, representations as any);

    await service.getClientPhoto(client, 'gallery-1', 'photo-1');

    expect(statement).toContain('FROM gallery_deliveries released');
    expect(statement).toContain('JOIN gallery_delivery_items delivered');
    expect(statement).toContain('delivered.photo_id = p.id');
    expect(statement).toContain("delivered.status = 'ready'");
  });

  it('uses the same released-delivery filter for photo pages and the total count', async () => {
    const statements: string[] = [];
    const database = {
      query: async (sql: string) => {
        statements.push(sql);
        if (sql.includes('COUNT(*)::text AS count')) return { rows: [{ count: '1' }] };
        return { rows: [{ id: 'photo-1', position: 0, filename: 'final.jpg', recommended: false, thumbnailStorageKey: 'thumb' }] };
      },
    };
    const representations = {
      createView: async ({ storageKey }: { storageKey: string }) => ({ url: `https://assets.test/${storageKey}` }),
      createClientView: async (_galleryId: string, photoId: string, derivative: string) => ({ url: `/api/client/galleries/gallery-1/photos/${photoId}/representation/${derivative}`, width: 10, height: 10, mimeType: 'image/webp' }),
    };
    const service = new CatalogService(database as any, representations as any);

    const result = await service.listClientPhotos(client, 'gallery-1', 1, 20);

    expect(result.total).toBe(1);
    expect(result.items).toHaveLength(1);
    expect(statements).toHaveLength(2);
    for (const statement of statements) {
      expect(statement).toContain('FROM gallery_deliveries released');
      expect(statement).toContain('JOIN gallery_delivery_items delivered');
      expect(statement).toContain('delivered.photo_id = p.id');
      expect(statement).toContain("delivered.status = 'ready'");
    }
  });
});
