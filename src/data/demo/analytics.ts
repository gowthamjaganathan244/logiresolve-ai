/**
 * Seeded 7-day case history (about 150 cases, mostly resolved and delivered) so the Overview,
 * Analytics and Cases screens read from one dataset. Deterministic: same seed, same history.
 */
import type {
  Attachment,
  AuditEntry,
  CaseRecord,
  CaseType,
  Customer,
  ResolutionCode,
  ServiceLevel,
  ShipmentRecord,
  StaffMember,
  TrackingEvent,
} from '@/lib/domain/types';
import { RESOLUTION_CODES, SCAN_LIMIT_H, priorityFor } from '@/lib/domain/rules';
import { DEMO_NOW, H, dayKey, fmt, iso } from '@/lib/utilities/time';

export interface HistoryTarget {
  shipments: Record<string, ShipmentRecord>;
  events: Record<string, TrackingEvent[]>;
  customers: Record<string, Customer>;
  staff: StaffMember[];
}
type HistoryCase = Omit<CaseRecord, 'slaDueAt' | 'nextUpdateBy' | 'reopenCount'>;

export function generateHistory(db: HistoryTarget): HistoryCase[] {
  let seed = 20261018;
  const rng = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(a: readonly T[]): T => a[Math.floor(rng() * a.length)]!;
  const now = Date.parse(DEMO_NOW);
  const cities = [
    ['Sydney NSW', 'SYD', 'Sydney Alexandria'],
    ['Melbourne VIC', 'MEL', 'Melbourne Truganina'],
    ['Brisbane QLD', 'BNE', 'Brisbane Eagle Farm'],
    ['Perth WA', 'PER', 'Perth Kewdale'],
    ['Adelaide SA', 'ADL', 'Adelaide Wingfield'],
    ['Canberra ACT', 'CBR', 'Canberra Fyshwick'],
    ['Gold Coast QLD', 'OOL', 'Brisbane Eagle Farm'],
    ['Newcastle NSW', 'NTL', 'Sydney Alexandria'],
    ['Geelong VIC', 'GEX', 'Melbourne Truganina'],
  ] as const;
  const first = [
    'Ava',
    'Liam',
    'Mia',
    'Ethan',
    'Zoe',
    'Lucas',
    'Ruby',
    'Hugo',
    'Chloe',
    'Oscar',
    'Maya',
    'Leo',
    'Isla',
    'Max',
    'Ella',
    'Arjun',
    'Sara',
    'Kai',
    'Nina',
    'Sam',
    'Yuki',
    'Omar',
    'Lily',
    'Ben',
  ];
  const last = [
    'Nguyen',
    'Smith',
    'Patel',
    'Chen',
    'Brown',
    'Wilson',
    'Singh',
    'Taylor',
    'Kelly',
    'Murphy',
    'Wong',
    'Martin',
    'Ali',
    'Kaur',
    'Lee',
    'Walker',
    'Hall',
    'Young',
    'King',
    'Scott',
  ];
  const types: [CaseType, number][] = [
    ['DELAY', 0.43],
    ['REDELIVERY', 0.28],
    ['ADDRESS', 0.15],
    ['DAMAGED', 0.1],
    ['MISSING', 0.04],
  ];
  const aiP: Record<CaseType, number> = { DELAY: 0.68, REDELIVERY: 0.86, ADDRESS: 0.55, DAMAGED: 0, MISSING: 0 };
  const escP: Record<CaseType, number> = { DELAY: 0.05, REDELIVERY: 0.01, ADDRESS: 0.04, DAMAGED: 0.3, MISSING: 0.55 };
  const sentBase: Record<CaseType, number> = { DELAY: -0.25, REDELIVERY: 0, ADDRESS: 0, DAMAGED: -0.5, MISSING: -0.6 };
  const resCode: Record<CaseType, ResolutionCode[]> = {
    DELAY: ['PARCEL_LOCATED', 'CUSTOMER_INFORMED', 'DELIVERED'],
    MISSING: ['PARCEL_LOCATED', 'CLAIM_LODGED'],
    DAMAGED: ['CLAIM_LODGED'],
    REDELIVERY: ['REDELIVERY_BOOKED'],
    ADDRESS: ['ADDRESS_UPDATED'],
  };
  const agents = db.staff.filter((s) => s.role === 'agent');
  const perDay = [22, 24, 21, 26, 25, 19, 13];
  let shipNo = 937001,
    caseNo = 82640,
    custNo = 300;
  const gen: HistoryCase[] = [];

  perDay.forEach((n, d) => {
    const dayStart = Date.parse(`2026-10-${12 + d}T00:00:00+11:00`);
    const span = d === 6 ? 7.4 : 14;
    for (let i = 0; i < n; i++) {
      const r = rng();
      let acc = 0;
      const type = (types.find(([, w]) => (acc += w) >= r) ?? types[0]!)[0];
      const opened = dayStart + (7 + rng() * span) * H;
      const imp = d / 6;
      let ai = rng() < aiP[type] + imp * 0.1;
      const esc = rng() < escP[type] * (1 - imp * 0.35);
      if (esc) ai = false;
      let durH = ai ? 0.1 + rng() * 1.4 : (3 + rng() * 10) * (1 - imp * 0.25);
      if (esc) durH += 6 + rng() * 8;
      const resolvedAt = opened + durH * H;
      const isOpen = resolvedAt > now;
      const [o, oc] = pick(cities);
      let dest = pick(cities);
      while (dest[1] === oc) dest = pick(cities);
      const svc: ServiceLevel = rng() < 0.35 ? 'EXPRESS' : 'STANDARD';
      const sid = 'AU' + shipNo++;
      const cid = 'CUST-' + custNo++;
      const name = `${pick(first)} ${pick(last)}`;
      db.customers[cid] = {
        name,
        email: `${name.split(' ')[0]!.toLowerCase()}@•••.com.au`,
        phone: `04•• ••• ${String(100 + Math.floor(rng() * 899))}`,
        channel: pick(['Email', 'SMS', 'Chat', 'Phone']),
      };
      const s: ShipmentRecord = {
        shipmentId: sid,
        customerId: cid,
        customerRef: `ORD-${40000 + (shipNo % 10000)}`,
        status: 'DELIVERED',
        origin: o,
        originCode: oc,
        destination: dest[0],
        destCode: dest[1],
        expectedDelivery: dayKey(opened + (svc === 'EXPRESS' ? 0 : 24 * H)),
        lastScanAt: iso(opened),
        lastLocation: dest[2],
        depot: dest[2],
        serviceLevel: svc,
        carrierName: 'LogiResolve Linehaul',
        weightKg: +(0.4 + rng() * 9).toFixed(1),
        pieces: 1 + Math.floor(rng() * 2),
        progress: 1,
        declaredValue: Math.round(40 + rng() * 300),
        address: {
          line: `${1 + Math.floor(rng() * 180)} ${pick(['Banksia', 'Wattle', 'Tern', 'Grevillea', 'Currawong', 'Waratah', 'Possum'])} ${pick(['Way', 'Close', 'Rise', 'Lane', 'Court'])}`,
          suburb: dest[0].split(' ')[0]!,
          state: dest[0].split(' ').pop()!,
          postcode: String(2000 + Math.floor(rng() * 2000)),
          check: { ok: true },
        },
      };
      const ev: TrackingEvent[] = [
        { at: iso(opened - 40 * H), title: 'Collected from sender', location: o },
        { at: iso(opened - 20 * H), title: 'In transit to destination depot', location: `Linehaul ${oc} → ${dest[1]}` },
      ];
      let reason = '';
      let facts: string[] = [];
      let policyId = 'EXC-1.0';
      const extra: Partial<CaseRecord> = {};
      const limit = SCAN_LIMIT_H[svc];
      if (type === 'DELAY') {
        const gapH = Math.round(limit * (1.05 + rng() * 0.5));
        s.lastScanAt = iso(opened - gapH * H);
        ev[1]!.at = s.lastScanAt;
        reason = `${svc === 'EXPRESS' ? 'Express' : 'Standard'} parcel with no scan for ${gapH}h at ${dest[2]}`;
        policyId = svc === 'EXPRESS' ? 'EXC-4.1' : 'EXC-4.2';
        facts = [`Last scan ${fmt.dt(s.lastScanAt)}`, `${gapH}h without a scan. Limit ${limit}h`, `Expected ${fmt.d(s.expectedDelivery)}`];
        if (isOpen) Object.assign(s, { status: 'IN_TRANSIT', progress: 0.5, lastLocation: dest[2] });
        else ev.unshift({ at: iso(resolvedAt + 3 * H), title: 'Delivered', location: dest[0] });
      }
      if (type === 'MISSING') {
        const delAt = opened - (26 + rng() * 20) * H;
        ev.unshift({ at: iso(delAt), title: 'Delivered, left at front door', location: dest[0] });
        s.lastScanAt = iso(delAt);
        s.lastLocation = 'Delivered, ' + dest[0];
        reason = 'Delivery scan recorded but receiver says it wasn’t received';
        policyId = 'EXC-6.1';
        facts = [`Delivery scan ${fmt.dt(delAt)}`, 'Receiver reported not received', 'No delivery photo on file'];
      }
      if (type === 'DAMAGED') {
        const delAt = opened - (2 + rng() * 30) * H;
        ev.unshift({ at: iso(delAt), title: 'Delivered, signed by receiver', location: dest[0] });
        s.lastScanAt = iso(delAt);
        s.lastLocation = 'Delivered, ' + dest[0];
        const ph = 1 + Math.floor(rng() * 3);
        extra.attachments = Array.from({ length: ph }, (_, k): Attachment => ({
          id: `F-${caseNo}-${k}`,
          name: `IMG_${3000 + Math.floor(rng() * 6000)}.jpg`,
          type: 'image/jpeg',
          sizeKb: Math.round(1200 + rng() * 2000),
          at: iso(opened),
          by: 'Customer',
          source: 'customer',
          scanStatus: 'CLEAN',
        }));
        reason = pick([
          'Carton crushed on arrival',
          'Contents broken, photos supplied',
          'Water damage reported',
          'Torn packaging, item scratched',
        ]);
        policyId = 'CLM-3.1';
        facts = [
          `Delivered ${fmt.dt(delAt)}`,
          `Reported ${Math.round((opened - delAt) / H)}h after delivery`,
          `${ph} photo${ph > 1 ? 's' : ''} attached`,
        ];
        if (!isOpen) extra.claim = { id: 'CLM-' + (3000 + (caseNo % 1000)), status: 'LODGED', at: iso(opened + 2 * H) };
      }
      if (type === 'REDELIVERY') {
        const attAt = opened - (1 + rng() * 6) * H;
        ev.unshift({ at: iso(attAt), title: 'Delivery attempted, card left', location: dest[2] });
        s.lastScanAt = iso(attAt);
        reason = 'Missed delivery, receiver chose a new date';
        policyId = 'DEL-5.1';
        facts = [`Attempted ${fmt.dt(attAt)}`, 'Card left at door', 'Eligible for one free redelivery'];
        if (isOpen) Object.assign(s, { status: 'DELIVERY_ATTEMPTED', progress: 0.95, lastLocation: dest[2] });
        else {
          extra.redelivery = { reference: 'RD-' + (50000 + (caseNo % 5000)), date: dayKey(resolvedAt + 24 * H) };
          ev.unshift({ at: iso(resolvedAt + 26 * H), title: 'Delivered', location: dest[0] });
        }
      }
      if (type === 'ADDRESS') {
        const issue = pick(['Unit number missing', 'Street number doesn’t match postcode', 'Receiver moved before delivery']);
        reason = issue;
        policyId = 'DEL-2.3';
        facts = [`Address check: ${issue}`, `Destination ${dest[0]}`, 'Receiver contacted by SMS'];
        if (isOpen) {
          Object.assign(s, { status: 'IN_TRANSIT', progress: 0.6, lastScanAt: iso(opened - 2 * H), lastLocation: dest[2] });
          s.address.check = { ok: false, issue, detail: 'Flagged by address validation.' };
        } else ev.unshift({ at: iso(resolvedAt + 20 * H), title: 'Delivered', location: dest[0] });
      }
      // A delivery scheduled after "now" has not happened yet: keep the parcel in the network.
      if (s.status === 'DELIVERED' && Date.parse(ev[0]!.at) > now && type !== 'MISSING' && type !== 'DAMAGED') {
        ev.shift();
        Object.assign(s, { status: 'OUT_FOR_DELIVERY', progress: 0.9, lastLocation: dest[2] });
      }
      if (s.status === 'DELIVERED')
        s.pod = { photo: rng() < 0.8, gpsMeters: Math.round(3 + rng() * (type === 'MISSING' ? 160 : 30)), safeDrop: rng() < 0.5 };
      if (s.status === 'DELIVERED' && type !== 'MISSING' && type !== 'DAMAGED') {
        s.lastScanAt = ev[0]!.at;
        s.lastLocation = 'Delivered, ' + dest[0];
      }
      ev.sort((a, b) => b.at.localeCompare(a.at));
      db.events[sid] = ev;
      db.shipments[sid] = s;
      const pr = type === 'DELAY' && svc === 'EXPRESS' ? (rng() < 0.5 ? 'P1' : 'P2') : priorityFor(type, svc);
      const human = !ai;
      const assignee = human ? pick(agents) : null;
      const caseId = 'C-' + caseNo++;
      const audit: AuditEntry[] = [
        { at: iso(opened), actor: 'Assistant', kind: 'ai', text: `Case opened: ${reason.toLowerCase()}` },
        { at: iso(opened + 6e4), actor: 'Assistant', kind: 'ai', text: `Policy check: ${policyId}` },
      ];
      if (assignee) audit.push({ at: iso(opened + 18 * 6e4), actor: 'Hannah Park', kind: 'human', text: `Assigned to ${assignee.name}` });
      if (esc)
        audit.push({
          at: iso(opened + 3 * H),
          actor: assignee ? assignee.name : 'Assistant',
          kind: 'warn',
          text: 'Escalated to team lead',
        });
      const code = pick(resCode[type]);
      const by = ai || !assignee ? 'Assistant' : assignee.name;
      if (!isOpen) audit.push({ at: iso(resolvedAt), actor: by, kind: 'ok', text: `Resolved: ${RESOLUTION_CODES[code]}` });
      gen.push({
        caseId,
        shipmentId: sid,
        customerId: cid,
        type,
        priority: pr,
        status: isOpen ? (esc ? 'ESCALATED' : human ? 'IN_PROGRESS' : 'OPEN') : 'RESOLVED',
        depot: dest[2],
        channel: pick(['Chat', 'Email', 'Phone', 'Assistant']),
        openedAt: iso(opened),
        updatedAt: iso(isOpen ? opened + 20 * 6e4 : resolvedAt),
        assigneeId: assignee ? assignee.id : null,
        aiHandled: ai,
        escalated: esc,
        sentimentScore: +Math.max(-1, Math.min(1, sentBase[type] + (rng() - 0.5) * 0.8 + imp * 0.25)).toFixed(2),
        reason,
        policyId,
        snapshot: { situation: reason + '.', facts },
        notes: [],
        attachments: extra.attachments ?? [],
        audit,
        resolution: isOpen ? null : { code, note: '', at: iso(resolvedAt), by },
        action: isOpen
          ? null
          : { id: 'ACT-' + caseId.slice(2), tool: 'done', label: RESOLUTION_CODES[code], risk: 'low', state: 'completed', by },
        ...extra,
      });
    }
  });
  return gen;
}
