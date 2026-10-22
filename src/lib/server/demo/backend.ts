import 'server-only';
import type { EndpointName } from '@/lib/api/endpoints';
import { ENDPOINTS } from '@/lib/api/endpoints';
import type { ParsedParams, Responses } from '@/lib/api/contracts';
import { fail } from '@/lib/api/result';
import { PERM_LABEL, ROLES, hasPerm } from '@/lib/domain/roles';
import { sleep } from '@/lib/utilities/time';
import type { Backend, RequestContext } from '../types';
import { getDb, resetDb, type DemoDb, type SimMode } from './db';
import { handlers, hydrate } from './handlers';

const IDEMPOTENCY_TTL_MS = 24 * 36e5;

/**
 * Demo backend: enforces the same permissions the real API will, applies realistic latency,
 * supports fault injection from the Demo menu, and replays idempotent commands.
 */
export class DemoBackend implements Backend {
  readonly source = 'demo' as const;

  get db(): DemoDb {
    return getDb(hydrate);
  }

  async handle<N extends EndpointName>(name: N, params: ParsedParams<N>, ctx: RequestContext): Promise<Responses[N]> {
    const def = ENDPOINTS[name];
    const command = 'command' in def && def.command;
    const db = this.db;
    if (process.env.NODE_ENV !== 'test')
      await sleep(name === 'sendAssistantMessage' ? 650 : command ? 420 + Math.random() * 300 : 120 + Math.random() * 140);
    if (db.sim === 'timeout' || (db.sim === 'actions-timeout' && command)) {
      if (process.env.NODE_ENV !== 'test') await sleep(1600);
      fail('TIMEOUT', 'No response from the service within 8 seconds (simulated timeout).');
    }
    if (db.sim === 'error' || (db.sim === 'actions-error' && command))
      fail('UNAVAILABLE', 'The service returned an error (simulated outage).');
    const perm = 'perm' in def ? def.perm : undefined;
    if (!hasPerm(ctx.role, perm)) fail('FORBIDDEN', `${ROLES[ctx.role].label}s can’t ${PERM_LABEL[perm!]}.`);

    const idemKey = command && ctx.idempotencyKey ? `${ctx.user.id}:${name}:${ctx.idempotencyKey}` : null;
    if (idemKey) {
      const hit = db.idempotency[idemKey];
      if (hit && Date.now() - hit.at < IDEMPOTENCY_TTL_MS) return structuredClone(hit.body) as Responses[N];
    }
    const handler = handlers[name] as (db: DemoDb, p: ParsedParams<N>, x: RequestContext) => Responses[N];
    const body = structuredClone(handler(db, params, ctx));
    if (idemKey) db.idempotency[idemKey] = { at: Date.now(), endpoint: name, body };
    return body;
  }

  /** True when this request key has a stored result (lets the route mark replays). */
  isReplay(name: EndpointName, ctx: RequestContext): boolean {
    return !!ctx.idempotencyKey && !!this.db.idempotency[`${ctx.user.id}:${name}:${ctx.idempotencyKey}`];
  }

  reset(): void {
    resetDb(hydrate);
  }
  setSimMode(mode: SimMode): void {
    this.db.sim = mode;
  }
  get simMode(): SimMode {
    return this.db.sim;
  }
}

export const demoBackend = new DemoBackend();
