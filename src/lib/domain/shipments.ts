import { CARRIER_LABEL, SCAN_LIMIT_H, SCAN_RISK_RATIO } from './rules';
import type {
  Address,
  Audience,
  CarrierStatus,
  ExceptionSignal,
  ProofOfDelivery,
  ScanGap,
  ShipmentRecord,
  SlaRisk,
  TrackingEvent,
} from './types';
import { H, dayKey, endOfDay, fmt, weekdayInSydney } from '@/lib/utilities/time';

/** Service level name; live shipments without a recorded service level say so instead of defaulting to Standard. */
export const svcName = (s: Pick<ShipmentRecord, 'serviceLevel'> & { unavailable?: readonly string[] }) =>
  s.unavailable?.includes('service') ? 'Service not provided' : s.serviceLevel === 'EXPRESS' ? 'Express' : 'Standard';
export const deliveredEvent = (events: TrackingEvent[]) => events.find((e) => /^Delivered/i.test(e.title));
export const attemptEvent = (events: TrackingEvent[]) => events.find((e) => /attempt/i.test(e.title));
export const statusWords = (status: string) => status.replace(/_/g, ' ').toLowerCase();

const TERMINAL = ['DELIVERED', 'RETURNED'];
/** Statuses where a scan gap is not meaningful (parcel is not moving through the network on purpose). */
const GAP_NA = ['DELIVERED', 'RETURNED', 'LABEL_CREATED', 'OUT_FOR_DELIVERY', 'DELIVERY_ATTEMPTED'];
export const isTerminal = (s: Pick<ShipmentRecord, 'status'>) => TERMINAL.includes(s.status);

/** Scan gap: hours since the last scan compared with the service's scan limit. Independent from the delivery SLA. */
export function scanGap(s: Pick<ShipmentRecord, 'status' | 'serviceLevel' | 'lastScanAt'>, now: number): ScanGap {
  const thresholdHours = SCAN_LIMIT_H[s.serviceLevel];
  if (GAP_NA.includes(s.status)) return { hours: 0, thresholdHours, ratio: 0, level: 'na' };
  const raw = (now - Date.parse(s.lastScanAt)) / H;
  const ratio = raw / thresholdHours;
  return { hours: Math.floor(raw), thresholdHours, ratio, level: ratio >= 1 ? 'breach' : ratio >= SCAN_RISK_RATIO ? 'risk' : 'ok' };
}

export const isPastDue = (s: Pick<ShipmentRecord, 'status' | 'expectedDelivery'>, now: number) =>
  !isTerminal(s) && now > endOfDay(s.expectedDelivery);

/** Delivery SLA risk: past the expected delivery day is a breach; scan-gap risk and carrier issues are "at risk". */
export function slaRisk(s: ShipmentRecord, gap: ScanGap, carrier: CarrierStatus, now: number): SlaRisk {
  if (s.status === 'DELIVERED') return 'DELIVERED';
  if (s.status === 'RETURNED') return 'RETURNED';
  if (s.status === 'DELIVERY_ATTEMPTED') return 'ATTEMPTED';
  if (isPastDue(s, now) || s.status === 'EXCEPTION') return 'BREACHED';
  if (gap.level === 'risk' || gap.level === 'breach') return 'AT_RISK';
  if (carrier.status !== 'OK' || s.status === 'DELAYED' || !s.address.check.ok) return 'AT_RISK';
  return 'ON_TRACK';
}

export function detectExceptions(s: ShipmentRecord, gap: ScanGap, carrier: CarrierStatus, now: number): ExceptionSignal[] {
  if (isTerminal(s)) return [];
  const out: ExceptionSignal[] = [];
  const missing = gap.hours >= 96;
  if (gap.level === 'breach')
    out.push({
      kind: 'SCAN_GAP',
      severity: 'high',
      workflow: missing ? 'MISSING' : 'DELAY',
      title: `No scan for ${gap.hours}h`,
      detail: `${svcName(s)} scan check is ${gap.thresholdHours}h (an app rule, not a contracted SLA). Last scanned at ${s.lastLocation}.`,
    });
  else if (gap.level === 'risk')
    out.push({
      kind: 'SCAN_GAP_RISK',
      severity: 'medium',
      workflow: 'DELAY',
      title: `Scan gap ${gap.hours}h of ${gap.thresholdHours}h`,
      detail: `Passes the ${gap.thresholdHours}h ${svcName(s)} scan check at ${fmt.dtShort(Date.parse(s.lastScanAt) + gap.thresholdHours * H)}.`,
    });
  if (isPastDue(s, now))
    out.push({
      kind: 'PAST_DUE',
      severity: 'high',
      workflow: missing ? 'MISSING' : 'DELAY',
      title: 'Past expected delivery',
      detail: `Was due ${fmt.d(s.expectedDelivery)}.`,
    });
  if (carrier.status !== 'OK')
    out.push({ kind: 'CARRIER', severity: 'medium', workflow: 'DELAY', title: carrier.label, detail: carrier.note ?? '' });
  if (!s.address.check.ok)
    out.push({
      kind: 'ADDRESS',
      severity: 'medium',
      workflow: 'ADDRESS',
      title: s.address.check.issue ?? 'Address issue',
      detail: s.address.check.detail ?? '',
    });
  if (s.status === 'DELIVERY_ATTEMPTED')
    out.push({
      kind: 'ATTEMPT',
      severity: 'medium',
      workflow: 'REDELIVERY',
      title: 'Delivery attempted',
      detail: 'Waiting for the receiver to choose a redelivery date.',
    });
  return out;
}

export const carrierStatus = (
  feed: { status: CarrierStatus['status']; note?: string; updatedAt?: string } | undefined,
  fallbackAt: string,
): CarrierStatus => {
  const status = feed?.status ?? 'OK';
  return { status, label: CARRIER_LABEL[status], note: feed?.note, updatedAt: feed?.updatedAt ?? fallbackAt };
};

const isBusinessDay = (ms: number) => {
  const wd = weekdayInSydney(ms);
  return wd !== 0 && wd !== 6;
};
/** Next n business days (Mon–Fri, Sydney) after fromMs, as YYYY-MM-DD. */
export function nextBusinessDays(fromMs: number, n: number): string[] {
  const out: string[] = [];
  let t = fromMs;
  while (out.length < n) {
    t += 24 * H;
    if (isBusinessDay(t)) out.push(dayKey(t));
  }
  return out;
}
export function businessDaysBetween(a: number, b: number): number {
  let n = 0;
  let t = a;
  while (t + 24 * H <= b) {
    t += 24 * H;
    if (isBusinessDay(t)) n++;
  }
  return n;
}
export const rdLabel = (d: string) => (d === 'COLLECT' ? 'collection from the depot' : fmt.dow(d));

export const podText = (p: ProofOfDelivery | undefined, audience: Audience = 'staff') =>
  p
    ? [
        p.photo ? 'delivery photo on file' : 'no delivery photo',
        p.signedBy ? (audience === 'public' ? 'signed by the receiver' : `signed by ${p.signedBy}`) : null,
        p.gpsMeters != null ? `GPS ${p.gpsMeters} m from the address` : null,
        p.safeDrop ? 'safe drop authorised' : null,
      ]
        .filter(Boolean)
        .join(', ')
    : 'no proof of delivery recorded';

/** Address shown to a viewer: public viewers see the suburb only. */
export const addressText = (a: Address, audience: Audience) =>
  audience === 'public' ? `${a.suburb} ${a.state} (street hidden until you verify)` : `${a.line}, ${a.suburb} ${a.state} ${a.postcode}`;

/** Masks an Australian mobile for display, keeping the last three digits. */
export const maskPhone = (p: string) => `04•• ••• ${p.replace(/\D/g, '').slice(-3)}`;
