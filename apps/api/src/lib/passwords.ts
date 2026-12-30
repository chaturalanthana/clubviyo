import argon2 from 'argon2';
import { randomToken } from './ids.js';

/**
 * Stands in for a real hash when no account matches. Generated at startup with the same argon2 defaults as real
 * password hashes, so verifying against it costs the same, including on the first sign-in after a restart.
 */
const placeholderHash = await argon2.hash(randomToken());

/**
 * Checks sign-in credentials. A password is always verified, even without an active account, so the response time
 * does not reveal whether the email is registered. Callers must give one error for every `undefined` result.
 */
export async function verifyCredentials<T extends { passwordHash: string; status: string }>(
  account: T | undefined,
  password: string,
): Promise<T | undefined> {
  const matches = await argon2.verify(account?.passwordHash ?? placeholderHash, password);
  return matches && account?.status === 'active' ? account : undefined;
}
