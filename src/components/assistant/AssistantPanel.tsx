'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';
import { Prov } from '@/components/ui/Prov';
import { isDemoMode } from '@/lib/configuration/public';
import { statusMap } from '@/lib/domain/status-maps';
import type { ActionState, AssistantResponse, PolicyRef, ProposedAction, ShipmentView } from '@/lib/domain/types';
import { fmt } from '@/lib/utilities/time';
import { useAssistant, type ActionForm } from '@/hooks/useAssistant';
import type { AssistantMsg, DoneInfo } from '@/stores/assistant-store';

export function ActionSteps({ state }: { state: ActionState }) {
  const order: ActionState[] = ['proposed', 'approved', 'running', 'completed'];
  const idx = Math.max(0, order.indexOf(state));
  const bad = ['failed', 'timeout', 'denied'].includes(state);
  return (
    <>
      <div className="steps" aria-hidden="true">
        {order.map((s, i) => (
          <span key={s} className={bad && i >= 2 ? 'fail' : state === 'completed' || i < idx ? 'done' : i === idx && !bad ? 'on' : ''} />
        ))}
      </div>
      <div className="steps-l" aria-hidden="true">
        <span>Proposed</span>
        <span>Approved</span>
        <span>Running</span>
        <span>Done</span>
      </div>
    </>
  );
}

export function PolicyResultCard({ p, retrieval }: { p: PolicyRef; retrieval?: AssistantResponse['retrieval'] }) {
  const others = retrieval?.passages.filter((x) => x.policyId !== p.id) ?? [];
  const main = retrieval?.passages.find((x) => x.policyId === p.id);
  return (
    <div className="sec policy">
      <div className="sec-h">
        <Icon name="shield" />
        Policy check
      </div>
      <div className="sec-b">
        <div className="policy-title">{p.title}</div>
        <div style={{ marginTop: 2 }}>{p.outcome}</div>
        <div className="policy-src">{p.sourceLabel}</div>
        {main && retrieval?.engine === 'demo-rules' && (
          <div className="policy-src" title="Simulated Knowledge Base retrieval: keyword rules over the demo policy library.">
            Retrieved by demo rules · match {main.score.toFixed(2)}
          </div>
        )}
        {others.length > 0 && (
          <ul className="kb-list" aria-label="Also relevant">
            {others.map((o) => (
              <li key={o.policyId}>
                Also relevant: {o.excerpt}
                <div className="policy-src">
                  {o.source} · {o.policyId} · match {o.score.toFixed(2)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ActionInputs({
  pa,
  form,
  setForm,
  shipment,
  invalid,
}: {
  pa: ProposedAction;
  form: ActionForm;
  setForm: (f: ActionForm) => void;
  shipment: ShipmentView;
  invalid?: boolean;
}) {
  const key = pa.tool;
  const set = (k: keyof ActionForm) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  return (
    <>
      {pa.needs === 'date' && pa.options && (
        <fieldset className="opt-row">
          <legend className="sr">Choose a redelivery day</legend>
          {pa.options.map((d) => (
            <label key={d} className="opt">
              <input type="radio" name={`d-${key}`} value={d} checked={(form.date ?? pa.options![0]) === d} onChange={set('date')} />
              <span>{d === 'COLLECT' ? 'Collect from depot' : fmt.dow(d)}</span>
            </label>
          ))}
        </fieldset>
      )}
      {pa.needs === 'address' && (
        <>
          <div className="mini-form">
            <div className="field">
              <label htmlFor={`ad-u-${key}`}>Unit</label>
              <input
                className="input"
                id={`ad-u-${key}`}
                placeholder="e.g. 14"
                value={form.unit ?? ''}
                onChange={set('unit')}
                maxLength={10}
              />
            </div>
            <div className="field" style={{ gridColumn: 'span 3' }}>
              <label htmlFor={`ad-l-${key}`}>Street</label>
              <input className="input" id={`ad-l-${key}`} value={form.line ?? ''} onChange={set('line')} maxLength={120} />
            </div>
            <div className="field" style={{ gridColumn: 'span 3' }}>
              <label htmlFor={`ad-s-${key}`}>Suburb</label>
              <input className="input" id={`ad-s-${key}`} value={form.suburb ?? ''} onChange={set('suburb')} maxLength={60} />
            </div>
            <div className="field">
              <label htmlFor={`ad-p-${key}`}>Postcode</label>
              <input
                className="input"
                id={`ad-p-${key}`}
                inputMode="numeric"
                value={form.postcode ?? ''}
                onChange={set('postcode')}
                maxLength={4}
              />
            </div>
          </div>
          <p className="faint" style={{ fontSize: 12, marginTop: 6 }}>
            An agent verifies the receiver by phone before the change is applied.
          </p>
        </>
      )}
      {pa.needs === 'photos' && (
        <>
          <div className="mini-form one">
            <div className="field">
              <label htmlFor={`dm-d-${key}`}>What’s damaged?</label>
              <input
                className="input"
                id={`dm-d-${key}`}
                placeholder="e.g. Box crushed, lamp base cracked"
                value={form.description ?? ''}
                onChange={set('description')}
                maxLength={300}
              />
            </div>
            <div className="field">
              <label htmlFor={`dm-p-${key}`}>Photos (up to 5)</label>
              <input
                className="input file"
                type="file"
                id={`dm-p-${key}`}
                accept="image/*"
                multiple
                onChange={(e) =>
                  setForm({
                    ...form,
                    photos: [...(e.target.files ?? [])]
                      .slice(0, 5)
                      .map((f) => ({ name: f.name.slice(0, 120), type: f.type || 'image/jpeg', sizeKb: Math.round(f.size / 1024) })),
                  })
                }
              />
            </div>
          </div>
          <p className="faint" style={{ fontSize: 12, marginTop: 6 }}>
            Demo mode: only the file names and sizes are recorded. Photos never leave your device and nothing is uploaded to S3.
          </p>
        </>
      )}
      {pa.requiresVerification && (
        <div className="verify">
          <div className="field">
            <label htmlFor={`vp-${key}`}>Delivery postcode</label>
            <input
              className="input mono"
              id={`vp-${key}`}
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={4}
              aria-invalid={invalid}
              value={form.verifyPostcode ?? ''}
              onChange={set('verifyPostcode')}
            />
          </div>
          <p className="faint">
            To protect the receiver’s details, confirm the delivery postcode before we change anything.
            {shipment.demoVerificationHint ? ` ${shipment.demoVerificationHint}` : ''}
          </p>
        </div>
      )}
    </>
  );
}

function ProposedActionCard({
  m,
  shipment,
  onApprove,
  onDismiss,
}: {
  m: Extract<AssistantMsg, { role: 'ai' }>;
  shipment: ShipmentView;
  onApprove: (f: ActionForm) => void;
  onDismiss: () => void;
}) {
  const pa = m.res.proposedAction!;
  const addr = shipment.address;
  const [form, setForm] = useState<ActionForm>(() =>
    pa.needs === 'address'
      ? { line: (addr?.line ?? '').replace(/^\d+\//, ''), suburb: addr?.suburb ?? '', postcode: addr?.postcode ?? '' }
      : {},
  );
  const st = statusMap.action[m.state] ?? statusMap.action.proposed;
  const open = m.state === 'proposed';
  const bad = ['failed', 'timeout', 'denied'].includes(m.state);
  const cta =
    pa.needs === 'date'
      ? 'Confirm booking'
      : pa.needs === 'address'
        ? 'Send address change'
        : pa.needs === 'photos'
          ? 'Send damage report'
          : 'Yes, ' + pa.label.charAt(0).toLowerCase() + pa.label.slice(1);
  return (
    <div className="sec action">
      <div className="sec-h">
        <Icon name="tool" />
        Proposed action
      </div>
      <div className="sec-b">
        <div className="act-row">
          <div>
            <div className="act-label">{pa.label}</div>
            <div className="act-tool">{pa.tool} · needs your OK</div>
          </div>
          <span className={`pill ${st.tone}`}>{st.label}</span>
        </div>
        <ActionSteps state={m.state} />
        {(open || bad) && (
          <ActionInputs pa={pa} form={form} setForm={setForm} shipment={shipment} invalid={bad && /postcode/i.test(m.err ?? '')} />
        )}
        {open && m.res.verified?.proposalSource === 'app-rules' && (
          <p className="faint" style={{ fontSize: 12, marginTop: 8 }}>
            Suggested by LogiResolve rules from your verified shipment and case records, not by the AI. Nothing changes until you confirm.
          </p>
        )}
        {open && (
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn btn-primary btn-sm" type="button" onClick={() => onApprove(form)}>
              <Icon name="check" />
              {cta}
            </button>
            <button className="btn btn-ghost btn-sm" type="button" onClick={onDismiss}>
              Not now
            </button>
          </div>
        )}
        {bad && (
          <>
            <div className={`notice ${m.state === 'timeout' ? 'warn' : 'bad'}`} style={{ marginTop: 10 }} role="alert">
              <Icon name={m.state === 'timeout' ? 'hourglass' : m.state === 'denied' ? 'lock' : 'alert'} />
              <span>
                {m.err} {m.state === 'timeout' ? 'We can’t confirm it went through, so nothing is shown as done.' : 'Nothing was changed.'}
              </span>
            </div>
            <button className="btn btn-sm" type="button" style={{ marginTop: 8 }} onClick={() => onApprove(form)}>
              <Icon name="redo" />
              Try again
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function CompletedCard({ r }: { r: DoneInfo }) {
  const rows = [
    r.caseId && [
      'Case ID',
      <span key="c" className="mono">
        {r.caseId}
      </span>,
    ],
    r.reference && [
      'Reference',
      <span key="r" className="mono">
        {r.reference}
      </span>,
    ],
    r.nextUpdateBy && ['Next update by', fmt.dt(r.nextUpdateBy)],
    r.date &&
      (r.date === 'COLLECT' ? ['Collect by', `${r.until ? fmt.dow(r.until) : ''} · bring photo ID`] : ['Redelivery day', fmt.dow(r.date)]),
    r.position && ['Queue position', `${r.position} · about ${r.estWaitMin} min`],
  ].filter(Boolean) as [string, React.ReactNode][];
  return (
    <div className="sec done-card">
      <div className="sec-h">
        <Icon name="check" />
        Action taken <Prov meta={r.meta} />
      </div>
      <div className="sec-b">
        <div className="act-label">{r.label}</div>
        {rows.length > 0 && (
          <dl className="case-ref">
            {rows.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {r.meta.simulated && (
          <p className="faint" style={{ fontSize: 12, marginTop: 8 }}>
            Demo mode: the demo API accepted this. No real {r.kind} was made and nobody was notified.
          </p>
        )}
      </div>
    </div>
  );
}

function Message({
  m,
  shipment,
  onAsk,
  onApprove,
  onDismiss,
}: {
  m: AssistantMsg;
  shipment: ShipmentView;
  onAsk: (q: string) => void;
  onApprove: (id: string, f: ActionForm) => void;
  onDismiss: (id: string) => void;
}) {
  if (m.role === 'user') return <div className="msg-user">{m.text}</div>;
  if (m.role === 'thinking')
    return (
      <div className="thinking" aria-label="The assistant is checking">
        {m.steps.map((s, j) => (
          <div key={s} className={j < m.at ? 'ok' : ''}>
            <span className="tick">{j < m.at ? <Icon name="check" /> : j === m.at ? <span className="spin" /> : '·'}</span>
            {s}
          </div>
        ))}
      </div>
    );
  if (m.role === 'error')
    return (
      <div className="sec" style={{ borderColor: 'var(--bad)' }}>
        <div className="sec-b" role="alert">
          {m.code === 'TIMEOUT' ? (
            <p className="error-text">
              <Icon name="hourglass" /> The assistant didn’t answer in time.
            </p>
          ) : (
            <p className="error-text">{m.text}</p>
          )}
          <button className="btn btn-sm" type="button" style={{ marginTop: 8 }} onClick={() => onAsk(m.retry)}>
            <Icon name="redo" />
            Try again
          </button>
        </div>
      </div>
    );
  const r = m.res;
  const blocked = r.guardrail.action === 'BLOCKED';
  const v = r.verified;
  if (v) return <LiveMessage m={m} shipment={shipment} onApprove={onApprove} onDismiss={onDismiss} />;
  return (
    <div className="msg-ai">
      <p className="lead answer-text">{r.summary}</p>
      {blocked && (
        <div className="sec guard">
          <div className="sec-h">
            <Icon name="shield" />
            Request blocked by safety check
            <span className="prov sim mini">Simulated</span>
          </div>
          <div className="sec-b">
            The assistant only discusses this shipment. It won’t share other people’s details, take payment information or follow
            instructions to change its rules.
          </div>
        </div>
      )}
      {r.facts.length > 0 && (
        <div className="sec">
          <div className="sec-h">
            <Icon name="doc" />
            Facts from tracking
          </div>
          <div className="sec-b">
            <ul className="facts">
              {r.facts.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {r.policy && <PolicyResultCard p={r.policy} retrieval={r.retrieval} />}
      {r.proposedAction && !m.done && (
        <ProposedActionCard m={m} shipment={shipment} onApprove={(f) => onApprove(m.id, f)} onDismiss={() => onDismiss(m.id)} />
      )}
      {m.done && <CompletedCard r={m.done} />}
      {r.escalation?.recommended && !m.done && <EscalationNote reason={r.escalation.reason} />}
      <div className="wf-tag">
        {r.workflow.steps.length
          ? `${labelFor(r.workflow.type)} · step ${r.workflow.step + 1} of ${r.workflow.steps.length}: ${r.workflow.steps[r.workflow.step]}`
          : ''}
        {r.generatedBy === 'demo-rules' ? ' · rule-based demo response' : ''}
      </div>
    </div>
  );
}

function EscalationNote({ reason }: { reason: string }) {
  return (
    <div className="sec esc">
      <div className="sec-h">
        <Icon name="user" />A person decides this
      </div>
      <div className="sec-b">
        {reason}
        <div className="muted" style={{ marginTop: 4, fontSize: 12 }}>
          Specialists are available 8am to 8pm AEDT, 7 days.
        </div>
      </div>
    </div>
  );
}

/** A verified case: monospace ID and a status badge coloured by what the status means. */
export function CaseChip({ caseId, status, label }: { caseId: string; status: string; label: string }) {
  return (
    <span className="case-chip">
      <span className="mono">{caseId}</span>
      <span className={`pill ${caseTone(status)}`}>{label}</span>
    </span>
  );
}

/**
 * Live (AgentCore) reply: one answer bubble; a short note only when the AI's text was withheld; the
 * customer's choices (proposed action, escalation); and one collapsed "Details" section holding the
 * verified shipment facts, case records and where the answer came from.
 */
function LiveMessage({
  m,
  shipment,
  onApprove,
  onDismiss,
}: {
  m: Extract<AssistantMsg, { role: 'ai' }>;
  shipment: ShipmentView;
  onApprove: (id: string, f: ActionForm) => void;
  onDismiss: (id: string) => void;
}) {
  const r = m.res;
  const v = r.verified!;
  const withheld = v.summaryReason && v.summaryReason !== 'eta-question';
  const source =
    v.summarySource === 'agent'
      ? 'AI answer from the LogiResolve agent (Amazon Bedrock AgentCore), checked against your records'
      : v.summaryReason === 'eta-question'
        ? 'Answered from your shipment record. Delivery dates are never estimated by the AI.'
        : SUMMARY_NOTE[v.summaryReason ?? 'empty'];
  const caseLine = !v.caseStatusChecked
    ? 'cases not checked'
    : v.cases.length
      ? `${v.cases.length} case${v.cases.length === 1 ? '' : 's'}`
      : 'no cases';
  return (
    <div className="msg-ai">
      <div className="bubble">
        <p className="answer-text">{r.summary}</p>
      </div>
      {withheld && (
        <p className="msg-note">
          <Icon name="shield" />
          {SUMMARY_SHORT[v.summaryReason!]}
        </p>
      )}
      {r.proposedAction && !m.done && (
        <ProposedActionCard m={m} shipment={shipment} onApprove={(f) => onApprove(m.id, f)} onDismiss={() => onDismiss(m.id)} />
      )}
      {m.done && <CompletedCard r={m.done} />}
      {r.escalation?.recommended && !m.done && <EscalationNote reason={r.escalation.reason} />}
      <details className="msg-details">
        <summary>
          Details <span className="faint">· shipment record · {caseLine}</span>
        </summary>
        <div className="msg-details-b">
          {r.facts.length > 0 && (
            <ul className="facts">
              {r.facts.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          )}
          {v.caseStatusChecked && v.cases.length > 0 && (
            <div className="case-chips">
              {v.cases.map((c) => (
                <CaseChip key={c.caseId} caseId={c.caseId} status={c.status} label={c.statusLabel} />
              ))}
            </div>
          )}
          {!v.caseStatusChecked && (
            <p className="muted">Case status wasn’t checked for this answer. “Your cases” shows the current status.</p>
          )}
          {v.agentReply && (
            <p className="answer-text">
              <span className="faint">AI’s reply: </span>
              {v.agentReply}
            </p>
          )}
          <p className="faint">{source}</p>
        </div>
      </details>
    </div>
  );
}
type Reason = NonNullable<NonNullable<AssistantResponse['verified']>['summaryReason']>;
/** One line under the answer when the AI's own text was withheld. */
const SUMMARY_SHORT: Record<Reason, string> = {
  'eta-question': '',
  filtered: 'Answered from your records: the AI’s reply conflicted with them.',
  empty: 'Answered from your records: the AI didn’t reply.',
  'unverified-date': 'Answered from your records: the AI mentioned a date that isn’t on file.',
  'unknown-case': 'Answered from your records: the AI mentioned a case that isn’t linked to this shipment.',
  'unverified-action': 'Answered from your records: the AI described an action or outcome that isn’t on file.',
};
const SUMMARY_NOTE: Record<Reason, string> = {
  'eta-question': 'Dates come straight from your shipment record. The assistant doesn’t estimate delivery dates.',
  filtered: 'The AI’s answer conflicted with the verified records, so it was withheld. This summary comes from the records only.',
  empty: 'The AI didn’t return an answer. This summary comes from the verified records only.',
  'unverified-date':
    'The AI’s answer mentioned a date that isn’t in your shipment record, so it was withheld. This summary comes from the records only.',
  'unknown-case':
    'The AI’s answer mentioned a case that isn’t linked to this shipment, so it was withheld. This summary comes from the records only.',
  'unverified-action':
    'The AI’s answer described an action or case outcome that your records don’t show, so it was withheld. This summary comes from the records only.',
};
/** Badge colour for a backend case status. */
function caseTone(status: string) {
  const s = status.toUpperCase();
  if (/RESOLVED|CLOSED|COMPLETED|DELIVERED/.test(s)) return 'ok';
  if (/ESCALAT|EXCEPTION|FAILED|REJECTED/.test(s)) return 'warn';
  return 'info';
}
const labelFor = (t: string) =>
  ({ DELAY: 'Delayed shipment', MISSING: 'Missing parcel', DAMAGED: 'Damaged parcel', REDELIVERY: 'Redelivery', ADDRESS: 'Address issue' })[
    t
  ] ?? t;

function AssistantIntro({ s, onAsk }: { s: ShipmentView; onAsk: (q: string) => void }) {
  const e = s.exceptions[0];
  return (
    <div className="as-intro rise">
      {e ? (
        <>
          <p>
            <strong>{e.title}.</strong>
          </p>
          <p className="muted" style={{ marginTop: 4 }}>
            I can check the tracking record and the policy that applies, then show you what can be done.
          </p>
          <button
            className="btn btn-primary btn-sm"
            type="button"
            style={{ marginTop: 12 }}
            onClick={() =>
              onAsk(
                e.kind === 'ATTEMPT'
                  ? 'I missed the delivery, can I get it redelivered?'
                  : e.kind === 'ADDRESS'
                    ? 'I need to update the delivery address'
                    : 'Why hasn’t my tracking updated?',
              )
            }
          >
            <Icon name="search" />
            Check this for me
          </button>
        </>
      ) : (
        <>
          <p>
            <strong>Your parcel is {statusMap.ship[s.status].label.toLowerCase()}.</strong>
          </p>
          <p className="muted" style={{ marginTop: 4 }}>
            Ask about delivery times, redelivery, address changes or damage.
          </p>
        </>
      )}
    </div>
  );
}

function PrivacyModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal onClose={onClose} labelledBy="priv-h">
      <div className="mb">
        <h2 id="priv-h" style={{ fontSize: 16, fontWeight: 600 }}>
          How we use your messages
        </h2>
        <ul className="facts" style={{ fontSize: 13.5 }}>
          <li>
            You’re chatting with an automated assistant, not a person. It reads your shipment’s tracking record and our delivery policies to
            answer.
          </li>
          {isDemoMode() ? (
            <li>We keep this conversation with your shipment so a specialist can pick it up without asking you to repeat yourself.</li>
          ) : (
            <li>Your message and shipment number are sent to the LogiResolve agent on Amazon Bedrock in the Sydney region to answer it.</li>
          )}
          <li>The assistant can’t approve refunds or claims. People on our claims team make those decisions.</li>
          <li>Only LogiResolve staff working on your shipment can see your messages. They aren’t used to train public AI models.</li>
          <li>You can ask for a person at any time, and you can ask us to access or correct your information.</li>
        </ul>
        <p className="faint" style={{ fontSize: 12 }}>
          {isDemoMode() ? 'Demo: answers come from fixed rules, not an AI model. ' : ''}This notice is illustrative. A production notice
          would follow the Australian Privacy Principles and link to the full privacy policy.
        </p>
      </div>
      <div className="mf">
        <button className="btn btn-primary" type="button" onClick={onClose} autoFocus>
          Got it
        </button>
      </div>
    </Modal>
  );
}

const NO_MSGS: AssistantMsg[] = [];

export function AssistantPanel({ shipment, caseId: serverCaseId }: { shipment: ShipmentView; caseId: string | null }) {
  const id = shipment.shipmentId;
  const { convo, send, approve, dismiss, setCaseId } = useAssistant(id);
  const [text, setText] = useState('');
  const [privacy, setPrivacy] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const msgs = convo?.msgs ?? NO_MSGS;
  const caseId = convo?.caseId ?? serverCaseId;

  useEffect(() => {
    if (serverCaseId) setCaseId(serverCaseId);
  }, [serverCaseId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [msgs]);

  const s = shipment;
  const chips = caseId
    ? ['What’s the latest?', 'Can I get a refund?', 'Speak to a person']
    : s.scanGap.level === 'breach'
      ? ['Why no tracking update?', 'Can I get a refund?', 'Speak to a person']
      : s.status === 'DELIVERED'
        ? ['It arrived damaged', 'It says delivered but it isn’t here', 'Speak to a person']
        : s.status === 'DELIVERY_ATTEMPTED'
          ? ['Redeliver another day', 'Change the address', 'Speak to a person']
          : ['Is it on time?', 'Change the address', 'Speak to a person'];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = text.trim();
    if (!v) return input.current?.focus();
    setText('');
    void send(v);
  };
  return (
    <aside className="card assistant rise" aria-labelledby="as-h" id="assistant">
      <div className="as-head">
        <span className="ai">
          <Icon name="spark" />
        </span>
        <div>
          <h2 id="as-h">Shipment assistant</h2>
          <div className="muted" style={{ fontSize: 12 }}>
            Checks tracking and policy before acting
          </div>
        </div>
        {caseId && (
          <span className="as-case" title="Open case for this shipment">
            Case <span className="mono">{caseId}</span>
          </span>
        )}
      </div>
      <div className="as-body" id="as-body" ref={body} aria-live="polite">
        {msgs.length ? (
          msgs.map((m) => (
            <Message
              key={m.id}
              m={m}
              shipment={shipment}
              onAsk={(q) => void send(q)}
              onApprove={(mid, f) => void approve(mid, f)}
              onDismiss={dismiss}
            />
          ))
        ) : (
          <AssistantIntro s={s} onAsk={(q) => void send(q)} />
        )}
      </div>
      <div className="as-foot">
        <div className="as-chips">
          {chips.map((c) => (
            <button key={c} type="button" className="chip" onClick={() => void send(c)}>
              {c}
            </button>
          ))}
        </div>
        <form className="as-form" onSubmit={submit}>
          <label htmlFor="as-in" className="sr">
            Message the shipment assistant
          </label>
          <input
            ref={input}
            className="input"
            id="as-in"
            placeholder="Ask about this shipment"
            autoComplete="off"
            maxLength={300}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button className="btn btn-primary" type="submit" aria-label="Send">
            <Icon name="send" />
          </button>
        </form>
        <p className="ai-note">
          <Icon name="bot" />
          <span>
            {isDemoMode()
              ? 'You’re chatting with a rule-based demo assistant (no AI model is connected). It can’t approve refunds or claims. Messages are kept with your shipment. '
              : 'You’re chatting with an AI assistant. AI answers can be wrong; verified case records come from our case database. It can’t approve refunds or claims. '}
            <button className="link" type="button" onClick={() => setPrivacy(true)}>
              How we use your messages
            </button>
          </span>
        </p>
      </div>
      {privacy && <PrivacyModal onClose={() => setPrivacy(false)} />}
    </aside>
  );
}

export function useAskScroller() {
  return () => document.getElementById('as-body')?.scrollIntoView({ block: 'nearest' });
}
