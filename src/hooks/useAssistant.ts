'use client';
import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { call, newId } from '@/lib/api/client';
import type { ApiResult } from '@/lib/api/result';
import type { CustomerTool } from '@/lib/domain/types';
import { useAssistantStore, type AssistantMsg, type DoneInfo } from '@/stores/assistant-store';
import { toast } from '@/stores/toast-store';
import { invalidateDynamic } from './useApi';
import { sleep } from '@/lib/utilities/time';
import { isDemoMode } from '@/lib/configuration/public';

const THINKING = ['Reading tracking events', 'Checking carrier feed and policy', 'Preparing options'];

export interface ActionForm {
  date?: string;
  unit?: string;
  line?: string;
  suburb?: string;
  postcode?: string;
  description?: string;
  photos?: { name: string; type: string; sizeKb: number }[];
  verifyPostcode?: string;
}

/** Conversation and governed actions for one shipment's assistant. */
export function useAssistant(shipmentId: string) {
  const qc = useQueryClient();
  const convo = useAssistantStore((s) => s.convos[shipmentId]);
  const update = useAssistantStore((s) => s.update);

  const send = useCallback(
    async (text: string) => {
      const st = useAssistantStore.getState().get(shipmentId);
      if (st.busy) return;
      const think: AssistantMsg = { id: newId('m'), role: 'thinking', steps: THINKING, at: 0 };
      update(shipmentId, (c) => ({
        ...c,
        busy: true,
        msgs: [...c.msgs.filter((m) => m.role !== 'error'), { id: newId('m'), role: 'user', text, at: new Date().toISOString() }, think],
      }));
      const tick = setInterval(
        () =>
          update(shipmentId, (c) => ({
            ...c,
            msgs: c.msgs.map((m) =>
              m.id === think.id && m.role === 'thinking' && m.at < THINKING.length - 1 ? { ...m, at: m.at + 1 } : m,
            ),
          })),
        300,
      );
      const cur = useAssistantStore.getState().get(shipmentId);
      // The live AgentCore agent can take longer than a lookup; demo answers are instant.
      const r = await call(
        'sendAssistantMessage',
        { shipmentId, message: text, sessionId: cur.sessionId, caseId: cur.caseId },
        { timeoutMs: isDemoMode() ? undefined : 30_000 },
      );
      clearInterval(tick);
      update(shipmentId, (c) => ({
        ...c,
        busy: false,
        msgs: [
          ...c.msgs.filter((m) => m.id !== think.id),
          r.ok
            ? { id: newId('m'), role: 'ai', res: r.data, state: 'proposed', at: new Date().toISOString(), idempotencyKey: newId('idem') }
            : { id: newId('m'), role: 'error', text: r.error.message, code: r.error.code, retry: text },
        ],
      }));
    },
    [shipmentId, update],
  );

  const setMsg = useCallback(
    (id: string, patch: Partial<Extract<AssistantMsg, { role: 'ai' }>>) =>
      update(shipmentId, (c) => ({ ...c, msgs: c.msgs.map((m) => (m.id === id && m.role === 'ai' ? { ...m, ...patch } : m)) })),
    [shipmentId, update],
  );

  const dismiss = useCallback(
    (id: string) =>
      update(shipmentId, (c) => ({
        ...c,
        msgs: c.msgs.map((m) =>
          m.id === id && m.role === 'ai'
            ? {
                ...m,
                dismissed: true,
                res: { ...m.res, proposedAction: undefined, summary: m.res.summary + ' No action taken. You can ask again any time.' },
              }
            : m,
        ),
      })),
    [shipmentId, update],
  );

  const approve = useCallback(
    async (id: string, form: ActionForm) => {
      const m = useAssistantStore
        .getState()
        .get(shipmentId)
        .msgs.find((x) => x.id === id);
      if (!m || m.role !== 'ai' || !m.res.proposedAction || m.state === 'running') return;
      const pa = m.res.proposedAction;
      setMsg(id, { state: 'approved', err: undefined });
      await sleep(200);
      setMsg(id, { state: 'running' });
      const all = useAssistantStore.getState().get(shipmentId).msgs;
      const transcript = all.flatMap((x): { at: string; speaker: 'CUSTOMER' | 'BOT'; text: string }[] =>
        x.role === 'user'
          ? [{ at: x.at, speaker: 'CUSTOMER', text: x.text }]
          : x.role === 'ai'
            ? [{ at: x.at, speaker: 'BOT', text: x.res.summary }]
            : [],
      );
      const verification = pa.requiresVerification ? { postcode: (form.verifyPostcode ?? '').trim() } : undefined;
      const opts = { idempotencyKey: m.idempotencyKey };
      const calls: Record<CustomerTool, () => Promise<ApiResult<unknown>>> = {
        createInvestigation: () =>
          call('createInvestigation', { shipmentId, type: m.res.workflow.type, reason: m.res.facts[1], verification }, opts),
        requestRedelivery: () => call('requestRedelivery', { shipmentId, date: form.date ?? pa.options?.[0] ?? '', verification }, opts),
        requestAddressChange: () =>
          call(
            'requestAddressChange',
            { shipmentId, unit: form.unit, line: form.line, suburb: form.suburb, postcode: form.postcode, verification },
            opts,
          ),
        reportDamage: () =>
          call('reportDamage', { shipmentId, description: form.description, photos: form.photos ?? [], verification }, opts),
        requestHumanHandoff: () =>
          call(
            'requestHumanHandoff',
            {
              shipmentId,
              messages: transcript,
              reason: m.res.intent.name === 'RequestRefund' ? 'refund' : m.res.guardrail.action === 'BLOCKED' ? 'guardrail' : undefined,
            },
            opts,
          ),
        requestCaseRedelivery: () => call('requestCaseRedelivery', { caseId: pa.caseId ?? '' }, opts),
        requestCaseEscalation: () => call('requestCaseEscalation', { caseId: pa.caseId ?? '' }, opts),
      };
      const r = await calls[pa.tool]();
      if (!r.ok) {
        // Validation failures (e.g. wrong postcode) can be fixed and resent with a new key.
        setMsg(id, {
          state: r.error.code === 'TIMEOUT' ? 'timeout' : r.error.code === 'FORBIDDEN' ? 'denied' : 'failed',
          err: r.error.message,
          ...(r.error.code === 'VALIDATION' ? { idempotencyKey: newId('idem') } : {}),
        });
        return;
      }
      const d = r.data as Record<string, never> & { caseId?: string; existing?: boolean; photos?: number; message?: string };
      const labels: Record<CustomerTool, Omit<DoneInfo, 'meta'>> = {
        createInvestigation: {
          label: d.existing ? `Investigation ${d.caseId} is already open` : 'Investigation opened with the depot',
          kind: 'case',
          caseId: d.caseId,
          nextUpdateBy: d.nextUpdateBy,
        },
        requestRedelivery: {
          label: d.date === 'COLLECT' ? 'Parcel held for collection at the depot' : 'Redelivery booked',
          kind: 'booking',
          caseId: d.caseId,
          reference: d.reference,
          date: d.date,
          until: d.until,
        },
        requestAddressChange: {
          label: 'Address change sent for verification. It isn’t applied until an agent approves it.',
          kind: 'address change',
          caseId: d.caseId,
          nextUpdateBy: d.nextUpdateBy,
        },
        reportDamage: {
          label: d.existing
            ? `Damage case ${d.caseId} is already open`
            : `Damage report sent with ${d.photos ?? 0} photo${d.photos === 1 ? '' : 's'}. The claims team decides any payment.`,
          kind: 'claim',
          caseId: d.caseId,
          nextUpdateBy: d.nextUpdateBy,
        },
        requestHumanHandoff: {
          label: d.existing ? 'You’re already in the queue for a specialist' : 'Handoff requested to a chat specialist',
          kind: 'transfer',
          reference: d.contactId,
          position: d.position,
          estWaitMin: d.estWaitMin,
        },
        requestCaseRedelivery: { label: d.message ?? 'Redelivery requested', kind: 'redelivery request', caseId: d.caseId },
        requestCaseEscalation: { label: d.message ?? 'Escalation requested', kind: 'escalation request', caseId: d.caseId },
      };
      const done = { ...labels[pa.tool], meta: r.meta };
      setMsg(id, { state: 'completed', done });
      if (d.caseId) update(shipmentId, (c) => ({ ...c, caseId: d.caseId ?? c.caseId }));
      toast(done.caseId ? `${done.label.split('.')[0]} · ${done.caseId}` : done.label.split('.')[0]!, r.meta);
      void invalidateDynamic(qc);
    },
    [shipmentId, setMsg, update, qc],
  );

  return {
    convo,
    send,
    approve,
    dismiss,
    setCaseId: (caseId: string | null) => update(shipmentId, (c) => ({ ...c, caseId: caseId ?? c.caseId })),
  };
}
