import { describe, expect, it } from 'vitest';
import { normalizeE164Phone } from '../src/utils/phone-number.js';

describe('normalizeE164Phone', () => {
  it('normalizes formatting without changing the international number', () => {
    expect(normalizeE164Phone('+232 76 123 456')).toBe('+23276123456');
    expect(normalizeE164Phone('+1 (415) 555-2671')).toBe('+14155552671');
  });

  it('allows an absent optional phone number', () => {
    expect(normalizeE164Phone(undefined)).toBeNull();
    expect(normalizeE164Phone(null)).toBeNull();
    expect(normalizeE164Phone('   ')).toBeNull();
  });

  it.each(['23276123456', '076123456', '+0', '+1234567890123456', '+abc123'])(
    'rejects invalid or non-international input: %s',
    (value) => {
      expect(() => normalizeE164Phone(value)).toThrowError(/country code/i);
    },
  );
});
