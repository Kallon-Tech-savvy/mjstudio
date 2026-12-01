import express from 'express';
import request from 'supertest';
import { describe, it, expect, vi } from 'vitest';
import { logger } from '../src/logging/logger.js';
import { photoJobEndpoint } from '../src/infrastructure/photo-job-runtime.js';

const secret = 'worker-fixture-secret-with-32-characters';
function app(value: string | undefined = secret, run = vi.fn(async () => ({ attempted: 2 }))) {
  const server = express(); server.get('/api/internal/photo-jobs', photoJobEndpoint(value, run));
  return { server, run };
}
describe('Scheduled photo worker boundary', () => {
  it('rejects missing, malformed and query-string authorization without doing work', async () => {
    const f = app();
    await request(f.server).get('/api/internal/photo-jobs').expect(401);
    await request(f.server).get('/api/internal/photo-jobs?token=' + secret).expect(401);
    await request(f.server).get('/api/internal/photo-jobs').set('Authorization', 'Bearer bad').expect(401);
    expect(f.run).not.toHaveBeenCalled();
    await request(app('').server).get('/api/internal/photo-jobs').set('Authorization', 'Bearer ').expect(401);
  });
  it('reports attempts accurately and disables caching', async () => {
    const f = app();
    const response = await request(f.server).get('/api/internal/photo-jobs').set('Authorization', `Bearer ${secret}`).expect(200);
    expect(response.body).toEqual({ data: { attempted: 2 } });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(f.run).toHaveBeenCalledTimes(1);
  });
  it('keeps provider credentials and errors out of responses', async () => {
    const f = app(secret, vi.fn(async () => { throw new Error('private-provider-detail'); }));
    const response = await request(f.server).get('/api/internal/photo-jobs').set('Authorization', `Bearer ${secret}`).expect(503);
    expect(JSON.stringify(response.body)).not.toContain('private-provider-detail');
  });
  it.each([
    [undefined, secret, 'header_missing'],
    ['Basic private-fixture', secret, 'header_format_invalid'],
    ['Bearer ' + 'z'.repeat(32), 'x'.repeat(32), 'credential_mismatch'],
    ['Bearer ' + secret, '', 'secret_unconfigured'],
  ])('records only safe authorization categories (%s)', async (header, configured, reason) => {
    const warning = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    try {
      const f = app(configured);
      const call = request(f.server).get('/api/internal/photo-jobs');
      if (header) call.set('Authorization', header);
      const response = await call.expect(401);
      expect(f.run).not.toHaveBeenCalled();
      expect(warning).toHaveBeenCalledWith({ event: 'photo_worker.authorization_rejected', reason }, 'Scheduled photo worker authorization rejected.');
      const exposed = JSON.stringify({ response: response.body, logs: warning.mock.calls });
      expect(exposed).not.toContain('private-fixture');
      expect(exposed).not.toContain('x'.repeat(32));
      expect(exposed).not.toContain('z'.repeat(32));
    } finally { warning.mockRestore(); }
  });

});
