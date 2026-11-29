import { scrypt as callbackScrypt, randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import type { Transaction } from './service-common.js';

const scrypt = promisify(callbackScrypt);
export const accountEmail = (email: string) => email.trim().toLowerCase();
/** All credential changes and sign-ins use the same lock before reading users. */
export async function lockAccountIdentity(transaction: Transaction, email: string) {
  await transaction.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`mjstudio-account:${accountEmail(email)}`]);
}
export async function hashAccountPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  const digest = await scrypt(password, salt, 64) as Buffer;
  return `scrypt$${salt}$${digest.toString('hex')}`;
}
