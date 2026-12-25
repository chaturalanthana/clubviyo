import { SignJWT, jwtVerify } from 'jose';
import { loadConfig } from '../config.js';
import { randomToken, sha256 } from './ids.js';

const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export type AccessAudience = 'tenant' | 'platform';

export type AccessClaims = {
  sub: string;
  sessionId: string;
  aud: AccessAudience;
};

function accessSecret(): Uint8Array {
  return new TextEncoder().encode(loadConfig().JWT_ACCESS_SECRET);
}

export async function signAccessToken(
  claims: Omit<AccessClaims, 'aud'> & { aud?: AccessAudience },
): Promise<string> {
  const aud = claims.aud ?? 'tenant';
  return new SignJWT({ sessionId: claims.sessionId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.sub)
    .setAudience(aud)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TTL_SECONDS}s`)
    .sign(accessSecret());
}

export async function verifyAccessToken(
  token: string,
  expectedAud: AccessAudience = 'tenant',
): Promise<AccessClaims> {
  const { payload } = await jwtVerify(token, accessSecret());
  if (!payload.sub || typeof payload.sessionId !== 'string') {
    throw new Error('Invalid access token');
  }
  const aud = payload.aud === 'platform' ? 'platform' : 'tenant';
  if (aud !== expectedAud) throw new Error('Invalid access token audience');
  return { sub: payload.sub, sessionId: payload.sessionId, aud };
}

export function issueRefreshToken(): { token: string; hash: string; expiresAt: Date } {
  const token = randomToken();
  return { token, hash: sha256(token), expiresAt: new Date(Date.now() + REFRESH_TTL_MS) };
}

export function hashRefreshToken(token: string): string {
  return sha256(token);
}

export const REFRESH_COOKIE = 'cluberp_refresh';
export const PLATFORM_REFRESH_COOKIE = 'cluberp_platform_refresh';
