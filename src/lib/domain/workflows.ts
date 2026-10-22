/**
 * Exception workflows: one per case type. Each `assess` is a pure function of the shipment,
 * its events, the carrier feed, the open case (if any) and the clock. The assistant, the case
 * summary, the agent handoff and the monitoring alerts all read from the same assessment, so a
 * shipment never tells two different stories on two different screens.
 */
import { policy, type PolicyId } from './policies';
import {
  addressText,
  attemptEvent,
  businessDaysBetween,
  deliveredEvent,
  nextBusinessDays,
  podText,
  rdLabel,
  statusWords,
  svcName,
} from './shipments';
import { DAMAGE_REPORT_WINDOW_H, REDELIVERY_WINDOW_BUSINESS_DAYS } from './rules';
import type {
  Audience,
  CarrierStatus,
  CaseRecord,
  CaseType,
  OpsTool,
  PolicyRef,
  ProposedAction,
  Risk,
  ScanGap,
  ShipmentRecord,
  TrackingEvent,
} from './types';
import { H, fmt } from '@/lib/utilities/time';

export interface WorkflowContext {
  s: ShipmentRecord;
  events: TrackingEvent[];
  gap: ScanGap;
  carrier: CarrierStatus;
  now: number;
  case?: CaseRecord | null;
  openCase?: CaseRecord | null;
  audience?: Audience;
}
export interface OpsActionSpec {
  tool: OpsTool;
  label: string;
  risk: Risk;
  options?: string[];
}
export interface Assessment {
  step: number;
  facts: string[];
  policy: PolicyRef;
  situation: string;
  customerSummary: string;
  recommended: string;
  customerAction?: ProposedAction;
  opsAction?: OpsActionSpec;
  escalation?: { recommended: boolean; reason: string };
}
export interface Workflow {
  label: string;
  steps: string[];
  assess(ctx: WorkflowContext): Assessment;
}

const lastScanFact = (s: ShipmentRecord) => `Last scan ${fmt.dt(s.lastScanAt)} at ${s.lastLocation}`;
const P = (id: PolicyId) => policy(id);

export const WORKFLOWS: Record<CaseType, Workflow> = {
  DELAY: {
    label: 'Delayed shipment',
    steps: ['Detect scan gap', 'Check carrier feed', 'Policy check', 'Open investigation', 'Depot trace', 'Customer update', 'Resolve'],
    assess(ctx) {
      const { s, gap, carrier, case: c } = ctx;
      const facts = [
        lastScanFact(s),
        gap.level === 'na'
          ? `Status: ${statusWords(s.status)}`
          : `${gap.hours}h since last scan. ${svcName(s)} limit is ${gap.thresholdHours}h`,
        `Expected delivery ${fmt.d(s.expectedDelivery)} (${svcName(s)})`,
        `Carrier feed: ${carrier.label}${carrier.note ? `. ${carrier.note}` : ''}`,
      ];
      const afterTrace = !!c?.trace;
      if (s.status === 'RETURNED')
        return {
          step: 6,
          facts,
          policy: P('DEL-7.0'),
          situation: 'Returned to sender.',
          customerSummary: 'This parcel was returned to the sender. Please contact the sender to arrange a new delivery.',
          recommended: 'No action. The sender arranges any resend.',
        };
      if (carrier.status === 'WEATHER_HOLD' && s.status !== 'DELIVERED')
        return {
          step: 5,
          facts,
          policy: P('EXC-4.4'),
          situation: `Freight held at ${s.lastLocation}. ${carrier.note ?? ''}`.trim(),
          customerSummary: `Your parcel is held at ${s.lastLocation} because of a weather hold. ${carrier.note ? carrier.note + '.' : ''} I’ll send updates as it moves.`,
          recommended: 'Send the customer the revised ETA and keep monitoring.',
          opsAction: { tool: 'notifyCustomer', label: 'Send revised ETA to customer', risk: 'low' },
        };
      if (gap.level === 'breach') {
        const pid: PolicyId = s.serviceLevel === 'EXPRESS' ? 'EXC-4.1' : 'EXC-4.2';
        const congest =
          carrier.status === 'CONGESTION'
            ? ` ${s.depot} reports congestion (${(carrier.note ?? '').toLowerCase()}), which is the likely cause.`
            : '';
        return {
          step: afterTrace ? 5 : c ? 4 : 3,
          facts,
          policy: P(pid),
          situation: `${svcName(s)} parcel with no scan for ${gap.hours} hours at ${s.lastLocation}.${congest}`,
          customerSummary: `Your parcel hasn’t been scanned for ${gap.hours} hours. ${svcName(s)} parcels are checked after ${gap.thresholdHours} hours, so I can open an investigation now.${carrier.status === 'CONGESTION' ? ' The depot has reported congestion, which is the likely cause.' : ''}`,
          recommended: afterTrace ? 'Send the customer an update with the trace result.' : `Approve a priority depot trace at ${s.depot}.`,
          customerAction: {
            tool: 'createInvestigation',
            label: 'Open a delivery investigation',
            requiresApproval: true,
            risk: 'low',
            needs: 'consent',
          },
          opsAction: afterTrace
            ? { tool: 'notifyCustomer', label: 'Send trace update to customer', risk: 'low' }
            : {
                tool: 'requestDepotTrace',
                label: `Request priority depot trace at ${s.depot}`,
                risk: s.serviceLevel === 'EXPRESS' ? 'high' : 'low',
              },
        };
      }
      if (gap.level === 'risk') {
        const at = Date.parse(s.lastScanAt) + gap.thresholdHours * H;
        return {
          step: 1,
          facts,
          policy: P('EXC-4.3'),
          situation: `Scan gap of ${gap.hours}h is close to the ${gap.thresholdHours}h ${svcName(s)} limit.`,
          customerSummary: `It’s been ${gap.hours} hours since the last scan. That’s still within the ${gap.thresholdHours}-hour ${svcName(s)} window. If there’s no scan by ${fmt.dtShort(at)}, I can open an investigation.`,
          recommended: 'Keep monitoring. Open an investigation if the limit is reached.',
        };
      }
      if (carrier.status === 'CONGESTION' && s.status !== 'DELIVERED')
        return {
          step: 2,
          facts,
          policy: P('EXC-4.5'),
          situation: `${s.depot} reports congestion.`,
          customerSummary: `Your parcel is moving, but ${s.depot} has reported congestion. It may arrive later than ${fmt.d(s.expectedDelivery)}.`,
          recommended: 'Prioritise in sort and notify the customer.',
          opsAction: { tool: 'notifyCustomer', label: 'Send delay notice to customer', risk: 'low' },
        };
      return {
        step: c ? 6 : 1,
        facts,
        policy: P('EXC-1.0'),
        situation: `Shipment ${s.status === 'DELIVERED' ? 'delivered' : 'on schedule'}.`,
        customerSummary:
          s.status === 'DELIVERED'
            ? `Your parcel was delivered. ${deliveredEvent(ctx.events)?.title ?? ''}`.trim()
            : `Your parcel is ${statusWords(s.status)} and on schedule for ${fmt.d(s.expectedDelivery)}.`,
        recommended: 'No action needed.',
      };
    },
  },
  MISSING: {
    label: 'Missing parcel',
    steps: ['Customer report', 'Check delivery evidence', 'Depot trace', 'Trace result', 'Investigations', 'Claims review', 'Resolve'],
    assess(ctx) {
      const { s, events, gap, case: c, now } = ctx;
      const del = deliveredEvent(events);
      const facts = del ? [] : [lastScanFact(s)];
      if (del)
        facts.push(
          `Delivery scan ${fmt.dt(del.at)}${del.location ? `, ${del.location}` : ''}`,
          `${Math.floor((now - Date.parse(del.at)) / H)}h since delivery scan`,
          `Proof of delivery: ${podText(s.pod, ctx.audience)}`,
        );
      else facts.push(`${gap.hours}h without a scan. Expected ${fmt.d(s.expectedDelivery)}`);
      if (c?.trace?.status === 'NO_MATCH') {
        facts.push(`Depot trace ${fmt.dtShort(c.trace.at)}: no match`);
        return {
          step: 4,
          facts,
          policy: P('EXC-6.2'),
          situation: 'Trace exhausted. The parcel hasn’t been found at any depot.',
          customerSummary: 'The depot trace didn’t find your parcel. A specialist from depot investigations now owns your case.',
          recommended: 'Escalate to depot investigations. Any compensation goes to the claims team.',
          opsAction: { tool: 'escalateToInvestigations', label: 'Escalate to depot investigations', risk: 'high' },
          escalation: { recommended: true, reason: 'Trace exhausted. A person must own this case.' },
        };
      }
      if (del && now - Date.parse(del.at) < 24 * H)
        return {
          step: 1,
          facts,
          policy: P('EXC-6.1'),
          situation: 'Delivered less than 24 hours ago and not received.',
          customerSummary: `Tracking shows delivery at ${fmt.t(del.at)} on ${fmt.dShort(del.at)}. Please check safe places and with neighbours. If it hasn’t turned up by ${fmt.dtShort(Date.parse(del.at) + 24 * H)}, I can open an investigation.`,
          recommended: 'Check delivery photo and GPS. Trace after 24 hours.',
          customerAction: {
            tool: 'createInvestigation',
            label: 'Open a missing parcel investigation now',
            requiresApproval: true,
            risk: 'low',
            needs: 'consent',
          },
          opsAction: { tool: 'requestDepotTrace', label: 'Request depot trace and delivery evidence', risk: 'low' },
        };
      return {
        step: c?.trace ? 3 : 2,
        facts,
        policy: P('EXC-6.1'),
        situation: del
          ? 'Delivery scan recorded but customer hasn’t received the parcel.'
          : `No scan for ${gap.hours} hours. Treated as missing.`,
        customerSummary: c
          ? `Investigation ${c.caseId} is running a depot trace.`
          : 'I can open a missing parcel investigation. The depot will trace the parcel and check delivery evidence.',
        recommended: c?.trace ? 'Wait for the trace result.' : `Approve a depot trace at ${s.depot}.`,
        customerAction: c
          ? undefined
          : {
              tool: 'createInvestigation',
              label: 'Open a missing parcel investigation',
              requiresApproval: true,
              risk: 'low',
              needs: 'consent',
            },
        opsAction: c?.trace ? undefined : { tool: 'requestDepotTrace', label: `Request depot trace at ${s.depot}`, risk: 'high' },
      };
    },
  },
  DAMAGED: {
    label: 'Damaged parcel',
    steps: ['Damage report', 'Photo evidence', 'Policy window', 'Lodge claim', 'Claims review', 'Customer update', 'Resolve'],
    assess(ctx) {
      const { s, events, case: c, now } = ctx;
      const del = deliveredEvent(events);
      if (!del)
        return {
          step: 0,
          facts: [lastScanFact(s)],
          policy: P('CLM-3.0'),
          situation: 'Not delivered yet.',
          customerSummary: 'Damage can be reported once the parcel is delivered.',
          recommended: 'No action until delivery.',
        };
      const reported = c ? Date.parse(c.openedAt) : now;
      const hrs = (reported - Date.parse(del.at)) / H;
      const photos = c ? c.attachments.filter((a) => /image/.test(a.type)).length : 0;
      const showSigner = s.pod?.signedBy && ctx.audience !== 'public';
      const facts = [
        `Delivered ${fmt.dt(del.at)}${showSigner ? `, signed by ${s.pod?.signedBy}` : ''}`,
        `Reported ${Math.round(hrs)}h after delivery`,
        c ? `${photos} photo${photos === 1 ? '' : 's'} attached` : 'No photos yet',
      ];
      if (s.declaredValue && ctx.audience !== 'public') facts.push(`Declared value $${s.declaredValue.toFixed(2)}`);
      if (c?.refundRequested) facts.push('Customer asked for a refund');
      const pid: PolicyId = hrs <= DAMAGE_REPORT_WINDOW_H ? 'CLM-3.1' : 'CLM-3.3';
      if (c?.claim)
        return {
          step: 5,
          facts: [...facts, `Claim ${c.claim.id} lodged`],
          policy: P(pid),
          situation: 'Claim lodged with the claims team.',
          customerSummary: `Your claim ${c.claim.id} is with the claims team.`,
          recommended: 'Tell the customer the claims team will reply within 2 business days.',
          opsAction: { tool: 'notifyCustomer', label: 'Send claim confirmation to customer', risk: 'low' },
        };
      if (c && !photos)
        return {
          step: 1,
          facts,
          policy: P(pid),
          situation: 'Damage reported without photos.',
          customerSummary: 'Please add photos of the damage so we can lodge a claim.',
          recommended:
            'Ask the receiver for photos before lodging a claim.' + (c.refundRequested ? ' Refund goes to the claims team.' : ''),
          opsAction: { tool: 'requestEvidence', label: 'Request damage photos from receiver', risk: 'low' },
        };
      return {
        step: c ? 3 : 0,
        facts,
        policy: P(pid),
        situation: `Receiver reported damage ${Math.round(hrs)}h after delivery${photos ? ` with ${photos} photos` : ''}.`,
        customerSummary: c
          ? `Your damage report is with our team as case ${c.caseId}. A claims specialist reviews the photos before a claim is lodged.`
          : hrs <= DAMAGE_REPORT_WINDOW_H
            ? 'You’re within the 48-hour window to report damage. Add photos and I’ll send a damage report to the claims team.'
            : 'It’s more than 48 hours since delivery, so a claims officer will review your report first.',
        recommended: 'Lodge a damage claim for review. The claims team decides any payment.',
        customerAction: c
          ? undefined
          : { tool: 'reportDamage', label: 'Send a damage report', requiresApproval: true, risk: 'low', needs: 'photos' },
        opsAction: { tool: 'lodgeDamageClaim', label: 'Lodge damage claim for claims review', risk: 'high' },
      };
    },
  },
  REDELIVERY: {
    label: 'Redelivery',
    steps: ['Delivery attempt', 'Check eligibility', 'Choose date', 'Book redelivery', 'Confirm', 'Resolve'],
    assess(ctx) {
      const { s, events, case: c, now } = ctx;
      const att = attemptEvent(events);
      if (!att)
        return {
          step: 0,
          facts: [lastScanFact(s), 'No delivery attempt recorded'],
          policy: P(s.status === 'DELIVERED' ? 'EXC-1.0' : 'DEL-5.0'),
          situation: 'No delivery attempt yet.',
          customerSummary:
            s.status === 'DELIVERED'
              ? 'Your parcel has already been delivered, so redelivery isn’t needed.'
              : 'Redelivery opens after the first delivery attempt. If you won’t be home, you can change the delivery address instead.',
          recommended: 'No action.',
        };
      const bd = businessDaysBetween(Date.parse(att.at), now);
      const facts = [
        `Attempted ${fmt.dt(att.at)}`,
        `${att.location || s.lastLocation}`,
        `${bd} business day${bd === 1 ? '' : 's'} since attempt (limit ${REDELIVERY_WINDOW_BUSINESS_DAYS})`,
      ];
      if (c?.redelivery)
        return {
          step: 5,
          facts: [...facts, `Booking ${c.redelivery.reference}: ${rdLabel(c.redelivery.date)}`],
          policy: P('DEL-5.1'),
          situation: 'Redelivery booked.',
          customerSummary:
            c.redelivery.date === 'COLLECT' && c.redelivery.until
              ? `Your parcel is held for collection at ${s.depot} until ${fmt.dow(c.redelivery.until)}. Bring photo ID.`
              : `Redelivery is booked for ${fmt.dow(c.redelivery.date)}.`,
          recommended: 'No further action.',
        };
      if (s.status !== 'DELIVERY_ATTEMPTED')
        return {
          step: 5,
          facts,
          policy: P('DEL-5.1'),
          situation: `Parcel is now ${statusWords(s.status)}.`,
          customerSummary: `Your parcel is ${statusWords(s.status)}.`,
          recommended: 'No action.',
        };
      if (bd > REDELIVERY_WINDOW_BUSINESS_DAYS)
        return {
          step: 1,
          facts,
          policy: P('DEL-5.2'),
          situation: 'Redelivery window expired.',
          customerSummary: 'The free redelivery window has passed. Your parcel is held at the depot for collection.',
          recommended: 'Offer depot collection.',
        };
      const options = [...nextBusinessDays(now, 3), 'COLLECT'];
      return {
        step: 2,
        facts,
        policy: P('DEL-5.1'),
        situation: 'Missed delivery. Eligible for free redelivery.',
        customerSummary: `We tried to deliver on ${fmt.dow(att.at)}. You can book one free redelivery or collect it from ${s.depot}. Pick an option below.`,
        recommended: 'Book redelivery on the receiver’s chosen date.',
        customerAction: {
          tool: 'requestRedelivery',
          label: 'Book free redelivery',
          requiresApproval: true,
          risk: 'low',
          needs: 'date',
          options,
        },
        opsAction: { tool: 'requestRedelivery', label: `Book redelivery for ${fmt.dow(options[0]!)}`, risk: 'low', options },
      };
    },
  },
  ADDRESS: {
    label: 'Address issue',
    steps: ['Address check', 'Verify receiver', 'Agent approval', 'Apply change', 'Confirm', 'Resolve'],
    assess(ctx) {
      const { s, case: c } = ctx;
      const a = s.address;
      const facts = [
        `Address on file: ${addressText(a, ctx.audience ?? 'staff')}`,
        `Address check: ${a.check.ok ? 'valid' : a.check.issue}`,
        `Status: ${statusWords(s.status)}`,
      ];
      if (c?.addressChange)
        facts.push(`Requested change: ${ctx.audience === 'public' ? 'received (details hidden)' : c.addressChange.summary}`);
      if (c?.addressChange?.applied)
        return {
          step: 5,
          facts,
          policy: P('DEL-2.5'),
          situation: 'Address updated.',
          customerSummary: 'Your delivery address has been updated.',
          recommended: 'No further action.',
        };
      if (['OUT_FOR_DELIVERY', 'DELIVERED', 'RETURNED'].includes(s.status))
        return {
          step: 0,
          facts,
          policy: P('DEL-2.6'),
          situation: 'Too late to change the address.',
          customerSummary:
            'The parcel is already out for delivery, so the address can’t be changed. If the attempt fails, you can book redelivery to a new address.',
          recommended: 'Offer redelivery after the attempt.',
        };
      if (c?.addressChange)
        return {
          step: 2,
          facts,
          policy: P('DEL-2.5'),
          situation: 'Customer asked to change the delivery address.',
          customerSummary: `Your address change for case ${c.caseId} is waiting for an agent to verify the receiver.`,
          recommended: 'Verify the receiver by phone, then apply the change.',
          opsAction: { tool: 'applyAddressChange', label: 'Apply verified address change', risk: 'low' },
        };
      if (!a.check.ok)
        return {
          step: 1,
          facts,
          policy: P('DEL-2.3'),
          situation: `${a.check.issue}. ${a.check.detail ?? ''}`.trim(),
          customerSummary: `The delivery address looks incomplete (${(a.check.issue ?? '').toLowerCase()}). Add the missing details and an agent will update it.`,
          recommended: 'Ask the receiver to confirm the full address.',
          customerAction: {
            tool: 'requestAddressChange',
            label: 'Update the delivery address',
            requiresApproval: true,
            risk: 'low',
            needs: 'address',
          },
          opsAction: { tool: 'requestAddressConfirmation', label: 'Send address confirmation request (SMS)', risk: 'low' },
        };
      return {
        step: 0,
        facts,
        policy: P('DEL-2.5'),
        situation: 'Address is valid.',
        customerSummary: 'You can change the delivery address once before it’s out for delivery. An agent will verify the receiver first.',
        recommended: 'Apply only after verification.',
        customerAction: {
          tool: 'requestAddressChange',
          label: 'Request an address change',
          requiresApproval: true,
          risk: 'low',
          needs: 'address',
        },
      };
    },
  },
};

export const CASE_TYPES = Object.keys(WORKFLOWS) as CaseType[];

export function detectWorkflow(ctx: Pick<WorkflowContext, 's' | 'gap' | 'events'>): CaseType {
  const { s, gap, events } = ctx;
  if (s.status === 'RETURNED') return 'DELAY';
  if (gap.level === 'breach' && gap.hours >= 96) return 'MISSING';
  if (s.status === 'DELIVERY_ATTEMPTED' || attemptEvent(events)) return 'REDELIVERY';
  if (!s.address.check.ok) return 'ADDRESS';
  return 'DELAY';
}

/* ---------- agent step-by-step guides (agent workspace) ---------- */
const GUIDE_START = ['Greet the customer and confirm their name', 'Verify identity: delivery postcode and mobile ending'];
const AGENT_GUIDES: Record<CaseType, string[]> = {
  DELAY: [
    'Explain the scan gap and the policy that applies',
    'Approve the depot trace or request lead approval',
    'Give the next update time',
  ],
  MISSING: [
    'Review proof of delivery (photo, GPS, signature)',
    'Check safe places and neighbours were tried',
    'Escalate to investigations if the trace found nothing',
  ],
  DAMAGED: [
    'Confirm photos are attached to the case',
    'Explain that the claims team decides any payment',
    'Lodge the claim or request lead approval',
  ],
  REDELIVERY: ['Offer weekday dates or depot collection', 'Book it and read back the reference'],
  ADDRESS: ['Read back the new address in full', 'Apply the change only after identity is verified'],
};
export const IDENTITY_STEP_INDEX = 1;
export const guideFor = (type: CaseType) => [...GUIDE_START, ...AGENT_GUIDES[type], 'Summarise next steps and complete wrap-up'];
