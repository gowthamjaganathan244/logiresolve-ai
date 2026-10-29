'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CaseTable } from './CaseTable';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, StateFor } from '@/components/ui/States';
import { SlaText } from '@/components/ui/LiveTime';
import { useApiQuery } from '@/hooks/useApi';
import { isDemoMode } from '@/lib/configuration/public';
import { DEPOTS } from '@/lib/domain/rules';
import { prioLabel, statusMap, typeLabel } from '@/lib/domain/status-maps';
import { fmt } from '@/lib/utilities/time';
import { DEFAULT_CASE_FILTERS, useUi, type CaseFilters as Filters } from '@/stores/ui-store';
import type { Params } from '@/lib/api/contracts';

function Select({
  id,
  label,
  value,
  all = 'All',
  opts,
  onChange,
}: {
  id: keyof Filters;
  label: string;
  value: string;
  all?: string;
  opts: [string, string][];
  onChange: (v: string) => void;
}) {
  return (
    <div className="field">
      <label htmlFor={`f-${id}`}>{label}</label>
      <select className="select" id={`f-${id}`} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{all}</option>
        {opts.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}

function CaseFilters() {
  const f = useUi((s) => s.caseFilters);
  const set = useUi((s) => s.set);
  // Live mode: the AWS backend records no priority or assignment, so those filters aren't offered.
  const live = !isDemoMode();
  const staff = useApiQuery('listStaff', {}, { enabled: !live });
  const [q, setQ] = useState(f.q);
  const patch = (p: Partial<Filters>) => set({ caseFilters: { ...useUi.getState().caseFilters, ...p }, casePage: 25 });
  // Debounced search, as in the prototype (200 ms).
  useEffect(() => {
    const t = setTimeout(() => q !== useUi.getState().caseFilters.q && patch({ q }), 200);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="card filters" role="search">
      <div className="field f-search">
        <label htmlFor="f-q">Search</label>
        <input
          className="input"
          id="f-q"
          placeholder="Case, shipment or customer"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoComplete="off"
          maxLength={80}
        />
      </div>
      <Select
        id="status"
        label="Status"
        value={f.status}
        all="All statuses"
        opts={[['ACTIVE', 'Active'], ...Object.entries(statusMap.case).map(([k, v]) => [k, v.label] as [string, string])]}
        onChange={(v) => patch({ status: v })}
      />
      {!live && (
        <Select
          id="priority"
          label="Priority"
          value={f.priority}
          opts={Object.entries(prioLabel).map(([k, v]) => [k, `${k} · ${v}`])}
          onChange={(v) => patch({ priority: v })}
        />
      )}
      <Select id="type" label="Case type" value={f.type} opts={Object.entries(typeLabel)} onChange={(v) => patch({ type: v })} />
      <Select id="depot" label="Depot" value={f.depot} opts={DEPOTS.map((d) => [d, d])} onChange={(v) => patch({ depot: v })} />
      {!live && (
        <Select
          id="assignee"
          label="Assignee"
          value={f.assignee}
          all="Anyone"
          opts={[
            ['me', 'Assigned to me'],
            ['unassigned', 'Unassigned'],
            ...(staff.data ?? []).map((s) => [s.id, s.name] as [string, string]),
          ]}
          onChange={(v) => patch({ assignee: v })}
        />
      )}
      <button
        className="btn"
        type="button"
        style={{ height: 38 }}
        onClick={() => (setQ(''), set({ caseFilters: DEFAULT_CASE_FILTERS, casePage: 25 }))}
      >
        Clear
      </button>
    </div>
  );
}

function CasePreview({ caseId }: { caseId: string | null }) {
  const q = useApiQuery('getCase', { caseId: caseId ?? 'C-00000' }, { enabled: !!caseId });
  if (!caseId)
    return (
      <div className="card">
        <EmptyState title="No case selected" body="Select a case to see its summary." />
      </div>
    );
  if (q.error)
    return (
      <div className="card">
        <StateFor error={q.error} what="this case" />
      </div>
    );
  if (!q.data)
    return (
      <div className="card card-pad">
        <Skeleton h={18} w="40%" />
        <Skeleton h={80} style={{ marginTop: 14 }} />
      </div>
    );
  const c = q.data;
  return (
    <div className="card preview">
      <div className="card-head">
        <div>
          <div className="mono" style={{ fontWeight: 500, fontSize: 15 }}>
            {c.caseId}
          </div>
          <div className="muted" style={{ fontSize: 12 }}>
            {typeLabel[c.type]} · opened {fmt.dtShort(c.openedAt)}
          </div>
        </div>
        <StatusPill kind="case" value={c.status} />
      </div>
      <div className="pv-b">
        <p>{c.summary.situation}</p>
        <dl className="dl">
          <dt>Shipment</dt>
          <dd className="mono">
            {c.shipmentId} <span className="faint">{c.route}</span>
          </dd>
          <dt>Priority</dt>
          <dd>
            {c.untracked ? (
              <span className="faint">Not tracked</span>
            ) : (
              <>
                <span className={`prio ${c.priority}`}>{c.priority}</span> {prioLabel[c.priority]}
              </>
            )}
          </dd>
          <dt>Assignee</dt>
          <dd>
            {c.untracked ? (
              <span className="faint">Not tracked</span>
            ) : c.assignee ? (
              c.assignee.name
            ) : (
              <span className="faint">Unassigned</span>
            )}
          </dd>
          <dt>SLA</dt>
          <dd>
            <SlaText sla={c.sla} />
          </dd>
          <dt>Policy</dt>
          <dd>
            {c.summary.policy.id} · {c.summary.policy.title}
          </dd>
          <dt>Next action</dt>
          <dd>
            {c.action ? (
              <>
                {c.action.label} <StatusPill kind="action" value={c.action.state} />
              </>
            ) : (
              <span className="faint">None</span>
            )}
          </dd>
        </dl>
        <Link className="btn btn-primary" href={`/ops/cases/${c.caseId}`}>
          Open case <Icon name="arrowR" />
        </Link>
      </div>
    </div>
  );
}

export function CasesView() {
  const f = useUi((s) => s.caseFilters);
  const page = useUi((s) => s.casePage);
  const selected = useUi((s) => s.selectedCase);
  const set = useUi((s) => s.set);
  const params: Params<'listCases'> = { ...f, limit: page };
  const q = useApiQuery('listCases', params, { keepPrevious: true });
  const items = q.data?.items;
  useEffect(() => {
    if (items && (!selected || !items.some((c) => c.caseId === selected))) set({ selectedCase: items[0]?.caseId ?? null });
  }, [items, selected, set]);
  return (
    <>
      <CaseFilters />
      <div className="cases-layout">
        <section className="card" style={{ minWidth: 0 }} aria-label="Cases">
          <div id="case-list" aria-busy={q.isFetching}>
            {q.error ? (
              <StateFor error={q.error} what="cases" onRetry={() => void q.refetch()} />
            ) : !q.data ? (
              [1, 2, 3, 4, 5].map((i) => (
                <div key={i} style={{ padding: '12px 16px', borderBottom: '1px solid var(--line)' }}>
                  <Skeleton h={16} />
                </div>
              ))
            ) : (
              <>
                <div className="card-head">
                  <h2>
                    {q.data.total} case{q.data.total === 1 ? '' : 's'}
                  </h2>
                  <span className="muted" style={{ fontSize: 12 }}>
                    Sorted by priority, then last update
                  </span>
                </div>
                <CaseTable
                  list={q.data.items}
                  selected={selected}
                  onSelect={(id) => set({ selectedCase: id })}
                  onClearFilters={() => set({ caseFilters: DEFAULT_CASE_FILTERS, casePage: 25 })}
                />
                {q.data.total > q.data.items.length && (
                  <div className="list-foot">
                    <span className="muted">
                      Showing {q.data.items.length} of {q.data.total}
                    </span>
                    <button className="btn btn-sm" type="button" onClick={() => set({ casePage: page + 25 })}>
                      Show 25 more
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </section>
        <aside id="case-preview" aria-label="Case preview">
          <CasePreview caseId={selected} />
        </aside>
      </div>
    </>
  );
}
