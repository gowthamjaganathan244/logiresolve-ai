/**
 * Caller identity for every request.
 *
 * The public tracking routes allow anonymous callers (the response is then the public view), so
 * these routes can't use an API Gateway Cognito authorizer, which rejects requests without a token.
 * Instead the Lambda verifies the Cognito access token itself with aws-jwt-verify (signature via
 * JWKS, issuer, client_id, token_use=access, expiry). A token that is present but invalid is
 * rejected with 401; it is never downgraded to anonymous.
 *
 * Roles come only from `cognito:groups` (mapping in src/lib/aws/identity.ts). Ownership comes from
 * the IDENTITY#{sub} link item in DynamoDB, written by an administrator, never from the client.
 */
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { fail } from '@/lib/api/result';
import { roleFromGroups } from '@/lib/aws/identity';
import type { Role } from '@/lib/domain/types';
import type { Repository } from './repository';

export interface Caller {
  /** Stable principal for idempotency and rate limits: Cognito sub, or `anon:{sourceIp}`. */
  principal: string;
  role: Role;
  anonymous: boolean;
  customerId?: string;
  staffId?: string;
  displayName: string;
}

export interface TokenVerifier {
  verify(token: string): Promise<{ sub: string; username?: string; groups: string[] }>;
}

export function cognitoVerifier(userPoolId: string, clientIds: string[]): TokenVerifier {
  const v = CognitoJwtVerifier.create({ userPoolId, tokenUse: 'access', clientId: clientIds });
  return {
    async verify(token) {
      const claims = await v.verify(token);
      return {
        sub: claims.sub,
        username: typeof claims.username === 'string' ? claims.username : undefined,
        groups: (claims['cognito:groups'] as string[] | undefined) ?? [],
      };
    },
  };
}

export async function resolveCaller(
  authorization: string | undefined,
  sourceIp: string | undefined,
  verifier: TokenVerifier,
  repo: Repository,
): Promise<Caller> {
  if (!authorization)
    return { principal: `anon:${sourceIp ?? 'unknown'}`, role: 'customer', anonymous: true, displayName: 'Customer (tracking page)' };
  const m = /^Bearer\s+([A-Za-z0-9._~+/=-]+)$/.exec(authorization.trim());
  if (!m) return fail('UNAUTHENTICATED', 'Sign in again to continue.');
  let claims: Awaited<ReturnType<TokenVerifier['verify']>>;
  try {
    claims = await verifier.verify(m[1]!);
  } catch {
    return fail('UNAUTHENTICATED', 'Your session has expired or is invalid. Sign in again.');
  }
  const role = roleFromGroups(claims.groups) ?? 'customer';
  const link = await repo.getIdentityLink(claims.sub);
  return {
    principal: claims.sub,
    role,
    anonymous: false,
    customerId: role === 'customer' ? link?.customerId : undefined,
    staffId: role !== 'customer' ? (link?.staffId ?? claims.sub) : undefined,
    displayName: link?.displayName ?? claims.username ?? (role === 'customer' ? 'Customer' : 'Staff member'),
  };
}
