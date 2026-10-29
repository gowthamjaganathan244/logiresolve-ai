'use client';
import { useEffect, useState } from 'react';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Pill, StatusPill } from '@/components/ui/Pill';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, errorCode } from '@/components/ui/States';
import { useNow } from '@/hooks/useNow';
import { svcName } from '@/lib/domain/shipments';
import { statusMap } from '@/lib/domain/status-maps';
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

const NOT_PROVIDED = <span className="faint">Not provided</span>;
const missing = (s: ShipmentView, f: NonNullable<ShipmentView['unavailable']>[number]) => !!s.unavailable?.includes(f);
const humanStatus = (v: string) => v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, ' ');

/** Live mode shows the backend's own status wording; demo mode uses the prototype's labels. */
export function ShipmentStatusPill({ s }: { s: ShipmentView }) {
  if (s.backendStatus && !(s.backendStatus in statusMap.ship))
    return <Pill label={humanStatus(s.backendStatus)} tone={statusMap.ship[s.status].tone} />;
  return <StatusPill kind="ship" value={s.status} />;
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
          {s.scanGap.level === 'breach' && <span className="pill warn">No recent scan</span>}
          <ShipmentStatusPill s={s} />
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
          <dd>{missing(s, 'expectedDelivery') ? NOT_PROVIDED : fmt.d(s.expectedDelivery)}</dd>
        </div>
        <div>
          <dt>Service</dt>
          <dd>{svcName(s)}</dd>
        </div>
        <div>
          <dt>Last scan</dt>
          <dd className="num">{missing(s, 'lastScanAt') ? NOT_PROVIDED : fmt.dtShort(s.lastScanAt)}</dd>
        </div>
        <div>
          <dt>Parcel</dt>
          <dd className="num">
            {missing(s, 'parcel') ? (
              NOT_PROVIDED
            ) : (
              <>
                {s.pieces} × {s.weightKg} kg
              </>
            )}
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
  // Live mode may not provide every date; never format a missing one.
  const due = s.expectedDelivery ? fmt.d(s.expectedDelivery) : 'the expected date';
  const copy: Record<string, [string, string]> = {
    SCAN_GAP: [
      `No tracking update for ${g.hours} hours`,
      `Last scanned${missing(s, 'lastLocation') ? '' : ` at ${s.lastLocation}`}${s.lastScanAt ? ` on ${fmt.dt(s.lastScanAt)}` : ''}. ${missing(s, 'service') ? `No service level is recorded, so the ${g.thresholdHours}-hour Standard check applies` : `${svcName(s)} parcels are checked after ${g.thresholdHours} hours without a scan`}.`,
    ],
    CARRIER: [e.title, `${e.detail}. Your parcel may arrive later than ${due}.`],
    ATTEMPT: ['We missed you', 'A delivery was attempted. You can book one free redelivery.'],
    ADDRESS: ['Your delivery address needs attention', `${e.title}. Update it before the parcel is out for delivery.`],
    PAST_DUE: ['Running late', `This parcel was due on ${due}.`],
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
              {g.hours < max * 0.85 && <span style={{ left: '100%', transform: 'translateX(-100%)' }}>{max}h</span>}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * Tracking history with its own states, so the timeline never claims "no scans" when the request
 * failed or was refused: loading (skeleton), access denied, not connected, failed (with retry), a
 * genuinely empty history, or the events newest first.
 */
export function TrackingTimeline({
  s,
  events,
  error,
  onRetry,
}: {
  s: ShipmentView;
  events?: TrackingEvent[];
  error?: unknown;
  onRetry?: () => void;
}) {
  const now = useNow();
  const code = error ? errorCode(error) : null;
  return (
    <section className="card rise" aria-labelledby="tl-h" aria-busy={!events && !error}>
      <div className="card-head">
        <h2 id="tl-h">Tracking history</h2>
        <span className="muted" style={{ fontSize: 12.5 }}>
          Times in {tzAbbr(s.lastScanAt || events?.find((e) => e.at)?.at || now || 0)}
        </span>
      </div>
      {error ? (
        code === 'FORBIDDEN' || code === 'UNAUTHENTICATED' ? (
          <EmptyState icon="lock" title="No access to this tracking history" body={(error as Error).message} />
        ) : code === 'NOT_CONFIGURED' ? (
          <EmptyState icon="lock" title="Tracking history not connected" body={(error as Error).message} />
        ) : (
          <EmptyState
            icon="alert"
            title="Tracking history unavailable"
            body="We couldn’t load the scans for this shipment. Nothing is wrong with your parcel because of this."
            action={
              onRetry ? (
                <button className="btn btn-sm" type="button" onClick={onRetry}>
                  <Icon name="redo" />
                  Try again
                </button>
              ) : null
            }
          />
        )
      ) : !events ? (
        <div className="card-pad stack" style={{ gap: 12 }} aria-label="Loading tracking history">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} h={34} />
          ))}
        </div>
      ) : events.length ? (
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
                <p>
                  {missing(s, 'lastLocation') ? 'Waiting for the next scan' : `Last scanned at ${s.lastLocation}`}. This is a gap in scans,
                  not confirmation that the parcel has stopped.
                </p>
              </div>
            </li>
          )}
          {events.map((e, i) => (
            <li key={`${e.at}-${i}`} className={`tl${i === 0 ? ' current' : ''}`}>
              <div className="when">
                {e.at ? (
                  <>
                    <b>{fmt.dShort(e.at)}</b>
                    {fmt.t(e.at)}
                  </>
                ) : (
                  <span className="faint">Time not recorded</span>
                )}
              </div>
              <div className="dot" />
              <div className="what">
                <h4>{e.title}</h4>
                {e.location && <p>{e.location}</p>}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <EmptyState title="No tracking scans recorded yet" body="Scans appear here once the carrier records them." />
      )}
    </section>
  );
}

export function NeedHelpCard({ s, onAsk }: { s: ShipmentView; onAsk: (q: string) => void }) {
  const acts: [IconName, string, string, string][] = [];
  if (s.scanGap.level === 'breach') acts.push(['search', 'Why no tracking update?', 'Check the delay', 'Why hasn’t my tracking updated?']);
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
