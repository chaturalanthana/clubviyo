import {
  ErrorCode,
  TENANT_HEADER,
  type ApiErrorBody,
  type MeResponse,
} from '@cluberp/shared';

const TOKEN_KEY = 'cluberp.accessToken';
const TENANT_KEY = 'cluberp.tenantId';
const ME_KEY = 'cluberp.me';
const PLATFORM_ACTING_KEY = 'cluberp.platformActing';
const PLATFORM_TENANT_NAME_KEY = 'cluberp.platformActingTenantName';
const REFRESH_BUFFER_MS = 60_000;

type AuthHandlers = {
  onTokenRefreshed?: (token: string) => void;
  onSessionExpired?: () => void;
};

let authHandlers: AuthHandlers = {};
let refreshInFlight: Promise<string | null> | null = null;

function readStored(key: string): string | null {
  return localStorage.getItem(key);
}

function writeStored(key: string, value: string | null): void {
  if (value === null) localStorage.removeItem(key);
  else localStorage.setItem(key, value);
}

export function getAccessToken(): string | null {
  return readStored(TOKEN_KEY);
}
export function setAccessToken(token: string | null): void {
  writeStored(TOKEN_KEY, token);
}
export function getTenantId(): string | null {
  return readStored(TENANT_KEY);
}
export function setTenantId(id: string | null): void {
  writeStored(TENANT_KEY, id);
}
export function getStoredMe(): MeResponse | null {
  const raw = readStored(ME_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as MeResponse;
  } catch {
    writeStored(ME_KEY, null);
    return null;
  }
}
export function setStoredMe(me: MeResponse | null): void {
  writeStored(ME_KEY, me ? JSON.stringify(me) : null);
}
export function isPlatformActingAsTenant(): boolean {
  return readStored(PLATFORM_ACTING_KEY) === '1';
}
export function getPlatformActingTenantName(): string | null {
  return readStored(PLATFORM_TENANT_NAME_KEY);
}
export function setPlatformActingAsTenant(input: { active: boolean; tenantName?: string | null }): void {
  if (input.active) {
    writeStored(PLATFORM_ACTING_KEY, '1');
    if (input.tenantName) writeStored(PLATFORM_TENANT_NAME_KEY, input.tenantName);
  } else {
    writeStored(PLATFORM_ACTING_KEY, null);
    writeStored(PLATFORM_TENANT_NAME_KEY, null);
  }
}

export function registerAuthHandlers(handlers: AuthHandlers): () => void {
  authHandlers = handlers;
  return () => {
    authHandlers = {};
  };
}

export function getAccessTokenExpiry(token: string): number | null {
  try {
    const segment = token.split('.')[1];
    if (!segment) return null;
    const payload = JSON.parse(atob(segment.replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: unknown };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

function clearStoredSession(): void {
  setAccessToken(null);
  setTenantId(null);
  setStoredMe(null);
  setPlatformActingAsTenant({ active: false });
}

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const refreshPath = isPlatformActingAsTenant() ? '/v1/platform/auth/refresh' : '/v1/auth/refresh';
      const response = await fetch(refreshPath, {
        method: 'POST',
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) return null;
      const body = (await response.json()) as { accessToken: string };
      setAccessToken(body.accessToken);
      authHandlers.onTokenRefreshed?.(body.accessToken);
      return body.accessToken;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export class ApiClientError extends Error {
  constructor(public readonly body: ApiErrorBody) {
    super(body.message);
  }
}

function buildJsonHeaders(init: RequestInit): Headers {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getAccessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const tenantId = getTenantId();
  if (tenantId) headers.set(TENANT_HEADER, tenantId);
  return headers;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = buildJsonHeaders(init);
  for (let retried = false; ; retried = true) {
    const response = await fetch(path, { ...init, headers, credentials: 'include' });
    if (response.status === 204) return undefined as T;
    const text = await response.text();
    const body = text ? (JSON.parse(text) as T | ApiErrorBody) : (undefined as T);
    if (response.ok) return body as T;
    const errorBody = (body ?? {
      code: ErrorCode.INTERNAL,
      message: response.statusText,
      correlationId: '',
    }) as ApiErrorBody;
    if (!retried && response.status === 401 && errorBody.code === ErrorCode.UNAUTHENTICATED) {
      const refreshed = await refreshAccessToken();
      if (refreshed) {
        headers.set('Authorization', `Bearer ${refreshed}`);
        continue;
      }
      clearStoredSession();
      authHandlers.onSessionExpired?.();
    }
    throw new ApiClientError(errorBody);
  }
}

export async function apiBlob(path: string): Promise<Blob> {
  const headers = new Headers({ Accept: '*/*' });
  const token = getAccessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const tenantId = getTenantId();
  if (tenantId) headers.set(TENANT_HEADER, tenantId);
  for (let retried = false; ; retried = true) {
    const response = await fetch(path, { headers, credentials: 'include' });
    if (response.ok) return response.blob();
    if (!retried && response.status === 401) {
      const refreshed = await refreshAccessToken();
      if (refreshed) {
        headers.set('Authorization', `Bearer ${refreshed}`);
        continue;
      }
      clearStoredSession();
      authHandlers.onSessionExpired?.();
    }
    throw new Error('Could not load file.');
  }
}

export async function apiDownload(path: string): Promise<void> {
  const headers = new Headers({ Accept: '*/*' });
  const token = getAccessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const tenantId = getTenantId();
  if (tenantId) headers.set(TENANT_HEADER, tenantId);
  const response = await fetch(path, { headers, credentials: 'include' });
  if (!response.ok) throw new Error('Download failed.');
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'export.csv';
  link.click();
  URL.revokeObjectURL(url);
}

export function scheduleAccessTokenRefresh(accessToken: string, refresh: () => Promise<string | null>): () => void {
  const expiresAt = getAccessTokenExpiry(accessToken);
  if (!expiresAt) return () => undefined;
  const delay = Math.max(expiresAt - Date.now() - REFRESH_BUFFER_MS, 0);
  const timer = window.setTimeout(() => {
    void refresh();
  }, delay);
  return () => window.clearTimeout(timer);
}
