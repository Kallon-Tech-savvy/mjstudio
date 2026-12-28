import { z } from 'zod';
import { ServiceUnavailableError } from '../errors.js';
import type { AccountEmailDelivery, AccountEmailMessage } from '../services/account-service.js';

const unavailable = () => new ServiceUnavailableError('Account email delivery is unavailable. Please try later or contact the site operator.');
export function unavailableAccountEmail(): AccountEmailDelivery {
  return { assertConfigured() { throw unavailable(); }, async send() { throw unavailable(); } };
}

export class ResendAccountEmail implements AccountEmailDelivery {
  private readonly origin: string;
  constructor(private readonly apiKey: string, private readonly from: string, baseUrl: string, private readonly request: typeof fetch = fetch, allowLocalHttp = false) {
    const url = new URL(baseUrl);
    const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !(allowLocalHttp && local && url.protocol === 'http:')) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw unavailable();
    const address = from.match(/<([^<>]+)>$/)?.[1] ?? from;
    if (!apiKey || /[\r\n]/.test(apiKey + from) || !z.email().safeParse(address.trim()).success) throw unavailable();
    this.origin = url.origin;
  }
  assertConfigured() {}
  async send(message: AccountEmailMessage) {
    let subject: string;
    let text: string;
    if (message.purpose === 'password_changed') {
      subject = 'Your MJ Studio password was changed';
      text = `Your password was changed and previous photographer sign-ins were ended.\n\nIf you did not do this, request recovery immediately: ${this.origin}/photographer/recover\n\nMJ Studio`;
    } else if (message.purpose === 'email_change') {
      const url = new URL('/photographer/confirm-email', this.origin);
      url.hash = new URLSearchParams({ token: message.token }).toString();
      subject = 'Confirm your new MJ Studio email address';
      text = `Confirm that this address should be your MJ Studio sign-in:\n\n${url.toString()}\n\nOpen the link while signed in to MJ Studio. It expires in 1 hour and can be used once. If you did not ask for this, ignore this email; nothing will change.\n\nMJ Studio`;
    } else if (message.purpose === 'email_changed') {
      subject = 'Your MJ Studio email address was changed';
      const masked = message.newEmail.replace(/^(.).*(@.*)$/, '$1***$2');
      text = `The email address for your MJ Studio account was changed to ${masked}.\n\nIf you did not do this, secure your account immediately: ${this.origin}/photographer/recover\n\nMJ Studio`;
    } else if (message.purpose === 'gallery_invitation') {
      const url = new URL('/client/access', this.origin);
      url.searchParams.set('galleryId', message.galleryId);
      url.hash = new URLSearchParams({ secret: message.token }).toString();
      const studio = message.studioName.replace(/[\r\n]+/g, ' ').slice(0, 200);
      const gallery = message.galleryName.replace(/[\r\n]+/g, ' ').slice(0, 200);
      subject = `${studio} shared a private gallery with you`;
      text = `${studio} has shared the gallery "${gallery}" with you.\n\nOpen your private gallery:\n\n${url.toString()}\n\nYou will also need a 6-digit PIN. ${studio} will give it to you separately; it is not in this email.\n\nPlease do not forward this email. If you were not expecting it, ignore it.\n\n${studio} via MJ Studio`;
    } else if (message.purpose === 'application_alert') {
      // Studio name only: applicant details stay in the admin screen.
      const url = new URL('/photographer/admin/applications', this.origin).toString();
      const studio = message.studioName.replace(/[\r\n]+/g, ' ').slice(0, 200);
      subject = `New studio application: ${studio}`;
      text = `A studio applied to join MJ Studio: ${studio}.\n\nReview it:\n\n${url}\n\nMJ Studio`;
    } else if (message.purpose === 'inquiry_alert') {
      // No client details: names, emails and messages stay inside the studio.
      const url = new URL('/photographer/inquiries', this.origin).toString();
      const studio = message.studioName.replace(/[\r\n]+/g, ' ').slice(0, 200);
      const link = message.linkName.replace(/[\r\n]+/g, ' ').slice(0, 200);
      if (message.kind === 'paused') {
        subject = `A referral link is paused: ${link}`;
        text = `The referral link "${link}" reached its daily limit of ${message.limit ?? 50} messages and is paused for up to 24 hours. Other links keep working.\n\nIf the messages look like junk, turn the link off and share a new one:\n\n${url}\n\n${studio} via MJ Studio`;
      } else {
        subject = `New message for ${studio}`;
        text = `Someone sent a message through the referral link "${link}".\n\nOpen your inquiries:\n\n${url}\n\nTo avoid flooding your inbox, you get at most one of these an hour.\n\n${studio} via MJ Studio`;
      }
    } else if (message.purpose === 'studio_invitation') {
      const url = new URL('/photographer/join', this.origin);
      url.hash = new URLSearchParams({ token: message.token }).toString();
      const studio = message.studioName.replace(/[\r\n]+/g, ' ').slice(0, 200);
      subject = `You are invited to join ${studio} on MJ Studio`;
      text = `You have been invited to join ${studio} as ${message.role === 'admin' ? 'an' : 'a'} ${message.role}.\n\nReview the invitation:\n\n${url.toString()}\n\nThis link expires in 7 days and can be used once. Joining a studio does not give you access to any client gallery until the studio shares one with you. If you were not expecting this, ignore this email.\n\nMJ Studio`;
    } else {
      const signup = message.purpose === 'signup';
      const url = new URL(signup ? '/photographer/setup' : '/photographer/reset-password', this.origin);
      url.hash = new URLSearchParams({ token: message.token }).toString();
      subject = signup ? 'Verify your email to create your MJ Studio account' : 'Your MJ Studio account recovery link';
      const lifetime = message.expiresInHours ? `${message.expiresInHours / 24 >= 1 ? Math.round(message.expiresInHours / 24) + ' days' : message.expiresInHours + ' hours'}` : `${signup ? 30 : 15} minutes`;
      text = `${signup ? (message.expiresInHours ? 'Your studio was approved. Continue creating your private photography studio' : 'Continue creating your private photography studio') : 'Continue your account recovery request'}:\n\n${url.toString()}\n\nThis link expires in ${lifetime} and can be used once. If you did not request it, ignore this email. Never share this link or your password.\n\nMJ Studio`;
    }
    const payload = JSON.stringify({ from: this.from, to: [message.email], subject, text });
    // Retry only transient provider/network failures. Permanent 4xx responses are
    // not retried, and the public error never includes provider response details.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await this.request('https://api.resend.com/emails', {
          method: 'POST', signal: AbortSignal.timeout(10_000),
          headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
          body: payload,
        });
        if (!response.ok) {
          const retryable = response.status === 429 || response.status >= 500;
          await response.body?.cancel();
          if (!retryable || attempt === 2) throw unavailable();
        } else {
          const result = await response.json() as { id?: unknown };
          if (typeof result.id === 'string' && result.id) return;
          if (attempt === 2) throw unavailable();
        }
      } catch (error) {
        if (attempt === 2 || error instanceof ServiceUnavailableError) throw unavailable();
      }
      await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
    }
    throw unavailable();
  }
}

export function configuredAccountEmail(config: { RESEND_API_KEY?: string; ACCOUNT_EMAIL_FROM?: string; APP_BASE_URL?: string; NODE_ENV?: string }): AccountEmailDelivery {
  if (!config.RESEND_API_KEY || !config.ACCOUNT_EMAIL_FROM || !config.APP_BASE_URL) return unavailableAccountEmail();
  try { return new ResendAccountEmail(config.RESEND_API_KEY, config.ACCOUNT_EMAIL_FROM, config.APP_BASE_URL, fetch, config.NODE_ENV === 'development'); }
  catch { return unavailableAccountEmail(); }
}
