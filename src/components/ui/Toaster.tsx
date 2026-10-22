'use client';
import { useToastStore } from '@/stores/toast-store';

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  const last = toasts.at(-1);
  if (!last) return null;
  return (
    <div className="toast" role="status" key={last.id}>
      {last.message}
      {last.meta !== undefined && <span className="toast-tag">{last.meta && !last.meta.simulated ? 'Confirmed' : 'Simulated'}</span>}
    </div>
  );
}
