'use client';
import { useEffect, useState } from 'react';
import { Icon, type IconName } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { EmptyState } from '@/components/ui/States';
import { useNow } from '@/hooks/useNow';
import { svcName } from '@/lib/domain/shipments';
import type { ShipmentView, TrackingEvent } from '@/lib/domain/types';
import { fmt, tzAbbr } from '@/lib/utilities/time';

/** Animates a value from 0 after mount, like the prototype's requestAnimationFrame width transition. */
function useGrow(target: number) {
  const [v, setV] = useState(0);
  useEffect(() => {
    const r = requestAnimationFrame(() => setV(target));
    return () => cancelAnimationFrame(r);
  }, [target]);
  return v;
}

export function ShipmentSummaryCard({ s }: { s: ShipmentView }) {
  const done = s.status === 'DELIVERED';
  const p = s.progress;
  const grown = useGrow(p * 100);
  const label = s.lastLocation.replace(/^(Delivered|Returned to sender), /, '').split(',')[0];
  const pos =
    p > 0.7
      ? { right: `${100 - p * 100}%`, textAlign: 'right' as const }
      : p < 0.3
        ? { left: `${p * 100}%` }
        : { left: `${p * 100}%`, transform: 'translateX(-50%)' };
  return (
    <section className="card summary rise" aria-labelledby="s-id">
      <div className="summary-top">
        <div>
          <div className="eyebrow">Shipment</div>
          <h1 id="s-id" style={{ marginTop: 4 }}>
            {s.shipmentId}
          </h1>
        </div>
        <div className="row">
          {s.scanGap.level === 'breach' && <span className="pill warn">Not moving</span>}
          <StatusPill kind="ship" value={s.status} />
        </div>
      </div>
      <div className="route" aria-label={`Route ${s.origin} to ${s.destination}`}>
        <div className="end">
          <div className="code">{s.originCode}</div>
          <div className="city">{s.origin}</div>
        </div>
        <div className="route-line">
          <i style={{ width: `${grown}%` }} />
          <b className={done ? 'ok' : ''} style={{ left: `${grown}%` }} />
          <span className="dc" style={pos} title={s.lastLocation}>
            {label}
          </span>
        </div>
        <div className="end r">
          <div className="code">{s.destCode}</div>
          <div className="city">{s.destination}</div>
        </div>
      </div>
      <dl className="kv">
        <div>
          <dt>Expected</dt>
          <dd>{fmt.d(s.expectedDelivery)}</dd>
        </div>
        <div>
          <dt>Service</dt>
          <dd>{svcName(s)}</dd>
        </div>
        <div>
          <dt>Last scan</dt>
          <dd className="num">{fmt.dtShort(s.lastScanAt)}</dd>
        </div>
        <div>
          <dt>Parcel</dt>
          <dd className="num">
            {s.pieces} × {s.weightKg} kg
          </dd>
        </div>
      </dl>
    </section>
  );
}

export function PodCard({ s }: { s: ShipmentView }) {
  if (s.status !== 'DELIVERED' || !s.pod) return null;
  const p = s.pod;
  const row = (i: IconName, k: string, v: string) => (
    <div className="pod-row">
      <Icon name={i} />
      <span className="muted">{k}</span>
      <span>{v}</span>
    </div>
  );
  return (
    <section className="card card-pad rise" aria-labelledby="pod-h">
      <div className="spread">
        <h2 id="pod-h" style={{ fontSize: 15, fontWeight: 600 }}>
          Proof of delivery
        </h2>
        <StatusPill kind="ship" value="DELIVERED" />
      </div>
      <div className="pod">
        {row('camera', 'Photo', p.photo ? 'Taken by the driver (not shown in this demo)' : 'No photo taken')}
        {p.signedBy ? row('note', 'Signed by', p.signedBy) : null}
        {p.gpsMeters != null ? row('map', 'Location', `Scanned ${p.gpsMeters} m from your address`) : null}
        {row('shield', 'Safe drop', p.safeDrop ? 'Authorised' : 'Not authorised')}
      </div>
    </section>
  );
}

export function ExceptionAlert({ s }: { s: ShipmentView }) {
  const order = ['SCAN_GAP', 'ATTEMPT', 'ADDRESS', 'CARRIER', 'PAST_DUE'];
  const e = order.map((k) => s.exceptions.find((x) => x.kind === k)).find(Boolean);
  const g = s.scanGap;
  const max = g.thresholdHours * 2;
  const pc = (h: number) => `${Math.min(100, (h / max) * 100)}%`;
  const grown = useGrow(Math.min(100, (g.hours / max) * 100));
  if (!e) return null;
  const copy: Record<string, [string, string]> = {
    SCAN_GAP: [
      `No tracking movement for ${g.hours} hours`,
      `Last scanned at ${s.lastLocation} on ${fmt.dt(s.lastScanAt)}. ${svcName(s)} parcels are checked after ${g.thresholdHours} hours without a scan.`,
    ],
    CARRIER: [e.title, `${e.detail}. Your parcel may arrive later than ${fmt.d(s.expectedDelivery)}.`],
    ATTEMPT: ['We missed you', 'A delivery was attempted. You can book one free redelivery.'],
    ADDRESS: ['Your delivery address needs attention', `${e.title}. Update it before the parcel is out for delivery.`],
    PAST_DUE: ['Running late', `This parcel was due on ${fmt.d(s.expectedDelivery)}.`],
  };
  const [h, p] = copy[e.kind] ?? [e.title, e.detail];
  return (
    <section className="alert rise" role="status">
      <span className="ico">
        <Icon name={e.kind === 'ADDRESS' ? 'map' : e.kind === 'ATTEMPT' ? 'calendar' : 'clock'} />
      </span>
      <div style={{ minWidth: 0 }}>
        <h3>{h}</h3>
        <p>{p}</p>
        {e.kind === 'SCAN_GAP' && (
          <div className="gap" aria-hidden="true">
            <div className="gap-bar">
              <i style={{ width: `${grown}%` }} />
              <s style={{ left: pc(g.thresholdHours) }} />
            </div>
            <div className="gap-scale">
              <span style={{ left: 0, transform: 'none' }}>0h</span>
              <span style={{ left: pc(g.thresholdHours) }}>{g.thresholdHours}h limit</span>
              <span style={{ left: pc(g.hours), color: 'var(--warn)', fontWeight: 600 }}>{g.hours}h</span>
              <span style={{ left: '100%', transform: 'translateX(-100%)' }}>{max}h</span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export function TrackingTimeline({ s, events }: { s: ShipmentView; events: TrackingEvent[] }) {
  const now = useNow();
  return (
    <section className="card rise" aria-labelledby="tl-h">
      <div className="card-head">
        <h2 id="tl-h">Tracking history</h2>
        <span className="muted" style={{ fontSize: 12.5 }}>
          Times in {tzAbbr(s.lastScanAt)}
        </span>
      </div>
      {events.length ? (
        <ol className="timeline">
          {s.scanGap.level === 'breach' && (
            <li className="tl gapnote">
              <div className="when">
                <b>Now</b>
                {now ? fmt.t(now) : ''}
              </div>
              <div className="dot" />
              <div className="what">
                <h4>No new scan for {s.scanGap.hours} hours</h4>
                <p>Waiting for the next scan at {s.lastLocation}</p>
              </div>
            </li>
          )}
          {events.map((e, i) => (
            <li key={`${e.at}-${i}`} className={`tl${i === 0 ? ' current' : ''}`}>
              <div className="when">
                <b>{fmt.dShort(e.at)}</b>
                {fmt.t(e.at)}
              </div>
              <div className="dot" />
              <div className="what">
                <h4>{e.title}</h4>
                <p>{e.location}</p>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <EmptyState title="No scans yet" body="Tracking starts when the parcel is collected." />
      )}
    </section>
  );
}

export function NeedHelpCard({ s, onAsk }: { s: ShipmentView; onAsk: (q: string) => void }) {
  const acts: [IconName, string, string, string][] = [];
  if (s.scanGap.level === 'breach') acts.push(['search', 'Why isn’t it moving?', 'Check the delay', 'Why hasn’t my parcel moved?']);
  else if (s.status !== 'DELIVERED' && s.status !== 'RETURNED')
    acts.push(['clock', 'Is it on time?', 'Check status', 'Is my parcel on time?']);
  if (s.status === 'DELIVERY_ATTEMPTED')
    acts.push(['calendar', 'Book redelivery', 'Pick a new day', 'I missed the delivery, can I get it redelivered?']);
  if (s.status === 'DELIVERED')
    acts.push(
      ['dmg', 'Report damage', 'Within 48 hours', 'My parcel arrived damaged'],
      ['search', 'Not received', 'It says delivered', 'It says delivered but I don’t have it'],
    );
  else if (s.status !== 'OUT_FOR_DELIVERY' && s.status !== 'RETURNED')
    acts.push(['map', 'Change address', 'Before it’s on the van', 'I need to update the delivery address']);
  acts.push(['user', 'Talk to a person', 'Hand over to support', 'I want to speak to a person']);
  return (
    <section className="card rise" aria-labelledby="nh-h">
      <div className="card-head">
        <h2 id="nh-h">Need help?</h2>
      </div>
      <div className="help-actions">
        {acts.slice(0, 4).map(([i, h, sub, q]) => (
          <button key={h} type="button" className="help-act" onClick={() => onAsk(q)}>
            <Icon name={i} className="icon-lg" />
            <span>
              <strong>{h}</strong>
              <span>{sub}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
