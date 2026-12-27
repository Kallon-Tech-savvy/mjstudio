import { describe, expect, it, vi } from 'vitest';
import { NotFoundError, ServiceUnavailableError } from '../src/errors.js';
import type { ClientContext } from '../src/auth/context.js';
import { ClientPhotoRepresentationService } from '../src/services/client-photo-representation-service.js';

const client: ClientContext = {
  sessionId: 'session-1',
  clientSessionId: 'session-1',
  galleryAccessId: 'access-1',
  galleryId: 'gallery-1',
  permission: 'view_download',
  isAuthenticated: true,
};

describe('client photo representation authorization', () => {
  it('reads only a ready thumbnail or preview after checking the complete access chain', async () => {
    const body = Buffer.from('webp-image');
    const query = vi.fn(async (_sql: string, _params: unknown[]) => ({
      rows: [{ storageKey: 'studios/private/gallery/photo/preview', mimeType: 'image/webp' }],
    }));
    const readObject = vi.fn(async () => body);
    const service = new ClientPhotoRepresentationService(
      { query } as any,
      { readObject } as any,
    );

    const result = await service.read(client, 'gallery-1', 'photo-1', 'preview');

    expect(result).toEqual({ body, mimeType: 'image/webp' });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("pa.type = $5 AND pa.state = 'current'"),
      ['photo-1', 'gallery-1', 'session-1', 'access-1', 'preview'],
    );
    const sql = query.mock.calls[0][0] as string;
    expect(sql).toContain('JOIN client_sessions cs');
    expect(sql).toContain('JOIN gallery_access ga');
    expect(sql).toContain('cs.revoked_at IS NULL AND ga.revoked_at IS NULL');
    expect(sql).toContain("g.publication_status = 'published' AND g.archived_at IS NULL");
    expect(sql).toContain('p.deleted_at IS NULL AND p.status = \'active\'');
    expect(sql).toContain("pa.processing_status = 'ready'");
    expect(sql).toContain('gallery_delivery_items delivered');
    expect(readObject).toHaveBeenCalledWith('studios/private/gallery/photo/preview');
  });

  it('does not query or read when the client context belongs to another gallery', async () => {
    const query = vi.fn();
    const readObject = vi.fn();
    const service = new ClientPhotoRepresentationService({ query } as any, { readObject } as any);

    await expect(service.read(client, 'gallery-2', 'photo-1', 'thumbnail')).rejects.toBeInstanceOf(NotFoundError);
    expect(query).not.toHaveBeenCalled();
    expect(readObject).not.toHaveBeenCalled();
  });

  it('fails closed when the database does not return a ready derivative', async () => {
    const readObject = vi.fn();
    const service = new ClientPhotoRepresentationService(
      { query: async () => ({ rows: [] }) } as any,
      { readObject } as any,
    );

    await expect(service.read(client, 'gallery-1', 'photo-1', 'thumbnail')).rejects.toBeInstanceOf(NotFoundError);
    expect(readObject).not.toHaveBeenCalled();
  });

  it('fails closed when the storage provider has no private read operation', async () => {
    const service = new ClientPhotoRepresentationService(
      { query: async () => ({ rows: [{ storageKey: 'private-key', mimeType: 'image/webp' }] }) } as any,
      {} as any,
    );

    await expect(service.read(client, 'gallery-1', 'photo-1', 'preview')).rejects.toBeInstanceOf(ServiceUnavailableError);
  });

  it('does not serve missing stored bytes', async () => {
    const service = new ClientPhotoRepresentationService(
      { query: async () => ({ rows: [{ storageKey: 'private-key', mimeType: 'image/webp' }] }) } as any,
      { readObject: async () => null } as any,
    );

    await expect(service.read(client, 'gallery-1', 'photo-1', 'preview')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('rejects non-WebP metadata even when the database row is otherwise ready', async () => {
    const readObject = vi.fn();
    const service = new ClientPhotoRepresentationService(
      { query: async () => ({ rows: [{ storageKey: 'private-key', mimeType: 'image/jpeg' }] }) } as any,
      { readObject } as any,
    );

    await expect(service.read(client, 'gallery-1', 'photo-1', 'preview')).rejects.toBeInstanceOf(NotFoundError);
    expect(readObject).not.toHaveBeenCalled();
  });
});
