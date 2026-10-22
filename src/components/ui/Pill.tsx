import { statusMap, type StatusKind } from '@/lib/domain/status-maps';

export function Pill({ label, tone = '', plain, className = '' }: { label: string; tone?: string; plain?: boolean; className?: string }) {
  return <span className={['pill', tone, plain ? 'plain' : '', className].filter(Boolean).join(' ')}>{label}</span>;
}

export function StatusPill({ kind, value, plain }: { kind: StatusKind; value: string; plain?: boolean }) {
  const m = (statusMap[kind] as Record<string, { label: string; tone: string }>)[value] ?? { label: value, tone: '' };
  return <Pill label={m.label} tone={m.tone} plain={plain} />;
}
