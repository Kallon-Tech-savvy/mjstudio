import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { ResendAccountEmail, configuredAccountEmail } from '../src/infrastructure/account-email.js';
import { createApp } from '../src/app.js';
import { unavailableServices } from '../src/services/container.js';

describe('private account email delivery', () => {
  it('uses a canonical fragment link and a server-only provider request', async () => {
    const send = vi.fn(async () => new Response(JSON.stringify({ id: 'synthetic-message' }), { status: 200 }));
    const mail = new ResendAccountEmail('synthetic-key', 'Studio <accounts@example.test>', 'https://studio.example.test', send);
    await mail.send({ email: 'owner@example.test', purpose: 'signup', token: 'x'.repeat(43) });
    const [url, options] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(options.headers).toMatchObject({ Authorization: 'Bearer synthetic-key' });
    const payload = JSON.parse(String(options.body));
    expect(payload.to).toEqual(['owner@example.test']);
    expect(payload.text).toContain('https://studio.example.test/photographer/setup#token=');
    expect(payload.text).not.toContain('?token=');
    expect(payload.text).toContain('30 minutes');
  });
  it('sends studio invitations as a fragment link that states no gallery access is granted', async () => {
    const send = vi.fn(async () => new Response(JSON.stringify({ id: 'synthetic-message' }), { status: 200 }));
    const mail = new ResendAccountEmail('synthetic-key', 'Studio <accounts@example.test>', 'https://studio.example.test', send);
    await mail.send({ email: 'new@example.test', purpose: 'studio_invitation', token: 'y'.repeat(43), studioName: 'Studio\r\nBcc: x@example.test', role: 'assistant' });
    const payload = JSON.parse(String((send.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(payload.subject).not.toMatch(/[\r\n]/);
    expect(payload.text).toContain('https://studio.example.test/photographer/join#token=');
    expect(payload.text).not.toContain('?token=');
    expect(payload.text).toContain('7 days');
    expect(payload.text).toContain('does not give you access to any client gallery');
  });
  it('sends inquiry alerts that link to the inbox and carry no client details or header injection', async () => {
    const send = vi.fn(async () => new Response(JSON.stringify({ id: 'synthetic-message' }), { status: 200 }));
    const mail = new ResendAccountEmail('synthetic-key', 'Studio <accounts@example.test>', 'https://studio.example.test', send);
    await mail.send({ email: 'owner@example.test', purpose: 'inquiry_alert', kind: 'new', studioName: 'Aya\r\nBcc: x@example.test', linkName: 'Bio\r\nBcc: y@example.test' });
    await mail.send({ email: 'owner@example.test', purpose: 'inquiry_alert', kind: 'paused', studioName: 'Aya', linkName: 'Leaked', limit: 50 });
    const [fresh, paused] = send.mock.calls.map((call) => JSON.parse(String((call as unknown as [string, RequestInit])[1].body)));
    expect(fresh.subject).not.toMatch(/[\r\n]/);
    expect(fresh.text).toContain('https://studio.example.test/photographer/inquiries');
    expect(fresh.text).toContain('at most one of these an hour');
    expect(paused.subject).toContain('paused');
    expect(paused.text).toContain('50 messages');
  });
  it('retries transient Resend failures and stops after a successful response', async () => {
    const send = vi.fn()
      .mockResolvedValueOnce(new Response('temporarily unavailable', { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'recovered-message' }), { status: 200 }));
    const mail = new ResendAccountEmail('synthetic-key', 'accounts@example.test', 'https://studio.example.test', send);
    await mail.send({ email: 'owner@example.test', purpose: 'application_alert', studioName: 'North Studio' });
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('does not retry permanent provider rejection', async () => {
    const send = vi.fn(async () => new Response('invalid sender', { status: 422 }));
    const mail = new ResendAccountEmail('synthetic-key', 'accounts@example.test', 'https://studio.example.test', send);
    await expect(mail.send({ email: 'owner@example.test', purpose: 'application_alert', studioName: 'North Studio' })).rejects.toThrow('Account email delivery is unavailable');
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('fails honestly when unconfigured and never leaks provider failures', async () => {
    expect(() => configuredAccountEmail({}).assertConfigured()).toThrow('Account email delivery is unavailable');
    const send = vi.fn(async () => new Response('provider-private-details', { status: 401 }));
    const mail = new ResendAccountEmail('synthetic-key', 'accounts@example.test', 'https://studio.example.test', send);
    await expect(mail.send({ email: 'owner@example.test', purpose: 'password_changed' })).rejects.toThrow('Account email delivery is unavailable');
    expect(() => new ResendAccountEmail('synthetic-key', 'accounts@example.test', 'https://attacker.example/path')).toThrow();
    expect(() => new ResendAccountEmail('synthetic-key', 'accounts@example.test', 'http://studio.example.test')).toThrow();
  });
  it('rejects forged ownership fields, protects origins and never caches account responses', async () => {
    const services = unavailableServices();
    services.rateLimits.assertAllowed = vi.fn(async () => undefined);
    services.accounts.request = vi.fn(async () => ({ accepted: true }));
    const app = createApp(services, { allowedOrigins: ['https://studio.example.test'] });
    const response = await request(app).post('/api/auth/account/request').set('Origin', 'https://studio.example.test').send({ email: 'owner@example.test' }).expect(202);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.data).toEqual({ accepted: true });
    await request(app).post('/api/auth/account/request').set('Origin', 'https://studio.example.test').send({ email: 'owner@example.test', studioId: 'other-studio' }).expect(422);
    await request(app).post('/api/auth/account/request').set('Origin', 'https://attacker.example').send({ email: 'owner@example.test' }).expect(403);
    expect(services.accounts.request).toHaveBeenCalledTimes(1);
  });
});
