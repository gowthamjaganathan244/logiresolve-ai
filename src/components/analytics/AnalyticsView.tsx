'use client';
import { BarChart, HBars, LineChart } from './Charts';
import { MetricCard, MetricSkeletons } from '@/components/ui/MetricCard';
import { StateFor } from '@/components/ui/States';
import { useNow } from '@/hooks/useNow';
import { useApiQuery } from '@/hooks/useApi';
import { DEPOTS } from '@/lib/domain/rules';
import { typeLabel } from '@/lib/domain/status-maps';
import type { CaseType } from '@/lib/domain/types';
import { fmt, pct } from '@/lib/utilities/time';
import { useUi } from '@/stores/ui-store';

function Filters() {
  const a = useUi((s) => s.analytics);
  const set = useUi((s) => s.set);
  const patch = (p: Partial<typeof a>) => set({ analytics: { ...a, ...p } });
  return (
    <div className="card filters an-filters" role="search" aria-label="Analytics filters">
      <div className="field">
        <label htmlFor="an-days">Period</label>
        <select className="select" id="an-days" value={a.days} onChange={(e) => patch({ days: Number(e.target.value) })}>
          <option value={7}>Last 7 days</option>
          <option value={3}>Last 3 days</option>
          <option value={1}>Last 24 hours</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="an-depot">Depot</label>
        <select className="select" id="an-depot" value={a.depot} onChange={(e) => patch({ depot: e.target.value })}>
          <option value="">All depots</option>
          {DEPOTS.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="an-type">Exception type</label>
        <select className="select" id="an-type" value={a.type} onChange={(e) => patch({ type: e.target.value as CaseType | '' })}>
          <option value="">All types</option>
          {Object.entries(typeLabel).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      <button className="btn" type="button" style={{ height: 38 }} onClick={() => set({ analytics: { depot: '', type: '', days: 7 } })}>
        Clear
      </button>
    </div>
  );
}

function NotTracked({ body }: { body: string }) {
  return (
    <div className="nt-block">
      <span className="nt">Not tracked</span>
      <p className="muted">{body}</p>
    </div>
  );
}

export function AnalyticsView() {
  const f = useUi((s) => s.analytics);
  const now = useNow();
  const q = useApiQuery('getAnalytics', { days: f.days, depot: f.depot || undefined, type: f.type || undefined }, { keepPrevious: true });
  if (q.error)
    return (
      <div className="card">
        <StateFor error={q.error} what="analytics" onRetry={() => void q.refetch()} />
      </div>
    );
  if (!q.data)
    return (
      <>
        <Filters />
        <div style={{ marginTop: 14 }}>
          <MetricSkeletons />
        </div>
      </>
    );
  const A = q.data;
  const D = A.daily;
  const labels = D.map((d) => d.label);
  const m = A.metrics;
  const top = A.byType.find((r) => r[1] > 0);
  // Live mode lists what the AWS backend doesn't record; those show "Not tracked" instead of zero lines.
  const nt = (k: NonNullable<typeof A.untracked>[number]) => !!A.untracked?.includes(k);
  const live = !!A.untracked;
  const L = (
    title: string,
    vals: number[],
    o: { step: number; unit?: string },
    note: string,
    untracked?: NonNullable<typeof A.untracked>[number],
  ) => (
    <section className="card">
      <div className="card-head">
        <h2>{title}</h2>
        <span className="muted" style={{ fontSize: 12 }}>
          {note}
        </span>
      </div>
      <div style={{ padding: '10px 14px 6px' }}>
        {untracked && nt(untracked) ? (
          <NotTracked body="The AWS backend doesn’t record this measure." />
        ) : (
          <LineChart vals={vals} labels={labels} {...o} label={title} />
        )}
      </div>
    </section>
  );
  const period = f.days === 1 ? 'last 24 hours' : `${f.days} days`;
  return (
    <div aria-busy={q.isFetching}>
      <Filters />
      <div className="stats" style={{ marginTop: 14 }}>
        <MetricCard label="Exceptions" value={A.total} sub={`cases opened, ${period}`} />
        <MetricCard
          label="Open / resolved"
          value={`${A.open} / ${A.resolved}`}
          sub={nt('slaBreaches') ? 'SLA not tracked' : `${A.slaBreaches} breached SLA`}
          tone={A.slaBreaches ? 'warn' : ''}
        />
        {nt('aiResolved') ? (
          <MetricCard label="AI resolution" value={<span className="nt">Not tracked</span>} sub="No AI-resolution records in the backend" />
        ) : (
          <MetricCard
            label="AI resolution"
            value={`${pct(A.aiResolved, A.resolved)}%`}
            sub={`${A.aiResolved} of ${A.resolved} resolved, demo rules`}
          />
        )}
        <MetricCard
          label="Escalations"
          value={`${A.escalationPct}%`}
          sub={
            nt('avgResH')
              ? `${A.escalations} cases with an escalation status`
              : `${A.escalations} cases · avg resolution ${fmt.hours(m.avgResolutionH)}`
          }
        />
      </div>
      <div className="ops-grid an-grid">
        <section className="card an-wide">
          <div className="card-head">
            <h2>Opened and resolved per day</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              Highlighted bar is today
            </span>
          </div>
          <div style={{ padding: '12px 16px 8px' }}>
            <BarChart vals={D.map((d) => d.opened)} labels={labels} label="Cases opened per day" />
            <div className="bar-legend" aria-hidden="true">
              <span>
                <i className="dim" />
                Cases opened
              </span>
              <span>Resolved: {D.map((d) => d.resolved).join(' · ')}</span>
            </div>
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Volume by exception type</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              {A.total} total
            </span>
          </div>
          <div className="card-pad">
            <HBars rows={A.byType} />
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Exceptions by depot</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              Where to look for root causes
            </span>
          </div>
          <div className="card-pad">
            <HBars rows={A.byDepot.filter((r) => r[1])} />
          </div>
        </section>
        {L(
          'AI resolution rate',
          D.map((d) => d.aiRate),
          { step: 10, unit: '%' },
          'Resolved without a person, by day',
          'aiRate',
        )}
        {L(
          'Escalation rate',
          D.map((d) => d.escRate),
          { step: 5, unit: '%' },
          'Share of new cases escalated',
          'escRate',
        )}
        {L(
          'Average resolution time',
          D.map((d) => d.avgResH),
          { step: 2, unit: 'h' },
          'Cases resolved that day',
          'avgResH',
        )}
        {L(
          'Customer sentiment',
          D.map((d) => d.sentiment),
          { step: 10 },
          'Net score, supporting signal only',
          'sentiment',
        )}
        <section className="card">
          <div className="card-head">
            <h2>Case status</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              Cases opened in the period
            </span>
          </div>
          <div className="card-pad">
            <HBars rows={A.byStatus.filter((r) => r[1])} />
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Shipment status</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              {live ? 'All shipments in DynamoDB' : 'All demo shipments'}
              {f.depot ? ` at ${f.depot}` : ''}
            </span>
          </div>
          <div className="card-pad">
            <HBars rows={A.shipmentStatus} />
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Contact centre</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              {nt('contacts') ? 'Amazon Connect isn’t connected' : 'Simulated Connect contacts'}
            </span>
          </div>
          <div className="card-pad">
            {nt('contacts') ? (
              <NotTracked body="No contact-centre records exist in the AWS backend." />
            ) : (
              <HBars
                rows={[
                  ['Waiting in queue', A.contacts.queued],
                  ['Handled (ended, transferred or in wrap-up)', A.contacts.handled],
                  ['Transferred', A.contacts.transferred],
                  ['Voice', A.contacts.voice],
                  ['Chat', A.contacts.chat],
                ]}
              />
            )}
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Cases by channel</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              Where cases were opened
            </span>
          </div>
          <div className="card-pad">
            {nt('byChannel') ? <NotTracked body="Cases in DynamoDB don’t record a channel." /> : <HBars rows={A.byChannel} />}
          </div>
        </section>
        <section className="card card-pad an-wide">
          <h2 style={{ fontSize: 14, fontWeight: 600 }}>Reading these numbers</h2>
          <ul className="facts" style={{ marginTop: 10, fontSize: 13 }}>
            {top && (
              <li>
                {top[0]} is the largest group at {pct(top[1], A.total)}% of exceptions.
              </li>
            )}
            {live ? (
              <>
                <li>Every figure is counted from the cases and shipments the staff API returns from DynamoDB.</li>
                <li>
                  SLA, AI resolution, resolution time, sentiment, channel and contact-centre data aren’t recorded, so they show “Not
                  tracked”.
                </li>
              </>
            ) : (
              <>
                <li>Damage and missing-parcel cases always go to a person, so they never count as AI-resolved.</li>
                <li>“AI-resolved” in demo mode means closed by the rule-based demo assistant. No AI model is connected.</li>
                <li>Sentiment comes from customer messages and is not used to set priority.</li>
              </>
            )}
            <li>
              Today ({labels.at(-1)}) is a partial day up to {now ? fmt.t(now) : '—'} AEDT.
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}
