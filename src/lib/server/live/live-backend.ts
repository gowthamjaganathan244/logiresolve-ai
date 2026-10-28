import 'server-only';
/**
 * Live backend: forwards each registry endpoint to Amazon API Gateway with the caller's Cognito
 * access token. It never falls back to demo data. If the API isn't configured, or the caller has
 * no verified session, requests fail with NOT_CONFIGURED or UNAUTHENTICATED.
 *
 * Status: integration-ready contract. Not exercised against real AWS in this phase.
 */
import type { EndpointName } from '@/lib/api/endpoints';
import { ENDPOINTS, fillPath, pathParamNames } from '@/lib/api/endpoints';
import type { ParsedParams, Responses } from '@/lib/api/contracts';
import { ApiFailure, codeForStatus, fail } from '@/lib/api/result';
import { serverConfig } from '@/lib/configuration/server';
import type { Backend, RequestContext } from '../types';

export class LiveBackend implements Backend {
  readonly source = 'live' as const;

  async handle<N extends EndpointName>(name: N, params: ParsedParams<N>, ctx: RequestContext): Promise<Responses[N]> {
    const cfg = serverConfig();
    if (!cfg.LOGIRESOLVE_API_BASE_URL)
      fail('NOT_CONFIGURED', 'The LogiResolve API is not configured (LOGIRESOLVE_API_BASE_URL). Live data is unavailable.');
    const def = ENDPOINTS[name];
    // Public tracking endpoints may be anonymous; everything else needs a verified Cognito session.
    if (('perm' in def || ('command' in def && def.command)) && !ctx.accessToken) fail('UNAUTHENTICATED', 'Sign in to continue.');
    const p = params as Record<string, unknown>;
    const keys = pathParamNames(def.path);
    const rest = Object.fromEntries(Object.entries(p).filter(([k, v]) => !keys.includes(k) && v !== undefined));
    const url = new URL(cfg.LOGIRESOLVE_API_BASE_URL!.replace(/\/$/, '') + fillPath(def.path, p));
    if (def.method === 'GET') Object.entries(rest).forEach(([k, v]) => v !== '' && v !== null && url.searchParams.set(k, String(v)));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.LOGIRESOLVE_API_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: def.method,
        signal: controller.signal,
        cache: 'no-store',
        headers: {
          'content-type': 'application/json',
          // Anonymous (public tracking) requests send no Authorization header; the API rejects malformed tokens.
          ...(ctx.accessToken ? { authorization: `Bearer ${ctx.accessToken}` } : {}),
          'x-request-id': ctx.requestId,
          ...(ctx.idempotencyKey ? { 'idempotency-key': ctx.idempotencyKey } : {}),
        },
        body: def.method === 'GET' ? undefined : JSON.stringify(rest),
      });
      // The AWS API returns the same envelope as /api/v1: { ok, data, meta } or { ok:false, error:{ code, message, fields } }.
      const body = (await res.json().catch(() => ({}))) as {
        message?: string;
        data?: unknown;
        error?: { code?: string; message?: string; fields?: Record<string, string> };
      };
      if (!res.ok) {
        const message = body.error?.message ?? body.message;
        throw new ApiFailure(
          codeForStatus(res.status),
          typeof message === 'string' ? message.slice(0, 300) : `Request failed (${res.status}).`,
          body.error?.fields,
        );
      }
      return (body.data ?? body) as Responses[N];
    } catch (e) {
      if (e instanceof ApiFailure) throw e;
      if ((e as Error).name === 'AbortError') fail('TIMEOUT', 'The LogiResolve API did not respond in time. The result is unknown.');
      return fail('UNAVAILABLE', 'The LogiResolve API could not be reached.');
    } finally {
      clearTimeout(timer);
    }
  }
}
