'use client';
import { useNow } from '@/hooks/useNow';
import type { CaseSla } from '@/lib/domain/types';
import { fmt } from '@/lib/utilities/time';
import { StatusPill } from './Pill';

/** Counts up from `since` (queue waits, call duration). */
export function Since({ since, className }: { since: string | number; className?: string }) {
  const now = useNow();
  const t = typeof since === 'number' ? since : Date.parse(since);
  return <b className={className ?? 'num'}>{now ? fmt.clock(now - t) : '0:00'}</b>;
}

/** SLA countdown, or Met/Missed once resolved. */
export function SlaText({ sla }: { sla: CaseSla }) {
  const now = useNow();
  if (sla.untracked) return <span className="faint">Not tracked</span>;
  if (sla.state === 'MET' || sla.state === 'MISSED') return <StatusPill kind="sla" value={sla.state} />;
  const left = now ? Date.parse(sla.dueAt) - now : sla.msLeft;
  const state = left < 0 ? 'BREACHED' : left < 2 * 36e5 ? 'DUE_SOON' : 'ON_TRACK';
  return <span className={`sla ${state}`}>{left < 0 ? 'Overdue ' + fmt.dur(-left) : fmt.dur(left) + ' left'}</span>;
}

/** Relative time ("5m ago") that updates. */
export function Rel({ at }: { at: string }) {
  const now = useNow();
  return <>{now ? fmt.rel(at, now) : ''}</>;
}

export function DemoClock() {
  const now = useNow();
  return (
    <span style={{ marginLeft: 'auto' }} className="pill plain mono hide-xs" title="Demo clock (Australia/Sydney)">
      {now ? fmt.dtShort(now) : ' '}
    </span>
  );
}
