/**
 * Browser API client. Every method returns ApiResult<T> and never throws, so screens decide how to
 * present failures. Requests go to this app's own /api/v1 route (a backend-for-frontend); the
 * route handler talks to the demo backend or, in live mode, to API Gateway. No AWS credentials or
 * tokens are ever handled here.
 */
import { ENDPOINTS, ENDPOINT_NAMES, fillPath, pathParamNames, type EndpointName } from './endpoints';
import type { Params, Response } from './contracts';
import { codeForStatus, isRetryable, type ApiResult, type ResultMeta } from './result';
import { publicConfig } from '@/lib/configuration/public';
import { clock } from '@/lib/utilities/time';

export const API_PREFIX = '/api/v1';
let seq = 0;
export const newId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}${(++seq).toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export interface CallOptions {
  signal?: AbortSignal;
  /** Commands: reuse the same key when retrying the same user action so it is applied at most once. */
  idempotencyKey?: string;
  timeoutMs?: number;
  /** Test hook. */
  fetchImpl?: typeof fetch;
}

export async function call<N extends EndpointName>(name: N, params: Params<N>, opts: CallOptions = {}): Promise<ApiResult<Response<N>>> {
  const def = ENDPOINTS[name];
  const p = (params ?? {}) as Record<string, unknown>;
  const requestId = newId('req');
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const endpoint = `${def.method} ${fillPath(def.path, p)}`;
  const meta = (extra: Partial<ResultMeta> = {}): ResultMeta => ({
    source: publicConfig.appMode,
    simulated: publicConfig.appMode !== 'live',
    requestId,
    endpoint,
    latencyMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0),
    ...extra,
  });
  const keys = pathParamNames(def.path);
  const rest = Object.fromEntries(Object.entries(p).filter(([k, v]) => !keys.includes(k) && v !== undefined));
  let url = API_PREFIX + fillPath(def.path, p);
  if (def.method === 'GET') {
    const qs = new URLSearchParams();
    Object.entries(rest).forEach(([k, v]) => v !== '' && v !== null && qs.set(k, String(v)));
    const s = qs.toString();
    if (s) url += '?' + s;
  }
  const command = 'command' in def && def.command;
  const controller = new AbortController();
  const timeoutMs = opts.timeoutMs ?? publicConfig.requestTimeoutMs;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await (opts.fetchImpl ?? fetch)(url, {
      method: def.method,
      signal: controller.signal,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        'content-type': 'application/json',
        'x-requested-with': 'logiresolve',
        'x-request-id': requestId,
        ...(command ? { 'idempotency-key': opts.idempotencyKey ?? newId('idem') } : {}),
      },
      body: def.method === 'GET' ? undefined : JSON.stringify(rest),
    });
    const body = (await res.json().catch(() => null)) as (ApiResult<Response<N>> & { meta?: ResultMeta }) | null;
    if (res.status === 401 && res.headers.get('x-logiresolve-session') === 'expired' && typeof window !== 'undefined') {
      window.dispatchEvent(new Event('logiresolve-session-expired'));
    }
    if (body?.meta?.now) clock.sync(body.meta.now);
    if (!body || typeof body !== 'object' || !('ok' in body)) {
      const code = codeForStatus(res.status);
      return {
        ok: false,
        error: { code, message: `The service returned an unexpected response (${res.status}).`, retryable: isRetryable(code) },
        meta: meta(),
      };
    }
    return { ...body, meta: { ...meta(), ...body.meta, latencyMs: meta().latencyMs } } as ApiResult<Response<N>>;
  } catch (e) {
    if (timedOut)
      return {
        ok: false,
        error: { code: 'TIMEOUT', message: `The request took longer than ${Math.round(timeoutMs / 1000)} seconds.`, retryable: true },
        meta: meta(),
      };
    if ((e as Error)?.name === 'AbortError')
      return { ok: false, error: { code: 'UNAVAILABLE', message: 'The request was cancelled.', retryable: true }, meta: meta() };
    return {
      ok: false,
      error: { code: 'UNAVAILABLE', message: 'Couldn’t reach the service. Check your connection and try again.', retryable: true },
      meta: meta(),
    };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

type Client = { [N in EndpointName]: (params: Params<N>, opts?: CallOptions) => Promise<ApiResult<Response<N>>> };
/** `api.getShipment({ shipmentId })` etc. One method per registry entry. */
export const api = Object.fromEntries(
  ENDPOINT_NAMES.map((n) => [n, (params: never, opts?: CallOptions) => call(n, params, opts)]),
) as unknown as Client;

/** Demo-only controls (fault injection, reset). */
export async function demoControl(body: { action: 'reset' } | { action: 'sim'; mode: string }) {
  const res = await fetch('/api/demo', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'logiresolve' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as { simMode?: string; now?: number; message?: string } | null;
  if (data?.now) clock.sync(data.now);
  return { ok: res.ok, data };
}
