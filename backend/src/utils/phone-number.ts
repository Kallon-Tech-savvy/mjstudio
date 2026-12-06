import { ValidationError } from '../errors.js';

/**
 * Normalize an explicitly international phone number into E.164.
 * This validates E.164 structure; it does not infer a country or verify
 * whether a national number is allocated by a carrier.
 */
export function normalizeE164Phone(value: string | null | undefined): string | null {
  if (value == null || value.trim() === '') return null;

  const compact = value.trim().replace(/[\s().-]/g, '');
  if (!/^\+[1-9]\d{1,14}$/.test(compact)) {
    throw new ValidationError(
      'INVALID_PHONE_NUMBER',
      'Enter a valid international phone number with its country code, for example +232XXXXXXXX.',
    );
  }

  return compact;
}
