/** Lightweight SVG charts migrated from the prototype (no chart library; styled by .chart CSS). */

function niceRange(vals: number[], step: number): [number, number] {
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  let min = Math.floor(lo / step) * step;
  let max = Math.ceil(hi / step) * step;
  if (min === max) {
    min -= step;
    max += step;
  }
  if (lo >= 0 && min < 0) min = 0;
  return [min, max];
}

export function BarChart({
  vals,
  labels,
  h = 180,
  label = 'Exceptions opened per day',
}: {
  vals: number[];
  labels: string[];
  h?: number;
  label?: string;
}) {
  const W = 560;
  const pad = { l: 34, r: 8, t: 16, b: 26 };
  const iw = W - pad.l - pad.r;
  const ih = h - pad.t - pad.b;
  const top = Math.max(10, Math.ceil(Math.max(0, ...vals) / 10) * 10);
  const y = (v: number) => pad.t + ih - (v / top) * ih;
  const bw = (iw / Math.max(1, vals.length)) * 0.56;
  return (
    <svg
      className="chart"
      viewBox={`0 0 ${W} ${h}`}
      role="img"
      aria-label={`${label}, ${labels[0]} to ${labels.at(-1)}: ${vals.join(', ')}`}
    >
      {[0, top / 2, top].map((t) => (
        <g key={t}>
          <line className="grid" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
          <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">
            {t}
          </text>
        </g>
      ))}
      {vals.map((v, i) => {
        const x = pad.l + (iw / vals.length) * i + (iw / vals.length - bw) / 2;
        const last = i === vals.length - 1;
        return (
          <g key={labels[i]}>
            <rect className={`bar ${last ? '' : 'dim'}`} x={x} y={y(v)} width={bw} height={Math.max(0, pad.t + ih - y(v))} rx={4}>
              <title>{`${labels[i]}: ${v}`}</title>
            </rect>
            {last && (
              <text className="lbl" x={x + bw / 2} y={y(v) - 6} textAnchor="middle">
                {v}
              </text>
            )}
            <text x={x + bw / 2} y={h - 8} textAnchor="middle">
              {labels[i]?.split(' ')[0]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function LineChart({
  vals,
  labels,
  h = 150,
  step = 5,
  unit = '',
  label,
}: {
  vals: number[];
  labels: string[];
  h?: number;
  step?: number;
  unit?: string;
  label: string;
}) {
  if (vals.length < 2)
    return (
      <p className="faint" style={{ fontSize: 12.5 }}>
        Not enough data for a trend.
      </p>
    );
  const [min, max] = niceRange(vals, step);
  const W = 360;
  const pad = { l: 38, r: 34, t: 14, b: 24 };
  const iw = W - pad.l - pad.r;
  const ih = h - pad.t - pad.b;
  const x = (i: number) => pad.l + (iw * i) / (vals.length - 1);
  const y = (v: number) => pad.t + ih - ((v - min) / (max - min)) * ih;
  const pts = vals.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const last = vals[vals.length - 1]!;
  const fmtv = (v: number) => `${+(+v).toFixed(1)}${unit}`;
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${h}`} role="img" aria-label={`${label}: ${vals.map(fmtv).join(', ')}`}>
      {[min, (min + max) / 2, max].map((t) => (
        <g key={t}>
          <line className="grid" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
          <text x={pad.l - 8} y={y(t) + 4} textAnchor="end">
            {fmtv(t)}
          </text>
        </g>
      ))}
      <polygon className="area" points={`${x(0)},${pad.t + ih} ${pts} ${x(vals.length - 1)},${pad.t + ih}`} />
      <polyline className="ln" points={pts} />
      <circle className="end" cx={x(vals.length - 1)} cy={y(last)} r={4.5} />
      <text className="lbl" x={x(vals.length - 1) + 8} y={y(last) + 4}>
        {fmtv(last)}
      </text>
      <text x={x(0)} y={h - 6}>
        {labels[0]}
      </text>
      <text x={x(vals.length - 1)} y={h - 6} textAnchor="end">
        {labels.at(-1)}
      </text>
    </svg>
  );
}

export function HBars({ rows }: { rows: [string, number][] }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <div className="stack" style={{ gap: 12 }}>
      {rows.map(([k, v]) => (
        <div key={k}>
          <div className="spread" style={{ fontSize: 13 }}>
            <span>{k}</span>
            <span className="num muted">{v}</span>
          </div>
          <div className="meter" style={{ height: 8 }} role="presentation">
            <i style={{ width: `${(v / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function Spark({ vals }: { vals: number[] }) {
  if (vals.length < 2) return null;
  const W = 140;
  const Hh = 36;
  const x = (i: number) => 4 + (i * (W - 8)) / (vals.length - 1);
  const y = (v: number) => 4 + (1 - (v + 1) / 2) * (Hh - 8);
  return (
    <svg className="chart spark" viewBox={`0 0 ${W} ${Hh}`} role="img" aria-label={`Sentiment by customer turn: ${vals.join(', ')}`}>
      <line className="grid" x1={4} x2={W - 4} y1={y(0)} y2={y(0)} />
      <polyline className="ln" points={vals.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
      <circle className="end" cx={x(vals.length - 1)} cy={y(vals[vals.length - 1]!)} r={3.5} />
    </svg>
  );
}
