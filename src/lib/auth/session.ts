import 'server-only';
import { cookies } from 'next/headers';
import { ROLES, isRole, type DemoUser } from '@/lib/domain/roles';
import type { Role } from '@/lib/domain/types';
import { publicConfig } from '@/lib/configuration/public';
import { rolesFromGroups } from '@/lib/aws/identity';
import { authConfig } from './config';
import { readSession } from './live-session';
import { verifyIdToken, type IdClaims } from './tokens';
import type { PublicSession } from './public-session';

export type { PublicSession };

export const ROLE_COOKIE = 'lr-role';
export const DEFAULT_DEMO_ROLE: Role = 'lead';

export interface Session {
  role: Role;
  user: DemoUser;
  /** 'demo' sessions come from the role switcher and are never trusted in live mode. */
  kind: 'demo' | 'cognito';
  /** Live mode: verified Cognito ID token, forwarded to API Gateway's Cognito authorizer. Never logged or sent to the browser. */
  idToken?: string;
  /** Live mode: custom:customer_id from the verified token (the backend enforces ownership with it). */
  customerId?: string;
  groups?: string[];
  email?: string;
  /** Live mode: every role the verified cognito:groups grant (the user can switch between these). */
  allowedRoles?: Role[];
}

/** Demo mode: the role comes from the demo role-switcher cookie (no authentication). */
export function sessionFromCookieValue(value: string | undefined): Session | null {
  if (publicConfig.appMode !== 'demo') return null;
  const role = isRole(value) ? value : DEFAULT_DEMO_ROLE;
  return { role, user: ROLES[role].user, kind: 'demo' };
}

const initials = (name: string) =>
  name
    .split(/[\s.@_-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?';

/**
 * Live mode: only a sealed session cookie whose ID token verifies (signature, issuer, audience,
 * token_use, expiry) produces a session. Roles come from cognito:groups; a user in no LogiResolve
 * group gets the least-privileged customer view. A user in several groups works in one role at a
 * time (chosen at sign-in or switched later), always re-checked against the verified groups.
 * The APIs enforce their own rules (customer ownership; staff group checks in the staff Lambda).
 */
export function sessionFromClaims(claims: IdClaims, idToken: string, requested?: Role): Session {
  const groups = claims['cognito:groups'] ?? [];
  const granted = rolesFromGroups(groups);
  const allowedRoles: Role[] = granted.length ? granted : ['customer'];
  // A requested role is honoured only if the verified groups grant it; otherwise the highest granted role.
  const role = requested && allowedRoles.includes(requested) ? requested : allowedRoles[allowedRoles.length - 1]!;
  const name = claims.name ?? claims.given_name ?? claims.email?.split('@')[0] ?? 'Signed-in user';
  return {
    role,
    kind: 'cognito',
    idToken,
    groups,
    allowedRoles,
    customerId: claims['custom:customer_id'],
    email: claims.email,
    user: { id: claims.sub, name, title: ROLES[role].label, initials: initials(name) },
  };
}

export async function liveSession(get: (name: string) => string | undefined): Promise<Session | null> {
  const cfg = authConfig();
  if (!cfg) return null;
  const stored = readSession(cfg, get);
  if (!stored) return null;
  try {
    return sessionFromClaims(await verifyIdToken(cfg, stored.idToken), stored.idToken, stored.activeRole);
  } catch {
    return null;
  }
}

export async function getSession(): Promise<Session | null> {
  const jar = await cookies();
  if (publicConfig.appMode === 'demo') return sessionFromCookieValue(jar.get(ROLE_COOKIE)?.value);
  return liveSession((n) => jar.get(n)?.value);
}

export function toPublicSession(s: Session | null): PublicSession {
  if (!s)
    return {
      authenticated: false,
      role: 'customer',
      user: { id: 'ANONYMOUS', name: 'Guest', title: 'Not signed in', initials: '?' },
      kind: 'anonymous',
      hasCustomerId: false,
      groups: [],
      allowedRoles: [],
    };
  return {
    authenticated: true,
    role: s.role,
    // Live: the real Cognito user (no demo persona). The Cognito subject stays on the server.
    user: s.kind === 'cognito' ? { ...s.user, id: 'cognito-user' } : s.user,
    kind: s.kind,
    hasCustomerId: !!s.customerId || s.kind === 'demo',
    email: s.email,
    groups: s.groups ?? [],
    allowedRoles: s.kind === 'demo' ? [] : (s.allowedRoles ?? [s.role]),
  };
}
