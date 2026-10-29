'use client';
/**
 * Support workspace in live mode, built from what the AWS backend provides: the open-case queue
 * (GET /staff/cases), the selected case's shipment, tracking events and cases (staff shipment routes),
 * and a shipment lookup. Amazon Connect isn't deployed, so calls and chats are listed as not
 * available rather than simulated.
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ExceptionAlert, ShipmentSummaryCard, TrackingTimeline } from '@/components/tracking/TrackingCards';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, StateFor } from '@/components/ui/States';
import { useApiQuery } from '@/hooks/useApi';
import type { CaseLite } from '@/lib/domain/types';
import { fmt } from '@/lib/utilities/time';

function Lookup() {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const go = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const id = String(new FormData(e.currentTarget).get('sid') ?? '')
      .trim()
      .toUpperCase();
    if (!/^AU\d{6}$/.test(id)) return setErr('Enter a tracking number like AU938472.');
    setErr(null);
    router.push(`/track/${id}`);
  };
  return (
    <form className="card agent-lookup" onSubmit={go} role="search" aria-label="Shipment lookup">
      <div className="field" style={{ flex: 1, minWidth: 0 }}>
        <label htmlFor="ag-sid">Find a shipment</label>
        <input className="input mono" id="ag-sid" name="sid" placeholder="AU938472" maxLength={8} autoComplete="off" />
        {err && (
          <p className="error-text" role="alert">
            {err}
          </p>
        )}
      </div>
      <button className="btn btn-primary" type="submit">
        <Icon name="search" />
        Open tracking
      </button>
    </form>
  );
}

function CaseFocus({ c }: { c: CaseLite }) {
  const ship = useApiQuery('getShipment', { shipmentId: c.shipmentId });
  const events = useApiQuery('getTrackingEvents', { shipmentId: c.shipmentId });
  return (
    <div className="stack">
      <section className="card" aria-labelledby="cf-h">
        <div className="card-head">
          <h2 id="cf-h">
            Case <span className="mono">{c.caseId}</span>
          </h2>
          <span className="pill plain">{c.statusLabel ?? c.status}</span>
        </div>
        <div className="card-pad">
          <dl className="dl">
            <dt>Shipment</dt>
            <dd>
              <Link className="link mono" href={`/track/${c.shipmentId}`}>
                {c.shipmentId}
              </Link>
            </dd>
            <dt>Reason</dt>
            <dd>{c.reason || 'No reason recorded.'}</dd>
            <dt>Opened</dt>
            <dd>{c.openedAt ? fmt.dt(c.openedAt) : 'Not provided'}</dd>
            <dt>Updated</dt>
            <dd>{c.updatedAt ? fmt.dt(c.updatedAt) : 'Not provided'}</dd>
          </dl>
          <div className="row" style={{ marginTop: 12 }}>
            <Link className="btn btn-sm" href={`/ops/cases/${c.caseId}`}>
              Open case
            </Link>
            <Link className="btn btn-sm" href={`/track/${c.shipmentId}`}>
              Tracking page
            </Link>
          </div>
        </div>
      </section>
      {ship.error ? (
        <div className="card">
          <StateFor error={ship.error} what="shipment" onRetry={() => void ship.refetch()} />
        </div>
      ) : !ship.data ? (
        <Skeleton h={180} />
      ) : (
        <>
          <ExceptionAlert s={ship.data} />
          <ShipmentSummaryCard s={ship.data} />
          <TrackingTimeline s={ship.data} events={events.data} error={events.error} onRetry={() => void events.refetch()} />
        </>
      )}
    </div>
  );
}

export function LiveAgentWorkspace() {
  const q = useApiQuery('listCases', { status: 'ACTIVE', limit: 50 });
  const [sel, setSel] = useState<string | null>(null);
  const items = q.data?.items ?? [];
  const current = items.find((c) => c.caseId === sel) ?? items[0];
  return (
    <>
      <Lookup />
      <div className="agent-live">
        <section className="card queue" aria-labelledby="aq-h">
          <div className="card-head">
            <h2 id="aq-h">Open cases</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              {q.data ? `${q.data.total} from AWS` : ''}
            </span>
          </div>
          {q.error ? (
            <StateFor error={q.error} what="cases" onRetry={() => void q.refetch()} />
          ) : !q.data ? (
            <div className="card-pad">
              <Skeleton h={220} />
            </div>
          ) : items.length === 0 ? (
            <EmptyState icon="check" title="No open cases" body="Every case in AWS is resolved." />
          ) : (
            <ul className="q-list">
              {items.map((c) => (
                <li key={c.caseId}>
                  <button type="button" className="q-item" aria-current={current?.caseId === c.caseId} onClick={() => setSel(c.caseId)}>
                    <span className="q-main">
                      <span className="q-top">
                        <b className="mono">{c.caseId}</b>
                        <span className="q-time">{c.updatedAt ? fmt.rel(c.updatedAt) : ''}</span>
                      </span>
                      <span className="q-sub">
                        {c.shipmentId} · {c.reason || 'No reason recorded'}
                      </span>
                      <span className="q-tags">
                        <span className="pill plain">{c.statusLabel ?? c.status}</span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <div style={{ minWidth: 0 }}>{current ? <CaseFocus key={current.caseId} c={current} /> : null}</div>
      </div>
      <div className="ops-grid an-grid">
        <section className="card card-pad" aria-labelledby="ops-h">
          <h2 id="ops-h" className="sub-h">
            Case actions
          </h2>
          <p className="muted" style={{ marginTop: 6 }}>
            The AWS backend has no staff case actions yet (assign, note, resolve). Customers request redelivery or escalation from their
            tracking page; those requests show here as the case status.
          </p>
        </section>
        <section className="card card-pad" aria-labelledby="cc-h">
          <h2 id="cc-h" className="sub-h">
            Calls and chats <span className="pill plain">Not deployed</span>
          </h2>
          <p className="muted" style={{ marginTop: 6 }}>
            Amazon Connect isn’t deployed, so there’s no live contact queue, call control or transcript. Demo mode shows how it would work.
          </p>
        </section>
      </div>
    </>
  );
}
