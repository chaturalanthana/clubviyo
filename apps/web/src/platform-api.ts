import { ErrorCode, type ApiErrorBody, type PlatformMeResponse } from '@cluberp/shared';

const TOKEN_KEY = 'cluberp.platform.accessToken';
const ME_KEY = 'cluberp.platform.me';

export function getPlatformAccessToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}
export function setPlatformAccessToken(token: string | null): void {
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
}
export function getStoredPlatformMe(): PlatformMeResponse | null {
  const raw = sessionStorage.getItem(ME_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PlatformMeResponse;
  } catch {
    return null;
  }
}
export function setStoredPlatformMe(me: PlatformMeResponse | null): void {
  if (me) sessionStorage.setItem(ME_KEY, JSON.stringify(me));
  else sessionStorage.removeItem(ME_KEY);
}

export class PlatformApiClientError extends Error {
  constructor(public readonly body: ApiErrorBody) {
    super(body.message);
  }
}

export async function platformApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const token = getPlatformAccessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(path, { ...init, headers, credentials: 'include' });
  if (response.status === 204) return undefined as T;
  const body = (await response.json()) as T | ApiErrorBody;
  if (response.ok) return body as T;
  throw new PlatformApiClientError(
    (body as ApiErrorBody) ?? { code: ErrorCode.INTERNAL, message: 'Request failed.', correlationId: '' },
  );
}
