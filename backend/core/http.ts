/**
 * Lambda request pipeline shared by every service:
 *   request ID → route match (shared endpoint registry) → caller identity → permission →
 *   Zod validation (shared schemas) → idempotency key check for commands → handler → envelope.
 * Responses use the same envelope as the Next.js API (docs/API_CONTRACTS.md), with
 * meta.source = 'live' and meta.simulated = false.
 */
import type { APIGatewayProxyEvent, APIGatewayProxyResult, Context } from 'aws-lambda';
import { ENDPOINTS, matchEndpoint, type EndpointName } from '@/lib/api/endpoints';
import { schemas, type ParsedParams, type Responses } from '@/lib/api/contracts';
import { ApiFailure, HTTP_STATUS, isRetryable, type ApiErrorCode } from '@/lib/api/result';
import { PERM_LABEL, ROLES, hasPerm } from '@/lib/domain/roles';
import { resolveCaller, type Caller, type TokenVerifier } from './auth';
import { log } from './logger';
import type { Repository } from './repository';

export interface Deps {
  repo: Repository;
  verifier: TokenVerifier;
  now: () => number;
}
export interface HandlerContext {
  caller: Caller;
  requestId: string;
  idempotencyKey?: string;
  deps: Deps;
  /** Set by a handler when it answered from the idempotency store. */
  replay?: boolean;
}
export type Impl<N extends EndpointName> = (params: ParsedParams<N>, ctx: HandlerContext) => Promise<Responses[N]>;
export type Impls = { [N in EndpointName]?: Impl<N> };

const MAX_BODY = 64 * 1024;
const headerOf = (h: APIGatewayProxyEvent['headers'], name: string) => {
  const k = Object.keys(h ?? {}).find((x) => x.toLowerCase() === name);
  return k ? (h[k] ?? undefined) : undefined;
};

export function createHandler(impls: Impls, getDeps: () => Deps) {
  return async (event: APIGatewayProxyEvent, context?: Pick<Context, 'awsRequestId'>): Promise<APIGatewayProxyResult> => {
    const t0 = Date.now();
    const incoming = headerOf(event.headers, 'x-request-id');
    const requestId = incoming && /^[A-Za-z0-9-]{8,64}$/.test(incoming) ? incoming : `req-${context?.awsRequestId ?? crypto.randomUUID()}`;
    const endpoint = `${event.httpMethod} ${event.path}`;
    let role: string | undefined;
    let authenticated = false;
    const respond = (status: number, body: unknown, code?: string) => {
      log({
        level: status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info',
        msg: 'api',
        requestId,
        awsRequestId: context?.awsRequestId,
        endpoint,
        status,
        code,
        latencyMs: Date.now() - t0,
        role,
        authenticated,
      });
      return {
        statusCode: status,
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-request-id': requestId },
        body: JSON.stringify(body),
      };
    };
    const meta = (extra: Record<string, unknown> = {}) => ({
      source: 'live',
      simulated: false,
      requestId,
      endpoint,
      latencyMs: Date.now() - t0,
      now: Date.now(),
      ...extra,
    });
    const failure = (code: ApiErrorCode, message: string, fields?: Record<string, string>) =>
      respond(
        HTTP_STATUS[code],
        { ok: false, error: { code, message, retryable: isRetryable(code), ...(fields ? { fields } : {}) }, meta: meta() },
        code,
      );

    try {
      const hit = matchEndpoint(event.httpMethod, event.path);
      const impl = hit ? (impls[hit.name] as Impl<EndpointName> | undefined) : undefined;
      if (!hit || !impl) return failure('NOT_FOUND', 'No such API route.');
      const deps = getDeps();
      const caller = await resolveCaller(
        headerOf(event.headers, 'authorization'),
        event.requestContext?.identity?.sourceIp,
        deps.verifier,
        deps.repo,
      );
      role = caller.role;
      authenticated = !caller.anonymous;
      const def = ENDPOINTS[hit.name];
      const perm = 'perm' in def ? def.perm : undefined;
      if (!hasPerm(caller.role, perm)) return failure('FORBIDDEN', `${ROLES[caller.role].label}s can’t ${PERM_LABEL[perm!]}.`);

      let raw: Record<string, unknown> = {};
      if (event.httpMethod === 'GET') raw = { ...(event.queryStringParameters ?? {}) };
      else if (event.body) {
        const text = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
        if (text.length > MAX_BODY) return failure('VALIDATION', 'Request body is too large.');
        try {
          raw = JSON.parse(text) as Record<string, unknown>;
        } catch {
          return failure('VALIDATION', 'Request body must be JSON.');
        }
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
          return failure('VALIDATION', 'Request body must be a JSON object.');
      }
      const parsed = schemas[hit.name].safeParse({ ...raw, ...hit.params });
      if (!parsed.success) {
        const fields = Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.') || '_', i.message]));
        return failure('VALIDATION', parsed.error.issues[0]?.message ?? 'Invalid request.', fields);
      }
      const command = 'command' in def && def.command;
      const idempotencyKey = headerOf(event.headers, 'idempotency-key');
      if (command && (!idempotencyKey || !/^[A-Za-z0-9._:-]{8,80}$/.test(idempotencyKey)))
        return failure('VALIDATION', 'Commands need an Idempotency-Key header (8–80 characters).');

      const ctx: HandlerContext = { caller, requestId, idempotencyKey, deps };
      const data = await impl(parsed.data as never, ctx);
      return respond(200, { ok: true, data, meta: meta(ctx.replay ? { idempotentReplay: true } : {}) });
    } catch (e) {
      if (e instanceof ApiFailure) return failure(e.code, e.message, e.fields);
      log({ level: 'error', msg: 'unhandled', requestId, endpoint, error: e instanceof Error ? e.name : 'Unknown' });
      return failure('UNAVAILABLE', 'Something went wrong on our side. Nothing was changed.');
    }
  };
}
