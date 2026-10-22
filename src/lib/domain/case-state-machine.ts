/**
 * Case lifecycle. Every status change in the backend goes through `assertTransition`, so an
 * invalid move (for example escalating a resolved case) fails with CONFLICT instead of silently
 * corrupting the record.
 *
 *   OPEN ──► AWAITING_APPROVAL ──► IN_PROGRESS ──► RESOLVED ──► REOPENED
 *     │            │                   │  ▲                       │
 *     └──────► ESCALATED ◄─────────────┘  └───────────────────────┘
 */
import type { CaseStatus } from './types';

export const CASE_TRANSITIONS: Record<CaseStatus, CaseStatus[]> = {
  OPEN: ['AWAITING_APPROVAL', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED'],
  REOPENED: ['AWAITING_APPROVAL', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED'],
  AWAITING_APPROVAL: ['OPEN', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED'],
  IN_PROGRESS: ['AWAITING_APPROVAL', 'ESCALATED', 'RESOLVED'],
  ESCALATED: ['IN_PROGRESS', 'RESOLVED'],
  RESOLVED: ['REOPENED'],
};

export const canTransition = (from: CaseStatus, to: CaseStatus) => from === to || CASE_TRANSITIONS[from].includes(to);

export class TransitionError extends Error {
  constructor(
    readonly from: CaseStatus,
    readonly to: CaseStatus,
  ) {
    super(transitionMessage(from, to));
    this.name = 'TransitionError';
  }
}

const transitionMessage = (from: CaseStatus, to: CaseStatus) => {
  if (from === 'RESOLVED')
    return to === 'ESCALATED' ? 'Resolved cases can’t be escalated. Reopen it first.' : 'This case is resolved. Reopen it first.';
  if (to === 'REOPENED') return 'Only resolved cases can be reopened.';
  return `A case can’t move from ${from.replace(/_/g, ' ').toLowerCase()} to ${to.replace(/_/g, ' ').toLowerCase()}.`;
};

export function assertTransition(from: CaseStatus, to: CaseStatus): void {
  if (!canTransition(from, to)) throw new TransitionError(from, to);
}

/** Statuses a case is "active" in (shown under the Active filter). */
export const ACTIVE_STATUSES: CaseStatus[] = ['OPEN', 'REOPENED', 'AWAITING_APPROVAL', 'IN_PROGRESS', 'ESCALATED'];
export const isActiveStatus = (s: CaseStatus) => s !== 'RESOLVED';
