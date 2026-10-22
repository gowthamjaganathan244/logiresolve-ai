/**
 * Client UI state that should survive navigation between screens (filters, selections, the agent's
 * guide progress). Server data lives in TanStack Query, never here.
 */
import { create } from 'zustand';
import type { AgentStatus, CaseType } from '@/lib/domain/types';

export interface CaseFilters {
  q: string;
  status: string;
  priority: string;
  type: string;
  depot: string;
  assignee: string;
}
export interface MonFilters {
  q: string;
  depot: string;
  risk: string;
  carrier: string;
  service: string;
}
export const DEFAULT_CASE_FILTERS: CaseFilters = { q: '', status: 'ACTIVE', priority: '', type: '', depot: '', assignee: '' };
export const DEFAULT_MON_FILTERS: MonFilters = { q: '', depot: '', risk: '', carrier: '', service: '' };

interface UiState {
  demoMenu: boolean;
  drawer: boolean;
  caseFilters: CaseFilters;
  casePage: number;
  selectedCase: string | null;
  monFilters: MonFilters;
  monNotice: Record<string, { tone: string; text: string; simulated?: boolean }>;
  analytics: { depot: string; type: CaseType | ''; days: number };
  agent: { selected: string | null; guide: Record<string, number[]>; status: AgentStatus; flash: string | null };
  supportTopic: string | null;
  pendingIntent: string | null;
  set: (patch: Partial<Omit<UiState, 'set'>>) => void;
  setAgent: (patch: Partial<UiState['agent']>) => void;
  resetForRole: () => void;
}

export const useUi = create<UiState>((set, get) => ({
  demoMenu: false,
  drawer: false,
  caseFilters: DEFAULT_CASE_FILTERS,
  casePage: 25,
  selectedCase: null,
  monFilters: DEFAULT_MON_FILTERS,
  monNotice: {},
  analytics: { depot: '', type: '', days: 7 },
  agent: { selected: null, guide: {}, status: 'Available', flash: null },
  supportTopic: null,
  pendingIntent: null,
  set: (patch) => set(patch),
  setAgent: (patch) => set({ agent: { ...get().agent, ...patch } }),
  resetForRole: () => set({ selectedCase: null, agent: { ...get().agent, selected: null }, monNotice: {} }),
}));
