'use client';
import { useSyncExternalStore } from 'react';
import { Icon } from './Icon';

/** 'system' follows prefers-color-scheme; 'light' and 'dark' are saved choices. */
type Pref = 'system' | 'light' | 'dark';
const KEY = 'lr-theme';
const listeners = new Set<() => void>();
const current = (): Pref => {
  const t = document.documentElement.dataset.theme;
  return t === 'light' || t === 'dark' ? t : 'system';
};
function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
const emit = () => listeners.forEach((l) => l());

function apply(p: Pref) {
  if (p === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = p;
  try {
    if (p === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, p);
  } catch {
    /* storage blocked: the choice still applies to this page */
  }
  emit();
}

/** Colour fade between themes; instant with reduced motion. */
export function setTheme(next: Pref) {
  if (next === current()) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return apply(next);
  document.documentElement.classList.add('theme-fade');
  apply(next);
  setTimeout(() => document.documentElement.classList.remove('theme-fade'), 260);
}

const OPTIONS: [Pref, 'monitor' | 'sun' | 'moon', string][] = [
  ['system', 'monitor', 'System appearance'],
  ['light', 'sun', 'Light appearance'],
  ['dark', 'moon', 'Dark appearance'],
];

export function ThemeToggle() {
  const pref = useSyncExternalStore(subscribe, current, () => 'system' as Pref);
  return (
    <div className="seg seg-3" role="group" aria-label="Appearance" data-on={pref}>
      <span className="seg-thumb" aria-hidden="true" />
      {OPTIONS.map(([p, icon, label]) => (
        <button key={p} type="button" aria-pressed={pref === p} aria-label={label} title={label} onClick={() => setTheme(p)}>
          <Icon name={icon} />
        </button>
      ))}
    </div>
  );
}

/** Inline before first paint so a saved light/dark choice applies without a flash; no choice follows the system. */
export const THEME_BOOTSTRAP = `try{var t=localStorage.getItem('${KEY}');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`;
