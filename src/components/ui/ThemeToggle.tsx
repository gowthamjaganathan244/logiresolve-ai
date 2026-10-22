'use client';
import { useSyncExternalStore } from 'react';
import { Icon } from './Icon';

type Theme = 'light' | 'dark';
const listeners = new Set<() => void>();
const current = (): Theme =>
  (document.documentElement.dataset.theme as Theme | undefined) ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
function subscribe(cb: () => void) {
  listeners.add(cb);
  const mq = matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', cb);
  return () => {
    listeners.delete(cb);
    mq.removeEventListener('change', cb);
  };
}
const emit = () => listeners.forEach((l) => l());

function apply(t: Theme) {
  document.documentElement.dataset.theme = t;
  try {
    localStorage.setItem('lr-theme', t);
  } catch {
    /* storage blocked: theme still applies for this page */
  }
  emit();
}

/** Same transition as the prototype: circular reveal from the button, or a colour fade without View Transitions / with reduced motion. */
export async function setTheme(next: Theme, from?: HTMLElement | null) {
  if (next === current()) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };
  if (!doc.startViewTransition || reduce || !from) {
    document.documentElement.classList.add('theme-fade');
    apply(next);
    setTimeout(() => document.documentElement.classList.remove('theme-fade'), 320);
    return;
  }
  const r = from.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  const rad = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const vt = doc.startViewTransition(() => apply(next));
  vt.ready
    .then(() =>
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${rad}px at ${x}px ${y}px)`] },
        { duration: 520, easing: 'cubic-bezier(.2,.7,.2,1)', pseudoElement: '::view-transition-new(root)' },
      ),
    )
    .catch(() => {});
}

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, current, () => 'light' as Theme);
  return (
    <div className="seg" role="group" aria-label="Appearance" data-on={theme}>
      <span className="seg-thumb" aria-hidden="true" />
      {(['light', 'dark'] as const).map((t) => (
        <button
          key={t}
          type="button"
          aria-pressed={theme === t}
          aria-label={`${t === 'light' ? 'Light' : 'Dark'} appearance`}
          title={t === 'light' ? 'Light' : 'Dark'}
          onClick={(e) => void setTheme(t, e.currentTarget)}
        >
          <Icon name={t === 'light' ? 'sun' : 'moon'} />
        </button>
      ))}
    </div>
  );
}

/** Inline before first paint so the saved theme applies without a flash. */
export const THEME_BOOTSTRAP = `try{var t=localStorage.getItem('lr-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`;
