import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { hasPermission, type MeResponse } from '@cluberp/shared';
import { AuthContext, useAuth, type AuthState } from './auth-context.js';
import { feedback } from '@cluberp/ui';
import {
  api,
  getAccessToken,
  getStoredMe,
  getTenantId,
  refreshAccessToken,
  registerAuthHandlers,
  scheduleAccessTokenRefresh,
  setAccessToken,
  setStoredMe,
  setTenantId,
} from './api.js';

export { useAuth };

export async function fetchMe(): Promise<MeResponse> {
  return api<MeResponse>('/v1/auth/me', { cache: 'no-store' });
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [accessToken, setToken] = useState<string | null>(getAccessToken());
  const [tenantId, setTid] = useState<string | null>(getTenantId());
  const [me, setMe] = useState<MeResponse | null>(() => (getAccessToken() ? getStoredMe() : null));
  const [ready, setReady] = useState(() => Boolean(getAccessToken()));
  const membership = me?.memberships.find((item) => item.tenantId === tenantId) ?? me?.memberships[0] ?? null;

  useEffect(
    () =>
      registerAuthHandlers({
        onTokenRefreshed: (token) => setToken(token),
        onSessionExpired: () => {
          setAccessToken(null);
          setTenantId(null);
          setStoredMe(null);
          setToken(null);
          setTid(null);
          setMe(null);
          feedback.warning('Your session expired. Please sign in again.');
        },
      }),
    [],
  );

  useEffect(() => {
    if (getAccessToken()) {
      setReady(true);
      return;
    }
    let cancelled = false;
    void (async () => {
      const token = await refreshAccessToken();
      if (cancelled) return;
      if (token) {
        setToken(token);
        try {
          const nextMe = await fetchMe();
          setStoredMe(nextMe);
          setMe(nextMe);
          const nextTenant = getTenantId() ?? nextMe.memberships[0]?.tenantId ?? null;
          if (nextTenant) {
            setTenantId(nextTenant);
            setTid(nextTenant);
          }
        } catch {
          /* ignore */
        }
      }
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!accessToken) return;
    return scheduleAccessTokenRefresh(accessToken, refreshAccessToken);
  }, [accessToken]);

  const value = useMemo<AuthState>(
    () => ({
      ready,
      accessToken,
      tenantId,
      me,
      membership,
      can: (permission) => Boolean(membership && hasPermission(membership.permissions, permission)),
      setSession: (token, nextTenant, nextMe) => {
        setAccessToken(token);
        setTenantId(nextTenant);
        setStoredMe(nextMe);
        setToken(token);
        setTid(nextTenant);
        setMe(nextMe);
      },
      clear: () => {
        setAccessToken(null);
        setTenantId(null);
        setStoredMe(null);
        setToken(null);
        setTid(null);
        setMe(null);
      },
    }),
    [ready, accessToken, tenantId, me, membership],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
