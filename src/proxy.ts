import { NextResponse, type NextRequest } from 'next/server';
import { authConfig, safeNext } from '@/lib/auth/config';
import { CognitoError, refresh } from '@/lib/auth/cognito';
import { tokenExp } from '@/lib/auth/tokens';
import { COOKIE_OPTS, clearSession, needsRefresh, readSession, writeSession } from '@/lib/auth/live-session';
import type { CookieWrite } from '@/lib/auth/seal';
import { rolesFromGroups } from '@/lib/aws/identity';

/**
 * Live mode only (demo mode passes everything through):
 * - every page needs a signed-in Cognito session except /login and /unauthorized; signed-out
 *   visitors go to /login?next=…;
 * - signed-in visitors opening /login go to their dashboard (staff: /ops, customers: /);
 * - refreshes the Cognito tokens shortly before the ID token expires and passes the new cookie to
 *   the current request, so pages and /api/v1 always see a valid token;
 * - clears sessions that are tampered with, expired or can no longer be refreshed.
 * Pages and the API verify the token themselves; this is not the only check. API routes answer
 * 401 JSON instead of redirecting.
 */
const PUBLIC_PAGES = /^\/(login|unauthorized)(\/|$)/;
const isPage = (path: string) => !path.startsWith('/api/');

/** Dashboard for the active role. Unverified read, used only to pick a redirect target; pages verify again. */
function homeFor(idToken: string, activeRole?: string): string {
  try {
    const claims = JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')) as { 'cognito:groups'?: string[] };
    const roles = rolesFromGroups(claims['cognito:groups']);
    const role = activeRole && roles.includes(activeRole as never) ? activeRole : roles[roles.length - 1];
    return role && role !== 'customer' ? '/ops' : '/';
  } catch {
    return '/';
  }
}

export async function proxy(req: NextRequest) {
  if (process.env.NEXT_PUBLIC_APP_MODE !== 'live') return NextResponse.next();
  const path = req.nextUrl.pathname;
  const cfg = authConfig();
  if (!cfg) {
    if (isPage(path) && !PUBLIC_PAGES.test(path)) return NextResponse.redirect(new URL('/login?reason=not-configured', req.url));
    return NextResponse.next();
  }
  const get = (n: string) => req.cookies.get(n)?.value;
  const hadCookie = !!get('lr_session.0');
  let stored = readSession(cfg, get);
  const writes: CookieWrite[] = [];
  let reason: string | null = hadCookie && !stored ? 'expired' : null;
  // Authentication endpoints handle their own sessions; in particular, logout must always be able to clear cookies.
  if (stored && !path.startsWith('/api/auth/') && needsRefresh(stored)) {
    try {
      const tokens = await refresh(cfg, stored.refreshToken);
      writes.push(...writeSession(cfg, tokens, stored.absExp, stored.activeRole));
      stored = { ...stored, ...tokens };
    } catch (error) {
      // Log only the error category, never the token or the provider's message.
      const category = error instanceof CognitoError && /^[A-Za-z0-9_]{1,80}$/.test(error.type) ? error.type : 'UnknownError';
      console.warn(JSON.stringify({ level: 'warn', msg: 'cognito-refresh-failed', type: category }));
      if (error instanceof CognitoError && error.type === 'NotAuthorizedException') {
        stored = null;
        reason = 'expired';
      } else if (tokenExp(stored.idToken) * 1000 <= Date.now()) {
        // Preserve the sealed cookie for a retry. Downstream routes still verify every token.
        const message = 'Sign-in is temporarily unavailable. Please try again shortly.';
        const response = path.startsWith('/api/')
          ? NextResponse.json({ ok: false, error: { code: 'UNAVAILABLE', message, retryable: true } }, { status: 503 })
          : new NextResponse(message, { status: 503 });
        response.headers.set('cache-control', 'private, no-store');
        response.headers.set('retry-after', '30');
        return response;
      }
    }
  }
  // Auth handlers own their cookie writes; clearing here can overwrite a new login session.
  if (!stored && hadCookie && !path.startsWith('/api/auth/')) writes.push(...clearSession());

  let res: NextResponse;
  if (!stored && isPage(path) && !PUBLIC_PAGES.test(path)) {
    const url = new URL('/login', req.url);
    if (path !== '/') url.searchParams.set('next', path + req.nextUrl.search);
    if (reason) url.searchParams.set('reason', reason);
    res = NextResponse.redirect(url);
  } else if (stored && path === '/login' && !req.nextUrl.searchParams.has('reason')) {
    res = NextResponse.redirect(
      new URL(safeNext(req.nextUrl.searchParams.get('next'), homeFor(stored.idToken, stored.activeRole)), req.url),
    );
  } else {
    // Make refreshed or cleared cookies visible to this request's server components and route handlers.
    for (const w of writes) {
      if (w.maxAge > 0) req.cookies.set(w.name, w.value);
      else req.cookies.delete(w.name);
    }
    res = NextResponse.next({ request: { headers: req.headers } });
  }
  for (const w of writes) res.cookies.set(w.name, w.value, { ...COOKIE_OPTS(cfg), maxAge: w.maxAge });
  res.headers.set('cache-control', 'private, no-store');
  return res;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|ico|css|js|woff2?|txt)$).*)'],
};
