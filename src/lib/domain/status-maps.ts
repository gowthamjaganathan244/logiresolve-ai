/** Labels and pill tones for every status the UI shows. Tones map to the prototype's .pill classes. */
import { WORKFLOWS } from './workflows';
import type { CaseType, Priority } from './types';

export interface Tone {
  label: string;
  tone: string;
}
const m = <K extends string>(o: Record<K, Tone>) => o;

export const statusMap = {
  ship: m({
    LABEL_CREATED: { label: 'Label created', tone: '' },
    IN_TRANSIT: { label: 'In transit', tone: 'info' },
    OUT_FOR_DELIVERY: { label: 'Out for delivery', tone: 'info' },
    DELIVERY_ATTEMPTED: { label: 'Delivery attempted', tone: 'warn' },
    DELAYED: { label: 'Delayed', tone: 'warn' },
    EXCEPTION: { label: 'Exception', tone: 'bad' },
    DELIVERED: { label: 'Delivered', tone: 'ok' },
    RETURNED: { label: 'Returned to sender', tone: '' },
  }),
  case: m({
    OPEN: { label: 'Open', tone: 'info' },
    AWAITING_APPROVAL: { label: 'Needs approval', tone: 'warn' },
    IN_PROGRESS: { label: 'In progress', tone: 'accent' },
    ESCALATED: { label: 'Escalated', tone: 'bad' },
    RESOLVED: { label: 'Resolved', tone: 'ok' },
    REOPENED: { label: 'Reopened', tone: 'warn' },
  }),
  action: m({
    proposed: { label: 'Proposed', tone: 'warn' },
    awaiting: { label: 'Awaiting lead', tone: 'warn' },
    approved: { label: 'Approved', tone: 'accent' },
    running: { label: 'Running', tone: 'accent live' },
    completed: { label: 'Completed', tone: 'ok' },
    failed: { label: 'Failed', tone: 'bad' },
    rejected: { label: 'Rejected', tone: '' },
    denied: { label: 'Not permitted', tone: 'bad' },
    timeout: { label: 'Timed out', tone: 'bad' },
  }),
  sla: m({
    ON_TRACK: { label: 'On track', tone: 'ok' },
    DUE_SOON: { label: 'Due soon', tone: 'warn' },
    BREACHED: { label: 'Breached', tone: 'bad' },
    MET: { label: 'Met', tone: 'ok' },
    MISSED: { label: 'Missed', tone: 'bad' },
  }),
  risk: m({
    ON_TRACK: { label: 'On track', tone: 'ok' },
    AT_RISK: { label: 'At risk', tone: 'warn' },
    BREACHED: { label: 'Breached', tone: 'bad' },
    ATTEMPTED: { label: 'Attempted', tone: '' },
    DELIVERED: { label: 'Delivered', tone: 'ok' },
    RETURNED: { label: 'Returned', tone: '' },
    UNKNOWN: { label: 'Not assessed', tone: '' },
  }),
  carrier: m({
    OK: { label: 'Operating normally', tone: 'ok' },
    CONGESTION: { label: 'Depot congestion', tone: 'warn' },
    WEATHER_HOLD: { label: 'Weather hold', tone: 'warn' },
    FEED_DELAYED: { label: 'Feed delayed', tone: '' },
    NOT_CONNECTED: { label: 'No carrier feed', tone: '' },
  }),
  contact: m({
    QUEUED: { label: 'In queue', tone: 'warn' },
    CONNECTED: { label: 'Connected', tone: 'ok live' },
    ON_HOLD: { label: 'On hold', tone: 'warn' },
    ACW: { label: 'After-call work', tone: 'info' },
    ENDED: { label: 'Ended', tone: '' },
    TRANSFERRED: { label: 'Transferred', tone: '' },
  }),
  sentimentC: m({
    NEGATIVE: { label: 'Negative', tone: 'bad' },
    NEUTRAL: { label: 'Neutral', tone: '' },
    POSITIVE: { label: 'Positive', tone: 'ok' },
    MIXED: { label: 'Mixed', tone: 'warn' },
  }),
  sentiment: m({
    negative: { label: 'Frustrated', tone: 'bad' },
    neutral: { label: 'Neutral', tone: '' },
    positive: { label: 'Satisfied', tone: 'ok' },
  }),
  agent: m({
    Available: { label: 'Available', tone: 'ok' },
    Busy: { label: 'Busy', tone: 'warn' },
    Offline: { label: 'Offline', tone: '' },
  }),
};
export type StatusKind = keyof typeof statusMap;

export const typeLabel = Object.fromEntries(Object.entries(WORKFLOWS).map(([k, v]) => [k, v.label])) as Record<CaseType, string>;
export const prioLabel: Record<Priority, string> = { P1: 'High', P2: 'Medium', P3: 'Low' };
