'use client';
/**
 * Session for the browser. The server decides it (demo role cookie, or a verified Cognito session
 * in live mode) and passes display data only; tokens stay in HttpOnly cookies.
 *
 * Demo mode: switching role rewrites the cookie and refreshes server components, so route
 * protection is re-evaluated on the server, not just hidden in the UI.
 * Live mode: the role comes from Cognito groups and can't be switched; sign-out revokes the
 * refresh token on the server and clears the session cookies.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { ROLES, hasPerm, type DemoUser, type Permission } from '@/lib/domain/roles';
import type { Role } from '@/lib/domain/types';
import type { PublicSession } from '@/lib/auth/public-session';
import { isDemoMode } from '@/lib/configuration/public';
import { toast } from '@/stores/toast-store';
import { useUi } from '@/stores/ui-store';
import { useAssistantStore } from '@/stores/assistant-store';
import { announceSessionChange, SESSION_CHANGE_KEY } from '@/lib/auth/session-events';

interface SessionValue {
  role: Role;
  user: DemoUser;
  authenticated: boolean;
  kind: PublicSession['kind'];
  hasCustomerId: boolean;
  email?: string;
  groups: string[];
  allowedRoles: Role[];
  /** Live mode: switch to another role the user's Cognito groups grant (checked on the server). */
  switchRole: (role: Role) => Promise<string | null>;
  can: (perm?: Permission | null) => boolean;
  setRole: (role: Role) => void;
  signOut: () => Promise<void>;
}
const SessionContext = createContext<SessionValue | null>(null);
export const ROLE_COOKIE = 'lr-role';

export function SessionProvider({ session, children }: { session: PublicSession; children: ReactNode }) {
  const [role, setRoleState] = useState<Role>(session.role);
  const router = useRouter();
  const qc = useQueryClient();
  const leaving = useRef(false);
  useEffect(() => {
    if (isDemoMode()) return;
    const clear = () => {
      qc.clear();
      useAssistantStore.getState().clear();
      useUi.getState().resetForRole();
    };
    const expired = () => {
      if (leaving.current) return;
      leaving.current = true;
      clear();
      const next = window.location.pathname + window.location.search;
      // Full navigation discards the old server-rendered session and all in-memory state.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/login?next=${encodeURIComponent(next)}&reason=expired`);
    };
    const changed = (event: StorageEvent) => {
      if (event.key !== SESSION_CHANGE_KEY) return;
      clear();
      window.location.reload();
    };
    window.addEventListener('logiresolve-session-expired', expired);
    window.addEventListener('storage', changed);
    return () => {
      window.removeEventListener('logiresolve-session-expired', expired);
      window.removeEventListener('storage', changed);
    };
  }, [qc]);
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
  const signOut = useCallback(async () => {
    if (isDemoMode()) return;
    leaving.current = true;
    const res = await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-requested-with': 'logiresolve' },
      body: '{}',
    }).catch(() => null);
    if (!res?.ok) {
      leaving.current = false;
      toast('Couldn’t sign out. Check your connection and try again.');
      return;
    }
    useAssistantStore.getState().clear();
    qc.clear();
    announceSessionChange();
    const body = (await res?.json().catch(() => null)) as { next?: string } | null;
    // Full navigation so every server component re-renders without the session.
    window.location.assign(body?.next ?? '/login?reason=signed-out');
  }, [qc]);
  const switchRole = useCallback(
    async (next: Role): Promise<string | null> => {
      const res = await fetch('/api/auth/role', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-requested-with': 'logiresolve' },
        body: JSON.stringify({ role: next }),
      }).catch(() => null);
      const body = (await res?.json().catch(() => null)) as { ok?: boolean; next?: string; message?: string } | null;
      if (!res?.ok || !body?.ok) return body?.message ?? 'Couldn’t switch role.';
      useAssistantStore.getState().clear();
      qc.clear();
      announceSessionChange();
      window.location.assign(body.next ?? '/');
      return null;
    },
    [qc],
  );
  const value = useMemo<SessionValue>(
    () => ({
      role: isDemoMode() ? role : session.role,
      user: isDemoMode() ? ROLES[role].user : session.user,
      authenticated: session.authenticated,
      kind: session.kind,
      hasCustomerId: session.hasCustomerId,
      email: session.email,
      groups: session.groups,
      allowedRoles: session.allowedRoles,
      switchRole,
      can: (p) => (isDemoMode() || session.authenticated) && hasPerm(isDemoMode() ? role : session.role, p),
      setRole,
      signOut,
    }),
    [role, session, setRole, signOut, switchRole],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const v = useContext(SessionContext);
  if (!v) throw new Error('useSession must be used inside SessionProvider');
  return v;
}
