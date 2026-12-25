import { createContext, useContext } from 'react';
import type { MembershipDto, MeResponse } from '@cluberp/shared';

export type AuthState = {
  ready: boolean;
  accessToken: string | null;
  tenantId: string | null;
  me: MeResponse | null;
  membership: MembershipDto | null;
  can: (permission: string) => boolean;
  setSession: (token: string, tenantId: string, me: MeResponse) => void;
  clear: () => void;
};

export const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
