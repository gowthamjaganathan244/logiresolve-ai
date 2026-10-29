'use client';
import Link from 'next/link';
import { useRef, useState, type ChangeEvent } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { ActionSteps } from '@/components/assistant/AssistantPanel';
import { TrackingTimeline } from '@/components/tracking/TrackingCards';
import { Icon, type IconName } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { Prov } from '@/components/ui/Prov';
import { Skeleton } from '@/components/ui/Skeleton';
import { SlaText } from '@/components/ui/LiveTime';
import { StateFor, errorCode } from '@/components/ui/States';
import { WorkflowStepper } from '@/components/ui/WorkflowStepper';
import { invalidateDynamic, queryKey, useApiQuery, useCommand } from '@/hooks/useApi';
import { call, newId } from '@/lib/api/client';
import type { ApiResult, ResultMeta } from '@/lib/api/result';
import { ATTACHMENT_TYPES, CASE_SLA_H, MAX_ATTACHMENT_KB, RESOLUTION_CODES } from '@/lib/domain/rules';
import { ROLES } from '@/lib/domain/roles';
import { podText, svcName } from '@/lib/domain/shipments';
import { prioLabel, typeLabel } from '@/lib/domain/status-maps';
import type { ActionState, AuditEntry, CaseView } from '@/lib/domain/types';
import { fmt, sleep } from '@/lib/utilities/time';
import { noteSchema } from '@/lib/validation/forms';
import { useSession } from '@/providers/SessionProvider';
import { toast } from '@/stores/toast-store';
import { EscalateModal, RejectModal, ReopenModal, ResolveModal } from './CaseModals';

type Ui = { state?: ActionState; err?: string; result?: { text: string; meta: ResultMeta } };

function CaseActionCard({
  c,
  ui,
  setUi,
  onApprove,
  onRequest,
  onReject,
}: {
  c: CaseView;
  ui: Ui;
  setUi: (u: Ui) => void;
  onApprove: (date?: string, verified?: boolean) => void;
  onRequest: () => void;
  onReject: () => void;
}) {
  const { role, can } = useSession();
  const [date, setDate] = useState<string | undefined>(undefined);
  const [verified, setVerified] = useState(false);
  const a = c.action;
  if (!a)
    return (
      <div className="notice" style={{ marginTop: 10 }}>
        <Icon name="info" />
        <span>No action pending.</span>
      </div>
    );
  const state = ui.state ?? a.state;
  const pending = ['proposed', 'awaiting'].includes(state);
  const high = a.risk === 'high';
  const canHigh = can('actions.approve.high');
  const blocked = c.status === 'RESOLVED';
  const bad = ['failed', 'timeout', 'denied'].includes(state);
  return (
    <div className="sec action" style={{ marginTop: 10 }} data-key="case">
      <div className="sec-b">
        <div className="act-row">
          <div>
            <div className="act-label">{a.label}</div>
            <div className="act-tool">
              {a.tool} · {high ? 'high risk, Operations Lead approval' : 'low risk'}
            </div>
          </div>
          <StatusPill kind="action" value={state} />
        </div>
        <ActionSteps state={state === 'awaiting' ? 'proposed' : state} />
        {pending && a.options && !blocked && (
          <fieldset className="opt-row">
            <legend className="sr">Choose a redelivery day</legend>
            {a.options.map((d) => (
              <label key={d} className="opt">
                <input type="radio" name="case-date" value={d} checked={(date ?? a.options![0]) === d} onChange={() => setDate(d)} />
                <span>{d === 'COLLECT' ? 'Collect from depot' : fmt.dow(d)}</span>
              </label>
            ))}
          </fieldset>
        )}
        {pending && a.tool === 'applyAddressChange' && !blocked && (
          <label className="check">
            <input type="checkbox" id="idv" checked={verified} onChange={(e) => setVerified(e.target.checked)} />
            <span>I verified the receiver’s identity (name, delivery postcode and mobile ending)</span>
          </label>
        )}
        {pending && !blocked && (
          <>
            <div className="row" style={{ marginTop: 10 }}>
              {!high || canHigh ? (
                <button
                  className="btn btn-primary btn-sm"
                  type="button"
                  onClick={() => {
                    if (a.tool === 'applyAddressChange' && !verified)
                      return setUi({ state: 'failed', err: 'Confirm you verified the receiver’s identity first.' });
                    onApprove(date ?? a.options?.[0], verified);
                  }}
                >
                  <Icon name="check" />
                  Approve action
                </button>
              ) : state === 'awaiting' ? (
                <span className="notice warn" style={{ padding: '6px 10px' }}>
                  <Icon name="hourglass" />
                  <span>Waiting for an Operations Lead</span>
                </span>
              ) : (
                <button className="btn btn-primary btn-sm" type="button" onClick={onRequest}>
                  <Icon name="shield" />
                  Request lead approval
                </button>
              )}
              <button className="btn btn-ghost btn-sm" type="button" onClick={onReject}>
                Reject
              </button>
            </div>
            {high && !canHigh && (
              <p className="faint" style={{ fontSize: 12, marginTop: 6 }}>
                <Icon name="lock" /> {ROLES[role].label}s can’t approve high-risk actions.
              </p>
            )}
          </>
        )}
        {bad && (
          <>
            <div className={`notice ${state === 'timeout' ? 'warn' : 'bad'}`} style={{ marginTop: 10 }} role="alert">
              <Icon name={state === 'timeout' ? 'hourglass' : state === 'denied' ? 'lock' : 'alert'} />
              <span>
                {ui.err} {state === 'timeout' ? 'The result is unknown, so the action is not marked as done.' : 'Nothing was changed.'}
              </span>
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              {state !== 'denied' ? (
                <button className="btn btn-sm" type="button" onClick={() => onApprove(date ?? a.options?.[0], verified)}>
                  <Icon name="redo" />
                  Try again
                </button>
              ) : (
                <button className="btn btn-sm" type="button" onClick={onRequest}>
                  <Icon name="shield" />
                  Request lead approval
                </button>
              )}
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => setUi({})}>
                Dismiss
              </button>
            </div>
          </>
        )}
        {ui.result && (
          <div className="notice ok" style={{ marginTop: 10 }} role="status">
            <Icon name="check" />
            <span>{ui.result.text}</span>
            <Prov meta={ui.result.meta} />
          </div>
        )}
        {/claim|refund/i.test(a.label + c.reason) && (
          <div className="notice" style={{ marginTop: 10 }}>
            <Icon name="info" />
            <span>Approving this never issues a refund. Any payment is decided by the claims team.</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** IN_TRANSIT → In transit (the backend's own status, for display). */
const statusText = (v: string) => v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, ' ');

const AUDIT_ICON: Record<AuditEntry['kind'], [IconName, string]> = {
  ai: ['spark', 'ai'],
  tool: ['tool', ''],
  ok: ['check', 'ok'],
  warn: ['up', 'warn'],
  human: ['user', ''],
  note: ['note', ''],
};

function AuditTimeline({ audit }: { audit: AuditEntry[] }) {
  return (
    <section className="card" aria-labelledby="au-h">
      <div className="card-head">
        <h2 id="au-h">Action history</h2>
        <span className="muted" style={{ fontSize: 12 }}>
          {audit.length} entries
        </span>
      </div>
      <ol className="audit">
        {audit
          .slice()
          .reverse()
          .map((a, i) => {
            const [n, t] = AUDIT_ICON[a.kind] ?? AUDIT_ICON.tool;
            return (
              <li key={`${a.at}-${i}`} className="au">
                <span className={`ic ${t}`}>
                  <Icon name={n} />
                </span>
                <div>
                  <p>
                    {a.text} {a.simulated && <span className="prov sim mini">Simulated</span>}
                  </p>
                  <div className="meta">
                    {a.actor}
                    {a.at ? ` · ${fmt.dt(a.at)}` : ''}
                  </div>
                </div>
              </li>
            );
          })}
      </ol>
    </section>
  );
}

function AssignmentCard({ c, onAssign }: { c: CaseView; onAssign: (id: string | null, name: string) => Promise<unknown> }) {
  const { can, user } = useSession();
  const staff = useApiQuery('listStaff', {}, { enabled: !c.untracked });
  const any = can('cases.assignAny');
  const resolved = c.status === 'RESOLVED';
  const [value, setValue] = useState(c.assignee?.id ?? '');
  const [busy, setBusy] = useState(false);
  const opts = (staff.data ?? []).map((s) => [s.id, s.name] as const);
  return (
    <section className="card" aria-labelledby="as-h2">
      <div className="card-head">
        <h2 id="as-h2">Ownership and SLA</h2>
        <SlaText sla={c.sla} />
      </div>
      <div className="card-pad stack" style={{ gap: 12 }}>
        <form
          className="row"
          style={{ alignItems: 'flex-end', flexWrap: 'nowrap' }}
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            await onAssign(value || null, opts.find(([id]) => id === value)?.[1] ?? '');
            setBusy(false);
          }}
        >
          <div className="field" style={{ flex: 1, minWidth: 0 }}>
            <label htmlFor="as-sel">Assignee</label>
            <select className="select" id="as-sel" disabled={resolved} value={value} onChange={(e) => setValue(e.target.value)}>
              <option value="">Unassigned</option>
              {opts.map(([id, n]) => (
                <option key={id} value={id} disabled={!(any || id === user.id || c.assignee?.id === id)}>
                  {n}
                  {id === user.id ? ' (you)' : ''}
                </option>
              ))}
            </select>
          </div>
          <button className="btn" type="submit" style={{ height: 38 }} disabled={resolved || busy}>
            {busy ? <span className="spin" /> : null}Assign
          </button>
        </form>
        {!any && (
          <p className="faint" style={{ fontSize: 12, marginTop: -4 }}>
            <Icon name="lock" /> Support agents can assign cases to themselves only.
          </p>
        )}
        <dl className="dl">
          <dt>SLA due</dt>
          <dd>{c.sla.untracked ? 'Not tracked by the AWS backend' : fmt.dt(c.sla.dueAt)}</dd>
          <dt>Target</dt>
          <dd>{c.sla.untracked ? '—' : `${CASE_SLA_H[c.priority]}h for ${c.priority}`}</dd>
          <dt>Opened</dt>
          <dd>
            {c.openedAt ? fmt.dt(c.openedAt) : 'Not provided'} · {c.channel}
          </dd>
          {c.nextUpdateBy && !resolved && (
            <>
              <dt>Customer update</dt>
              <dd>by {fmt.dt(c.nextUpdateBy)}</dd>
            </>
          )}
          {c.reopenCount > 0 && (
            <>
              <dt>Reopened</dt>
              <dd>
                {c.reopenCount} time{c.reopenCount > 1 ? 's' : ''}
              </dd>
            </>
          )}
          {c.resolution && (
            <>
              <dt>Resolution</dt>
              <dd>
                {RESOLUTION_CODES[c.resolution.code]}
                {c.resolution.note ? `. ${c.resolution.note}` : ''}
                <div className="faint" style={{ fontSize: 12 }}>
                  {c.resolution.by} · {fmt.dtShort(c.resolution.at)}
                </div>
              </dd>
            </>
          )}
          {c.previousResolutions?.map((r, i) => (
            <div key={i} style={{ display: 'contents' }}>
              <dt>Previously</dt>
              <dd>
                {RESOLUTION_CODES[r.code]}
                <div className="faint" style={{ fontSize: 12 }}>
                  {r.by} · {fmt.dtShort(r.at)}
                </div>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

function NotesCard({ c, onAdd }: { c: CaseView; onAdd: (text: string) => Promise<ApiResult<unknown>> }) {
  const form = useForm<{ text: string }>({ resolver: zodResolver(noteSchema), defaultValues: { text: '' } });
  const err = form.formState.errors.text?.message ?? form.formState.errors.root?.message;
  return (
    <section className="card" aria-labelledby="nt-h">
      <div className="card-head">
        <h2 id="nt-h">Internal notes</h2>
        <span className="pill plain">
          <Icon name="lock" />
          Never shown to the customer
        </span>
      </div>
      <div className="card-pad stack" style={{ gap: 12 }}>
        {c.notes.length ? (
          <ul className="notes">
            {c.notes
              .slice()
              .reverse()
              .map((n) => (
                <li key={n.id}>
                  <p>{n.text}</p>
                  <div className="meta">
                    {n.by} · {fmt.dt(n.at)}
                  </div>
                </li>
              ))}
          </ul>
        ) : (
          <p className="faint" style={{ fontSize: 13 }}>
            No notes yet.
          </p>
        )}
        <form
          className="stack"
          style={{ gap: 8 }}
          noValidate
          onSubmit={form.handleSubmit(async (v) => {
            const r = await onAdd(v.text);
            if (r.ok) form.reset({ text: '' });
            else form.setError('root', { message: r.error.message });
          })}
        >
          <label htmlFor="note-in" className="sr">
            Add an internal note
          </label>
          <textarea className="textarea" id="note-in" placeholder="Add a note for the team" maxLength={2000} {...form.register('text')} />
          <div className="spread">
            <span className="error-text" id="note-err" aria-live="polite">
              {err}
            </span>
            <button className="btn btn-sm" type="submit" disabled={form.formState.isSubmitting}>
              <Icon name="note" />
              Add note
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}

/**
 * Evidence upload, simulated end to end: (1) ask the API for upload authorisation, (2) "upload"
 * (demo: nothing leaves the browser), (3) confirm so the backend records the file, (4) the malware
 * scan result arrives later. Authorisation alone is never treated as a completed upload.
 */
function AttachmentsCard({ c }: { c: CaseView }) {
  const qc = useQueryClient();
  const [err, setErr] = useState('');
  const [phase, setPhase] = useState<null | string>(null);
  const input = useRef<HTMLInputElement>(null);
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    setErr('');
    if (!f) return;
    const type = f.type || 'application/octet-stream';
    const sizeKb = Math.round(f.size / 1024);
    if (!ATTACHMENT_TYPES.test(type)) return setErr('Only JPEG, PNG, WebP or HEIC images, PDFs and text files can be attached.');
    if (sizeKb > MAX_ATTACHMENT_KB) return setErr('Files must be 10 MB or smaller.');
    setPhase('Requesting upload authorisation…');
    const auth = await call('createUploadUrl', { caseId: c.caseId, name: f.name, type, sizeKb });
    if (!auth.ok) return (setPhase(null), setErr(auth.error.message));
    setPhase(auth.data.url ? 'Uploading…' : 'Simulating upload (nothing leaves your device)…');
    await sleep(600);
    setPhase('Recording attachment…');
    const r = await call('addAttachment', { caseId: c.caseId, uploadId: auth.data.uploadId }, { idempotencyKey: auth.data.uploadId });
    setPhase(null);
    if (!r.ok) return setErr(r.error.message);
    qc.setQueryData(queryKey('getCase', { caseId: c.caseId }), r.data);
    void invalidateDynamic(qc);
    toast(`${f.name} attached. Malware scan pending`, r.meta);
  };
  return (
    <section className="card" aria-labelledby="at-h">
      <div className="card-head">
        <h2 id="at-h">Attachments</h2>
        <span className="muted" style={{ fontSize: 12 }}>
          {c.attachments.length}
        </span>
      </div>
      <div className="card-pad stack" style={{ gap: 10 }}>
        {c.attachments.length ? (
          <ul className="atts">
            {c.attachments.map((f) => (
              <li key={f.id}>
                <span className="ic">
                  <Icon name={/image/.test(f.type) ? 'eye' : 'doc'} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <div className="name">
                    {f.name}
                    {f.scanStatus && (
                      <span className={`scan ${f.scanStatus}`} title="Simulated malware scan">
                        {f.scanStatus === 'PENDING_SCAN' ? 'Scanning' : f.scanStatus === 'CLEAN' ? 'Clean' : 'Quarantined'}
                      </span>
                    )}
                  </div>
                  <div className="meta">
                    {fmt.kb(f.sizeKb)} · {f.by} · {fmt.dtShort(f.at)}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="faint" style={{ fontSize: 13 }}>
            No files yet.
          </p>
        )}
        {c.evidenceRefs?.length ? (
          <div>
            <div className="eyebrow">Evidence references</div>
            <ul className="facts" style={{ fontSize: 12.5, marginTop: 6 }}>
              {c.evidenceRefs.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <label className="btn btn-sm file-btn">
          {phase ? <span className="spin" /> : <Icon name="upload" />}
          {phase ?? 'Attach a file'}
          <input
            ref={input}
            type="file"
            id="att-in"
            className="sr"
            accept="image/jpeg,image/png,image/webp,image/heic,application/pdf,text/plain"
            onChange={onFile}
            disabled={!!phase}
          />
        </label>
        <p className="faint" style={{ fontSize: 11.5 }}>
          Images, PDFs or text up to 10 MB. Demo mode: only the file name and size are recorded. S3 upload and malware scanning are
          simulated.
        </p>
        <p className="error-text" id="att-err" aria-live="polite">
          {err}
        </p>
      </div>
    </section>
  );
}

export function CaseDetailView({ caseId }: { caseId: string }) {
  const { can } = useSession();
  const qc = useQueryClient();
  // Poll while a simulated malware scan is pending so the result appears without a reload.
  const q = useApiQuery(
    'getCase',
    { caseId },
    { refetchInterval: (d) => (d?.attachments.some((a) => a.scanStatus === 'PENDING_SCAN') ? 5000 : false) },
  );
  const c = q.data;
  const ev = useApiQuery('getTrackingEvents', { shipmentId: c?.shipmentId ?? 'AU000000' }, { enabled: !!c });
  const [ui, setUi] = useState<Ui>({});
  const [modal, setModal] = useState<null | 'escalate' | 'resolve' | 'reopen' | 'reject'>(null);
  const approveKey = useRef(newId('idem'));
  const cmds = {
    approve: useCommand('approveAction'),
    reject: useCommand('rejectAction'),
    request: useCommand('requestApproval'),
    escalate: useCommand('escalateCase'),
    assign: useCommand('assignCase'),
    note: useCommand('addNote'),
    resolve: useCommand('resolveCase'),
    reopen: useCommand('reopenCase'),
  };
  /** Apply a returned CaseView immediately, then let invalidation reconcile everything else. */
  const apply = <T,>(r: ApiResult<T>, ok: string) => {
    if (r.ok) {
      qc.setQueryData(queryKey('getCase', { caseId }), r.data);
      toast(ok, r.meta);
    }
    return r;
  };

  if (q.error)
    return (
      <>
        <Crumbs caseId={caseId} />
        <div className="card">
          {errorCode(q.error) === 'NOT_FOUND' && caseId === 'C-83921' ? (
            <>
              <div className="state">
                <div className="ico">
                  <Icon name="search" className="icon-lg" />
                </div>
                <h3>C-83921 hasn’t been created yet</h3>
                <p>This case is created when the customer opens an investigation on AU938472.</p>
              </div>
              <div style={{ display: 'flex', justifyContent: 'center', paddingBottom: 28 }}>
                <Link className="btn btn-primary" href="/track/AU938472">
                  Run the customer scenario <Icon name="arrowR" />
                </Link>
              </div>
            </>
          ) : (
            <StateFor error={q.error} what="this case" onRetry={() => void q.refetch()} />
          )}
        </div>
      </>
    );
  if (!c)
    return (
      <>
        <Crumbs caseId={caseId} />
        <div className="card cd-head">
          <Skeleton h={24} w="30%" />
        </div>
        <div className="cd-grid">
          <div className="card card-pad">
            <Skeleton h={260} />
          </div>
          <div className="card card-pad">
            <Skeleton h={260} />
          </div>
        </div>
      </>
    );

  const resolved = c.status === 'RESOLVED';
  const s = c.shipment;
  const approve = async (date?: string, verified?: boolean) => {
    const label = c.action?.label ?? 'Action';
    setUi({ state: 'approved' });
    await sleep(220);
    setUi({ state: 'running' });
    const r = await cmds.approve.run({ caseId, date, verified }, { idempotencyKey: approveKey.current });
    if (!r.ok) {
      if (r.error.code !== 'TIMEOUT') approveKey.current = newId('idem');
      return setUi({
        state: r.error.code === 'TIMEOUT' ? 'timeout' : r.error.code === 'FORBIDDEN' ? 'denied' : 'failed',
        err: r.error.message,
      });
    }
    approveKey.current = newId('idem');
    apply(r, `${label}: completed`);
    setUi({ result: { text: `${label}: completed`, meta: r.meta } });
  };
  const request = async () => {
    const r = apply(await cmds.request.run({ caseId }), 'Approval requested from an Operations Lead');
    setUi(
      r.ok
        ? {}
        : { state: r.error.code === 'TIMEOUT' ? 'timeout' : r.error.code === 'FORBIDDEN' ? 'denied' : 'failed', err: r.error.message },
    );
  };

  return (
    <>
      <Crumbs caseId={caseId} />
      <section className="card cd-head">
        <div>
          <div className="row">
            <h1>{c.caseId}</h1>
            <StatusPill kind="case" value={c.status} />
            {(!c.untracked || c.priorityRecorded) && (
              <span className={`prio ${c.priority}`}>
                {c.priority} · {prioLabel[c.priority]}
              </span>
            )}
            {c.reopenCount > 0 && c.status !== 'REOPENED' && <span className="tag">Reopened</span>}
          </div>
          <div className="muted" style={{ marginTop: 6 }}>
            {typeLabel[c.type]} · Shipment{' '}
            <Link className="chipbtn" href={`/track/${c.shipmentId}`}>
              {c.shipmentId}
            </Link>{' '}
            · {c.depot}
            {c.untracked ? '' : ` · ${c.assignee ? c.assignee.name : 'Unassigned'}`}
          </div>
        </div>
        <div className="cd-actions">
          {c.untracked ? (
            // Live mode: the AWS backend has no staff case actions, so none are offered.
            <span className="muted" style={{ fontSize: 12.5 }}>
              Staff case actions aren’t available in AWS yet
            </span>
          ) : resolved ? (
            <button
              className="btn"
              type="button"
              onClick={() => setModal('reopen')}
              disabled={!can('cases.reopen')}
              title={can('cases.reopen') ? undefined : 'Operations Leads can reopen cases'}
            >
              <Icon name="redo" />
              Reopen
            </button>
          ) : (
            <>
              <button
                className="btn btn-danger"
                type="button"
                onClick={() => setModal('escalate')}
                disabled={c.status === 'ESCALATED' || !can('cases.escalate')}
              >
                <Icon name="up" />
                Escalate
              </button>
              <button className="btn" type="button" onClick={() => setModal('resolve')} disabled={!can('cases.resolve')}>
                <Icon name="check" />
                Resolve
              </button>
            </>
          )}
        </div>
      </section>
      {c.status === 'ESCALATED' && (
        <div className="notice warn" style={{ marginTop: 12 }}>
          <Icon name="up" />
          <span>
            Escalated. A team lead owns the next decision. Customer updates still go out by{' '}
            {c.nextUpdateBy ? fmt.dt(c.nextUpdateBy) : 'the SLA'}.
          </span>
        </div>
      )}
      {resolved && !can('cases.reopen') && (
        <div className="notice" style={{ marginTop: 12 }}>
          <Icon name="lock" />
          <span>Only Operations Leads can reopen resolved cases.</span>
        </div>
      )}
      <div className="cd-grid">
        <div className="stack" style={{ minWidth: 0 }}>
          <section className="card ai-sum" aria-labelledby="ais-h">
            <div className="card-head">
              <h2 id="ais-h" className="row" style={{ gap: 8 }}>
                <Icon name="doc" />
                Case summary
              </h2>
              {/* Built by app logic from records, not by an AI model, in both modes. */}
              <span className="muted" style={{ fontSize: 12 }}>
                {c.untracked
                  ? 'Record-based summary from the AWS case and shipment records'
                  : 'Record-based summary from the demo tracking, carrier and policy records. Check before approving.'}
              </span>
            </div>
            <div className="blk">
              <h4>Situation</h4>
              <div className="body">{c.summary.situation}</div>
            </div>
            <div className="blk">
              <h4>Facts</h4>
              <div className="body">
                <ul className="facts">
                  {c.summary.facts.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="blk">
              <h4>Policy check</h4>
              <div className="body">
                <div style={{ fontWeight: 550 }}>{c.summary.policy.title}</div>
                <div>{c.summary.policy.outcome}</div>
                <div className="policy-src">{c.summary.policy.sourceLabel}</div>
              </div>
            </div>
            <div className="blk">
              <h4>Recommended action</h4>
              <div className="body">
                <div>{c.summary.recommended}</div>
                <CaseActionCard
                  key={c.action?.id ?? 'none'}
                  c={c}
                  ui={ui}
                  setUi={setUi}
                  onApprove={approve}
                  onRequest={() => void request()}
                  onReject={() => setModal('reject')}
                />
              </div>
            </div>
          </section>
          <section className="card" aria-labelledby="wf-h">
            <div className="card-head">
              <h2 id="wf-h">{c.workflow.label} workflow</h2>
              <span className="muted" style={{ fontSize: 12 }}>
                Step {c.workflow.step + 1} of {c.workflow.steps.length}
              </span>
            </div>
            <div className="card-pad">
              <WorkflowStepper label={c.workflow.label} steps={c.workflow.steps} step={c.workflow.step} />
            </div>
          </section>
          {!c.untracked && <NotesCard c={c} onAdd={async (text) => apply(await cmds.note.run({ caseId, text }), 'Note added')} />}
          <TrackingTimeline s={s} events={ev.data} error={ev.error} onRetry={() => void ev.refetch()} />
        </div>
        <div className="stack" style={{ minWidth: 0 }}>
          {c.untracked ? (
            <section className="card card-pad" aria-labelledby="own-h">
              <h2 id="own-h" className="sub-h">
                Ownership and SLA
              </h2>
              <p className="muted" style={{ marginTop: 6 }}>
                Assignment, priority and SLA aren’t recorded by the AWS backend, so they aren’t shown or editable here.
              </p>
            </section>
          ) : (
            <AssignmentCard
              key={c.assignee?.id ?? 'none'}
              c={c}
              onAssign={async (id, name) => {
                const r = await cmds.assign.run({ caseId, assigneeId: id });
                if (!r.ok) toast(r.error.message);
                else apply(r, id ? `Assigned to ${name}` : 'Case unassigned');
              }}
            />
          )}
          <section className="card" aria-labelledby="cu-h">
            <div className="card-head">
              <h2 id="cu-h">Customer</h2>
              {c.untracked ? (
                <span className="pill plain">Sentiment not tracked</span>
              ) : (
                <StatusPill kind="sentiment" value={c.sentiment} />
              )}
            </div>
            <div className="card-pad">
              <dl className="dl">
                <dt>Name</dt>
                <dd>{c.customer.name}</dd>
                <dt>Email</dt>
                <dd className="mono" style={{ fontSize: 12.5 }}>
                  {c.customer.email}
                </dd>
                <dt>Phone</dt>
                <dd className="mono" style={{ fontSize: 12.5 }}>
                  {c.customer.phone}
                </dd>
                <dt>Prefers</dt>
                <dd>{c.customer.channel}</dd>
                {s.customerRef && (
                  <>
                    <dt>Reference</dt>
                    <dd className="mono" style={{ fontSize: 12.5 }}>
                      {s.customerRef}
                    </dd>
                  </>
                )}
                <dt>Route</dt>
                <dd>
                  {s.origin} → {s.destination}
                </dd>
                <dt>Service</dt>
                <dd>
                  {svcName(s)}, due {s.expectedDelivery ? fmt.d(s.expectedDelivery) : 'date not provided'}
                </dd>
                <dt>Carrier</dt>
                <dd>{s.carrierName || 'Not provided'}</dd>
                <dt>Shipment</dt>
                <dd>
                  {s.backendStatus ? <span className="pill plain">{statusText(s.backendStatus)}</span> : null}{' '}
                  <StatusPill kind="risk" value={s.slaRisk} />
                </dd>
                {s.lastScanAt && (
                  <>
                    <dt>Last scan</dt>
                    <dd>
                      {fmt.dt(s.lastScanAt)}
                      {s.lastLocation && s.lastLocation !== 'Not provided' ? `, ${s.lastLocation}` : ''}
                    </dd>
                  </>
                )}
                {s.pod && (
                  <>
                    <dt>Proof of delivery</dt>
                    <dd>{podText(s.pod)}</dd>
                  </>
                )}
              </dl>
              <p className="faint" style={{ fontSize: 11.5, marginTop: 10 }}>
                {c.untracked
                  ? 'Shipment details from the AWS shipment record. Delivery risk is worked out from the expected delivery date and scans.'
                  : 'Sentiment is a supporting signal. It doesn’t set priority. Contact details are masked.'}
              </p>
            </div>
          </section>
          {!c.untracked && <AttachmentsCard c={c} />}
          {c.auditUnavailable ? (
            <div className="notice" role="note">
              <Icon name="info" />
              <span>
                Audit history needs the staff case-detail route (GET /staff/cases/{'{caseId}'}), which isn’t deployed. This case comes from
                the staff case list.
              </span>
            </div>
          ) : (
            <AuditTimeline audit={c.audit} />
          )}
        </div>
      </div>
      {modal === 'escalate' && (
        <EscalateModal
          c={c}
          onClose={() => setModal(null)}
          onSubmit={async (v) => apply(await cmds.escalate.run({ caseId, reason: v.reason }), `${caseId} escalated to team lead`)}
        />
      )}
      {modal === 'resolve' && (
        <ResolveModal
          c={c}
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            const r = apply(await cmds.resolve.run({ caseId, code: v.code as never, note: v.note }), `${caseId} resolved`);
            if (r.ok) setUi({});
            return r;
          }}
        />
      )}
      {modal === 'reopen' && (
        <ReopenModal
          c={c}
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            const r = apply(await cmds.reopen.run({ caseId, reason: v.reason }), `${caseId} reopened`);
            if (r.ok) setUi({});
            return r;
          }}
        />
      )}
      {modal === 'reject' && (
        <RejectModal
          c={c}
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            const r = apply(await cmds.reject.run({ caseId, reason: v.reason }), 'Action rejected');
            if (r.ok) setUi({});
            return r;
          }}
        />
      )}
    </>
  );
}

function Crumbs({ caseId }: { caseId: string }) {
  return (
    <div className="crumbs">
      <Link href="/ops/cases">Cases</Link>
      <span>/</span>
      <span className="mono">{caseId}</span>
    </div>
  );
}
