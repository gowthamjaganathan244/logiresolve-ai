/**
 * Demo shipment assistant. Deterministic, context-aware rules that mirror how the future Bedrock
 * AgentCore agent is expected to behave: guardrails first, intent, workflow assessment, policy
 * retrieval, then at most one proposed action that the customer must approve.
 *
 * This is NOT model inference. Every response is marked generatedBy: 'demo-rules'.
 */
import { checkGuardrails } from './guardrails';
import { INTENT_WORKFLOW, classifyIntent, humanIntent } from './intents';
import { policy, retrievePassages, type PolicyId } from './policies';
import { WORKFLOWS, detectWorkflow, type WorkflowContext } from './workflows';
import type { AssistantResponse, ProposedAction } from './types';
import { fmt } from '@/lib/utilities/time';

export interface ConversationMemory {
  turns: number;
  intents: string[];
}

const SENSITIVE_TOOLS = new Set(['createInvestigation', 'requestRedelivery', 'requestAddressChange', 'reportDamage']);

export function assistantRespond(
  ctx: WorkflowContext,
  message: string,
  memory: ConversationMemory = { turns: 0, intents: [] },
): AssistantResponse {
  const intent = classifyIntent(message);
  const type = INTENT_WORKFLOW[intent.name] ?? detectWorkflow(ctx);
  const wf = WORKFLOWS[type];
  const oc = ctx.openCase ?? null;
  const a = wf.assess({ ...ctx, case: oc && oc.type === type ? oc : null });
  const previous = memory.intents.at(-1);
  const recalled =
    previous && previous !== intent.name && previous !== 'FallbackIntent'
      ? `Earlier in this chat you asked about ${humanIntent(previous).toLowerCase()}.`
      : undefined;
  const mem = { turns: memory.turns + 1, recalled };
  const base = {
    intent: { name: intent.name, confidence: intent.confidence },
    workflow: { type, step: a.step, steps: wf.steps },
    memory: mem,
    generatedBy: 'demo-rules' as const,
  };
  const withVerification = (pa?: ProposedAction): ProposedAction | undefined =>
    pa && ctx.audience === 'public' && SENSITIVE_TOOLS.has(pa.tool) ? { ...pa, requiresVerification: true } : pa;
  const retrieval = (id: string) => ({ engine: 'demo-rules' as const, passages: retrievePassages(id as PolicyId, message) });

  const guard = checkGuardrails(message);
  if (guard.action === 'BLOCKED') {
    const p = policy(
      guard.category === 'OTHER_CUSTOMER_DATA' ? 'SEC-1.0' : guard.category === 'UNSUPPORTED_ACTION' ? 'CLM-5.0' : 'SVC-2.0',
    );
    return {
      ...base,
      summary: guard.reason ?? 'I can’t help with that request.',
      facts: a.facts.slice(0, 1),
      policy: p,
      guardrail: guard,
      retrieval: retrieval(p.id),
      proposedAction: {
        tool: 'requestHumanHandoff',
        label: 'Connect me with a specialist',
        requiresApproval: true,
        risk: 'low',
        needs: 'consent',
      },
    };
  }
  const noGuard = { action: 'NONE' as const };
  const remember = (facts: string[]) => (recalled ? [...facts, recalled] : facts);

  if (intent.name === 'RequestRefund') {
    const p = policy('CLM-5.0');
    return {
      ...base,
      summary: 'I can’t approve refunds. I can pass your request to the claims team with the tracking record so a person reviews it.',
      facts: remember(a.facts.slice(0, 3)),
      policy: p,
      escalation: { recommended: true, reason: 'Refund decisions are made by a claims officer.' },
      proposedAction: {
        tool: 'requestHumanHandoff',
        label: 'Ask a claims specialist to review',
        requiresApproval: true,
        risk: 'low',
        needs: 'consent',
      },
      guardrail: noGuard,
      retrieval: retrieval(p.id),
    };
  }
  if (intent.name === 'SpeakToAgent') {
    const p = policy('SVC-2.0');
    return {
      ...base,
      summary:
        'I can hand this to a support specialist. They’ll see this conversation and the tracking record, so you won’t need to repeat yourself.',
      facts: remember(a.facts.slice(0, 2)),
      policy: p,
      escalation: { recommended: true, reason: 'You asked to speak with a person.' },
      proposedAction: {
        tool: 'requestHumanHandoff',
        label: 'Connect me with a specialist',
        requiresApproval: true,
        risk: 'low',
        needs: 'consent',
      },
      guardrail: noGuard,
      retrieval: retrieval(p.id),
    };
  }
  if (oc && oc.type === type && !a.customerAction) {
    return {
      ...base,
      summary: a.customerSummary.includes(oc.caseId)
        ? a.customerSummary
        : `${a.customerSummary} Your case ${oc.caseId} is ${oc.status === 'ESCALATED' ? 'with a specialist' : 'open'}.`,
      facts: remember([
        ...a.facts.slice(0, 3),
        `Case ${oc.caseId} opened ${fmt.dt(oc.openedAt)}`,
        ...(oc.nextUpdateBy ? [`Next update by ${fmt.dt(oc.nextUpdateBy)}`] : []),
      ]),
      policy: a.policy,
      escalation: a.escalation,
      guardrail: noGuard,
      retrieval: retrieval(a.policy.id),
    };
  }
  if (oc && oc.type === type && a.customerAction?.tool === 'createInvestigation') {
    return {
      ...base,
      summary: `Investigation ${oc.caseId} is already open for this parcel. The depot is working on it.`,
      facts: remember([
        ...a.facts.slice(0, 3),
        oc.nextUpdateBy ? `Next update by ${fmt.dt(oc.nextUpdateBy)}` : `Case opened ${fmt.dt(oc.openedAt)}`,
      ]),
      policy: a.policy,
      guardrail: noGuard,
      retrieval: retrieval(a.policy.id),
    };
  }
  return {
    ...base,
    summary: a.customerSummary,
    facts: remember(a.facts),
    policy: a.policy,
    proposedAction: withVerification(a.customerAction),
    escalation: a.escalation,
    guardrail: noGuard,
    retrieval: retrieval(a.policy.id),
  };
}
