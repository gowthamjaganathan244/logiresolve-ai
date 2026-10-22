import type { CaseRecord, ContactRecord, DailyPoint, OpsMetrics } from './types';
import { SLA_DUE_SOON_MS } from './rules';
import { H, dayKey, fmt, mean, pct } from '@/lib/utilities/time';

export const isOpenCase = (c: CaseRecord) => c.status !== 'RESOLVED';
const resolvedAt = (c: CaseRecord) => (c.resolution ? Date.parse(c.resolution.at) : NaN);
const durH = (c: CaseRecord) => (resolvedAt(c) - Date.parse(c.openedAt)) / H;

/** Every number on the Overview is derived here from the same case records the Cases screen lists. */
export function computeOpsMetrics(cases: CaseRecord[], contacts: ContactRecord[], alerts: number, now: number): OpsMetrics {
  const open = cases.filter(isOpenCase);
  const openAt = (t: number) => cases.filter((c) => Date.parse(c.openedAt) <= t && (!c.resolution || resolvedAt(c) > t)).length;
  const res = (from: number) => cases.filter((c) => c.resolution && resolvedAt(c) >= from && resolvedAt(c) <= now);
  const r7 = res(now - 7 * 24 * H);
  const r1 = res(now - 24 * H);
  const unassigned = open.filter((c) => !c.assigneeId);
  return {
    openCases: open.length,
    openDelta: open.length - openAt(now - 24 * H),
    priorityCases: open.filter((c) => c.priority === 'P1').length,
    unassignedP1: open.filter((c) => c.priority === 'P1' && !c.assigneeId).length,
    aiResolvedPct: pct(r7.filter((c) => c.aiHandled).length, r7.length),
    aiResolvedPct24: pct(r1.filter((c) => c.aiHandled).length, r1.length),
    resolved7: r7.length,
    avgResolutionH: mean(r7.map(durH)),
    avgResolutionH24: mean(r1.map(durH)),
    awaitingApproval: open.filter((c) => c.action && ['proposed', 'awaiting'].includes(c.action.state)).length,
    slaBreached: open.filter((c) => now > Date.parse(c.slaDueAt)).length,
    slaDueSoon: open.filter((c) => Date.parse(c.slaDueAt) - now < SLA_DUE_SOON_MS && now <= Date.parse(c.slaDueAt)).length,
    unassigned: unassigned.length,
    oldestUnassignedMs: Math.max(0, ...unassigned.map((c) => now - Date.parse(c.openedAt))),
    queuedContacts: contacts.filter((c) => c.state === 'QUEUED').length,
    alerts,
  };
}

export function computeDaily(cases: CaseRecord[], now: number, days = 7): DailyPoint[] {
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) keys.push(dayKey(now - i * 24 * H));
  return keys.map((k) => {
    const opened = cases.filter((c) => dayKey(c.openedAt) === k);
    const resolved = cases.filter((c) => c.resolution && dayKey(c.resolution.at) === k && resolvedAt(c) <= now);
    return {
      key: k,
      label: fmt.dShort(k),
      opened: opened.length,
      resolved: resolved.length,
      aiRate: pct(resolved.filter((c) => c.aiHandled).length, resolved.length),
      escRate: opened.length ? +((opened.filter((c) => c.escalated).length / opened.length) * 100).toFixed(1) : 0,
      avgResH: +mean(resolved.map(durH)).toFixed(1),
      sentiment: Math.round(mean(opened.map((c) => c.sentimentScore)) * 100),
    };
  });
}
