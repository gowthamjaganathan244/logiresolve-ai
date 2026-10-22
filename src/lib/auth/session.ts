import 'server-only';
import { cookies } from 'next/headers';
import { ROLES, isRole, type DemoUser } from '@/lib/domain/roles';
import type { Role } from '@/lib/domain/types';
import { publicConfig } from '@/lib/configuration/public';

export const ROLE_COOKIE = 'lr-role';
export const DEFAULT_DEMO_ROLE: Role = 'lead';

export interface Session {
  role: Role;
  user: DemoUser;
  /** 'demo' sessions come from the role switcher and are never trusted in live mode. */
  kind: 'demo' | 'cognito';
}

/**
 * Resolve the caller.
 * Demo mode: the role comes from the demo role-switcher cookie (no authentication).
 * Live mode: a verified Cognito session is required. That integration is not implemented yet, so
 * live mode returns null and every protected request fails with UNAUTHENTICATED.
 */
export function sessionFromCookieValue(value: string | undefined): Session | null {
  if (publicConfig.appMode !== 'demo') return null;
  const role = isRole(value) ? value : DEFAULT_DEMO_ROLE;
  return { role, user: ROLES[role].user, kind: 'demo' };
}

export async function getSession(): Promise<Session | null> {
  const jar = await cookies();
  return sessionFromCookieValue(jar.get(ROLE_COOKIE)?.value);
}
