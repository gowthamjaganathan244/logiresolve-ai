'use client';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { Icon, type IconName } from '@/components/ui/Icon';
import { WorkflowStepper } from '@/components/ui/WorkflowStepper';
import { TRACKING_ID_RE } from '@/lib/api/contracts';
import { WORKFLOWS } from '@/lib/domain/workflows';
import type { CaseType } from '@/lib/domain/types';
import { normaliseTrackingId } from '@/lib/validation/forms';
import { useUi } from '@/stores/ui-store';

type Topic = CaseType | 'HUMAN';
const SUPPORT: [Topic, IconName, string, string, string, string][] = [
  [
    'DELAY',
    'clock',
    'Delayed shipment',
    'It’s past the expected date or tracking hasn’t updated',
    'Why hasn’t my tracking updated?',
    'AU938472',
  ],
  ['MISSING', 'search', 'Missing parcel', 'Tracking says delivered but it isn’t here', 'It says delivered but I don’t have it', 'AU938655'],
  ['DAMAGED', 'dmg', 'Damaged parcel', 'The box or contents arrived damaged', 'My parcel arrived damaged', 'AU938790'],
  ['REDELIVERY', 'redo', 'Redelivery', 'You missed a delivery attempt', 'I missed the delivery, can I get it redelivered?', 'AU938702'],
  ['ADDRESS', 'map', 'Address issue', 'The address is wrong or incomplete', 'I need to update the delivery address', 'AU938744'],
  ['HUMAN', 'phone', 'Speak to support', 'Talk to a support specialist', 'I want to speak to a person', 'AU938472'],
];
const ID_ERROR = 'Tracking numbers start with AU followed by 6 digits.';

export function SupportHub() {
  const router = useRouter();
  const topic = useUi((s) => s.supportTopic);
  const set = useUi((s) => s.set);
  const t = SUPPORT.find((x) => x[0] === topic);
  const [err, setErr] = useState('');
  const idRef = useRef<HTMLInputElement>(null);
  const freeRef = useRef<HTMLInputElement>(null);

  const go = (rawId: string, intent: string | null) => {
    const id = normaliseTrackingId(rawId);
    if (!TRACKING_ID_RE.test(id)) {
      setErr(ID_ERROR);
      idRef.current?.focus();
      return;
    }
    set({ pendingIntent: intent });
    router.push(`/track/${id}`);
  };
  const onTopic = (k: Topic) => {
    set({ supportTopic: k });
    setErr('');
    requestAnimationFrame(() => idRef.current?.focus());
  };
  const submitTopic = (e: FormEvent) => {
    e.preventDefault();
    go(idRef.current?.value ?? '', t ? t[4] : null);
  };
  const submitFree = (e: FormEvent) => {
    e.preventDefault();
    go(idRef.current?.value ?? '', freeRef.current?.value.trim() || null);
  };

  return (
    <div style={{ maxWidth: 920, margin: '12px auto 0' }}>
      <div className="eyebrow">Help centre</div>
      <h1 style={{ fontSize: 28, fontWeight: 650, letterSpacing: '-.03em', marginTop: 6 }}>What do you need help with?</h1>
      <p className="muted" style={{ marginTop: 6 }}>
        Pick the closest match. We’ll check your shipment and the policy that applies.
      </p>
      <div className="tiles" style={{ marginTop: 22 }} role="group" aria-label="Support topics">
        {SUPPORT.map(([k, i, h, p]) => (
          <button key={k} type="button" className="card tile" aria-pressed={topic === k} onClick={() => onTopic(k)}>
            <span className="ico">
              <Icon name={i} className="icon-lg" />
            </span>
            <span>
              <span className="t-h">{h}</span>
              <span className="t-p">{p}</span>
            </span>
          </button>
        ))}
      </div>
      <div id="sup-next" style={{ marginTop: 16 }}>
        {!t ? (
          <div className="card card-pad">
            <form className="stack" style={{ gap: 10 }} onSubmit={submitFree} noValidate>
              <div className="row" style={{ alignItems: 'flex-end' }}>
                <div className="field" style={{ flex: 1, minWidth: 180 }}>
                  <label htmlFor="sup-free">Or describe the problem</label>
                  <input
                    ref={freeRef}
                    className="input"
                    id="sup-free"
                    placeholder="e.g. My parcel to Melbourne hasn’t updated since Friday"
                    maxLength={300}
                  />
                </div>
                <div className="field" style={{ width: 160 }}>
                  <label htmlFor="sup-free-id">Tracking number</label>
                  <input
                    ref={idRef}
                    className="input mono"
                    id="sup-free-id"
                    defaultValue="AU938472"
                    autoComplete="off"
                    aria-describedby="sup-free-err"
                    maxLength={20}
                  />
                </div>
                <button className="btn" type="submit" style={{ height: 38 }}>
                  Continue
                </button>
              </div>
              <p className="error-text" id="sup-free-err" aria-live="polite">
                {err}
              </p>
            </form>
          </div>
        ) : (
          <div className="card card-pad rise" key={t[0]}>
            <form className="stack" style={{ gap: 12 }} onSubmit={submitTopic} noValidate>
              <div>
                <h2 style={{ fontSize: 16, fontWeight: 600 }}>{t[0] === 'HUMAN' ? 'Talk to a support specialist' : t[2]}</h2>
                <p className="muted" style={{ marginTop: 2 }}>
                  {t[0] === 'HUMAN'
                    ? 'Specialists are available 8am to 8pm AEDT, 7 days. They see your tracking record and this conversation, so you won’t need to repeat yourself.'
                    : 'Here’s how this is handled. Enter the tracking number and the assistant starts at the first step.'}
                </p>
              </div>
              {t[0] !== 'HUMAN' && <WorkflowStepper label={WORKFLOWS[t[0]].label} steps={WORKFLOWS[t[0]].steps} step={0} />}
              <div className="row" style={{ alignItems: 'flex-end' }}>
                <div className="field" style={{ flex: 1, minWidth: 200 }}>
                  <label htmlFor="sup-id">Tracking number</label>
                  <input
                    ref={idRef}
                    className="input mono"
                    id="sup-id"
                    defaultValue={t[5]}
                    autoComplete="off"
                    aria-describedby="sup-err"
                    maxLength={20}
                  />
                </div>
                <button className="btn btn-primary" type="submit" style={{ height: 38 }}>
                  <Icon name={t[0] === 'HUMAN' ? 'chat' : 'arrowR'} />
                  {t[0] === 'HUMAN' ? 'Request a specialist' : 'Continue'}
                </button>
              </div>
              <p className="error-text" id="sup-err" aria-live="polite">
                {err}
              </p>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
