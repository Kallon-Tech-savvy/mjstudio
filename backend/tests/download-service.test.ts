import { describe, expect, it, vi } from 'vitest';
import type { ClientContext } from '../src/auth/context.js';
import { DownloadService } from '../src/services/client-workflow-services.js';

const client: ClientContext = {
  clientSessionId: 'session-1',
  galleryAccessId: 'access-1',
  galleryId: 'gallery-1',
  permission: 'view_download',
};

function createDatabase() {
  const query = vi.fn(async (sql: string) => {
    if (sql.includes('SELECT id, downloads_enabled')) return { rows: [{ id: 'gallery-1', downloads_enabled: true }] };
    if (sql.includes('SELECT 1 FROM client_sessions')) return { rows: [{ '?column?': 1 }] };
    if (sql.includes('FROM gallery_deliveries')) return { rows: [{ '?column?': 1 }] };
    if (sql.includes('SELECT pa.id AS source_asset_id')) return { rows: [{ source_asset_id: 'asset-1', download_key: 'studios/assets/photo-1/download-asset-9', photo_id: 'photo-1', filename: 'portrait.jpg' }] };
    return { rows: [], rowCount: 1 };
  });
  const transaction = { query, release: vi.fn() };
  return { query: vi.fn(), connect: vi.fn(async () => transaction), transaction };
}

describe('DownloadService', () => {
  it('does not record a download if capability creation fails', async () => {
    const database = createDatabase();
    const storage = {
      createDownloadCapability: vi.fn().mockRejectedValue(new Error('Storage unavailable')),
    };
    const service = new DownloadService(database as never, storage as never);

    await expect(service.create(client, 'photo-1')).rejects.toThrow('Storage unavailable');
    expect(database.transaction.query).toHaveBeenCalledWith('BEGIN');
    expect(database.transaction.query).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO photo_downloads'),
      expect.anything(),
    );
    expect(database.transaction.query).toHaveBeenCalledWith('ROLLBACK');
    expect(database.transaction.release).toHaveBeenCalledOnce();
  });

  it('records a download only after issuing its capability', async () => {
    const database = createDatabase();
    const order: string[] = [];
    database.transaction.query.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT id, downloads_enabled')) return { rows: [{ id: 'gallery-1', downloads_enabled: true }] };
      if (sql.includes('SELECT 1 FROM client_sessions')) return { rows: [{ '?column?': 1 }] };
      if (sql.includes('FROM gallery_deliveries')) return { rows: [{ '?column?': 1 }] };
    if (sql.includes('SELECT pa.id AS source_asset_id')) return { rows: [{ source_asset_id: 'asset-1', download_key: 'studios/assets/photo-1/download-asset-9', photo_id: 'photo-1', filename: 'portrait.jpg' }] };
      if (sql.includes('INSERT INTO photo_downloads')) order.push('record');
      return { rows: [], rowCount: 1 };
    });
    const storage = {
      createDownloadCapability: vi.fn(async () => {
        order.push('capability');
        return { url: 'https://storage.example/download', expiresAt: new Date() };
      }),
    };
    const service = new DownloadService(database as never, storage as never, () => 'download-1');

    await expect(service.create(client, 'photo-1')).resolves.toMatchObject({ url: 'https://storage.example/download' });
    expect(order).toEqual(['capability', 'record']);
    expect(database.transaction.query).toHaveBeenCalledWith('COMMIT');
    expect(database.transaction.release).toHaveBeenCalledOnce();
  });

  it('refuses downloads until the final photographs are released', async () => {
    const database = createDatabase();
    database.transaction.query.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT id, downloads_enabled')) return { rows: [{ id: 'gallery-1', downloads_enabled: true }] };
      if (sql.includes('SELECT 1 FROM client_sessions')) return { rows: [{ '?column?': 1 }] };
      if (sql.includes('FROM gallery_deliveries WHERE')) return { rows: [] };
      return { rows: [], rowCount: 1 };
    });
    const storage = { createDownloadCapability: vi.fn() };
    const service = new DownloadService(database as never, storage as never);
    await expect(service.create(client as never, 'photo-1')).rejects.toMatchObject({ code: 'DOWNLOAD_NOT_RELEASED' });
    expect(storage.createDownloadCapability).not.toHaveBeenCalled();
  });
});
