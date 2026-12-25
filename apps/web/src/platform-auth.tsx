import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { PlatformMeResponse } from '@cluberp/shared';
import {
  getPlatformAccessToken,
  getStoredPlatformMe,
  setPlatformAccessToken,
  setStoredPlatformMe,
} from './platform-api.js';

type PlatformAuthState = {
  accessToken: string | null;
  me: PlatformMeResponse | null;
  setSession: (token: string, me: PlatformMeResponse) => void;
  clear: () => void;
};

const PlatformAuthContext = createContext<PlatformAuthState | null>(null);

export function PlatformAuthProvider({ children }: { children: ReactNode }) {
  const [accessToken, setToken] = useState<string | null>(getPlatformAccessToken());
  const [me, setMe] = useState<PlatformMeResponse | null>(() =>
    getPlatformAccessToken() ? getStoredPlatformMe() : null,
  );
  const value = useMemo<PlatformAuthState>(
    () => ({
      accessToken,
      me,
      setSession: (token, nextMe) => {
        setPlatformAccessToken(token);
        setStoredPlatformMe(nextMe);
        setToken(token);
        setMe(nextMe);
      },
      clear: () => {
        setPlatformAccessToken(null);
        setStoredPlatformMe(null);
        setToken(null);
        setMe(null);
      },
    }),
    [accessToken, me],
  );
  return <PlatformAuthContext.Provider value={value}>{children}</PlatformAuthContext.Provider>;
}

export function usePlatformAuth() {
  const ctx = useContext(PlatformAuthContext);
  if (!ctx) throw new Error('usePlatformAuth must be used within PlatformAuthProvider');
  return ctx;
}
