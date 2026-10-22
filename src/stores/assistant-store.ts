/**
 * Shipment assistant conversations, one per tracking number, for this browser tab. The server keeps
 * its own short-term memory per session ID (simulating AgentCore Memory).
 */
import { create } from 'zustand';
import type { ResultMeta } from '@/lib/api/result';
import type { ActionState, AssistantResponse } from '@/lib/domain/types';
import { newId } from '@/lib/api/client';

export interface DoneInfo {
  label: string;
  kind: string;
  caseId?: string;
  reference?: string;
  nextUpdateBy?: string | null;
  date?: string;
  until?: string | null;
  position?: number;
  estWaitMin?: number;
  meta: ResultMeta;
}
export type AssistantMsg =
  | { id: string; role: 'user'; text: string; at: string }
  | { id: string; role: 'thinking'; steps: string[]; at: number }
  | { id: string; role: 'error'; text: string; code: string; retry: string }
  | {
      id: string;
      role: 'ai';
      res: AssistantResponse;
      state: ActionState;
      at: string;
      err?: string;
      done?: DoneInfo;
      dismissed?: boolean;
      /** Reused on retry so a timed-out action is applied at most once. */
      idempotencyKey: string;
    };

export interface Conversation {
  sessionId: string;
  msgs: AssistantMsg[];
  caseId: string | null;
  busy: boolean;
}
interface AssistantState {
  convos: Record<string, Conversation>;
  get: (id: string) => Conversation;
  update: (id: string, fn: (c: Conversation) => Conversation) => void;
  clear: () => void;
}
const blank = (): Conversation => ({ sessionId: newId('chat'), msgs: [], caseId: null, busy: false });

export const useAssistantStore = create<AssistantState>((set, get) => ({
  convos: {},
  get: (id) => get().convos[id] ?? blank(),
  update: (id, fn) => set({ convos: { ...get().convos, [id]: fn(get().convos[id] ?? blank()) } }),
  clear: () => set({ convos: {} }),
}));
