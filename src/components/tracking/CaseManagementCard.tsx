'use client';
/**
 * The shipment's cases on the tracking page. Owners can see details, open an investigation and
 * ask for a redelivery or an escalation; every change needs an explicit confirmation, the buttons
 * are disabled while a request runs or when the case doesn't allow it, and the list reloads from
 * the API afterwards. Staff see the list read-only with a link to the operations console.
 *
 * In live mode these call the deployed AWS case API. Redelivery and escalation are *requests*
 * recorded on the case; they don't book anything with a carrier.
 */
import Link from 'next/link';
import { useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';
import { Pill } from '@/components/ui/Pill';
import { Prov } from '@/components/ui/Prov';
import { useApiQuery, useCommand } from '@/hooks/useApi';
import { newId } from '@/lib/api/client';
import type { ResultMeta } from '@/lib/api/result';
import { isDemoMode } from '@/lib/configuration/public';
import { statusMap } from '@/lib/domain/status-maps';
import type { ShipmentCaseRef, ShipmentView } from '@/lib/domain/types';
import { fmt } from '@/lib/utilities/time';
import { useSession } from '@/providers/SessionProvider';
import { toast } from '@/stores/toast-store';

type Pending = { kind: 'investigation' } | { kind: 'redelivery' | 'escalation'; caseId: string };

const REASONS = [
  'No tracking scan for more than 24 hours',
  'My parcel is late',
  'Tracking says delivered but I don’t have it',
  'Something else is wrong with my delivery',
];

const caseLabel = (c: Pick<ShipmentCaseRef, 'status' | 'statusLabel'>) => c.statusLabel ?? statusMap.case[c.status].label;
const caseTone = (c: Pick<ShipmentCaseRef, 'status'>) => statusMap.case[c.status].tone;

function ConfirmModal({
  pending,
  shipmentId,
  onClose,
  onDone,
}: {
  pending: Pending;
  shipmentId: string;
  onClose: () => void;
  onDone: (text: string, meta: ResultMeta) => void;
}) {
  const key = useRef(newId('idem'));
  const [reason, setReason] = useState(REASONS[0]!);
  const [error, setError] = useState<string | null>(null);
  const inv = useCommand('createInvestigation');
  const red = useCommand('requestCaseRedelivery');
  const esc = useCommand('requestCaseEscalation');
  const busy = inv.pending || red.pending || esc.pending;
  const title =
    pending.kind === 'investigation'
      ? 'Open a delivery investigation?'
      : pending.kind === 'redelivery'
        ? `Request a redelivery for ${pending.caseId}?`
        : `Ask for ${pending.caseId} to be escalated?`;
  const body =
    pending.kind === 'investigation'
      ? 'We’ll ask the depot to trace your parcel and keep you updated on this page.'
      : pending.kind === 'redelivery'
        ? 'This records a redelivery request on your case for our team. It doesn’t book a delivery with the carrier yet.'
        : 'A team lead will review your case. Escalation doesn’t change any decision on refunds or compensation.';

  const confirm = async () => {
    if (busy) return;
    setError(null);
    const opts = { idempotencyKey: key.current };
    if (pending.kind === 'investigation') {
      const r = await inv.run({ shipmentId, reason }, opts);
      if (!r.ok) return setError(r.error.message);
      onDone(r.data.existing ? `Investigation ${r.data.caseId} is already open` : `Investigation opened · ${r.data.caseId}`, r.meta);
    } else {
      const r = await (pending.kind === 'redelivery' ? red : esc).run({ caseId: pending.caseId }, opts);
      if (!r.ok) return setError(r.error.message);
      onDone(`${r.data.statusLabel} · ${r.data.caseId}`, r.meta);
    }
  };

  return (
    <Modal onClose={busy ? () => {} : onClose} labelledBy="cm-h">
      <div className="mb">
        <h2 id="cm-h" style={{ fontSize: 16, fontWeight: 600 }}>
          {title}
        </h2>
        <p className="muted" style={{ marginTop: 6 }}>
          {body}
        </p>
        {pending.kind === 'investigation' && (
          <div className="field" style={{ marginTop: 12 }}>
            <label htmlFor="cm-reason">What’s wrong?</label>
            <select className="input" id="cm-reason" value={reason} onChange={(e) => setReason(e.target.value)}>
              {REASONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </div>
        )}
        {error && (
          <div className="notice bad" role="alert" style={{ marginTop: 12 }}>
            <Icon name="alert" />
            <span>{error}</span>
          </div>
        )}
      </div>
      <div className="mf">
        <button className="btn" type="button" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button className="btn btn-primary" type="button" onClick={() => void confirm()} disabled={busy} aria-busy={busy}>
          <Icon name="check" />
          {busy ? 'Sending…' : error ? 'Try again' : 'Confirm'}
        </button>
      </div>
    </Modal>
  );
}

function CaseRow({ c, canAct, staff, onAction }: { c: ShipmentCaseRef; canAct: boolean; staff: boolean; onAction: (p: Pending) => void }) {
  const [open, setOpen] = useState(false);
  const active = c.status !== 'RESOLVED';
  const summary = useApiQuery('getCaseSummary', { caseId: c.caseId }, { enabled: !staff && (open || (canAct && active)) });
  const d = summary.data;
  return (
    <li className="case-item">
      <div className="spread" style={{ gap: 8, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <div className="mono" style={{ fontWeight: 600 }}>
            {c.caseId}
          </div>
          <div className="faint" style={{ fontSize: 12 }}>
            {d?.typeLabel ?? 'Case'}
            {c.openedAt ? ` · opened ${fmt.dShort(c.openedAt)}` : ''}
          </div>
        </div>
        <Pill label={d?.statusLabel ?? caseLabel(c)} tone={caseTone(d ?? c)} />
      </div>
      {open && (
        <div className="case-detail">
          {summary.isLoading ? (
            <p className="faint">Loading case…</p>
          ) : summary.error ? (
            <p className="error-text" role="alert">
              {(summary.error as Error).message}
            </p>
          ) : d ? (
            <>
              {d.reason && <p style={{ fontSize: 13 }}>{d.reason}</p>}
              {d.history.length > 0 && (
                <ul className="facts" aria-label={`History for ${d.caseId}`}>
                  {d.history.map((h, i) => (
                    <li key={`${h.at}-${i}`}>
                      {h.at ? <span className="faint">{fmt.dtShort(h.at)} · </span> : null}
                      {h.text}
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : null}
        </div>
      )}
      <div className="row" style={{ marginTop: 8, gap: 6, flexWrap: 'wrap' }}>
        {staff ? (
          <Link className="btn btn-sm" href={`/ops/cases/${encodeURIComponent(c.caseId)}`}>
            Open in console
          </Link>
        ) : (
          <button className="btn btn-sm btn-ghost" type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? 'Hide details' : 'Details'}
          </button>
        )}
        {canAct && active && (
          <>
            <button
              className="btn btn-sm"
              type="button"
              disabled={!d?.canRequestRedelivery}
              title={d && !d.canRequestRedelivery ? 'A redelivery has already been requested or the case is closed.' : undefined}
              onClick={() => onAction({ kind: 'redelivery', caseId: c.caseId })}
            >
              <Icon name="calendar" />
              {d?.redeliveryRequestedAt !== null && d?.redeliveryRequestedAt !== undefined ? 'Redelivery requested' : 'Request redelivery'}
            </button>
            <button
              className="btn btn-sm"
              type="button"
              disabled={!d?.canRequestEscalation}
              title={d && !d.canRequestEscalation ? 'Already escalated, requested or closed.' : undefined}
              onClick={() => onAction({ kind: 'escalation', caseId: c.caseId })}
            >
              <Icon name="up" />
              {d?.escalationRequestedAt !== null && d?.escalationRequestedAt !== undefined ? 'Escalation requested' : 'Request escalation'}
            </button>
          </>
        )}
      </div>
    </li>
  );
}

export function CaseManagementCard({ shipment, cases }: { shipment: ShipmentView; cases: ShipmentCaseRef[] }) {
  const { role } = useSession();
  const [pending, setPending] = useState<Pending | null>(null);
  const [last, setLast] = useState<{ text: string; meta: ResultMeta } | null>(null);
  const staff = role !== 'customer';
  const canAct = role === 'customer' && shipment.access === 'owner';
  if (!staff && !canAct && !cases.length) return null;
  const hasOpen = cases.some((c) => c.status !== 'RESOLVED');
  return (
    <section className="card rise" aria-labelledby="cm-title">
      <div className="card-head">
        <h2 id="cm-title">{staff ? 'Cases for this shipment' : 'Your cases'}</h2>
        {last && <Prov meta={last.meta} mini />}
      </div>
      <div className="card-pad" style={{ paddingTop: 0 }}>
        {last && (
          <div className="notice ok" role="status" style={{ marginBottom: 10 }}>
            <Icon name="check" />
            <span>{last.text}</span>
          </div>
        )}
        {cases.length ? (
          <ul className="case-list">
            {cases.map((c) => (
              <CaseRow key={c.caseId} c={c} canAct={canAct} staff={staff} onAction={setPending} />
            ))}
          </ul>
        ) : (
          <p className="muted" style={{ fontSize: 13 }}>
            No cases for this shipment yet.
          </p>
        )}
        {canAct && !hasOpen && shipment.status !== 'DELIVERED' && (
          <button
            className="btn btn-sm btn-primary"
            type="button"
            style={{ marginTop: 10 }}
            onClick={() => setPending({ kind: 'investigation' })}
          >
            <Icon name="search" />
            Open an investigation
          </button>
        )}
        {canAct && (
          <p className="faint" style={{ fontSize: 12, marginTop: 10 }}>
            {isDemoMode()
              ? 'Demo mode: requests are recorded in demo data only.'
              : 'Requests are recorded on your case for our team. Refunds and compensation are decided by people, not this page.'}
          </p>
        )}
      </div>
      {pending && (
        <ConfirmModal
          pending={pending}
          shipmentId={shipment.shipmentId}
          onClose={() => setPending(null)}
          onDone={(text, meta) => {
            setPending(null);
            setLast({ text, meta });
            toast(text, meta);
          }}
        />
      )}
    </section>
  );
}
