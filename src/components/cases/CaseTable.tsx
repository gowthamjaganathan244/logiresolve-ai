'use client';
import { useRouter } from 'next/navigation';
import type { KeyboardEvent } from 'react';
import { StatusPill } from '@/components/ui/Pill';
import { EmptyState } from '@/components/ui/States';
import { Rel, SlaText } from '@/components/ui/LiveTime';
import { typeLabel } from '@/lib/domain/status-maps';
import type { CaseLite } from '@/lib/domain/types';

interface Props {
  list: CaseLite[];
  compact?: boolean;
  /** When set, clicking selects a row (preview); Enter on a selected row or double-click opens it. */
  selected?: string | null;
  onSelect?: (caseId: string) => void;
  onClearFilters?: () => void;
}

/** Live cases show the AWS backend's own status wording. */
function CaseStatus({ c }: { c: CaseLite }) {
  return c.statusLabel ? <span className="pill plain">{c.statusLabel}</span> : <StatusPill kind="case" value={c.status} />;
}

export function CaseTable({ list, compact, selected, onSelect, onClearFilters }: Props) {
  const router = useRouter();
  const open = (id: string) => router.push(`/ops/cases/${id}`);
  const activate = (id: string) => (onSelect ? onSelect(id) : open(id));
  const onKey = (e: KeyboardEvent, id: string) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (e.key === 'Enter' && onSelect && selected === id) open(id);
    else activate(id);
  };
  if (!list.length)
    return (
      <EmptyState
        title="No cases match these filters"
        body="Clear a filter or search by shipment ID, case ID or customer name."
        action={
          onClearFilters ? (
            <button className="btn btn-sm" type="button" onClick={onClearFilters}>
              Clear filters
            </button>
          ) : null
        }
      />
    );
  // Live mode: priority, assignment and SLA aren't recorded, so those columns are left out rather than shown empty.
  const tracked = !list.every((c) => c.untracked);
  return (
    <>
      <div className="tbl-wrap cards-on-mobile">
        <table className="tbl">
          <thead>
            <tr>
              <th>Case</th>
              {tracked && <th>Priority</th>}
              <th>Reason</th>
              {!compact && <th>Type</th>}
              {tracked && <th>Assignee</th>}
              {tracked && <th>SLA</th>}
              <th>Status</th>
              {!compact && <th>Updated</th>}
            </tr>
          </thead>
          <tbody>
            {list.map((c) => (
              <tr
                key={c.caseId}
                className={c.isNew ? 'new' : ''}
                data-row={c.caseId}
                tabIndex={0}
                aria-selected={!!onSelect && selected === c.caseId}
                onClick={() => activate(c.caseId)}
                onDoubleClick={() => onSelect && open(c.caseId)}
                onKeyDown={(e) => onKey(e, c.caseId)}
              >
                <td style={{ whiteSpace: 'nowrap' }}>
                  <div className="mono" style={{ fontWeight: 500 }}>
                    {c.caseId}
                  </div>
                  <div className="mono faint" style={{ fontSize: 11.5 }}>
                    {c.shipmentId}
                  </div>
                </td>
                {tracked && (
                  <td>{c.untracked ? <span className="faint">—</span> : <span className={`prio ${c.priority}`}>{c.priority}</span>}</td>
                )}
                <td>
                  <div className="reason">{c.reason}</div>
                  <div className="faint" style={{ fontSize: 11.5 }}>
                    {c.customerName ?? ''} · {c.depot}
                  </div>
                </td>
                {!compact && <td style={{ whiteSpace: 'nowrap' }}>{typeLabel[c.type]}</td>}
                {tracked && (
                  <td style={{ whiteSpace: 'nowrap' }}>{c.assignee ? c.assignee.name : <span className="faint">Unassigned</span>}</td>
                )}
                {tracked && (
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <SlaText sla={c.sla} />
                  </td>
                )}
                <td>
                  <CaseStatus c={c} />
                </td>
                {!compact && (
                  <td className="muted num" style={{ whiteSpace: 'nowrap' }}>
                    <Rel at={c.updatedAt} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="case-cards">
        {list.map((c) => (
          <button
            key={c.caseId}
            type="button"
            className="case-card"
            data-row={c.caseId}
            aria-pressed={!!onSelect && selected === c.caseId}
            onClick={() => activate(c.caseId)}
          >
            <span className="spread">
              <span className="row" style={{ gap: 8 }}>
                <span className="mono" style={{ fontWeight: 500 }}>
                  {c.caseId}
                </span>
                {!c.untracked && <span className={`prio ${c.priority}`}>{c.priority}</span>}
              </span>
              <CaseStatus c={c} />
            </span>
            <span style={{ display: 'block', fontSize: 13 }}>{c.reason}</span>
            <span className="muted" style={{ display: 'block', fontSize: 12 }}>
              {c.shipmentId}
              {c.untracked ? null : (
                <>
                  {' '}
                  · {c.assignee ? c.assignee.name : 'Unassigned'} · <SlaText sla={c.sla} />
                </>
              )}
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
