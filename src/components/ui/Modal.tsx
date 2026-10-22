'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Accessible dialog using the prototype's .scrim/.modal styles: focus moves in on open, Tab is
 * trapped, Escape and the scrim close it, and focus returns to the opener on close.
 */
/** labelledBy: id of the dialog's heading. */
export function Modal({ onClose, children, labelledBy }: { onClose: () => void; children: ReactNode; labelledBy: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const focusables = () =>
      el
        ? [
            ...el.querySelectorAll<HTMLElement>(
              'input:not([disabled]),select:not([disabled]),textarea:not([disabled]),button:not([disabled]),[href]',
            ),
          ]
        : [];
    const first = el?.querySelector<HTMLElement>('[autofocus]') ?? focusables()[0];
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current();
      }
      if (e.key === 'Tab') {
        const f = focusables();
        if (!f.length) return;
        const [a, b] = [f[0]!, f[f.length - 1]!];
        if (e.shiftKey && document.activeElement === a) {
          e.preventDefault();
          b.focus();
        } else if (!e.shiftKey && document.activeElement === b) {
          e.preventDefault();
          a.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, []);
  return createPortal(
    <>
      <div className="scrim" onClick={onClose} aria-hidden="true" />
      <div ref={ref} className="card modal" role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
        {children}
      </div>
    </>,
    document.body,
  );
}
