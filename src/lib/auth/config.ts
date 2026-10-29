/**
 * Authentication settings, read from server environment variables only. Kept free of `server-only`
 * so src/proxy.ts can import it. Nothing here is a secret except SESSION_SECRET, which never
 * leaves the server.
 */
export interface AuthConfig {
  region: string;
  userPoolId: string;
  clientId: string;
  /** Cognito user pools API. Overridable only so tests can point at a local mock. */
  idpEndpoint: string;
  issuer: string;
  jwksUri: string;
  sessionSecret: string;
  /** Hard limit on a signed-in session, even while refresh tokens remain valid. */
  sessionMaxHours: number;
  secureCookies: boolean;
}

export const SESSION_COOKIE = 'lr_session';
export const PENDING_COOKIE = 'lr_auth';

const env = (k: string) => {
  const v = process.env[k];
  return v && v.trim() ? v.trim() : undefined;
};

/** Returns null when live sign-in isn't configured; callers then fail with NOT_CONFIGURED. */
export function authConfig(): AuthConfig | null {
  const userPoolId = env('COGNITO_USER_POOL_ID');
  const clientId = env('COGNITO_CLIENT_ID');
  const sessionSecret = env('SESSION_SECRET');
  if (!userPoolId || !clientId || !sessionSecret || sessionSecret.length < 32) return null;
  const region = env('COGNITO_REGION') ?? userPoolId.split('_')[0] ?? 'ap-southeast-2';
  const issuer = (env('COGNITO_ISSUER') ?? `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`).replace(/\/$/, '');
  return {
    region,
    userPoolId,
    clientId,
    idpEndpoint: env('COGNITO_IDP_ENDPOINT') ?? `https://cognito-idp.${region}.amazonaws.com/`,
    issuer,
    jwksUri: env('COGNITO_JWKS_URI') ?? `${issuer}/.well-known/jwks.json`,
    sessionSecret,
    sessionMaxHours: Math.min(24, Math.max(1, Number(env('SESSION_MAX_HOURS') ?? 12) || 12)),
    // Secure cookies everywhere. SESSION_COOKIE_INSECURE=1 is honoured only by `next dev` (plain-http
    // localhost, e.g. Safari); production builds ignore it. Chromium accepts Secure cookies on http://localhost.
    secureCookies: !(env('SESSION_COOKIE_INSECURE') === '1' && process.env.NODE_ENV !== 'production'),
  };
}

/** Only same-site relative paths. Blocks //evil.com, /\evil.com, schemes and control characters. */
export function safeNext(next: string | null | undefined, fallback = '/'): string {
  if (!next || typeof next !== 'string' || next.length > 512) return fallback;
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback;
  if (/[\u0000-\u001f\\]/.test(next)) return fallback;
  try {
    const u = new URL(next, 'http://local.invalid');
    if (u.origin !== 'http://local.invalid') return fallback;
    if (u.pathname.startsWith('/api/') || u.pathname === '/login') return fallback;
    return u.pathname + u.search;
  } catch {
    return fallback;
  }
}
