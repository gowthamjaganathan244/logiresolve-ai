import type { NextRequest } from 'next/server';
import { ENDPOINTS, matchEndpoint } from '@/lib/api/endpoints';
import { schemas } from '@/lib/api/contracts';
import { ApiFailure } from '@/lib/api/result';
import { ROLE_COOKIE, liveSession, sessionFromCookieValue } from '@/lib/auth/session';
import { publicConfig } from '@/lib/configuration/public';
import { PERM_LABEL, ROLES, hasPerm } from '@/lib/domain/roles';
import { backendFor, routeFor, type Route } from '@/lib/server/backend';
import { csrfProblem, err, logRequest, newRequestId, ok } from '@/lib/server/http';
import type { RequestContext } from '@/lib/server/types';

export const dynamic = 'force-dynamic';
const MAX_BODY_BYTES = 64 * 1024;

async function handle(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const t0 = performance.now();
  const requestId = newRequestId(req.headers.get('x-request-id'));
  const { path } = await params;
  const apiPath = '/' + path.map(encodeURIComponent).join('/');
  let route: Route = publicConfig.appMode === 'demo' ? 'demo' : 'unavailable';
  const meta = (endpoint: string) => ({
    source: route === 'live' ? ('live' as const) : ('demo' as const),
    simulated: route !== 'live',
    requestId,
    endpoint,
    latencyMs: Math.round(performance.now() - t0),
  });
  const respond = (endpoint: string, fn: (m: ReturnType<typeof meta>) => Response, role?: string) => {
    const res = fn(meta(endpoint));
    logRequest({ requestId, endpoint, status: res.status, latencyMs: Math.round(performance.now() - t0), role });
    return res;
  };

  const csrf = csrfProblem(req);
  if (csrf) return respond(`${req.method} ${apiPath}`, (m) => err('FORBIDDEN', csrf, m));

  const hit = matchEndpoint(req.method, apiPath);
  if (!hit) return respond(`${req.method} ${apiPath}`, (m) => err('NOT_FOUND', 'No such API route.', m));
  const endpoint = `${hit.def.method} ${apiPath}`;
  route = routeFor(hit.name);
  const backend = backendFor(route);

  // Demo: role-switcher cookie. Live: a sealed Cognito session whose ID token verifies; no anonymous access
  // (every route of the deployed API sits behind the Cognito authorizer).
  const session =
    publicConfig.appMode === 'demo'
      ? sessionFromCookieValue(req.cookies.get(ROLE_COOKIE)?.value)
      : await liveSession((n) => req.cookies.get(n)?.value);
  if (!session) {
    const res = respond(endpoint, (m) => err('UNAUTHENTICATED', 'Sign in to continue.', m));
    res.headers.set('x-logiresolve-session', 'expired');
    return res;
  }
  if (route === 'unavailable')
    return respond(
      endpoint,
      (m) => err('NOT_CONFIGURED', 'Not connected in live mode: the AWS backend has no API for this yet. No demo data is shown.', m),
      session.role,
    );
  // Live: the active role (verified against cognito:groups) must hold the endpoint's permission before
  // anything is sent to AWS; the staff Lambda checks the token's groups again.
  const perm = 'perm' in hit.def ? hit.def.perm : undefined;
  if (route === 'live' && perm && !hasPerm(session.role, perm))
    return respond(endpoint, (m) => err('FORBIDDEN', `${ROLES[session.role].label}s can’t ${PERM_LABEL[perm]}.`, m), session.role);
  const ctx: RequestContext = {
    role: session.role,
    // Demo data is keyed by the role's demo persona; live requests carry the real Cognito user.
    user: route === 'live' ? session.user : ROLES[session.role].user,
    requestId,
    idempotencyKey: req.headers.get('idempotency-key')?.slice(0, 80) || undefined,
    idToken: route === 'live' ? session.idToken : undefined,
    principal: session.user.id,
  };

  let raw: Record<string, unknown> = {};
  if (req.method === 'GET') raw = Object.fromEntries(req.nextUrl.searchParams.entries());
  else {
    const text = await req.text();
    if (text.length > MAX_BODY_BYTES) return respond(endpoint, (m) => err('VALIDATION', 'Request body is too large.', m), ctx.role);
    try {
      raw = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      return respond(endpoint, (m) => err('VALIDATION', 'Request body must be JSON.', m), ctx.role);
    }
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
      return respond(endpoint, (m) => err('VALIDATION', 'Request body must be a JSON object.', m), ctx.role);
  }
  const parsed = schemas[hit.name].safeParse({ ...raw, ...hit.params });
  if (!parsed.success) {
    const fields = Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.') || '_', i.message]));
    const first = parsed.error.issues[0];
    return respond(endpoint, (m) => err('VALIDATION', first ? first.message : 'Invalid request.', m, fields), ctx.role);
  }

  try {
    const replay =
      backend.source === 'demo' &&
      'isReplay' in backend &&
      (backend as { isReplay: (n: string, c: RequestContext) => boolean }).isReplay(hit.name, ctx);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data = await backend.handle(hit.name, parsed.data as any, ctx);
    return respond(endpoint, (m) => ok(data, { ...m, ...(replay ? { idempotentReplay: true } : {}) }), ctx.role);
  } catch (e) {
    if (e instanceof ApiFailure) return respond(endpoint, (m) => err(e.code, e.message, m, e.fields), ctx.role);
    console.error(JSON.stringify({ level: 'error', msg: 'unhandled', requestId, endpoint, error: (e as Error).message }));
    return respond(endpoint, (m) => err('UNAVAILABLE', 'Something went wrong on our side. Nothing was changed.', m), ctx.role);
  }
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH };
// Keep the registry referenced so unused-endpoint drift shows up in type checks.
void ENDPOINTS;
