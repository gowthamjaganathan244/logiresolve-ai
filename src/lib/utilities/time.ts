/**
 * Demo clock and Australia/Sydney formatting.
 *
 * The demonstration dataset is anchored to DEMO_NOW. The clock starts there and advances in
 * real time, so SLA countdowns, queue waits and scan gaps keep moving while you use the app.
 * Set NEXT_PUBLIC_DEMO_CLOCK=real to use the actual Australia/Sydney time instead (the fixed
 * dataset will then look old, which is expected).
 *
 * The server owns the authoritative clock. Browsers re-anchor to the server's value from every
 * API response (meta.now), so timers in the UI agree with the data the server computed.
 */
export const TZ = 'Australia/Sydney';
export const H = 36e5;
export const MIN = 6e4;
export const DEMO_NOW = '2026-10-18T14:41:00+11:00';

type Anchor = { demoMs: number; realMs: number };
const g = globalThis as unknown as { __lrClockAnchor?: Anchor };
// Live mode always runs on real time; the fixed demo clock applies to demo mode only.
const isRealClock = () => process.env.NEXT_PUBLIC_DEMO_CLOCK === 'real' || process.env.NEXT_PUBLIC_APP_MODE === 'live';
const anchor = (): Anchor => (g.__lrClockAnchor ??= { demoMs: Date.parse(DEMO_NOW), realMs: Date.now() });

export const clock = {
  now(): number {
    if (isRealClock()) return Date.now();
    const a = anchor();
    return a.demoMs + (Date.now() - a.realMs);
  },
  iso(): string {
    return new Date(this.now()).toISOString();
  },
  /** Re-anchor to an authoritative demo time (used by the browser after each API response). */
  sync(demoMs: number): void {
    if (Number.isFinite(demoMs)) g.__lrClockAnchor = { demoMs, realMs: Date.now() };
  },
  /** Restart the demo clock at DEMO_NOW (used by "Reset demo data"). */
  reset(): void {
    g.__lrClockAnchor = { demoMs: Date.parse(DEMO_NOW), realMs: Date.now() };
  },
};

const formatters = new Map<string, Intl.DateTimeFormat>();
const dtf = (o: Intl.DateTimeFormatOptions, locale = 'en-AU') => {
  const key = locale + JSON.stringify(o);
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { timeZone: TZ, ...o });
    formatters.set(key, f);
  }
  return f;
};

export type DateInput = string | number;
/** Accepts ISO timestamps, epoch ms, or calendar days ('2026-10-18', read as midday Sydney time). */
export const toDate = (v: DateInput): Date => new Date(typeof v === 'number' ? v : v.length === 10 ? `${v}T12:00:00+11:00` : v);

/** Time-zone abbreviation for an instant in Sydney (AEDT in summer, AEST in winter). */
export const tzAbbr = (v: DateInput): string => {
  if (!valid(v)) return 'AEDT';
  const part = dtf({ timeZoneName: 'short' })
    .formatToParts(toDate(v))
    .find((p) => p.type === 'timeZoneName');
  return part?.value && /^AE[DS]T$/.test(part.value) ? part.value : 'AEDT';
};

const time = (v: DateInput) => dtf({ hour: '2-digit', minute: '2-digit', hour12: false }).format(toDate(v));
const dShort = (v: DateInput, year = false) =>
  dtf(year ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' }).format(toDate(v));

/** Live records can lack a date: show "—" instead of throwing "Invalid time value" and breaking the page. */
const valid = (v: DateInput) => (v || v === 0) && !Number.isNaN(toDate(v).getTime());
const safe =
  (f: (v: DateInput) => string) =>
  (v: DateInput): string =>
    valid(v) ? f(v) : '—';

export const fmt = {
  d: safe((v): string => dtf({ day: 'numeric', month: 'short', year: 'numeric' }).format(toDate(v))),
  dShort: safe((v) => dtf({ day: 'numeric', month: 'short' }).format(toDate(v))),
  dow: safe((v) => dtf({ weekday: 'short', day: 'numeric', month: 'short' }).format(toDate(v))),
  t: safe((v) => dtf({ hour: '2-digit', minute: '2-digit', hour12: false }).format(toDate(v))),
  dt: safe((v): string => `${dShort(v, true)}, ${time(v)} ${tzAbbr(v)}`),
  dtShort: safe((v): string => `${dShort(v)}, ${time(v)}`),
  rel(v: DateInput, now = clock.now()) {
    const m = Math.round((now - toDate(v).getTime()) / MIN);
    if (m < 1) return 'just now';
    if (m < 60) return `${m}m ago`;
    const h = Math.round(m / 60);
    if (h < 48) return `${h}h ago`;
    return `${Math.round(h / 24)}d ago`;
  },
  dur(ms: number) {
    const neg = ms < 0;
    const abs = Math.abs(ms);
    const m = Math.floor(abs / MIN),
      h = Math.floor(m / 60),
      d = Math.floor(h / 24);
    const s = d >= 2 ? `${d}d ${h % 24}h` : h ? `${h}h ${m % 60}m` : `${m}m`;
    return neg ? '-' + s : s;
  },
  clock(ms: number) {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  },
  hours: (h: number) => `${h < 10 ? h.toFixed(1) : Math.round(h)}h`,
  kb: (k: number) => (k >= 1024 ? `${(k / 1024).toFixed(1)} MB` : `${Math.round(k)} KB`),
};

/** Calendar day in Sydney as YYYY-MM-DD. */
export const dayKey = (v: DateInput): string => dtf({ year: 'numeric', month: '2-digit', day: '2-digit' }, 'en-CA').format(toDate(v));

/** 0 = Sunday … 6 = Saturday, evaluated in Sydney. */
export const weekdayInSydney = (v: DateInput): number => {
  const w = dtf({ weekday: 'short' }, 'en-US').format(toDate(v));
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(w);
};

/** End of a calendar day in Sydney. October dates use AEDT (+11:00), matching the dataset. */
export const endOfDay = (day: string): number => Date.parse(`${day}T23:59:59+11:00`);

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
export const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
export const iso = (ms: number) => new Date(ms).toISOString();
