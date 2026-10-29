'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { MetricCard, MetricSkeletons } from '@/components/ui/MetricCard';
import { StatusPill } from '@/components/ui/Pill';
import { Prov } from '@/components/ui/Prov';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, StateFor } from '@/components/ui/States';
import { useApiQuery, useCommand } from '@/hooks/useApi';
import type { Params } from '@/lib/api/contracts';
import { CARRIER_LABEL, DEPOTS } from '@/lib/domain/rules';
import { isDemoMode } from '@/lib/configuration/public';
import { svcName } from '@/lib/domain/shipments';
import { statusMap, typeLabel } from '@/lib/domain/status-maps';
import type { ScanGap } from '@/lib/domain/types';
import { fmt } from '@/lib/utilities/time';
import { useSession } from '@/providers/SessionProvider';
import { toast } from '@/stores/toast-store';
import { DEFAULT_MON_FILTERS, useUi, type MonFilters } from '@/stores/ui-store';
import type { ResultMeta } from '@/lib/api/result';

/** Scan-gap bar: fill = hours since last scan, marker = the service's scan check (an app rule, not a contracted SLA). */
export function GapBar({ g }: { g: ScanGap }) {
  if (g.level === 'na') return <span className="faint">n/a</span>;
  const max = g.thresholdHours * 1.5;
  const w = Math.min(100, (g.hours / max) * 100);
  return (
    <div className="gapcell" title={`${g.hours}h since last scan; scan check at ${g.thresholdHours}h`}>
      <div className="gb">
        <i className={g.level} style={{ width: `${w}%` }} />
        <s style={{ left: `${100 / 1.5}%` }} />
      </div>
      <span className="num">
        {g.hours}h<span className="faint"> / {g.thresholdHours}h</span>
      </span>
    </div>
  );
}

function MonFiltersBar() {
  const f = useUi((s) => s.monFilters);
  const set = useUi((s) => s.set);
  const [q, setQ] = useState(f.q);
  const patch = (p: Partial<MonFilters>) => set({ monFilters: { ...useUi.getState().monFilters, ...p } });
  useEffect(() => {
    const t = setTimeout(() => q !== useUi.getState().monFilters.q && patch({ q }), 200);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const S = (id: keyof MonFilters, label: string, opts: [string, string][]) => (
    <div className="field">
      <label htmlFor={`m-${id}`}>{label}</label>
      <select className="select" id={`m-${id}`} value={f[id]} onChange={(e) => patch({ [id]: e.target.value })}>
        <option value="">All</option>
        {opts.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
  return (
    <div className="card filters mon-filters" role="search">
      <div className="field f-search">
        <label htmlFor="m-q">Shipment</label>
        <input
          className="input mono"
          id="m-q"
          placeholder="AU…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoComplete="off"
          maxLength={20}
        />
      </div>
      {S(
        'depot',
        'Depot',
        DEPOTS.map((d) => [d, d]),
      )}
      {S(
        'risk',
        'Delivery risk',
        (['ON_TRACK', 'AT_RISK', 'BREACHED', 'ATTEMPTED', ...(isDemoMode() ? [] : (['UNKNOWN'] as const))] as const).map((k) => [
          k,
          statusMap.risk[k].label,
        ]),
      )}
      {S(
        'carrier',
        'Carrier status',
        // Live mode has no carrier feed, so the only state is "No carrier feed".
        Object.entries(CARRIER_LABEL).filter(([k]) => (k === 'NOT_CONNECTED') !== isDemoMode()),
      )}
      {S('service', 'Service', [
        ['EXPRESS', 'Express'],
        ['STANDARD', 'Standard'],
      ])}
      <button className="btn" type="button" style={{ height: 38 }} onClick={() => (setQ(''), set({ monFilters: DEFAULT_MON_FILTERS }))}>
        Clear
      </button>
    </div>
  );
}

export function MonitorView() {
  const { can } = useSession();
  const f = useUi((s) => s.monFilters);
  const notes = useUi((s) => s.monNotice);
  const set = useUi((s) => s.set);
  const params: Params<'listShipments'> = { ...f } as Params<'listShipments'>;
  const q = useApiQuery('listShipments', params, { keepPrevious: true });
  const openCase = useCommand('openCaseFromAlert');
  const [opening, setOpening] = useState<string | null>(null);
  const [metas, setMetas] = useState<Record<string, ResultMeta>>({});

  if (q.error)
    return (
      <div className="card">
        <StateFor error={q.error} what="monitoring" onRetry={() => void q.refetch()} />
      </div>
    );
  if (!q.data)
    return (
      <>
        <MetricSkeletons />
        <div className="card card-pad" style={{ marginTop: 16 }}>
          <Skeleton h={260} />
        </div>
      </>
    );
  const d = q.data;
  const sm = d.summary;
  const onAlert = async (sid: string) => {
    setOpening(sid);
    const r = await openCase.run({ shipmentId: sid });
    setOpening(null);
    set({
      monNotice: {
        ...useUi.getState().monNotice,
        [sid]: r.ok
          ? { tone: 'ok', text: `Case ${r.data.caseId} opened.`, simulated: r.meta.simulated }
          : { tone: r.error.code === 'TIMEOUT' ? 'warn' : 'bad', text: r.error.message },
      },
    });
    if (r.ok) {
      setMetas({ ...metas, [sid]: r.meta });
      toast(`Case ${r.data.caseId} opened`, r.meta);
    }
  };
  return (
    <>
      <div className="stats">
        <MetricCard label="In network" value={sm.inNetwork} sub="not delivered or returned" />
        <MetricCard label="At risk" value={sm.atRisk} sub="scan gap or other delivery risk" tone={sm.atRisk ? 'warn' : ''} />
        <MetricCard label="Past expected date" value={sm.breached} sub="or delivery exception" tone={sm.breached ? 'bad' : ''} />
        <MetricCard label="Alerts without an open case" value={sm.alertsNoCase} sub="need triage" tone={sm.alertsNoCase ? 'warn' : ''} />
      </div>
      <div className="depots" role="group" aria-label="Filter by depot">
        {d.depots.map((x) => (
          <button
            key={x.depot}
            type="button"
            className={`depot${f.depot === x.depot ? ' on' : ''}`}
            aria-pressed={f.depot === x.depot}
            onClick={() => set({ monFilters: { ...f, depot: f.depot === x.depot ? '' : x.depot } })}
          >
            <span className="dn">{x.depot}</span>
            <span className="dc2">
              <span className="num">{x.total}</span> in network
              {x.breached ? (
                <>
                  {' · '}
                  <b className="bad-t">{x.breached} breached</b>
                </>
              ) : null}
              {x.atRisk ? (
                <>
                  {' · '}
                  <b className="warn-t">{x.atRisk} at risk</b>
                </>
              ) : null}
            </span>
            {x.carrier.status !== 'OK' && <StatusPill kind="carrier" value={x.carrier.status} />}
          </button>
        ))}
      </div>
      <div className="mon-grid">
        <div className="stack" style={{ minWidth: 0 }}>
          <MonFiltersBar />
          <section className="card" style={{ minWidth: 0 }} aria-labelledby="mt-h" aria-busy={q.isFetching}>
            <div className="card-head">
              <h2 id="mt-h">
                {d.items.length} shipment{d.items.length === 1 ? '' : 's'}
              </h2>
              <span className="muted" style={{ fontSize: 12 }}>
                all statuses
              </span>
              <span className="muted" style={{ fontSize: 12 }}>
                Checked {fmt.t(d.checkedAt)} AEDT
              </span>
              <button className="btn btn-sm" type="button" onClick={() => void q.refetch()} disabled={q.isFetching}>
                <Icon name="redo" />
                Run scan check
              </button>
            </div>
            {d.items.length ? (
              <>
                <div className="tbl-wrap cards-on-mobile">
                  <table className="tbl">
                    <thead>
                      <tr>
                        <th>Shipment</th>
                        <th>Depot</th>
                        <th>Last scan</th>
                        <th>Scan gap</th>
                        <th>Delivery risk</th>
                        <th>Carrier</th>
                        <th>Case</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.items.map((s) => (
                        <tr key={s.shipmentId}>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <Link className="link mono" href={`/track/${s.shipmentId}`}>
                              {s.shipmentId}
                            </Link>
                            <div className="faint" style={{ fontSize: 11.5 }}>
                              {s.originCode} → {s.destCode} · {svcName(s)} · {statusMap.ship[s.status].label}
                            </div>
                          </td>
                          <td>{s.depot}</td>
                          <td className="num" style={{ whiteSpace: 'nowrap' }}>
                            {fmt.dtShort(s.lastScanAt)}
                          </td>
                          <td>
                            <GapBar g={s.scanGap} />
                          </td>
                          <td>
                            <StatusPill kind="risk" value={s.slaRisk} />
                          </td>
                          <td>
                            <StatusPill kind="carrier" value={s.carrier.status} plain />
                          </td>
                          <td>
                            {s.openCaseId ? (
                              <Link className="link mono" href={`/ops/cases/${s.openCaseId}`}>
                                {s.openCaseId}
                              </Link>
                            ) : (
                              <span className="faint">None</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="case-cards">
                  {d.items.map((s) => (
                    <div key={s.shipmentId} className="case-card">
                      <div className="spread">
                        <Link className="link mono" href={`/track/${s.shipmentId}`}>
                          {s.shipmentId}
                        </Link>
                        <StatusPill kind="risk" value={s.slaRisk} />
                      </div>
                      <GapBar g={s.scanGap} />
                      <div className="muted" style={{ fontSize: 12 }}>
                        {s.depot} · {svcName(s)} · <StatusPill kind="carrier" value={s.carrier.status} plain />
                        {s.openCaseId ? ` · ${s.openCaseId}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <EmptyState
                title="No shipments match"
                body="Clear a filter to see more of the network."
                action={
                  <button className="btn btn-sm" type="button" onClick={() => set({ monFilters: DEFAULT_MON_FILTERS })}>
                    Clear filters
                  </button>
                }
              />
            )}
          </section>
        </div>
        <section className="card" aria-labelledby="al-h">
          <div className="card-head">
            <h2 id="al-h">Proactive alerts</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              {d.alerts.length}
            </span>
          </div>
          {d.alerts.length ? (
            <ul className="alerts">
              {d.alerts.map((a) => (
                <li key={a.shipmentId} className={`al ${a.severity}`}>
                  <div className="spread">
                    <Link className="link mono" href={`/track/${a.shipmentId}`}>
                      {a.shipmentId}
                    </Link>
                    <span className="faint" style={{ fontSize: 12 }}>
                      {a.route} · {svcName(a)}
                    </span>
                  </div>
                  {a.signals.map((sg) => (
                    <div key={sg.kind} className="sig">
                      <b>{sg.title}</b>
                      <span>{sg.detail}</span>
                    </div>
                  ))}
                  <div className="row" style={{ marginTop: 8 }}>
                    {a.openCaseId ? (
                      <Link className="btn btn-sm" href={`/ops/cases/${a.openCaseId}`}>
                        Open {a.openCaseId}
                      </Link>
                    ) : !isDemoMode() ? (
                      // Live: no staff case-creation API. The investigation route is the customer's own (owner-only), so it isn't used here.
                      <span className="faint" style={{ fontSize: 12 }}>
                        <Icon name="lock" /> Opening a case needs a staff case API, which isn’t deployed. Customers open investigations from
                        their tracking page.
                      </span>
                    ) : can('monitor.openCase') ? (
                      <button
                        className="btn btn-primary btn-sm"
                        type="button"
                        disabled={opening === a.shipmentId}
                        onClick={() => void onAlert(a.shipmentId)}
                      >
                        {opening === a.shipmentId ? (
                          <>
                            <span className="spin" />
                            Opening
                          </>
                        ) : (
                          <>
                            <Icon name="note" />
                            Open {typeLabel[a.signals[0]!.workflow].toLowerCase()} case
                          </>
                        )}
                      </button>
                    ) : (
                      <span className="faint" style={{ fontSize: 12 }}>
                        <Icon name="lock" /> An Operations Lead opens cases from alerts
                      </span>
                    )}
                  </div>
                  {notes[a.shipmentId] && (
                    <div className={`notice ${notes[a.shipmentId]!.tone}`} style={{ marginTop: 8 }} role="status">
                      <span>{notes[a.shipmentId]!.text}</span>
                      {notes[a.shipmentId]!.tone === 'ok' && <Prov meta={metas[a.shipmentId]} />}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No exceptions" body="Every shipment in the network is within its limits." icon="check" />
          )}
        </section>
      </div>
      {/* .muted, not .faint: this sits on the page background where .faint falls below 4.5:1 contrast */}
      <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>
        Scan checks are LogiResolve rules, not contracted SLAs: an alert is raised after 24 hours without a scan for Express and 48 hours
        for Standard. Delivery risk compares today with the shipment’s expected delivery date
        {isDemoMode() ? '' : ' when one is recorded (otherwise “Not assessed”)'}. “In network” counts shipments that aren’t delivered or
        returned; the table lists every status.
      </p>
    </>
  );
}
