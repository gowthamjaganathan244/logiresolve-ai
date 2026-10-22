/** API envelope shared by the route handler and the browser client. Nothing throws past the client boundary. */
export type ApiErrorCode =
  'NOT_FOUND' | 'FORBIDDEN' | 'UNAUTHENTICATED' | 'TIMEOUT' | 'VALIDATION' | 'CONFLICT' | 'RATE_LIMITED' | 'UNAVAILABLE' | 'NOT_CONFIGURED';

export interface ApiError {
  code: ApiErrorCode;
  message: string;
  retryable: boolean;
  fields?: Record<string, string>;
}

/**
 * simulated=true means no real business system was called (demo adapter). Only results with
 * simulated=false from the live adapter are confirmed business actions.
 */
export interface ResultMeta {
  source: 'demo' | 'live';
  simulated: boolean;
  requestId: string;
  endpoint: string;
  latencyMs: number;
  /** Authoritative demo-clock time on the server, used to keep browser timers in step. */
  now?: number;
  idempotentReplay?: boolean;
}

export type ApiResult<T> = { ok: true; data: T; meta: ResultMeta } | { ok: false; error: ApiError; meta: ResultMeta };

export const HTTP_STATUS: Record<ApiErrorCode, number> = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  UNAVAILABLE: 503,
  NOT_CONFIGURED: 503,
  TIMEOUT: 504,
};
export const codeForStatus = (status: number): ApiErrorCode =>
  (({
    400: 'VALIDATION',
    401: 'UNAUTHENTICATED',
    403: 'FORBIDDEN',
    404: 'NOT_FOUND',
    409: 'CONFLICT',
    422: 'VALIDATION',
    429: 'RATE_LIMITED',
    504: 'TIMEOUT',
  })[status] ?? 'UNAVAILABLE') as ApiErrorCode;
export const isRetryable = (code: ApiErrorCode) => code === 'TIMEOUT' || code === 'UNAVAILABLE' || code === 'RATE_LIMITED';

/** Thrown inside the backend; converted to an ApiResult at the route boundary. */
export class ApiFailure extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiFailure';
  }
}
export const fail = (code: ApiErrorCode, message: string, fields?: Record<string, string>): never => {
  throw new ApiFailure(code, message, fields);
};

/** Thrown by `unwrap` on the client so TanStack Query treats failures as errors. */
export class ApiException extends Error {
  readonly code: ApiErrorCode;
  readonly retryable: boolean;
  constructor(
    readonly error: ApiError,
    readonly meta?: ResultMeta,
  ) {
    super(error.message);
    this.name = 'ApiException';
    this.code = error.code;
    this.retryable = error.retryable;
  }
}
export function unwrap<T>(r: ApiResult<T>): T {
  if (r.ok) return r.data;
  throw new ApiException(r.error, r.meta);
}
