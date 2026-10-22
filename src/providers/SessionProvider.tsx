'use client';
/**
 * Demo session. The role comes from the server (cookie) on first render so server and client agree.
 * Switching role rewrites the cookie and refreshes server components, so route protection is
 * re-evaluated on the server, not just hidden in the UI.
 *
 * Production replaces this with a Cognito-backed session (Authorization Code + PKCE, httpOnly
 * cookies). The role switcher is disabled outside demo mode.
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { ROLES, hasPerm, type DemoUser, type Permission } from '@/lib/domain/roles';
import type { Role } from '@/lib/domain/types';
import { isDemoMode } from '@/lib/configuration/public';
import { toast } from '@/stores/toast-store';
import { useUi } from '@/stores/ui-store';
import { useAssistantStore } from '@/stores/assistant-store';

interface SessionValue {
  role: Role;
  user: DemoUser;
  can: (perm?: Permission | null) => boolean;
  setRole: (role: Role) => void;
}
const SessionContext = createContext<SessionValue | null>(null);
export const ROLE_COOKIE = 'lr-role';

export function SessionProvider({ initialRole, children }: { initialRole: Role; children: ReactNode }) {
  const [role, setRoleState] = useState<Role>(initialRole);
  const router = useRouter();
  const qc = useQueryClient();
  const setRole = useCallback(
    (next: Role) => {
      if (!isDemoMode() || next === role) return;
      document.cookie = `${ROLE_COOKIE}=${next}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
      setRoleState(next);
      useAssistantStore.getState().clear();
      useUi.getState().resetForRole();
      qc.removeQueries();
      toast(`Viewing as ${ROLES[next].label} (${ROLES[next].user.name})`);
      router.refresh();
    },
    [role, qc, router],
  );
  const value = useMemo<SessionValue>(() => ({ role, user: ROLES[role].user, can: (p) => hasPerm(role, p), setRole }), [role, setRole]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const v = useContext(SessionContext);
  if (!v) throw new Error('useSession must be used inside SessionProvider');
  return v;
}
