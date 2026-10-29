/**
 * The live-mode session cookie: Cognito tokens sealed with AES-256-GCM, HttpOnly, SameSite=Lax,
 * Secure. Readers pass a cookie getter; writers get a list of cookie writes to apply, so the same
 * code serves src/proxy.ts, route handlers and server components.
 */
import { PENDING_COOKIE, SESSION_COOKIE, type AuthConfig } from './config';
import type { Pending, Tokens } from './cognito';
import type { Role } from '@/lib/domain/types';
import { chunkCookies, joinCookies, seal, unseal, type CookieWrite } from './seal';
import { tokenExp } from './tokens';

export interface StoredSession extends Tokens {
  v: 1;
  /** Epoch ms after which the user must sign in again, regardless of refresh tokens. */
  absExp: number;
  /** Role the user chose; only honoured while their verified cognito:groups include it. */
  activeRole?: Role;
}
export interface StoredPending extends Pending {
  email: string;
  next: string;
  role?: Role;
  exp: number;
}

export const COOKIE_OPTS = (cfg: AuthConfig) => ({
  httpOnly: true,
  secure: cfg.secureCookies,
  sameSite: 'lax' as const,
  path: '/',
});
const PENDING_TTL_S = 5 * 60;

type Get = (name: string) => string | undefined;

export function readSession(cfg: AuthConfig, get: Get): StoredSession | null {
  const s = unseal<StoredSession>(joinCookies(SESSION_COOKIE, get), cfg.sessionSecret, 'session');
  if (!s || s.v !== 1 || !s.idToken || !s.refreshToken) return null;
  if (Date.now() > s.absExp) return null;
  return s;
}

export function writeSession(cfg: AuthConfig, tokens: Tokens, absExp?: number, activeRole?: Role): CookieWrite[] {
  const s: StoredSession = {
    v: 1,
    ...tokens,
    absExp: absExp ?? Date.now() + cfg.sessionMaxHours * 3600_000,
    ...(activeRole ? { activeRole } : {}),
  };
  const maxAge = Math.max(60, Math.floor((s.absExp - Date.now()) / 1000));
  return chunkCookies(SESSION_COOKIE, seal(s, cfg.sessionSecret, 'session'), maxAge);
}
export const clearSession = (): CookieWrite[] => chunkCookies(SESSION_COOKIE, null, 0);

export function readPending(cfg: AuthConfig, get: Get): StoredPending | null {
  const p = unseal<StoredPending>(joinCookies(PENDING_COOKIE, get), cfg.sessionSecret, 'pending');
  return p && Date.now() < p.exp ? p : null;
}
export function writePending(cfg: AuthConfig, p: Omit<StoredPending, 'exp'>): CookieWrite[] {
  return chunkCookies(PENDING_COOKIE, seal({ ...p, exp: Date.now() + PENDING_TTL_S * 1000 }, cfg.sessionSecret, 'pending'), PENDING_TTL_S);
}
export const clearPending = (): CookieWrite[] => chunkCookies(PENDING_COOKIE, null, 0);

/** Refresh when the ID token has under two minutes left (API Gateway rejects expired tokens). */
export const needsRefresh = (s: StoredSession, nowMs = Date.now()) => tokenExp(s.idToken) * 1000 - nowMs < 120_000;
