import type { ReactNode } from 'react';

/** delta: signed number; good: whether that change is good news (sets colour). Arrow follows the sign. */
export function MetricCard({
  label,
  value,
  delta,
  good,
  deltaText,
  sub,
  tone,
}: {
  label: string;
  value: ReactNode;
  delta?: number;
  good?: boolean;
  deltaText?: string;
  sub?: ReactNode;
  tone?: string;
}) {
  return (
    <div className="card metric">
      <div className="eyebrow">{label}</div>
      <div className={`v ${tone ?? ''}`}>{value}</div>
      <div className="d">
        {delta ? (
          <>
            <span className={good ? 'up' : 'down'}>
              <span aria-hidden="true">{delta > 0 ? '▲' : '▼'}</span> {deltaText ?? String(Math.abs(delta))}
            </span>{' '}
          </>
        ) : null}
        {sub ? <span className="muted">{sub}</span> : null}
      </div>
    </div>
  );
}

export function MetricSkeletons() {
  return (
    <div className="stats">
      {[1, 2, 3, 4].map((i) => (
        <div key={i} className="card metric">
          <div className="skel" style={{ height: 12, width: '50%' }} />
          <div className="skel" style={{ height: 28, width: '40%', marginTop: 10 }} />
        </div>
      ))}
    </div>
  );
}
