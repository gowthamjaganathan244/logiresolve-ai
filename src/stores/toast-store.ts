import { create } from 'zustand';
import type { ResultMeta } from '@/lib/api/result';

export interface Toast {
  id: number;
  message: string;
  /** undefined = no provenance tag; otherwise shows Simulated / Confirmed. */
  meta?: ResultMeta | null;
}
interface ToastState {
  toasts: Toast[];
  push: (message: string, meta?: ResultMeta | null) => void;
  dismiss: (id: number) => void;
}
let id = 0;
export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  push: (message, meta) => {
    const t = { id: ++id, message, meta };
    set({ toasts: [...get().toasts.slice(-2), t] });
    setTimeout(() => get().dismiss(t.id), 3200);
  },
  dismiss: (tid) => set({ toasts: get().toasts.filter((t) => t.id !== tid) }),
}));
/** Show a toast. Pass the result meta to label it Simulated or Confirmed. */
export const toast = (message: string, meta?: ResultMeta | null) => useToastStore.getState().push(message, meta);
