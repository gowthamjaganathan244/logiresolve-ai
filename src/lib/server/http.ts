import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { HTTP_STATUS, isRetryable, type ApiError, type ApiErrorCode, type ResultMeta } from '@/lib/api/result';
import { clock } from '@/lib/utilities/time';

export const CSRF_HEADER = 'x-requested-with';
export const CSRF_VALUE = 'logiresolve';

export const newRequestId = (incoming?: string | null) =>
  incoming && /^[A-Za-z0-9-]{8,64}$/.test(incoming) ? incoming : `req-${crypto.randomUUID()}`;

/**
 * CSRF protection for state-changing requests: browsers can't add a custom header to a cross-site
 * form post, and a cross-origin fetch with one triggers a CORS preflight that this API never
 * approves. The Origin check is a second layer.
 */
export function csrfProblem(req: NextRequest): string | null {
  if (req.method === 'GET' || req.method === 'HEAD') return null;
  if (req.headers.get(CSRF_HEADER) !== CSRF_VALUE) return 'Missing request header.';
  const origin = req.headers.get('origin');
  if (origin) {
    const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
    try {
      if (new URL(origin).host !== host) return 'Cross-origin request blocked.';
    } catch {
      return 'Invalid origin.';
    }
  }
  return null;
}

export function ok<T>(data: T, meta: Omit<ResultMeta, 'now'>) {
  return NextResponse.json(
    { ok: true, data, meta: { ...meta, now: clock.now() } },
    { headers: { 'cache-control': 'no-store', 'x-request-id': meta.requestId } },
  );
}
export function err(code: ApiErrorCode, message: string, meta: Omit<ResultMeta, 'now'>, fields?: Record<string, string>) {
  const error: ApiError = { code, message, retryable: isRetryable(code), ...(fields ? { fields } : {}) };
  return NextResponse.json(
    { ok: false, error, meta: { ...meta, now: clock.now() } },
    { status: HTTP_STATUS[code], headers: { 'cache-control': 'no-store', 'x-request-id': meta.requestId } },
  );
}

/** Structured request log. Never includes request bodies, tokens or customer data. */
export function logRequest(entry: {
  requestId: string;
  endpoint: string;
  status: number;
  latencyMs: number;
  role?: string;
  code?: string;
}) {
  if (process.env.NODE_ENV === 'test') return;
  console.info(JSON.stringify({ level: entry.status >= 500 ? 'error' : 'info', msg: 'api', ...entry }));
}
