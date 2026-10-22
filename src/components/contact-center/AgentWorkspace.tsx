'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Spark } from '@/components/analytics/Charts';
import { Icon } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';
import { StatusPill } from '@/components/ui/Pill';
import { Prov } from '@/components/ui/Prov';
import { Since } from '@/components/ui/LiveTime';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, StateFor } from '@/components/ui/States';
import { invalidateDynamic, queryKey, useApiQuery } from '@/hooks/useApi';
import { call } from '@/lib/api/client';
import type { Params, Response } from '@/lib/api/contracts';
import type { EndpointName } from '@/lib/api/endpoints';
import type { ApiResult, ResultMeta } from '@/lib/api/result';
import { humanIntent } from '@/lib/domain/intents';
import { DISPOSITIONS, QUICK_CONNECTS } from '@/lib/domain/rules';
import { svcName } from '@/lib/domain/shipments';
import { statusMap, typeLabel } from '@/lib/domain/status-maps';
import type { AgentStatus, ContactLite, ContactView } from '@/lib/domain/types';
import { IDENTITY_STEP_INDEX, guideFor } from '@/lib/domain/workflows';
import { fmt } from '@/lib/utilities/time';
import { wrapUpSchema } from '@/lib/validation/forms';
import { useSession } from '@/providers/SessionProvider';
import { toast } from '@/stores/toast-store';
import { useUi } from '@/stores/ui-store';

const NO_STEPS: number[] = [];

type Notice = { tone: 'ok' | 'warn' | 'bad' | 'info'; text: string; meta?: ResultMeta } | null;

function QueueList({ list, selected, onSelect }: { list: ContactLite[]; selected: string | null; onSelect: (id: string) => void }) {
  if (!list.length) return <EmptyState title="Queue is empty" body="No calls or chats are waiting." icon="headset" />;
  return (
    <ul className="q-list">
      {list.map((c) => {
        const since = c.state === 'QUEUED' ? c.queuedAt : (c.connectedAt ?? c.queuedAt);
        return (
          <li key={c.contactId}>
            <button type="button" className="q-item" aria-current={selected === c.contactId} onClick={() => onSelect(c.contactId)}>
              <span className={`q-ch ${c.channel === 'VOICE' ? 'voice' : 'chat'}`}>
                <Icon name={c.channel === 'VOICE' ? 'phone' : 'chat'} />
              </span>
              <span className="q-main">
                <span className="q-top">
                  <b>{c.customerName}</b>
                  <span className="num q-time">
                    <Since since={since} className="num" />
                  </span>
                </span>
                <span className="q-sub">
                  {humanIntent(c.intent)} · <span className="mono">{c.shipmentId}</span>
                </span>
                <span className="q-tags">
                  <StatusPill kind="contact" value={c.state} />
                  <span
                    className={`sent-dot ${c.sentiment.label}`}
                    title={`Sentiment ${c.sentiment.label.toLowerCase()} (${c.sentiment.score})`}
                  />
                  <span className="faint">
                    {c.sentiment.label === 'NEGATIVE' ? 'Frustrated' : c.sentiment.label === 'POSITIVE' ? 'Positive' : 'Neutral'}
                  </span>
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function ContactControls({
  ct,
  run,
  onTransfer,
  onCallback,
}: {
  ct: ContactView;
  run: Runner;
  onTransfer: () => void;
  onCallback: () => void;
}) {
  if (ct.state === 'QUEUED')
    return (
      <button className="btn btn-primary" type="button" onClick={() => void run('acceptContact', {}, `Connected to ${ct.customer.name}`)}>
        <Icon name={ct.channel === 'VOICE' ? 'phone' : 'chat'} />
        Accept {ct.channel === 'VOICE' ? 'call' : 'chat'}
      </button>
    );
  if (ct.state === 'ACW') return null;
  const v = ct.channel === 'VOICE';
  const held = ct.state === 'ON_HOLD';
  return (
    <>
      {v && (
        <button
          className="btn btn-sm"
          type="button"
          onClick={() => void run('holdContact', { hold: !held }, held ? 'Call resumed' : 'Customer on hold')}
        >
          <Icon name={held ? 'play' : 'pause'} />
          {held ? 'Resume' : 'Hold'}
        </button>
      )}
      <button className="btn btn-sm" type="button" onClick={onTransfer}>
        <Icon name="transfer" />
        Transfer
      </button>
      <button className="btn btn-sm" type="button" onClick={onCallback}>
        <Icon name="calendar" />
        Callback
      </button>
      <button
        className="btn btn-sm btn-danger"
        type="button"
        onClick={() => void run('endContact', {}, 'Contact ended. Complete after-call work.')}
      >
        <Icon name={v ? 'phoneOff' : 'x'} />
        End {v ? 'call' : 'chat'}
      </button>
    </>
  );
}

function Transcript({ ct }: { ct: ContactView }) {
  const who: Record<string, [string, string]> = {
    BOT: ['Lex bot', 'bot'],
    CUSTOMER: [ct.customer.name.split(' ')[0]!, 'cust'],
    AGENT: ['You', 'agent'],
    SYSTEM: ['System', 'bot'],
  };
  return (
    <ol className="transcript">
      {ct.transcript.map((u, i) => {
        const [n, cls] = who[u.speaker] ?? ['System', 'bot'];
        return (
          <li key={`${u.at}-${i}`} className={`utt ${cls}`}>
            <div className="utt-meta">
              <b>{u.speaker === 'AGENT' && ct.agentName ? ct.agentName.split(' ')[0] : n}</b>
              <span className="num">{fmt.t(u.at)}</span>
              {u.sentiment && <span className={`sent ${u.sentiment.label}`}>{statusMap.sentimentC[u.sentiment.label].label}</span>}
            </div>
            <p>{u.text}</p>
          </li>
        );
      })}
    </ol>
  );
}

function WrapUpForm({ ct, onDone }: { ct: ContactView; onDone: (r: ApiResult<Response<'completeWrapUp'>>) => void }) {
  const defaultDisposition = ct.callback ? 'Callback required' : DISPOSITIONS[0];
  const form = useForm({
    resolver: zodResolver(wrapUpSchema),
    defaultValues: { disposition: defaultDisposition, caseId: ct.handoff.caseId ?? '', note: '' },
  });
  return (
    <form
      className="wrap card-pad stack"
      style={{ gap: 12 }}
      noValidate
      onSubmit={form.handleSubmit(async (v) => {
        const r = await call('completeWrapUp', {
          contactId: ct.contactId,
          disposition: v.disposition,
          caseId: v.caseId || undefined,
          note: v.note.trim() || undefined,
        });
        if (!r.ok) form.setError('root', { message: r.error.message });
        onDone(r);
      })}
    >
      <div>
        <h3 style={{ fontSize: 15, fontWeight: 600 }}>After-call work</h3>
        <p className="muted" style={{ fontSize: 13 }}>
          Record the outcome before taking the next contact.
          {ct.callback ? ` Callback arranged for ${fmt.dtShort(ct.callback.requestedFor)}.` : ''}
        </p>
      </div>
      <div className="mini-form">
        <div className="field" style={{ gridColumn: 'span 2' }}>
          <label htmlFor="wu-d">Disposition</label>
          <select className="select" id="wu-d" {...form.register('disposition')}>
            {DISPOSITIONS.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </div>
        <div className="field" style={{ gridColumn: 'span 2' }}>
          <label htmlFor="wu-c">Link to case</label>
          <select className="select" id="wu-c" {...form.register('caseId')}>
            <option value="">No case</option>
            {ct.cases.map((c) => (
              <option key={c.caseId} value={c.caseId}>
                {c.caseId} · {typeLabel[c.type]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="wu-n">Note</label>
        <textarea
          className="textarea"
          id="wu-n"
          placeholder="What was agreed with the customer"
          maxLength={1000}
          {...form.register('note')}
        />
      </div>
      <div className="row">
        <button className="btn btn-primary" type="submit" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting ? <span className="spin" /> : null}Complete wrap-up
        </button>
        <span className="error-text" id="wu-err" aria-live="polite">
          {form.formState.errors.root?.message}
        </span>
      </div>
    </form>
  );
}

function TransferModal({
  ct,
  onClose,
  onDone,
}: {
  ct: ContactView;
  onClose: () => void;
  onDone: (target: string, r: ApiResult<Response<'transferContact'>>) => void;
}) {
  const [target, setTarget] = useState<string>(QUICK_CONNECTS[0]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await call('transferContact', { contactId: ct.contactId, target });
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    onDone(target, r);
  };
  return (
    <Modal onClose={onClose} labelledBy="tr-h">
      <form onSubmit={submit}>
        <div className="mb">
          <div>
            <h2 id="tr-h" style={{ fontSize: 16, fontWeight: 600 }}>
              Transfer {ct.channel === 'VOICE' ? 'call' : 'chat'}
            </h2>
            <p className="muted" style={{ marginTop: 4 }}>
              Quick connects from Amazon Connect. The AI handoff summary goes with the contact.
            </p>
          </div>
          <fieldset className="stack" style={{ gap: 6, border: 0, padding: 0, margin: 0 }}>
            <legend className="sr">Transfer to</legend>
            {QUICK_CONNECTS.map((q) => (
              <label key={q} className="opt wide">
                <input type="radio" name="tq" value={q} checked={target === q} onChange={() => setTarget(q)} />
                <span>{q}</span>
              </label>
            ))}
          </fieldset>
          <div className="notice warn">
            <Icon name="flask" />
            <span>Amazon Connect isn’t connected. The transfer is recorded in demo mode only. No call or chat moves.</span>
          </div>
          {err && (
            <p className="error-text" role="alert">
              {err}
            </p>
          )}
        </div>
        <div className="mf">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? <span className="spin" /> : null}Request transfer
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CallbackModal({
  ct,
  onClose,
  onDone,
}: {
  ct: ContactView;
  onClose: () => void;
  onDone: (r: ApiResult<Response<'requestCallback'>>) => void;
}) {
  const [when, setWhen] = useState<'ASAP' | 'IN_1H' | 'TOMORROW_AM'>('IN_1H');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await call('requestCallback', { contactId: ct.contactId, when, note: note.trim() || undefined });
    setBusy(false);
    if (!r.ok) return setErr(r.error.message);
    onDone(r);
  };
  const opts: [typeof when, string][] = [
    ['ASAP', 'As soon as possible (about 15 min)'],
    ['IN_1H', 'In about 1 hour'],
    ['TOMORROW_AM', 'Tomorrow at 9am'],
  ];
  return (
    <Modal onClose={onClose} labelledBy="cb-h">
      <form onSubmit={submit}>
        <div className="mb">
          <div>
            <h2 id="cb-h" style={{ fontSize: 16, fontWeight: 600 }}>
              Arrange a callback
            </h2>
            <p className="muted" style={{ marginTop: 4 }}>
              The contact ends now and a callback is queued to {ct.customer.phone}. Complete after-call work next.
            </p>
          </div>
          <fieldset className="stack" style={{ gap: 6, border: 0, padding: 0, margin: 0 }}>
            <legend className="sr">When</legend>
            {opts.map(([v, l]) => (
              <label key={v} className="opt wide">
                <input type="radio" name="cbw" value={v} checked={when === v} onChange={() => setWhen(v)} />
                <span>{l}</span>
              </label>
            ))}
          </fieldset>
          <div className="field">
            <label htmlFor="cb-n">Note (optional)</label>
            <input className="input" id="cb-n" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          </div>
          <div className="notice warn">
            <Icon name="flask" />
            <span>Simulated. No outbound call is placed.</span>
          </div>
          {err && (
            <p className="error-text" role="alert">
              {err}
            </p>
          )}
        </div>
        <div className="mf">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? <span className="spin" /> : null}Arrange callback
          </button>
        </div>
      </form>
    </Modal>
  );
}

type Runner = <N extends EndpointName>(name: N, params: Omit<Params<N>, 'contactId'>, okText: string | null) => Promise<void>;

function ContactPanel({ id, onFlash }: { id: string; onFlash: (text: string) => void }) {
  const qc = useQueryClient();
  const { can } = useSession();
  const q = useApiQuery('getContact', { contactId: id });
  const [notice, setNotice] = useState<Notice>(null);
  const [modal, setModal] = useState<null | 'transfer' | 'callback'>(null);
  const [reply, setReply] = useState('');
  // Select the stable map, not `guide[id] ?? []`: a fresh array each render would loop the store subscription.
  const guideMap = useUi((s) => s.agent.guide);
  const guide = guideMap[id] ?? NO_STEPS;
  const setAgent = useUi((s) => s.setAgent);
  const body = useRef<HTMLDivElement>(null);
  const ct = q.data;
  useEffect(() => {
    if (body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [ct?.transcript.length]);

  if (q.error)
    return (
      <section className="card convo" id="ag-main" aria-label="Active contact">
        <StateFor error={q.error} what="this contact" onRetry={() => void q.refetch()} />
      </section>
    );
  if (!ct)
    return (
      <section className="card convo" id="ag-main" aria-label="Active contact">
        <div className="card-pad">
          <Skeleton h={22} w="40%" />
          <Skeleton h={200} style={{ marginTop: 14 }} />
        </div>
      </section>
    );

  const afterCommand = (r: ApiResult<unknown>, okText: string | null) => {
    if (!r.ok) {
      setNotice({
        tone: r.error.code === 'TIMEOUT' ? 'warn' : 'bad',
        text: `${r.error.message}${r.error.code === 'TIMEOUT' ? ' The result is unknown, so nothing is shown as done.' : ''}`,
      });
      return;
    }
    const data = r.data as Partial<ContactView>;
    if (data && 'transcript' in data) qc.setQueryData(queryKey('getContact', { contactId: id }), data);
    setNotice(okText ? { tone: 'ok', text: okText, meta: r.meta } : null);
    void invalidateDynamic(qc);
  };
  const run: Runner = async (name, params, okText) => {
    const r = await call(name, { contactId: id, ...params } as Params<typeof name>);
    afterCommand(r, okText);
  };
  const caseCommand = async <N extends 'approveAction' | 'requestApproval' | 'escalateCase' | 'createInvestigation'>(
    name: N,
    params: Params<N>,
    okText: (d: Response<N>) => string,
  ) => {
    const r = await call(name, params);
    if (!r.ok) {
      setNotice({
        tone: r.error.code === 'TIMEOUT' ? 'warn' : 'bad',
        text: r.error.code === 'FORBIDDEN' ? r.error.message : `${r.error.message} Nothing was changed.`,
      });
      return;
    }
    await qc.invalidateQueries({ queryKey: queryKey('getContact', { contactId: id }) });
    void invalidateDynamic(qc);
    setNotice({ tone: 'ok', text: okText(r.data), meta: r.meta });
    toast(okText(r.data), r.meta);
  };

  const s = ct.shipment;
  const live = ['CONNECTED', 'ON_HOLD'].includes(ct.state);
  const h = ct.handoff;
  const since = ct.state === 'QUEUED' ? ct.queuedAt : (ct.connectedAt ?? ct.queuedAt);
  const cs = ct.cases.find((c) => c.caseId === h.caseId);
  const pending = !!cs?.action && ['proposed', 'awaiting'].includes(cs.action.state);
  const high = pending && cs!.action!.risk === 'high';
  const steps = guideFor(h.workflowType);
  const idOk = guide.includes(IDENTITY_STEP_INDEX);
  const needsId = pending && cs!.action!.tool === 'applyAddressChange';
  const toggleGuide = (i: number, on: boolean) => {
    const g = useUi.getState().agent.guide;
    const cur = g[id] ?? [];
    setAgent({ guide: { ...g, [id]: on ? [...new Set([...cur, i])] : cur.filter((x) => x !== i) } });
  };
  const sendReply = async (e: FormEvent) => {
    e.preventDefault();
    const v = reply.trim();
    if (!v) return;
    setReply('');
    await run('sendChatMessage', { text: v }, null);
  };

  return (
    <>
      <section className="card convo" id="ag-main" aria-label="Active contact">
        <div className="convo-head">
          <div style={{ minWidth: 0 }}>
            <div className="row" style={{ gap: 8 }}>
              <h2 style={{ fontSize: 17, fontWeight: 650 }}>{ct.customer.name}</h2>
              <StatusPill kind="contact" value={ct.state} />
            </div>
            <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
              {ct.channel === 'VOICE' ? 'Call' : 'Chat'} · <span className="mono">{ct.contactId}</span> · {ct.queue} ·{' '}
              {ct.state === 'QUEUED' ? 'waiting' : ct.state === 'ACW' ? 'ended' : 'connected'}{' '}
              {ct.state !== 'ACW' && <Since since={since} />}
            </div>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <ContactControls ct={ct} run={run} onTransfer={() => setModal('transfer')} onCallback={() => setModal('callback')} />
          </div>
        </div>
        {notice && (
          <div className={`notice ${notice.tone}`} style={{ margin: '12px 16px 0' }} role="status">
            <Icon name={notice.tone === 'ok' ? 'check' : notice.tone === 'warn' ? 'hourglass' : notice.tone === 'bad' ? 'alert' : 'info'} />
            <span>{notice.text}</span>
            {notice.meta && <Prov meta={notice.meta} />}
          </div>
        )}
        <div className="convo-body" ref={body}>
          <div className="eyebrow" style={{ padding: '0 0 8px' }}>
            {ct.channel === 'VOICE' ? 'Contact Lens transcript · simulated' : 'Chat transcript · simulated'}
          </div>
          <Transcript ct={ct} />
        </div>
        {ct.state === 'ACW' ? (
          <WrapUpForm
            key={ct.contactId}
            ct={ct}
            onDone={(r) => {
              if (!r.ok) return;
              toast('Wrap-up saved', r.meta);
              setAgent({ selected: null });
              void invalidateDynamic(qc);
            }}
          />
        ) : ct.channel === 'CHAT' ? (
          <form className="as-form convo-foot" onSubmit={sendReply}>
            <label htmlFor="ag-msg" className="sr">
              Reply to customer
            </label>
            <input
              className="input"
              id="ag-msg"
              placeholder={live ? `Reply to ${ct.customer.name.split(' ')[0]}` : 'Accept the chat to reply'}
              disabled={!live || ct.state === 'ON_HOLD'}
              maxLength={500}
              autoComplete="off"
              value={reply}
              onChange={(e) => setReply(e.target.value)}
            />
            <button className="btn btn-primary" type="submit" aria-label="Send" disabled={!live}>
              <Icon name="send" />
            </button>
          </form>
        ) : (
          <div className="convo-foot faint" style={{ fontSize: 12.5 }}>
            {live
              ? 'Live transcription would stream here from Contact Lens. It isn’t connected in demo mode.'
              : 'Accept the call to connect.'}
          </div>
        )}
      </section>
      <aside className="ctx stack" id="ag-ctx" aria-label="Contact context">
        <section className="card">
          <div className="card-head">
            <h2 className="row" style={{ gap: 8 }}>
              <Icon name="spark" />
              AI handoff summary
            </h2>
            <span className="pill warn plain">{h.reason}</span>
          </div>
          <div className="card-pad stack" style={{ gap: 10, fontSize: 13 }}>
            <div>
              <div className="k">Customer wants</div>
              <div>{h.goal}</div>
            </div>
            <div>
              <div className="k">Bot already did</div>
              <ul className="facts">
                {h.botActions.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>
            <div>
              <div className="k">Suggested next step</div>
              <div>{h.nextStep}</div>
              <div className="policy-src">
                {h.policy.sourceLabel} · {h.workflowLabel} workflow
              </div>
            </div>
            <div className="notice">
              <Icon name="info" />
              <span>{h.tone}</span>
            </div>
            <p className="faint" style={{ fontSize: 11.5 }}>
              Summary generated by demo rules, not an AI model.
            </p>
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Step-by-step guide</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              {guide.length} of {steps.length}
            </span>
          </div>
          <ol className="guide">
            {steps.map((g, i) => (
              <li key={g}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={guide.includes(i)}
                    disabled={!(live || ct.state === 'ACW')}
                    onChange={(e) => toggleGuide(i, e.target.checked)}
                  />
                  <span>{g}</span>
                </label>
                {i === IDENTITY_STEP_INDEX && (
                  <span className="faint idv">
                    <Icon name="idcard" />
                    {ct.customer.name} · postcode {s.address?.postcode ?? '—'} · mobile {ct.customer.phone.slice(-3)}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Human actions</h2>
            {!(live || ct.state === 'ACW') && (
              <span className="muted" style={{ fontSize: 12 }}>
                Accept first
              </span>
            )}
          </div>
          <div className="card-pad stack" style={{ gap: 10 }}>
            {cs ? (
              <>
                <div className="spread">
                  <span>
                    <span className="mono" style={{ fontWeight: 500 }}>
                      {cs.caseId}
                    </span>{' '}
                    <StatusPill kind="case" value={cs.status} />
                  </span>
                  <Link className="btn btn-sm" href={`/ops/cases/${cs.caseId}`}>
                    Open case
                  </Link>
                </div>
                {pending && (
                  <div className="sec action">
                    <div className="sec-b">
                      <div className="act-label">{cs.action!.label}</div>
                      <div className="act-tool">{high ? 'High risk · Operations Lead approval' : 'Low risk'}</div>
                      <div className="row" style={{ marginTop: 8 }}>
                        {!high || can('actions.approve.high') ? (
                          <>
                            <button
                              className="btn btn-primary btn-sm"
                              type="button"
                              disabled={!live || (needsId && !idOk)}
                              onClick={() =>
                                void caseCommand(
                                  'approveAction',
                                  { caseId: cs.caseId, verified: idOk },
                                  () => 'Action approved and completed',
                                )
                              }
                            >
                              <Icon name="check" />
                              Approve
                            </button>
                            {needsId && !idOk && (
                              <span className="faint" style={{ fontSize: 12 }}>
                                Verify identity in the guide first
                              </span>
                            )}
                          </>
                        ) : cs.action!.state === 'awaiting' ? (
                          <span className="faint" style={{ fontSize: 12.5 }}>
                            Waiting for an Operations Lead
                          </span>
                        ) : (
                          <button
                            className="btn btn-primary btn-sm"
                            type="button"
                            disabled={!live}
                            onClick={() =>
                              void caseCommand('requestApproval', { caseId: cs.caseId }, () => 'Approval requested from an Operations Lead')
                            }
                          >
                            <Icon name="shield" />
                            Request lead approval
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
                <button
                  className="btn btn-sm btn-danger"
                  type="button"
                  disabled={!live || cs.status === 'ESCALATED'}
                  onClick={() =>
                    void caseCommand(
                      'escalateCase',
                      { caseId: cs.caseId, reason: `Escalated during contact ${ct.contactId}` },
                      (x) => `${x.caseId} escalated to team lead`,
                    )
                  }
                >
                  <Icon name="up" />
                  Escalate case
                </button>
              </>
            ) : (
              <>
                <p style={{ fontSize: 13 }}>No open {h.workflowLabel.toLowerCase()} case for this shipment.</p>
                <button
                  className="btn btn-primary btn-sm"
                  type="button"
                  disabled={!live}
                  onClick={() =>
                    void caseCommand('createInvestigation', { shipmentId: ct.shipmentId, type: h.workflowType, reason: h.goal }, (x) =>
                      x.existing ? `${x.caseId} was already open` : `Case ${x.caseId} created`,
                    )
                  }
                >
                  <Icon name="note" />
                  Create {h.workflowLabel.toLowerCase()} case
                </button>
              </>
            )}
            <p className="faint" style={{ fontSize: 11.5 }}>
              Actions call the same case API as the console. In demo mode results are simulated.
            </p>
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Shipment</h2>
            <StatusPill kind="risk" value={s.slaRisk} />
          </div>
          <div className="card-pad">
            <div className="spread">
              <span className="mono" style={{ fontWeight: 500 }}>
                {s.shipmentId}
              </span>
              <StatusPill kind="ship" value={s.status} />
            </div>
            <dl className="dl" style={{ marginTop: 10 }}>
              <dt>Route</dt>
              <dd>
                {s.origin} → {s.destination}
              </dd>
              <dt>Service</dt>
              <dd>
                {svcName(s)}, due {fmt.d(s.expectedDelivery)}
              </dd>
              <dt>Last scan</dt>
              <dd>
                {fmt.dtShort(s.lastScanAt)}, {s.lastLocation}
              </dd>
              {s.scanGap.level !== 'na' && (
                <>
                  <dt>Scan gap</dt>
                  <dd>
                    {s.scanGap.hours}h of {s.scanGap.thresholdHours}h
                  </dd>
                </>
              )}
              <dt>Carrier</dt>
              <dd>
                <StatusPill kind="carrier" value={s.carrier.status} plain /> <span className="faint">{s.carrierName}</span>
              </dd>
            </dl>
            <Link className="btn btn-sm" style={{ marginTop: 12 }} href={`/track/${s.shipmentId}`}>
              <Icon name="box" />
              Customer tracking view
            </Link>
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Lex intent</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              {ct.lex.bot} {ct.lex.version} · simulated
            </span>
          </div>
          <div className="card-pad">
            <div className="spread">
              <b>{humanIntent(ct.lex.intent)}</b>
              <span className="num muted">{Math.round(ct.lex.confidence * 100)}%</span>
            </div>
            <div className="meter">
              <i style={{ width: `${ct.lex.confidence * 100}%` }} />
            </div>
            <dl className="dl" style={{ marginTop: 10 }}>
              {Object.entries(ct.lex.slots).map(([k, v]) => (
                <div key={k} style={{ display: 'contents' }}>
                  <dt>{humanIntent(k)}</dt>
                  <dd className="mono" style={{ fontSize: 12.5 }}>
                    {v}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Sentiment</h2>
            <StatusPill kind="sentimentC" value={ct.sentiment.label} />
          </div>
          <div className="card-pad">
            <div className="spread" style={{ fontSize: 13 }}>
              <span className="muted">Comprehend score</span>
              <b className="num">
                {ct.sentiment.score > 0 ? '+' : ''}
                {ct.sentiment.score}
              </b>
            </div>
            <Spark vals={ct.sentimentTrend} />
            <p className="faint" style={{ fontSize: 11.5, marginTop: 6 }}>
              Per customer turn, simulated. A supporting signal, not a routing decision.
            </p>
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Contact history</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              {ct.contactId}
            </span>
          </div>
          <div className="card-pad">
            <ul className="ch-list">
              {ct.history
                .slice()
                .reverse()
                .map((e, i) => (
                  <li key={`${e.at}-${i}`}>
                    <span>
                      {e.event
                        .replace(/_/g, ' ')
                        .toLowerCase()
                        .replace(/^\w/, (m) => m.toUpperCase())}
                      {e.detail ? `: ${e.detail}` : ''}
                    </span>
                    <span className="meta num">{fmt.t(e.at)}</span>
                    <span className="meta">{e.by}</span>
                  </li>
                ))}
            </ul>
          </div>
        </section>
      </aside>
      {modal === 'transfer' && (
        <TransferModal
          ct={ct}
          onClose={() => setModal(null)}
          onDone={(target, r) => {
            setModal(null);
            toast(`Transfer to ${target} requested`, r.meta);
            setAgent({ selected: null });
            onFlash(
              `Transfer of ${ct.contactId} to ${target} recorded in demo mode. No call or chat was moved because Amazon Connect isn’t connected.`,
            );
            void invalidateDynamic(qc);
          }}
        />
      )}
      {modal === 'callback' && (
        <CallbackModal
          ct={ct}
          onClose={() => setModal(null)}
          onDone={(r) => {
            setModal(null);
            afterCommand(
              r,
              `Callback arranged for ${r.ok && r.data.callback ? fmt.dtShort(r.data.callback.requestedFor) : 'later'}. Complete after-call work.`,
            );
            if (r.ok) toast('Callback arranged', r.meta);
          }}
        />
      )}
    </>
  );
}

function RecentContacts() {
  const q = useApiQuery('getContactHistory', {});
  if (!q.data?.length) return null;
  return (
    <section className="card" style={{ marginTop: 14 }} aria-labelledby="rc-h">
      <div className="card-head">
        <h2 id="rc-h">Recently handled</h2>
        <span className="muted" style={{ fontSize: 12 }}>
          Ended and transferred contacts (simulated)
        </span>
      </div>
      <div className="tbl-wrap">
        <table className="tbl static">
          <thead>
            <tr>
              <th>Contact</th>
              <th>Customer</th>
              <th>Shipment</th>
              <th>Agent</th>
              <th>Outcome</th>
              <th>Ended</th>
            </tr>
          </thead>
          <tbody>
            {q.data.slice(0, 8).map((c) => (
              <tr key={c.contactId}>
                <td className="mono" style={{ fontSize: 12.5 }}>
                  {c.contactId} <span className="faint">{c.channel === 'VOICE' ? 'Call' : 'Chat'}</span>
                </td>
                <td>{c.customerName}</td>
                <td className="mono" style={{ fontSize: 12.5 }}>
                  {c.shipmentId}
                </td>
                <td>{c.agent ?? '—'}</td>
                <td>{c.state === 'TRANSFERRED' ? `Transferred to ${c.transferTarget}` : (c.disposition ?? 'Ended')}</td>
                <td className="num muted">{c.endedAt ? fmt.dtShort(c.endedAt) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function AgentWorkspace() {
  const qc = useQueryClient();
  const list = useApiQuery('listContacts', {}, { refetchInterval: 15_000 });
  const status = useApiQuery('getAgentStatus', {});
  const selected = useUi((s) => s.agent.selected);
  const flash = useUi((s) => s.agent.flash);
  const setAgent = useUi((s) => s.setAgent);
  const items = list.data;
  useEffect(() => {
    if (items && !items.some((c) => c.contactId === selected))
      setAgent({ selected: (items.find((c) => c.state !== 'QUEUED') ?? items[0])?.contactId ?? null });
  }, [items, selected, setAgent]);

  if (list.error)
    return (
      <div className="card">
        <StateFor error={list.error} what="the contact queue" onRetry={() => void list.refetch()} />
      </div>
    );
  if (!items)
    return (
      <div className="agent-grid">
        {[1, 2, 3].map((i) => (
          <div key={i} className="card card-pad">
            <Skeleton h={300} />
          </div>
        ))}
      </div>
    );
  const q = items.filter((c) => c.state === 'QUEUED');
  const longest = q.length ? Math.min(...q.map((c) => Date.parse(c.queuedAt))) : null;
  const st: AgentStatus = status.data?.status ?? 'Available';
  const changeStatus = async (v: AgentStatus) => {
    const r = await call('setAgentStatus', { status: v });
    if (r.ok) {
      qc.setQueryData(queryKey('getAgentStatus', {}), r.data);
      toast(`Status set to ${v}`, r.meta);
    } else toast(r.error.message);
  };
  return (
    <>
      <div className="card agent-bar">
        <div className="row" style={{ gap: 12 }}>
          <label className="row" style={{ gap: 8 }} htmlFor="ag-status">
            <span className="muted" style={{ fontSize: 13 }}>
              Your status
            </span>
            <select
              className="select"
              id="ag-status"
              style={{ width: 'auto', height: 32 }}
              value={st}
              onChange={(e) => void changeStatus(e.target.value as AgentStatus)}
            >
              {(['Available', 'Busy', 'Offline'] as const).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <StatusPill kind="agent" value={st} />
        </div>
        <div className="row" style={{ gap: 16, fontSize: 13 }}>
          <span>
            <b className="num">{q.length}</b> <span className="muted">in queue</span>
          </span>
          {longest && (
            <span>
              <span className="muted">Longest wait</span> <Since since={longest} />
            </span>
          )}
          <span className="prov sim" title="Amazon Connect Streams (CCP) is not connected. Calls and chats are simulated.">
            <Icon name="flask" />
            CCP not connected
          </span>
        </div>
      </div>
      {flash && (
        <div className="notice ok" style={{ marginTop: 12 }} role="status">
          <Icon name="flask" />
          <span>{flash}</span>
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => setAgent({ flash: null })}>
            Dismiss
          </button>
        </div>
      )}
      {st === 'Offline' && (
        <div className="notice warn" style={{ marginTop: 12 }}>
          <Icon name="info" />
          <span>You’re offline. Set your status to Available to accept new contacts.</span>
        </div>
      )}
      <div className="agent-grid">
        <aside className="card queue" aria-label="Contact queue">
          <div className="card-head">
            <h2>Queue</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              Parcel Support
            </span>
          </div>
          <div id="ag-queue">
            <QueueList list={items} selected={selected} onSelect={(id) => setAgent({ selected: id, flash: null })} />
          </div>
        </aside>
        {selected ? (
          <ContactPanel key={selected} id={selected} onFlash={(t) => setAgent({ flash: t })} />
        ) : (
          <section className="card convo" id="ag-main" aria-label="Active contact">
            <EmptyState
              title="No contacts waiting"
              body="New calls and chats appear here when the bot hands off to a person."
              icon="headset"
            />
          </section>
        )}
      </div>
      <RecentContacts />
    </>
  );
}
