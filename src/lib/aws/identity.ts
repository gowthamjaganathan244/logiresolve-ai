/**
 * Cognito identity contract. Authorization Code flow with PKCE via the Cognito managed login;
 * tokens are exchanged server-side and kept in httpOnly, Secure, SameSite=Lax cookies. The
 * browser never sees refresh tokens. Roles come from Cognito groups, never from the client.
 */
import type { Role } from '@/lib/domain/types';

export const COGNITO_GROUP_TO_ROLE: Record<string, Role> = {
  'logiresolve-customers': 'customer',
  'logiresolve-support-agents': 'agent',
  'logiresolve-operations-leads': 'lead',
  'logiresolve-administrators': 'admin',
};
/** Highest privilege wins when a user is in several groups. */
const RANK: Role[] = ['customer', 'agent', 'lead', 'admin'];
export function roleFromGroups(groups: string[] | undefined): Role | null {
  const roles = (groups ?? []).map((g) => COGNITO_GROUP_TO_ROLE[g]).filter((r): r is Role => !!r);
  return roles.sort((a, b) => RANK.indexOf(b) - RANK.indexOf(a))[0] ?? null;
}

/** Claims the backend relies on after verifying the JWT signature, issuer, audience/client_id, token_use and expiry. */
export interface VerifiedClaims {
  sub: string;
  'cognito:groups'?: string[];
  /** Custom attribute linking a customer login to the customer record (ownership checks). */
  'custom:customer_id'?: string;
  email_verified?: boolean;
  token_use: 'access' | 'id';
  exp: number;
}
