'use client';
import Link from 'next/link';
import { BarChart, HBars } from '@/components/analytics/Charts';
import { CaseTable } from '@/components/cases/CaseTable';
import { Icon } from '@/components/ui/Icon';
import { MetricCard, MetricSkeletons } from '@/components/ui/MetricCard';
import { Skeleton } from '@/components/ui/Skeleton';
import { StateFor, errorCode } from '@/components/ui/States';
import { useApiQuery } from '@/hooks/useApi';
import type { OpsMetrics, OpsMetricsResponse, StaffSummary } from '@/lib/domain/types';
import { fmt } from '@/lib/utilities/time';
import { useSession } from '@/providers/SessionProvider';

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

function QueueHealthCard({ m }: { m: OpsMetrics }) {
  const onTrack = m.openCases ? Math.round(((m.openCases - m.slaBreached) / m.openCases) * 100) : 100;
  const healthy = m.slaBreached <= 2 && m.unassignedP1 === 0;
  const rows: [string, number, string, string][] = [
    ['Open cases within SLA', onTrack, 'ok', `${onTrack}%`],
    [
      'Waiting on approval',
      Math.min(100, (m.awaitingApproval / Math.max(1, m.openCases)) * 100),
      'warn',
      `${m.awaitingApproval} of ${m.openCases}`,
    ],
    ['Unassigned', Math.min(100, (m.unassigned / Math.max(1, m.openCases)) * 100), '', `${m.unassigned}`],
  ];
  return (
    <section className="card qh" aria-labelledby="qh-h">
      <div className="spread">
        <h2 id="qh-h" style={{ fontSize: 14, fontWeight: 600 }}>
          Queue health
        </h2>
        {healthy ? <span className="pill ok">Healthy</span> : <span className="pill warn">Needs attention</span>}
      </div>
      {rows.map(([k, v, t, l]) => (
        <div key={k}>
          <div className="qh-row">
            <span>{k}</span>
            <span className="num muted">{l}</span>
          </div>
          <div className="meter">
            <i className={t} style={{ width: `${v}%` }} />
          </div>
        </div>
      ))}
      <div className="notice" style={{ marginTop: 16 }}>
        <Icon name="info" />
        <span>
          {plural(m.slaDueSoon, 'case')} due within 2 hours. Oldest unassigned case is {fmt.dur(m.oldestUnassignedMs)} old.{' '}
          {plural(m.queuedContacts, 'contact')} in the simulated Connect queue.
        </span>
      </div>
    </section>
  );
}

/** Live mode: case and shipment counts from GET /staff/summary. No health rating: SLA and assignment aren't recorded. */
function LiveStatusCard({ s }: { s: StaffSummary }) {
  return (
    <section className="card qh" aria-labelledby="qh-h">
      <div className="spread">
        <h2 id="qh-h" style={{ fontSize: 14, fontWeight: 600 }}>
          Case status
        </h2>
        <span className="pill plain">Not rated</span>
      </div>
      <div style={{ marginTop: 12 }}>
        {s.casesByStatus.length ? <HBars rows={s.casesByStatus} /> : <p className="muted">No cases in the table.</p>}
      </div>
      <div className="notice" style={{ marginTop: 16 }}>
        <Icon name="info" />
        <span>SLA, assignment and approvals aren’t recorded by the AWS backend, so no queue-health rating is shown.</span>
      </div>
    </section>
  );
}

function ActiveCases({ total, items }: { total: number; items: Parameters<typeof CaseTable>[0]['list'] }) {
  return (
    <section className="card" aria-labelledby="ac-h" style={{ minWidth: 0 }}>
      <div className="card-head">
        <h2 id="ac-h">Active cases</h2>
        <span className="muted" style={{ fontSize: 12 }}>
          {total} active
        </span>
        <Link className="btn btn-sm" href="/ops/cases">
          View all <Icon name="arrowR" />
        </Link>
      </div>
      <CaseTable list={items} compact />
    </section>
  );
}

const NT = 'Not tracked';

/** Live overview for operations leads and administrators: every figure comes from the staff API. */
function LiveOverview({ m, list }: { m: OpsMetricsResponse; list: { total: number; items: Parameters<typeof CaseTable>[0]['list'] } }) {
  const s = m.summary;
  return (
    <>
      {m.summaryProblem && (
        <div className="notice warn" style={{ marginBottom: 12 }} role="status">
          <Icon name="alert" />
          <span>{m.summaryProblem}</span>
        </div>
      )}
      <div className="stats">
        <MetricCard label="Open cases" value={m.openCases} sub={s ? `of ${s.cases} cases in AWS` : 'from /staff/cases'} />
        <MetricCard
          label="Shipments"
          value={s ? s.shipments : '—'}
          sub={s?.source === 'lists' ? 'counted from /staff/shipments' : 'from /staff/summary'}
        />
        <MetricCard
          label="Scan-gap alerts"
          value={m.alerts}
          sub="shipments past their scan limit without a case"
          tone={m.alerts ? 'warn' : ''}
        />
        <MetricCard label="AI resolution" value={<span className="nt">{NT}</span>} sub="No AI-resolution records in the backend" />
      </div>
      <div className="ops-grid">
        <ActiveCases total={list.total} items={list.items} />
        <div className="stack">
          <section className="card" aria-labelledby="ev-h">
            <div className="card-head">
              <h2 id="ev-h">Cases opened per day</h2>
              <span className="muted" style={{ fontSize: 12 }}>
                Last 7 days
              </span>
            </div>
            <div style={{ padding: '12px 16px 8px' }}>
              <BarChart vals={m.daily.map((d) => d.opened)} labels={m.daily.map((d) => d.label)} label="Cases opened per day" />
            </div>
          </section>
          {s && <LiveStatusCard s={s} />}
          {s && s.shipmentsByStatus.length > 0 && (
            <section className="card qh" aria-labelledby="ss-h">
              <h2 id="ss-h" style={{ fontSize: 14, fontWeight: 600 }}>
                Shipment status
              </h2>
              <div style={{ marginTop: 12 }}>
                <HBars rows={s.shipmentsByStatus} />
              </div>
            </section>
          )}
        </div>
      </div>
      <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>
        From GET /staff/summary, /staff/cases and /staff/shipments{s?.generatedAt ? `, counted ${fmt.dt(s.generatedAt)}` : ''}. Priority,
        SLA, assignment, resolution time and AI resolution aren’t recorded by the AWS backend, so they’re not shown.
      </p>
    </>
  );
}

export function OverviewView() {
  const { role } = useSession();
  const metrics = useApiQuery('getMetrics', {});
  const list = useApiQuery('listCases', { status: 'ACTIVE', limit: 8 });
  const mine = useApiQuery('listCases', { status: 'ACTIVE', assignee: 'me', limit: 5 });
  // Live: support agents can't read the operations summary (Cognito group rule), but still see the case queue.
  const summaryDenied = !!metrics.error && errorCode(metrics.error) === 'FORBIDDEN';
  if (summaryDenied && list.data)
    return (
      <>
        <div className="notice info">
          <Icon name="lock" />
          <span>
            The operations summary is limited to operations leads and administrators. Your Cognito groups give you case and shipment access.
          </span>
          <Link className="btn btn-sm" href="/ops/cases">
            Open cases
          </Link>
        </div>
        <div style={{ marginTop: 14 }}>
          <ActiveCases total={list.data.total} items={list.data.items} />
        </div>
      </>
    );
  const err = (summaryDenied ? null : metrics.error) ?? list.error;
  if (err)
    return (
      <div className="card">
        <StateFor error={err} what="operations data" onRetry={() => (void metrics.refetch(), void list.refetch())} />
      </div>
    );
  if (!metrics.data || !list.data)
    return (
      <>
        <MetricSkeletons />
        <div className="ops-grid">
          <div className="card card-pad">
            <Skeleton h={240} />
          </div>
          <div className="card card-pad">
            <Skeleton h={240} />
          </div>
        </div>
      </>
    );
  const m = metrics.data;
  if (m.untracked) return <LiveOverview m={m} list={list.data} />;
  const delta = m.openDelta;
  const myTotal = mine.data?.total ?? 0;
  return (
    <>
      {role === 'agent' ? (
        <div className="notice info">
          <Icon name="user" />
          <span>
            You have <b>{myTotal}</b> active case{myTotal === 1 ? '' : 's'} assigned. {m.queuedContacts} contact
            {m.queuedContacts === 1 ? ' is' : 's are'} waiting in the queue.
          </span>
          <Link className="btn btn-sm" href="/ops/agent">
            Open workspace
          </Link>
        </div>
      ) : (
        <div className="notice info">
          <Icon name="shield" />
          <span>
            <b>{m.awaitingApproval}</b> action{m.awaitingApproval === 1 ? '' : 's'} waiting for approval, <b>{m.slaBreached}</b> case
            {m.slaBreached === 1 ? '' : 's'} past SLA and <b>{m.alerts}</b> monitoring alert{m.alerts === 1 ? '' : 's'} without a case.
          </span>
          <Link className="btn btn-sm" href="/ops/monitor">
            Review alerts
          </Link>
        </div>
      )}
      <div className="stats" style={{ marginTop: 14 }}>
        <MetricCard label="Open cases" value={m.openCases} delta={delta} good={delta < 0} sub={delta ? 'vs 24h ago' : 'same as 24h ago'} />
        <MetricCard
          label="Priority cases"
          value={m.priorityCases}
          sub={`P1 open · ${m.unassignedP1} unassigned`}
          tone={m.unassignedP1 ? 'warn' : ''}
        />
        <MetricCard label="AI-resolved" value={`${m.aiResolvedPct}%`} sub={`7 days · last 24h ${m.aiResolvedPct24}%`} />
        <MetricCard label="Avg resolution" value={fmt.hours(m.avgResolutionH)} sub={`7 days · last 24h ${fmt.hours(m.avgResolutionH24)}`} />
      </div>
      <div className="ops-grid">
        <ActiveCases total={list.data.total} items={list.data.items} />
        <div className="stack">
          <section className="card" aria-labelledby="ev-h">
            <div className="card-head">
              <h2 id="ev-h">Exception volume</h2>
              <span className="muted" style={{ fontSize: 12 }}>
                Cases opened per day
              </span>
            </div>
            <div style={{ padding: '12px 16px 8px' }}>
              <BarChart vals={m.daily.map((d) => d.opened)} labels={m.daily.map((d) => d.label)} />
            </div>
          </section>
          <QueueHealthCard m={m} />
        </div>
      </div>
      {/* .muted, not .faint: this sits on the page background where .faint falls below 4.5:1 contrast */}
      <p className="muted" style={{ fontSize: 12, marginTop: 14 }}>
        Every figure here is calculated from the same demonstration case records listed in Cases. “AI-resolved” means closed by the
        rule-based demo assistant.
      </p>
    </>
  );
}
