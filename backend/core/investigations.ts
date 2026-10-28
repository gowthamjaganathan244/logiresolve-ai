/**
 * createInvestigation for the live API. Business behaviour mirrors the demo handler
 * (src/lib/server/demo/handlers.ts `createInvestigation` + `createCase`) using the same shared rules:
 * workflow detection and assessment, eligibility, priority, SLA, policy snapshot, proposed action.
 *
 * Live-only guarantees:
 *  - Idempotency record and the case are written in ONE DynamoDB transaction.
 *  - At most one active case per shipment and type (OPENCASE lock item in the same transaction).
 *  - Postcode verification attempts are counted in DynamoDB and expire after an hour.
 */
import type { CaseCreated, ParsedParams } from '@/lib/api/contracts';
import { fail } from '@/lib/api/result';
import { policyDoc } from '@/lib/domain/policies';
import { CASE_SLA_H, priorityFor } from '@/lib/domain/rules';
import type { AuditEntry, CaseRecord, CaseType, ShipmentRecord } from '@/lib/domain/types';
import { WORKFLOWS, detectWorkflow } from '@/lib/domain/workflows';
import { H, iso } from '@/lib/utilities/time';
import type { HandlerContext } from './http';
import { audienceFor, loadShipment, workflowContext } from './shipments';

const ENDPOINT = 'createInvestigation';
const IDEMPOTENCY_TTL_S = 24 * 3600;
const VERIFY_TTL_S = 3600;
const MAX_VERIFY_FAILURES = 5;

async function requireVerified(ctx: HandlerContext, s: ShipmentRecord, verification?: { postcode: string }) {
  const { repo } = ctx.deps;
  if ((await repo.getVerificationFailures(ctx.caller.principal, s.shipmentId)) >= MAX_VERIFY_FAILURES)
    fail('RATE_LIMITED', 'Too many incorrect postcodes. Ask for a person to continue.');
  if (!verification) fail('VALIDATION', 'Confirm the delivery postcode to continue.', { postcode: 'Required' });
  if (verification!.postcode !== s.address.postcode) {
    await repo.recordVerificationFailure(ctx.caller.principal, s.shipmentId, VERIFY_TTL_S);
    fail('VALIDATION', 'That postcode doesn’t match this shipment.', { postcode: 'Doesn’t match' });
  }
}

async function existingResponse(ctx: HandlerContext, caseId: string): Promise<CaseCreated> {
  const c = await ctx.deps.repo.getCase(caseId);
  return { caseId, nextUpdateBy: c?.nextUpdateBy ?? null, priority: c?.priority, existing: true };
}

export async function createInvestigation(p: ParsedParams<'createInvestigation'>, ctx: HandlerContext): Promise<CaseCreated> {
  const { repo, now: clock } = ctx.deps;
  const { caller } = ctx;
  if (ctx.idempotencyKey) {
    const stored = await repo.getIdempotent(caller.principal, ENDPOINT, ctx.idempotencyKey);
    if (stored) {
      ctx.replay = true;
      return stored.body as CaseCreated;
    }
  }
  const s = await loadShipment(repo, p.shipmentId);
  const [events, feed] = await Promise.all([repo.listEvents(s.shipmentId), repo.getDepotFeed(s.depot)]);
  const now = clock();
  const audience = audienceFor(caller, s);
  const base = workflowContext(s, events, feed, now, audience);
  const type: CaseType = p.type ?? detectWorkflow(base);

  const openId = await repo.getOpenCaseId(s.shipmentId, type);
  if (openId) return existingResponse(ctx, openId);

  if (caller.role === 'customer') {
    if (audience === 'public') await requireVerified(ctx, s, p.verification);
    const a = WORKFLOWS[type].assess(base);
    if (a.customerAction?.tool !== 'createInvestigation') fail('CONFLICT', 'This shipment isn’t eligible for an investigation yet.');
  }

  const n = await repo.nextCaseNumber();
  const caseId = `C-${n}`;
  const at = iso(now);
  const priority = priorityFor(type, s.serviceLevel);
  const source = caller.role === 'customer' ? 'Assistant' : 'Agent';
  const draft: CaseRecord = {
    caseId,
    shipmentId: s.shipmentId,
    customerId: s.customerId,
    type,
    priority,
    status: 'OPEN',
    depot: s.depot,
    channel: source,
    openedAt: at,
    updatedAt: at,
    assigneeId: null,
    aiHandled: false,
    escalated: false,
    sentimentScore: -0.2,
    notes: [],
    attachments: [],
    audit: [],
    resolution: null,
    reopenCount: 0,
    reason: '',
    policyId: '',
    snapshot: { situation: '', facts: [] },
    slaDueAt: iso(now + CASE_SLA_H[priority] * H),
    nextUpdateBy: null,
    action: null,
    isNew: true,
  };
  const a = WORKFLOWS[type].assess({ ...base, audience: 'staff', case: draft });
  const updateH = policyDoc(a.policy.id).updateWithinH;
  const record: CaseRecord = {
    ...draft,
    reason: p.reason || a.situation,
    policyId: a.policy.id,
    snapshot: { situation: a.situation, facts: a.facts },
    nextUpdateBy: updateH ? iso(now + updateH * H) : null,
    action: a.opsAction
      ? {
          id: `ACT-${n}`,
          tool: a.opsAction.tool,
          label: a.opsAction.label,
          risk: a.opsAction.risk,
          requiresApproval: true,
          state: 'proposed',
          options: a.opsAction.options,
        }
      : null,
  };
  if (record.action?.risk === 'high') record.status = 'AWAITING_APPROVAL';
  const actor =
    caller.role === 'customer'
      ? caller.anonymous
        ? 'Customer (postcode verified)'
        : `${caller.displayName} (customer)`
      : caller.displayName;
  const audit: AuditEntry[] = [
    { at, actor, kind: 'ai', text: `Case opened from ${source.toLowerCase()}: ${record.reason}` },
    { at, actor: 'Assistant', kind: 'ai', text: `Policy check: ${a.policy.id} ${a.policy.title}` },
  ];
  if (record.action)
    audit.push({
      at,
      actor: 'Assistant',
      kind: 'tool',
      text: `Proposed: ${record.action.label}${record.action.risk === 'high' ? ' (high risk, needs an Operations Lead)' : ''}`,
    });

  const response: CaseCreated = { caseId, nextUpdateBy: record.nextUpdateBy, priority, existing: false };
  const result = await repo.createCase({
    record,
    audit,
    idempotency: ctx.idempotencyKey
      ? { principal: caller.principal, endpoint: ENDPOINT, key: ctx.idempotencyKey, body: response, ttlSeconds: IDEMPOTENCY_TTL_S }
      : undefined,
  });
  if (result.kind === 'idempotent-replay') {
    ctx.replay = true;
    return result.body as CaseCreated;
  }
  if (result.kind === 'open-case-exists') return existingResponse(ctx, result.caseId);
  return response;
}
