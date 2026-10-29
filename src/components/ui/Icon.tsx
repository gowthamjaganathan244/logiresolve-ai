/**
 * Original LogiResolve icon set, drawn on a 24px grid (1.6 stroke). Migrated from the prototype
 * unchanged. Not derived from any icon library.
 */
import type { ReactElement } from 'react';

const P = {
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.4 15.4 20 20" />
    </>
  ),
  box: (
    <>
      <path d="M4 8.5 12 4.5l8 4v8l-8 4-8-4z" />
      <path d="m4 8.5 8 4 8-4M12 12.5v8" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  alert: (
    <>
      <path d="M12 4.2 3.6 19h16.8z" />
      <path d="M12 10v4M12 16.6v.1" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3.5 5 6.2v5.3c0 4.3 2.9 7.6 7 9 4.1-1.4 7-4.7 7-9V6.2z" />
      <path d="m9 12.2 2.1 2.1 4-4.1" />
    </>
  ),
  spark: (
    <>
      <path d="M11 4c.6 3.9 2.6 5.9 6.5 6.5-3.9.6-5.9 2.6-6.5 6.5-.6-3.9-2.6-5.9-6.5-6.5C8.4 9.9 10.4 7.9 11 4z" />
      <path d="M18.5 15.5v4M16.5 17.5h4" />
    </>
  ),
  chat: (
    <>
      <path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 17h-9l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5z" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5.5 19.5c.9-3.3 3.4-5 6.5-5s5.6 1.7 6.5 5" />
    </>
  ),
  map: (
    <>
      <path d="M12 20.5s6-5.6 6-10.5a6 6 0 0 0-12 0c0 4.9 6 10.5 6 10.5z" />
      <circle cx="12" cy="10" r="2.2" />
    </>
  ),
  dmg: (
    <>
      <path d="M4 8.5 12 4.5l8 4v8l-8 4-8-4z" />
      <path d="m4 8.5 8 4 8-4M12 12.5l-1.6 2.4 2.2 1.6-1.1 2.6" />
    </>
  ),
  redo: (
    <>
      <path d="M5 12a7 7 0 1 0 2.1-5" />
      <path d="M5 4.5V8h3.5" />
    </>
  ),
  phone: (
    <>
      <path d="M7.5 4h-2A1.5 1.5 0 0 0 4 5.6C4.5 13 11 19.5 18.4 20a1.5 1.5 0 0 0 1.6-1.5v-2l-3.6-1.6-2 2a12 12 0 0 1-5.3-5.3l2-2z" />
    </>
  ),
  phoneOff: (
    <>
      <path d="M7.5 4h-2A1.5 1.5 0 0 0 4 5.6C4.5 13 11 19.5 18.4 20a1.5 1.5 0 0 0 1.6-1.5v-2l-3.6-1.6-2 2a12 12 0 0 1-5.3-5.3l2-2z" />
      <path d="M4 4l16 16" />
    </>
  ),
  grid: (
    <>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.8" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8" />
    </>
  ),
  list: (
    <>
      <path d="M8.5 6.5H20M8.5 12H20M8.5 17.5H20" />
      <circle cx="4.8" cy="6.5" r=".9" />
      <circle cx="4.8" cy="12" r=".9" />
      <circle cx="4.8" cy="17.5" r=".9" />
    </>
  ),
  chart: (
    <>
      <path d="M4 20h16" />
      <path d="M7 16v-4M12 16V7M17 16v-6" />
    </>
  ),
  check: (
    <>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </>
  ),
  x: (
    <>
      <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
    </>
  ),
  arrowR: (
    <>
      <path d="m10 6.5 5.5 5.5-5.5 5.5" />
    </>
  ),
  arrowL: (
    <>
      <path d="m14 6.5-5.5 5.5 5.5 5.5" />
    </>
  ),
  menu: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <path d="M9.5 4.5v15" />
    </>
  ),
  doc: (
    <>
      <path d="M7 3.5h7l4 4v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z" />
      <path d="M14 3.5v4h4M9 12h6M9 15.5h6" />
    </>
  ),
  up: (
    <>
      <path d="M12 19V6M6.5 11.5 12 6l5.5 5.5" />
    </>
  ),
  tool: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3.5" />
      <path d="M10 9v6l5-3z" />
    </>
  ),
  send: (
    <>
      <path d="M12 18.5v-13M7 10l5-5 5 5" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5M12 8v.1" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="3.5" />
      <path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6" />
    </>
  ),
  moon: (
    <>
      <path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z" />
    </>
  ),
  monitor: (
    <>
      <rect x="3.5" y="4.5" width="17" height="11.5" rx="2" />
      <path d="M9 20h6M12 16v4" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2.5" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </>
  ),
  clip: (
    <>
      <path d="m8 12.5 5.5-5.5a2.5 2.5 0 0 1 3.5 3.5L10 17.5a4 4 0 0 1-5.7-5.7l6.2-6.2" />
    </>
  ),
  note: (
    <>
      <path d="m5 19 1-4 9.5-9.5a1.8 1.8 0 0 1 2.5 2.5L8.5 17.5z" />
      <path d="m13.5 7.5 3 3M12 19.5h7" />
    </>
  ),
  headset: (
    <>
      <path d="M5 14v-2a7 7 0 0 1 14 0v2" />
      <rect x="4" y="13.5" width="3.5" height="5" rx="1.2" />
      <rect x="16.5" y="13.5" width="3.5" height="5" rx="1.2" />
      <path d="M18 18.5c0 1.4-1.6 2-4 2" />
    </>
  ),
  pause: (
    <>
      <rect x="6.5" y="5" width="3.5" height="14" rx="1" />
      <rect x="14" y="5" width="3.5" height="14" rx="1" />
    </>
  ),
  play: (
    <>
      <path d="M8 5.5v13l10-6.5z" />
    </>
  ),
  transfer: (
    <>
      <path d="M5 8.5h13M15 5.5l3 3-3 3M19 15.5H6M9 12.5l-3 3 3 3" />
    </>
  ),
  activity: (
    <>
      <path d="M3 12h4l2.5-5 4 10 2.5-5H21" />
    </>
  ),
  sliders: (
    <>
      <path d="M5 7h9M18 7h1M5 17h3M12 17h7" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="9" r="3" />
      <path d="M3.5 19c.6-2.9 2.7-4.5 5.5-4.5s4.9 1.6 5.5 4.5" />
      <circle cx="16.5" cy="8.5" r="2.5" />
      <path d="M16.5 13.5c2.2 0 3.6 1.2 4 3.5" />
    </>
  ),
  calendar: (
    <>
      <rect x="4" y="5.5" width="16" height="14.5" rx="2.5" />
      <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
    </>
  ),
  upload: (
    <>
      <path d="M12 15V4.5M7.5 9 12 4.5 16.5 9M5 15.5v3a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-3" />
    </>
  ),
  bot: (
    <>
      <rect x="5" y="8" width="14" height="11" rx="3" />
      <path d="M12 8V5.5M9.5 13.5h.1M14.5 13.5h.1" />
      <circle cx="12" cy="4.5" r="1" />
    </>
  ),
  hourglass: (
    <>
      <path d="M7 4h10M7 20h10M8 4c0 4 4 5 4 8s-4 4-4 8M16 4c0 4-4 5-4 8s4 4 4 8" />
    </>
  ),
  flask: (
    <>
      <path d="M10 4h4M10.5 4v5.2L5.6 18a1.5 1.5 0 0 0 1.3 2.2h10.2a1.5 1.5 0 0 0 1.3-2.2L13.5 9.2V4M8 15h8" />
    </>
  ),
  eye: (
    <>
      <path d="M3 12c2-3.8 5-5.7 9-5.7s7 1.9 9 5.7c-2 3.8-5 5.7-9 5.7S5 15.8 3 12z" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  camera: (
    <>
      <rect x="3.5" y="7" width="17" height="12" rx="2.5" />
      <path d="M8.5 7l1.5-2.5h4L15.5 7" />
      <circle cx="12" cy="13" r="3" />
    </>
  ),
  store: (
    <>
      <path d="M4.5 9.5 6 4.5h12l1.5 5" />
      <path d="M4.5 9.5h15v2a2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0zM6 13.5v6h12v-6M10 19.5v-4h4v4" />
    </>
  ),
  idcard: (
    <>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2.5" />
      <circle cx="9" cy="11" r="2" />
      <path d="M6 15.5c.5-1.3 1.6-2 3-2s2.5.7 3 2M14.5 10h3M14.5 13h3" />
    </>
  ),
} satisfies Record<string, ReactElement>;

export type IconName = keyof typeof P;

export function Icon({ name, className = '' }: { name: IconName; className?: string }) {
  return (
    <svg className={`icon ${className}`.trim()} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {P[name]}
    </svg>
  );
}

/** Brand mark: an L-shaped delivery route that ends in an arrow (resolved). */
export function BrandMark() {
  return (
    <span className="mark" aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <circle cx="7.5" cy="6.5" r="1.9" />
        <path d="M7.5 9v4.5a3.5 3.5 0 0 0 3.5 3.5h6.5" />
        <path d="m15 14.5 2.5 2.5-2.5 2.5" />
      </svg>
    </span>
  );
}
