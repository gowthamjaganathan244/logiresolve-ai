/**
 * Cognito ID token verification: RS256 signature against the pool's JWKS, issuer, audience
 * (the web app client ID), token_use=id and expiry, using aws-jwt-verify. The JWKS is fetched with
 * the platform fetch and handed to the verifier, so the same code works against a local test issuer.
 */
import { JwtVerifier } from 'aws-jwt-verify';
import type { AuthConfig } from './config';

export interface IdClaims {
  sub: string;
  iss: string;
  aud: string;
  email?: string;
  name?: string;
  given_name?: string;
  'cognito:groups'?: string[];
  'cognito:username'?: string;
  'custom:customer_id'?: string;
  token_use: 'id';
  exp: number;
  auth_time?: number;
}

type Verifier = { verify: (t: string) => Promise<unknown>; cacheJwks: (j: { keys: unknown[] }) => void };
let cached: { key: string; verifier: Verifier; loadedAt: number } | null = null;
const JWKS_TTL_MS = 60 * 60 * 1000;

async function verifierFor(cfg: AuthConfig, force = false): Promise<Verifier> {
  const key = `${cfg.issuer}|${cfg.clientId}|${cfg.jwksUri}`;
  if (cached && cached.key === key && !force && Date.now() - cached.loadedAt < JWKS_TTL_MS) return cached.verifier;
  const verifier = JwtVerifier.create({
    issuer: cfg.issuer,
    audience: cfg.clientId,
    jwksUri: cfg.jwksUri,
    customJwtCheck: ({ payload }) => {
      if (payload.token_use !== 'id') throw new Error('Not an ID token.');
    },
  }) as unknown as Verifier;
  const res = await fetch(cfg.jwksUri, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`JWKS fetch failed (${res.status}).`);
  verifier.cacheJwks((await res.json()) as { keys: unknown[] });
  cached = { key, verifier, loadedAt: Date.now() };
  return verifier;
}

export async function verifyIdToken(cfg: AuthConfig, token: string): Promise<IdClaims> {
  try {
    return (await (await verifierFor(cfg)).verify(token)) as IdClaims;
  } catch (e) {
    // A key rotation shows up as an unknown kid: reload the JWKS once.
    if ((e as Error).name === 'KidNotFoundInJwksError') return (await (await verifierFor(cfg, true)).verify(token)) as IdClaims;
    throw e;
  }
}

/** Unverified read of exp (seconds). Only used to decide when to refresh, never for access decisions. */
export function tokenExp(jwt: string): number {
  try {
    const p = JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString('utf8')) as { exp?: number };
    return typeof p.exp === 'number' ? p.exp : 0;
  } catch {
    return 0;
  }
}
