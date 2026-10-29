/**
 * Builds the assistant panel's response from the deployed AgentCore assistant's reply.
 *
 * Authority rules:
 * - The agent's prose (`answer`) is tidied for chat (no greeting, sign-off or citation lines) and
 *   shown only if every date and case ID it names is in the verified records; otherwise the summary
 *   is built from the records. It is never parsed for facts or actions.
 * - Delivery-date questions ("when will it arrive?") are answered from the verified shipment
 *   record: original expected date, whether it's late, and whether an updated estimate exists.
 *   The agent's reply is kept as a secondary note when it passed the checks.
 * - Case facts come only from `verifiedCases` (looked up by the backend). When the backend says it
 *   didn't check cases, the panel says so instead of trusting the prose.
 * - Proposed actions come from app rules applied to verified API data (shipment status and scan
 *   gap, verified cases). They are proposals only: the customer must confirm each one, and the
 *   confirmation calls the case API. The AI can't trigger a write.
 */
import type { AssistantResponse, CaseType, ProposedAction, ShipmentView } from '@/lib/domain/types';
import { statusMap } from '@/lib/domain/status-maps';
import { clock, fmt } from '@/lib/utilities/time';
import { tidyAnswer, unknownCase, unverifiedAction, unverifiedDate } from './answer-quality';
import { humanize, normaliseCaseStatus, type LiveAssistantReply } from './mappers';

const WANTS_REDELIVERY = /\b(re-?deliver\w*|deliver (it )?again|another day|new delivery|missed (the )?delivery)\b/i;
const WANTS_ESCALATION = /\b(escalat\w*|manager|supervisor|complain\w*|speak to|talk to|real person|human|a person)\b/i;
const MONEY = /\b(refund\w*|compensat\w*|money back|reimburs\w*|claim)\b/i;
export const ASKS_ETA =
  /\b(eta|when\b[^?]{0,40}\b(arriv\w*|deliver\w*|get (it|here|there)|come|expect\w*|turn up|be here)|expected (delivery|date|arrival)|delivery (date|time)|how long\b[^?]{0,30}\b(take|be)|arriv(e|al|ing) (date|time|day)|(will|is) it (arrive|arriving|be delivered|coming))/i;

export function shipmentFacts(s: ShipmentView): string[] {
  const facts = [`Status: ${s.backendStatus ? humanize(s.backendStatus) : statusMap.ship[s.status].label}`];
  if (s.scanGap.level === 'breach' || s.scanGap.level === 'risk')
    facts.push(
      `No tracking scan for ${s.scanGap.hours} hours (the ${s.serviceLevel === 'EXPRESS' ? 'Express' : 'Standard'} limit is ${s.scanGap.thresholdHours} hours)`,
    );
  else if (s.exceptions[0]) facts.push(s.exceptions[0].title);
  if (s.lastScanAt)
    facts.push(`Last scan: ${fmt.dt(s.lastScanAt)}${s.lastLocation && s.lastLocation !== 'Not provided' ? ` at ${s.lastLocation}` : ''}`);
  if (s.expectedDelivery) facts.push(`Expected delivery: ${fmt.d(s.expectedDelivery)}`);
  return facts;
}

const needsInvestigation = (s: ShipmentView) =>
  s.scanGap.level === 'breach' ||
  s.exceptions.some((e) => e.kind === 'PAST_DUE' || e.kind === 'SCAN_GAP') ||
  s.status === 'EXCEPTION' ||
  s.status === 'DELAYED';

/**
 * Plain-language summary built only from verified records, used when the agent's answer was
 * withheld by the assistant Lambda's conflict filter (or is empty). No model text is involved.
 */
export function groundedSummary(shipment: ShipmentView | null, reply: LiveAssistantReply): string {
  const parts: string[] = [];
  if (shipment) {
    const status = shipment.backendStatus
      ? humanize(shipment.backendStatus).toLowerCase()
      : statusMap.ship[shipment.status].label.toLowerCase();
    parts.push(`Shipment ${shipment.shipmentId} is ${status}.`);
    if (shipment.lastScanAt)
      parts.push(
        `Its last scan was ${fmt.dt(shipment.lastScanAt)}${shipment.lastLocation && shipment.lastLocation !== 'Not provided' ? ` at ${shipment.lastLocation}` : ''}` +
          (shipment.scanGap.level === 'breach'
            ? `, ${shipment.scanGap.hours} hours ago, which is over the ${shipment.scanGap.thresholdHours}-hour ${shipment.serviceLevel === 'EXPRESS' ? 'Express' : 'Standard'} limit. No new tracking update has been recorded since, which doesn’t by itself mean the parcel has stopped.`
            : '.'),
      );
  }
  if (!reply.caseStatusChecked) parts.push('Case status wasn’t checked for this question.');
  else if (!reply.verifiedCases.length) parts.push('There are no cases for this shipment.');
  else parts.push(...reply.verifiedCases.map(caseSentence));
  return parts.join(' ');
}

/** A verified case status as a plain sentence ("…has an escalation request on file"), never more than the record says. */
export function caseSentence(c: { caseId: string; status: string; statusLabel: string }): string {
  const st = c.status.toUpperCase();
  if (/ESCALAT/.test(st)) return `Your case ${c.caseId} has an escalation request on file.`;
  if (/REDELIVER/.test(st)) return `Your case ${c.caseId} has a redelivery request on file.`;
  if (/RESOLVED|CLOSED|COMPLETED/.test(st)) return `Your case ${c.caseId} is ${c.statusLabel.toLowerCase()}.`;
  if (/^(OPEN|NEW|ACTIVE|INVESTIGATING|IN_PROGRESS|INVESTIGATION_OPEN)$/.test(st)) return `Your case ${c.caseId} is open.`;
  return `Your case ${c.caseId} is marked “${c.statusLabel.toLowerCase()}”.`;
}

const sydneyDay = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney' }).format(ms);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/**
 * Answer to "when will it arrive?" from the verified shipment and case records only: the original
 * expected date, how late it is (or the scan gap), and whether an updated estimate is on record.
 */
export function etaAnswer(shipment: ShipmentView, reply: LiveAssistantReply, nowMs: number): string {
  const parts: string[] = [];
  if (shipment.status === 'DELIVERED') {
    parts.push(`Shipment ${shipment.shipmentId} shows as delivered${shipment.lastScanAt ? ` (${fmt.dt(shipment.lastScanAt)})` : ''}.`);
  } else if (!shipment.expectedDelivery) {
    parts.push(`Your shipment record doesn’t include an expected delivery date, so I can’t give you one.`);
    if (shipment.scanGap.level === 'breach')
      parts.push(
        `It hasn’t had a tracking update for ${shipment.scanGap.hours} hours${shipment.lastLocation && shipment.lastLocation !== 'Not provided' ? ` (last scan at ${shipment.lastLocation})` : ''}.`,
      );
  } else {
    const late = Math.round((Date.parse(sydneyDay(nowMs)) - Date.parse(sydneyDay(Date.parse(shipment.expectedDelivery)))) / 864e5);
    parts.push(
      late > 0
        ? `It was due on ${fmt.d(shipment.expectedDelivery)}, so it’s ${plural(late, 'day')} late.`
        : late === 0
          ? `It’s due today, ${fmt.d(shipment.expectedDelivery)}.`
          : `It’s expected on ${fmt.d(shipment.expectedDelivery)}.`,
    );
    if (shipment.scanGap.level === 'breach')
      parts.push(
        `It hasn’t had a tracking update for ${shipment.scanGap.hours} hours${shipment.lastLocation && shipment.lastLocation !== 'Not provided' ? ` (last scan at ${shipment.lastLocation})` : ''}. That’s a gap in scans, not proof it has stopped.`,
      );
    parts.push(
      shipment.revisedDelivery
        ? `The updated estimate on record is ${fmt.d(shipment.revisedDelivery)}.`
        : late >= 0 || shipment.scanGap.level === 'breach'
          ? 'There’s no verified updated delivery date yet, so I can’t promise a new one.'
          : '',
    );
  }
  const open = reply.verifiedCases.find((c) => normaliseCaseStatus(c.status) !== 'RESOLVED');
  if (open) parts.push(caseSentence(open));
  return parts.filter(Boolean).join(' ');
}

export function liveAssistantResponse(
  reply: LiveAssistantReply,
  shipment: ShipmentView | null,
  message: string,
  nowMs = clock.now(),
): AssistantResponse {
  const open = reply.verifiedCases.find((c) => normaliseCaseStatus(c.status) !== 'RESOLVED');
  let proposedAction: ProposedAction | undefined;
  let escalation: AssistantResponse['escalation'];

  if (reply.caseStatusChecked) {
    if (!open && shipment && needsInvestigation(shipment))
      proposedAction = { tool: 'createInvestigation', label: 'Open a delivery investigation', requiresApproval: true, risk: 'low' };
    else if (open && WANTS_REDELIVERY.test(message) && open.status.toUpperCase() !== 'REDELIVERY_REQUESTED')
      proposedAction = {
        tool: 'requestCaseRedelivery',
        label: `Request a redelivery on case ${open.caseId}`,
        requiresApproval: true,
        risk: 'low',
        caseId: open.caseId,
      };
    else if (open && WANTS_ESCALATION.test(message) && !['ESCALATION_REQUESTED', 'ESCALATED'].includes(open.status.toUpperCase()))
      proposedAction = {
        tool: 'requestCaseEscalation',
        label: `Ask a team lead to review case ${open.caseId}`,
        requiresApproval: true,
        risk: 'low',
        caseId: open.caseId,
      };
  }
  if (MONEY.test(message))
    escalation = {
      recommended: true,
      reason: 'Refunds, compensation and claims are decided by people on our team. The assistant can’t promise or approve them.',
    };
  else if (WANTS_ESCALATION.test(message) && !open)
    escalation = {
      recommended: true,
      reason:
        'Live chat with a person isn’t connected in this version. Open an investigation first; you can then ask for it to be escalated.',
    };

  // The agent's prose is shown only when the Lambda didn't filter it and it names no date or case the records lack.
  const agent = reply.answer ? tidyAnswer(reply.answer, { caseVerified: reply.caseStatusChecked }) : '';
  type Reason = NonNullable<NonNullable<AssistantResponse['verified']>['summaryReason']>;
  const withheld: Reason | undefined = reply.aiAnswerFiltered
    ? 'filtered'
    : !agent
      ? 'empty'
      : unknownCase(agent, reply.verifiedCases)
        ? 'unknown-case'
        : unverifiedDate(agent, shipment, reply.verifiedCases, nowMs)
          ? 'unverified-date'
          : unverifiedAction(agent, reply.verifiedCases)
            ? 'unverified-action'
            : undefined;
  const fromRecords = shipment || reply.caseStatusChecked;
  let summary: string;
  let summaryReason: Reason | undefined;
  if (shipment && ASKS_ETA.test(message)) {
    summary = etaAnswer(shipment, reply, nowMs);
    summaryReason = withheld ?? 'eta-question';
  } else if (!withheld) summary = agent;
  else if (fromRecords) {
    summary = groundedSummary(shipment, reply);
    summaryReason = withheld;
  } else
    summary = reply.verifiedCases.length
      ? 'I couldn’t write an answer just now, but here are the case records we found for this shipment.'
      : 'I couldn’t answer just now. Try again, or ask about a specific part of your delivery.';
  if (process.env.LOGIRESOLVE_ASSISTANT_DEBUG === '1' && process.env.NODE_ENV !== 'production')
    console.info(
      JSON.stringify({
        msg: 'assistant-debug',
        filtered: reply.aiAnswerFiltered,
        caseStatusChecked: reply.caseStatusChecked,
        verifiedCases: reply.verifiedCases.map((c) => `${c.caseId}:${c.status}`),
        withheld,
        summaryReason,
        rawAnswer: reply.answer.slice(0, 2000),
        tidied: agent.slice(0, 2000),
      }),
    );
  const type: CaseType = 'DELAY';
  return {
    summary,
    facts: shipment ? shipmentFacts(shipment) : [],
    proposedAction,
    escalation,
    intent: { name: 'AgentCoreAnswer', confidence: 0 },
    workflow: { type, step: 0, steps: [] },
    retrieval: { engine: 'bedrock-kb', passages: [] },
    guardrail: { action: 'NONE' },
    memory: { turns: 0 },
    generatedBy: 'bedrock-agent',
    verified: {
      cases: reply.verifiedCases,
      caseStatusChecked: reply.caseStatusChecked,
      answerFiltered: reply.aiAnswerFiltered,
      proposalSource: proposedAction ? 'app-rules' : undefined,
      summarySource: summaryReason ? 'verified-records' : 'agent',
      ...(summaryReason ? { summaryReason } : {}),
      ...(summaryReason === 'eta-question' && agent && agent !== summary ? { agentReply: agent } : {}),
    },
  };
}
