import 'server-only';
/**
 * Live backend: the deployed LogiResolve AWS API (API Gateway REST API, Cognito user pool
 * authorizer, Lambda functions logiresolve-dev-shipments / -events / -cases / -assistant).
 *
 * The browser contract (/api/v1, see lib/api/endpoints.ts) is unchanged; this adapter maps the
 * eight integrated endpoints onto the deployed routes and translates responses with ./mappers.
 * Requests carry the signed-in user's Cognito ID token (what the API's authorizer validates).
 * There is no fallback to demo data for these endpoints.
 */
import type { EndpointName } from '@/lib/api/endpoints';
import type { CaseCreated, ParsedParams, Responses } from '@/lib/api/contracts';
import { ApiFailure, codeForStatus, fail } from '@/lib/api/result';
import { serverConfig } from '@/lib/configuration/server';
import { hasPerm } from '@/lib/domain/roles';
import { clock } from '@/lib/utilities/time';
import type { Backend, RequestContext } from '../types';
import { liveAssistantResponse } from './assistant';
import { staffAnalytics, staffCasePage, staffCaseView, staffMetrics, staffMonitoring, staffShipmentBundle } from './staff-mappers';
import {
  caseIdFromConflict,
  caseIdOf,
  list,
  shipmentIdOf,
  str,
  mapAssistant,
  mapCaseCreated,
  mapCaseRefs,
  mapCaseRequest,
  mapCustomerCase,
  mapEvents,
  mapShipment,
} from './mappers';

/** Endpoints backed by the deployed AWS API. Everything else is unavailable in live mode. */
export const LIVE_ENDPOINTS = [
  'getShipment',
  'getTrackingEvents',
  'getCasesForShipment',
  'getCaseSummary',
  'createInvestigation',
  'requestCaseRedelivery',
  'requestCaseEscalation',
  'sendAssistantMessage',
  // Staff (scripts/aws/deploy-staff-api.sh adds these routes; the Lambda checks Cognito staff groups).
  'listCases',
  'getCase',
  'listShipments',
  'getMetrics',
  'getAnalytics',
] as const satisfies readonly EndpointName[];
export type LiveEndpoint = (typeof LIVE_ENDPOINTS)[number];
export const isLiveEndpoint = (n: EndpointName): n is LiveEndpoint => (LIVE_ENDPOINTS as readonly string[]).includes(n);

/** Deployed route for each integrated endpoint. The first eight are the original API; /staff/* is the staff Lambda. */
export const AWS_ROUTES: Record<LiveEndpoint, string> = {
  getShipment: 'GET /shipments/{shipmentId} (staff: GET /staff/shipments/{shipmentId})',
  getTrackingEvents: 'GET /shipments/{shipmentId}/events (staff: GET /staff/shipments/{shipmentId}[/events])',
  getCasesForShipment: 'GET /shipments/{shipmentId}/cases (staff: GET /staff/shipments/{shipmentId})',
  getCaseSummary: 'GET /cases/{caseId}',
  createInvestigation: 'POST /cases/investigation',
  requestCaseRedelivery: 'POST /cases/{caseId}/redelivery',
  requestCaseEscalation: 'POST /cases/{caseId}/escalate',
  sendAssistantMessage: 'POST /assistant/message',
  listCases: 'GET /staff/cases',
  getCase: 'GET /staff/cases/{caseId}',
  listShipments: 'GET /staff/shipments',
  getMetrics: 'GET /staff/summary + GET /staff/cases + GET /staff/shipments (leads and administrators)',
  getAnalytics: 'GET /staff/cases + GET /staff/shipments',
};

interface Reply {
  status: number;
  body: unknown;
}

/** Retried commands with the same Idempotency-Key get the first result instead of a second write. */
const REPLAY_TTL_MS = 10 * 60_000;
const replays = new Map<string, { at: number; value: unknown }>();

const INVESTIGATION_REASON: Record<string, string> = {
  DELAY: 'Shipment delayed or not moving',
  MISSING: 'Parcel may be missing',
  DAMAGED: 'Parcel reported damaged',
  REDELIVERY: 'Missed delivery',
  ADDRESS: 'Delivery address issue',
};

export class LiveBackend implements Backend {
  readonly source = 'live' as const;
  /** Test hook. */
  constructor(private readonly fetchImpl: typeof fetch = (...a) => fetch(...a)) {}

  private async request(
    ctx: RequestContext,
    method: 'GET' | 'POST',
    path: string,
    body?: Record<string, unknown>,
    timeoutMs?: number,
  ): Promise<Reply> {
    const cfg = serverConfig();
    if (!cfg.LOGIRESOLVE_API_BASE_URL)
      fail('NOT_CONFIGURED', 'The LogiResolve API is not configured (LOGIRESOLVE_API_BASE_URL). Live data is unavailable.');
    if (!ctx.idToken) fail('UNAUTHENTICATED', 'Sign in to continue.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs ?? cfg.LOGIRESOLVE_API_TIMEOUT_MS);
    try {
      const res = await this.fetchImpl(cfg.LOGIRESOLVE_API_BASE_URL!.replace(/\/$/, '') + path, {
        method,
        signal: controller.signal,
        cache: 'no-store',
        headers: {
          'content-type': 'application/json',
          // API Gateway's Cognito user pool authorizer validates the ID token (REST API authorizers take the raw token).
          authorization: cfg.LOGIRESOLVE_API_AUTH_SCHEME === 'bearer' ? `Bearer ${ctx.idToken}` : ctx.idToken!,
          'x-request-id': ctx.requestId,
          ...(ctx.idempotencyKey ? { 'idempotency-key': ctx.idempotencyKey } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      let parsed: unknown = {};
      try {
        parsed = text ? JSON.parse(text) : {};
      } catch {
        parsed = { message: '' };
      }
      return { status: res.status, body: parsed };
    } catch (e) {
      if ((e as Error).name === 'AbortError')
        fail(
          'TIMEOUT',
          method === 'GET'
            ? 'The LogiResolve API didn’t respond in time.'
            : 'The LogiResolve API didn’t respond in time, so we can’t confirm whether this went through.',
        );
      return fail('UNAVAILABLE', 'The LogiResolve API could not be reached.');
    } finally {
      clearTimeout(timer);
    }
  }

  /** Turns a non-2xx reply into an ApiFailure with a message that's safe to show. */
  private failure(r: Reply, ctx: RequestContext, what: string): never {
    const code = codeForStatus(r.status);
    const raw = r.body as { message?: unknown; error?: unknown };
    // API Gateway's answer for a route that doesn't exist.
    if (r.status === 403 && raw?.message === 'Missing Authentication Token')
      return fail('NOT_CONFIGURED', 'This AWS route isn’t deployed yet (staff API: run scripts/aws/deploy-staff-api.sh in CloudShell).');
    const backendMsg = typeof raw?.message === 'string' ? raw.message : typeof raw?.error === 'string' ? raw.error : '';
    const safe =
      backendMsg && backendMsg.length <= 200 && r.status < 500 && !/unauthori[sz]ed|forbidden|token/i.test(backendMsg) ? backendMsg : '';
    switch (code) {
      case 'UNAUTHENTICATED':
        return fail(code, 'The LogiResolve API rejected your sign-in. Sign in again, or contact support if this continues.');
      case 'FORBIDDEN':
        return fail(
          code,
          ctx.role === 'customer'
            ? `You don’t have access to this ${what}. It isn’t linked to your account.`
            : `Your Cognito groups don’t allow access to this ${what}.`,
        );
      case 'NOT_FOUND':
        return fail(code, safe || `We couldn’t find that ${what}.`);
      case 'CONFLICT':
      case 'VALIDATION':
        return fail(code, safe || (code === 'CONFLICT' ? 'That request has already been made.' : 'The API couldn’t accept that request.'));
      case 'RATE_LIMITED':
        return fail(code, 'Too many requests. Wait a moment and try again.');
      case 'TIMEOUT':
        return fail(code, 'The LogiResolve API timed out. The result is unknown.');
      default:
        return fail('UNAVAILABLE', `The LogiResolve API returned an error (${r.status}). Nothing was shown as done.`);
    }
  }

  async handle<N extends EndpointName>(name: N, params: ParsedParams<N>, ctx: RequestContext): Promise<Responses[N]> {
    if (!isLiveEndpoint(name))
      return fail('NOT_CONFIGURED', 'This feature isn’t available in the live AWS backend yet. Nothing was changed.');
    const replayKey = ctx.idempotencyKey ? `${ctx.principal ?? ctx.user.id}:${name}:${ctx.idempotencyKey}` : null;
    if (replayKey) {
      const hit = replays.get(replayKey);
      if (hit && Date.now() - hit.at < REPLAY_TTL_MS) return structuredClone(hit.value) as Responses[N];
    }
    const value = await this.dispatch(name, params as never, ctx);
    if (replayKey) {
      replays.set(replayKey, { at: Date.now(), value });
      if (replays.size > 2000) for (const [k, v] of replays) if (Date.now() - v.at > REPLAY_TTL_MS) replays.delete(k);
    }
    return value as Responses[N];
  }

  private async dispatch(name: LiveEndpoint, p: Record<string, string | undefined>, ctx: RequestContext): Promise<unknown> {
    const enc = encodeURIComponent;
    // Turns unreadable responses (sync or async mapping) into a safe error; API failures pass through.
    const map = <T>(fn: () => T | Promise<T>): Promise<T> =>
      Promise.resolve()
        .then(fn)
        .catch((e: unknown) => {
          if (e instanceof ApiFailure) throw e;
          return fail('UNAVAILABLE', 'The LogiResolve API returned data this app couldn’t read. Nothing was shown as done.');
        });
    const staff = ctx.role !== 'customer';
    const staffGet = async (path: string, what: string) => {
      const r = await this.request(ctx, 'GET', path);
      if (r.status >= 300) this.failure(r, ctx, what);
      return r.body;
    };
    // A detail route that isn't deployed answers 403 "Missing Authentication Token" (or 404). Then the
    // group-checked list routes are used instead, so nothing bypasses the staff Lambda's checks.
    const missingRoute = (r: Reply) => r.status === 404 || r.status === 403;
    const staffBundle = async (id: string) => {
      const r = await this.request(ctx, 'GET', `/staff/shipments/${enc(id)}`);
      if (r.status < 300) {
        const b = await map(() => staffShipmentBundle(r.body, clock.now()));
        // The detail route may return the shipment alone: cases then come from the group-checked case list.
        const cases = b.hasCases
          ? b.cases
          : list(await staffGet('/staff/cases', 'case list'), 'cases', 'records').filter(
              (c) => str(c, 'shipmentId')?.toUpperCase() === id.toUpperCase(),
            );
        return { ...b, cases, eventsFrom: b.hasEvents ? ('staff' as const) : ('none' as const) };
      }
      if (!missingRoute(r)) this.failure(r, ctx, 'shipment');
      const [ships, cases] = await Promise.all([staffGet('/staff/shipments', 'shipment list'), staffGet('/staff/cases', 'case list')]);
      const raw = list(ships, 'shipments', 'records').find((s) => shipmentIdOf(s) === id.toUpperCase());
      if (!raw) return fail('NOT_FOUND', `Shipment ${id.toUpperCase()} isn’t in the staff shipment list.`);
      return map(() => ({
        ...staffShipmentBundle(
          { shipment: raw, events: [], cases: list(cases, 'cases', 'records').filter((c) => str(c, 'shipmentId') === id.toUpperCase()) },
          clock.now(),
        ),
        eventsFrom: 'none' as const,
      }));
    };
    // Staff read customer shipments through the staff API (group-checked), never through the owner-only routes.
    if (staff && name === 'getShipment') return (await staffBundle(p.shipmentId!)).shipment;
    if (staff && name === 'getCasesForShipment') return map(async () => mapCaseRefs({ cases: (await staffBundle(p.shipmentId!)).cases }));
    if (staff && name === 'getTrackingEvents') {
      const b = await staffBundle(p.shipmentId!);
      if (b.eventsFrom === 'staff') return b.events;
      // A dedicated staff events route, if the deployment has one (group-checked by the staff Lambda).
      const se = await this.request(ctx, 'GET', `/staff/shipments/${enc(p.shipmentId!)}/events`);
      if (se.status < 300) return map(() => mapEvents(se.body));
      if (!missingRoute(se)) this.failure(se, ctx, 'tracking history');
      // No staff events route. The owner route still enforces ownership, so it only answers for the
      // signed-in user's own shipments (e.g. a staff member who is also the customer).
      const own = await this.request(ctx, 'GET', `/shipments/${enc(p.shipmentId!)}/events`);
      if (own.status < 300) return map(() => mapEvents(own.body));
      return fail(
        'NOT_CONFIGURED',
        'Tracking history for staff needs GET /staff/shipments/{shipmentId}/events or GET /staff/shipments/{shipmentId}, and neither is deployed. Shipment details and cases come from the staff list routes.',
      );
    }
    switch (name) {
      case 'listCases':
        return map(async () => staffCasePage(await staffGet('/staff/cases', 'case list'), p as never));
      case 'getCase': {
        const r = await this.request(ctx, 'GET', `/staff/cases/${enc(p.caseId!)}`);
        if (r.status < 300) return map(() => staffCaseView(r.body, clock.now()));
        if (!missingRoute(r)) this.failure(r, ctx, 'case');
        // No case-detail route: the same record from the case list, with its shipment from the shipment list.
        const [cases, ships] = await Promise.all([staffGet('/staff/cases', 'case list'), staffGet('/staff/shipments', 'shipment list')]);
        const c = list(cases, 'cases', 'records').find((x) => caseIdOf(x) === p.caseId);
        if (!c) return fail('NOT_FOUND', `Case ${p.caseId} isn’t in the staff case list.`);
        const sid = str(c, 'shipmentId')?.toUpperCase();
        const shipment = list(ships, 'shipments', 'records').find((x) => shipmentIdOf(x) === sid) ?? null;
        return map(() => ({ ...staffCaseView({ case: c, shipment, audit: [], events: [] }, clock.now()), auditUnavailable: true }));
      }
      case 'listShipments': {
        const [ships, cases] = await Promise.all([staffGet('/staff/shipments', 'shipment list'), staffGet('/staff/cases', 'case list')]);
        return map(() => staffMonitoring(ships, clock.now(), p as never, cases));
      }
      case 'getMetrics': {
        // The summary is for operations leads and administrators; the staff Lambda checks the groups again.
        if (!hasPerm(ctx.role, 'ops.summary'))
          fail('FORBIDDEN', 'The operations summary is limited to operations leads and administrators.');
        // The lists are required; a failing or unfamiliar summary is reported on the page, not hidden.
        const [summary, cases, ships] = await Promise.all([
          this.request(ctx, 'GET', '/staff/summary'),
          staffGet('/staff/cases', 'case list'),
          staffGet('/staff/shipments', 'shipment list'),
        ]);
        const problem =
          summary.status >= 300
            ? `GET /staff/summary returned HTTP ${summary.status}${summary.status === 403 ? ' (the staff Lambda refused your Cognito groups)' : ''}, so the counts below come from the case and shipment lists.`
            : undefined;
        return map(() => staffMetrics(cases, ships, clock.now(), problem ? undefined : summary.body, problem));
      }
      case 'getAnalytics': {
        const [cases, ships] = await Promise.all([staffGet('/staff/cases', 'case list'), staffGet('/staff/shipments', 'shipment list')]);
        return map(() => staffAnalytics(cases, ships, clock.now(), p as never));
      }
      case 'getShipment': {
        const r = await this.request(ctx, 'GET', `/shipments/${enc(p.shipmentId!)}`);
        if (r.status >= 300) this.failure(r, ctx, 'shipment');
        return map(() => mapShipment(r.body, clock.now()));
      }
      case 'getTrackingEvents': {
        const r = await this.request(ctx, 'GET', `/shipments/${enc(p.shipmentId!)}/events`);
        if (r.status >= 300) this.failure(r, ctx, 'shipment');
        return map(() => mapEvents(r.body));
      }
      case 'getCasesForShipment': {
        const r = await this.request(ctx, 'GET', `/shipments/${enc(p.shipmentId!)}/cases`);
        if (r.status >= 300) this.failure(r, ctx, 'shipment');
        return map(() => mapCaseRefs(r.body));
      }
      case 'getCaseSummary': {
        const r = await this.request(ctx, 'GET', `/cases/${enc(p.caseId!)}`);
        if (r.status >= 300) this.failure(r, ctx, 'case');
        return map(() => mapCustomerCase(r.body));
      }
      case 'createInvestigation': {
        const reason = p.reason?.trim() || INVESTIGATION_REASON[p.type ?? 'DELAY'] || INVESTIGATION_REASON.DELAY;
        const r = await this.request(ctx, 'POST', '/cases/investigation', { shipmentId: p.shipmentId, reason });
        if (r.status === 409) {
          const existing = caseIdFromConflict(r.body);
          if (existing) return { caseId: existing, nextUpdateBy: null, existing: true } satisfies CaseCreated;
        }
        if (r.status >= 300) this.failure(r, ctx, 'shipment');
        return map(() => mapCaseCreated(r.body));
      }
      case 'requestCaseRedelivery':
      case 'requestCaseEscalation': {
        const kind = name === 'requestCaseRedelivery' ? 'redelivery' : 'escalation';
        const r = await this.request(ctx, 'POST', `/cases/${enc(p.caseId!)}/${kind === 'redelivery' ? 'redelivery' : 'escalate'}`, {
          ...(p.note ? { reason: p.note } : {}),
        });
        if (r.status === 409)
          fail(
            'CONFLICT',
            kind === 'redelivery'
              ? 'A redelivery has already been requested for this case.'
              : 'An escalation has already been requested for this case.',
          );
        if (r.status >= 300) this.failure(r, ctx, 'case');
        return map(() => mapCaseRequest(r.body, p.caseId!, kind));
      }
      case 'sendAssistantMessage': {
        // The agent can take longer than a lookup; the shipment is fetched alongside it for facts and proposals.
        // Staff read it through the group-checked staff API; customers through the owner-only route.
        const lookup = staff
          ? staffBundle(p.shipmentId!).then((b) => b.shipment)
          : this.request(ctx, 'GET', `/shipments/${enc(p.shipmentId!)}`).then((s) =>
              s.status < 300 ? mapShipment(s.body, clock.now()) : null,
            );
        const [a, shipment] = await Promise.all([
          this.request(ctx, 'POST', '/assistant/message', { shipmentId: p.shipmentId, message: p.message }, 25_000),
          lookup.catch(() => null),
        ]);
        if (a.status >= 300) this.failure(a, ctx, 'shipment');
        return map(() => liveAssistantResponse(mapAssistant(a.body), shipment, p.message ?? ''));
      }
    }
  }
}
