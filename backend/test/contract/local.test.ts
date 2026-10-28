// Contract suite against the real Lambda handlers, in-process, with an in-memory repository.
import { MemoryRepository } from '../../core/memory-repository';
import { localDispatch, toEvent } from '../../core/local-router';
import type { TokenVerifier } from '../../core/auth';
import { buildSeed } from '../../scripts/fixtures';
import { defineContractSuite, type Res } from './suite';

const users: Record<string, { sub: string; groups: string[] }> = {
  'tok-customer': { sub: 'sub-customer', groups: ['logiresolve-customers'] },
  'tok-agent': { sub: 'sub-agent', groups: ['logiresolve-support-agents'] },
  'tok-lead': { sub: 'sub-lead', groups: ['logiresolve-operations-leads'] },
};
const verifier: TokenVerifier = {
  async verify(token) {
    const u = users[token];
    if (!u) throw new Error('invalid token');
    return { ...u, username: u.sub };
  },
};
const repo = MemoryRepository.from(buildSeed());
repo.identities.set('sub-customer', { customerId: 'CUST-104', displayName: 'Priya Raman' });
repo.identities.set('sub-agent', { staffId: 'AG-01', displayName: 'Jordan Lee' });
const dispatch = localDispatch({ repo, verifier, now: () => Date.now() });

defineContractSuite('local handlers', () => ({
  async request(method, path, opts = {}) {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
    if (opts.requestId) headers['X-Request-Id'] = opts.requestId;
    const r = await dispatch(toEvent(method, path, headers, opts.rawBody ?? (opts.body ? JSON.stringify(opts.body) : undefined)));
    return { status: r.statusCode, headers: (r.headers ?? {}) as Record<string, string>, body: JSON.parse(r.body) } satisfies Res;
  },
  tokens: () => ({ customer: 'tok-customer', agent: 'tok-agent', lead: 'tok-lead' }),
  eventually: (fn) => fn(),
  store: 'in-memory',
}));
