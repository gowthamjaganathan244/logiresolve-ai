'use client';
import { useEffect } from 'react';

/** The prototype's animated colour blobs behind the glass surfaces (paused on ops screens, off with reduced motion). */
export function Backdrop() {
  return (
    <div className="backdrop" aria-hidden="true">
      <i />
      <i />
      <i />
    </div>
  );
}

/** Liquid specular highlight that follows the mouse over cards (customer pages only, one rAF per frame at most). */
export function PointerSheen() {
  useEffect(() => {
    let raf = 0;
    const onMove = (e: PointerEvent) => {
      if (raf || e.pointerType !== 'mouse' || document.body.classList.contains('is-ops')) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const c = (e.target as Element | null)?.closest?.('.card') as HTMLElement | null;
        if (!c) return;
        const r = c.getBoundingClientRect();
        c.style.setProperty('--mx', `${e.clientX - r.left}px`);
        c.style.setProperty('--my', `${e.clientY - r.top}px`);
      });
    };
    document.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      document.removeEventListener('pointermove', onMove);
      cancelAnimationFrame(raf);
    };
  }, []);
  return null;
}

/** Adds .is-ops to <body> while an operations screen is mounted (denser styles, paused backdrop). */
export function OpsBodyClass() {
  useEffect(() => {
    document.body.classList.add('is-ops');
    return () => document.body.classList.remove('is-ops');
  }, []);
  return null;
}
