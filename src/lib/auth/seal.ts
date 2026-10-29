/**
 * Encrypted, authenticated cookie values (AES-256-GCM) and cookie chunking.
 *
 * Cognito ID + access + refresh tokens are ~4 KB together, over the per-cookie limit, so the sealed
 * value is split across `${name}.0`, `${name}.1`, … The browser only ever holds ciphertext in
 * HttpOnly cookies; tokens are never readable by page JavaScript.
 */
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';

const CHUNK = 3800;
const MAX_CHUNKS = 4;
const VERSION = 'v1';

function keyFrom(secret: string, purpose: string): Buffer {
  if (!secret || secret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters.');
  return Buffer.from(hkdfSync('sha256', Buffer.from(secret, 'utf8'), createHash('sha256').update('logiresolve').digest(), purpose, 32));
}

export function seal(value: unknown, secret: string, purpose: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(secret, purpose), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return [VERSION, iv.toString('base64url'), body.toString('base64url'), cipher.getAuthTag().toString('base64url')].join('.');
}

/** Returns null for anything tampered, truncated, encrypted with another key or for another purpose. */
export function unseal<T>(sealed: string | undefined, secret: string, purpose: string): T | null {
  if (!sealed) return null;
  const [v, iv, body, tag] = sealed.split('.');
  if (v !== VERSION || !iv || !body || !tag) return null;
  try {
    const d = createDecipheriv('aes-256-gcm', keyFrom(secret, purpose), Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8')) as T;
  } catch {
    return null;
  }
}

export interface CookieWrite {
  name: string;
  value: string;
  maxAge: number;
}
/** Split a sealed value into cookie writes. Unused chunk slots are cleared (maxAge 0). */
export function chunkCookies(name: string, sealed: string | null, maxAge: number): CookieWrite[] {
  const parts = sealed ? (sealed.match(new RegExp(`.{1,${CHUNK}}`, 'g')) ?? []) : [];
  if (parts.length > MAX_CHUNKS) throw new Error('Session is too large for cookies.');
  return Array.from({ length: MAX_CHUNKS }, (_, i) =>
    parts[i] ? { name: `${name}.${i}`, value: parts[i]!, maxAge } : { name: `${name}.${i}`, value: '', maxAge: 0 },
  );
}
export function joinCookies(name: string, get: (n: string) => string | undefined): string | undefined {
  const parts: string[] = [];
  for (let i = 0; i < MAX_CHUNKS; i++) {
    const p = get(`${name}.${i}`);
    if (!p) break;
    parts.push(p);
  }
  return parts.length ? parts.join('') : undefined;
}
