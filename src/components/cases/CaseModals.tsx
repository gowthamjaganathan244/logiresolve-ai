'use client';
import { useForm, type FieldValues } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Icon } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';
import { ESCALATION_REASONS, RESOLUTION_CODES } from '@/lib/domain/rules';
import type { CaseView } from '@/lib/domain/types';
import type { ApiResult } from '@/lib/api/result';
import { escalateSchema, rejectSchema, reopenSchema, resolveSchema } from '@/lib/validation/forms';
import { z } from 'zod';

type Submit<T> = (values: T) => Promise<ApiResult<unknown>>;

function Footer({ onClose, busy, label }: { onClose: () => void; busy: boolean; label: string }) {
  return (
    <div className="mf">
      <button type="button" className="btn" onClick={onClose}>
        Cancel
      </button>
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {busy ? (
          <>
            <span className="spin" />
            Working
          </>
        ) : (
          label
        )}
      </button>
    </div>
  );
}

/** Shared modal form: shows server errors inline; timeouts say nothing is shown as changed. */
function useModalForm<S extends z.ZodType<FieldValues, FieldValues>>(
  schema: S,
  defaults: z.input<S>,
  onSubmit: Submit<z.output<S>>,
  onDone: () => void,
) {
  const form = useForm<z.input<S>, unknown, z.output<S>>({
    resolver: zodResolver(schema as never) as never,
    defaultValues: defaults as never,
  });
  const submit = form.handleSubmit(async (v) => {
    const r = await onSubmit(v);
    if (r.ok) onDone();
    else form.setError('root', { message: r.error.message + (r.error.code === 'TIMEOUT' ? ' Nothing is shown as changed.' : '') });
  });
  return { form, submit, rootError: form.formState.errors.root?.message, busy: form.formState.isSubmitting };
}

export function EscalateModal({ c, onClose, onSubmit }: { c: CaseView; onClose: () => void; onSubmit: Submit<{ reason: string }> }) {
  const { form, submit, rootError, busy } = useModalForm(
    escalateSchema,
    { reason: ESCALATION_REASONS[0], note: '' },
    (v) => onSubmit({ reason: v.reason + (v.note.trim() ? ` (${v.note.trim()})` : '') }),
    onClose,
  );
  return (
    <Modal onClose={onClose} labelledBy="esc-h">
      <form onSubmit={submit} noValidate>
        <div className="mb">
          <div>
            <h2 id="esc-h" style={{ fontSize: 16, fontWeight: 600 }}>
              Escalate {c.caseId}
            </h2>
            <p className="muted" style={{ marginTop: 4 }}>
              The team lead gets the case summary and action history.
            </p>
          </div>
          <div className="field">
            <label htmlFor="esc-reason">Reason</label>
            <select className="select" id="esc-reason" {...form.register('reason')}>
              {ESCALATION_REASONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="esc-note">Note for the team lead (optional)</label>
            <textarea className="textarea" id="esc-note" maxLength={400} {...form.register('note')} />
          </div>
          <p className="error-text" role="alert" aria-live="polite">
            {rootError}
          </p>
        </div>
        <Footer onClose={onClose} busy={busy} label="Escalate case" />
      </form>
    </Modal>
  );
}

export function ResolveModal({
  c,
  onClose,
  onSubmit,
}: {
  c: CaseView;
  onClose: () => void;
  onSubmit: Submit<{ code: string; note: string }>;
}) {
  const pending = c.action && ['proposed', 'awaiting'].includes(c.action.state);
  const { form, submit, rootError, busy } = useModalForm(
    resolveSchema,
    { code: Object.keys(RESOLUTION_CODES)[0]!, note: '' },
    onSubmit,
    onClose,
  );
  return (
    <Modal onClose={onClose} labelledBy="rs-h">
      <form onSubmit={submit} noValidate>
        <div className="mb">
          <div>
            <h2 id="rs-h" style={{ fontSize: 16, fontWeight: 600 }}>
              Resolve {c.caseId}
            </h2>
            <p className="muted" style={{ marginTop: 4 }}>
              In production the customer gets a closing update by {c.customer.channel.toLowerCase()}. In demo mode no message is sent.
            </p>
          </div>
          <div className="field">
            <label htmlFor="rs-code">Resolution</label>
            <select className="select" id="rs-code" {...form.register('code')}>
              {Object.entries(RESOLUTION_CODES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="rs-note">Resolution note</label>
            <textarea
              className="textarea"
              id="rs-note"
              placeholder="What happened and what the customer was told"
              maxLength={1000}
              {...form.register('note')}
            />
          </div>
          {pending && (
            <div className="notice warn">
              <Icon name="alert" />
              <span>“{c.action!.label}” is still pending. Resolving closes it without running it.</span>
            </div>
          )}
          <p className="error-text" role="alert" aria-live="polite">
            {rootError}
          </p>
        </div>
        <Footer onClose={onClose} busy={busy} label="Resolve case" />
      </form>
    </Modal>
  );
}

export function ReopenModal({ c, onClose, onSubmit }: { c: CaseView; onClose: () => void; onSubmit: Submit<{ reason: string }> }) {
  const { form, submit, rootError, busy } = useModalForm(reopenSchema, { reason: '' }, onSubmit, onClose);
  const fieldErr = form.formState.errors.reason?.message;
  return (
    <Modal onClose={onClose} labelledBy="ro-h">
      <form onSubmit={submit} noValidate>
        <div className="mb">
          <div>
            <h2 id="ro-h" style={{ fontSize: 16, fontWeight: 600 }}>
              Reopen {c.caseId}
            </h2>
            <p className="muted" style={{ marginTop: 4 }}>
              A new SLA starts now. The previous resolution stays in the history.
            </p>
          </div>
          <div className="field">
            <label htmlFor="ro-reason">Why are you reopening it?</label>
            <textarea
              className="textarea"
              id="ro-reason"
              placeholder="e.g. Customer says the parcel still hasn’t arrived"
              maxLength={500}
              aria-invalid={!!fieldErr}
              {...form.register('reason')}
            />
          </div>
          <p className="error-text" role="alert" aria-live="polite">
            {fieldErr ?? rootError}
          </p>
        </div>
        <Footer onClose={onClose} busy={busy} label="Reopen case" />
      </form>
    </Modal>
  );
}

export function RejectModal({ c, onClose, onSubmit }: { c: CaseView; onClose: () => void; onSubmit: Submit<{ reason: string }> }) {
  const { form, submit, rootError, busy } = useModalForm(
    rejectSchema,
    { reason: '' },
    (v) => onSubmit({ reason: v.reason.trim() }),
    onClose,
  );
  return (
    <Modal onClose={onClose} labelledBy="rj-h">
      <form onSubmit={submit} noValidate>
        <div className="mb">
          <div>
            <h2 id="rj-h" style={{ fontSize: 16, fontWeight: 600 }}>
              Reject proposed action
            </h2>
            <p className="muted" style={{ marginTop: 4 }}>
              {c.action?.label}
            </p>
          </div>
          <div className="field">
            <label htmlFor="rj-reason">Reason</label>
            <textarea
              className="textarea"
              id="rj-reason"
              placeholder="Why this shouldn’t run"
              maxLength={500}
              {...form.register('reason')}
            />
          </div>
          <p className="error-text" role="alert" aria-live="polite">
            {rootError}
          </p>
        </div>
        <Footer onClose={onClose} busy={busy} label="Reject action" />
      </form>
    </Modal>
  );
}
