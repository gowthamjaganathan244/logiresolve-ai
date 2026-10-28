/**
 * Shipment read model for the live API. Same privacy rules as the demo backend
 * (src/lib/server/demo/views.ts): public viewers get no street address, customer details or signer
 * name; owners see their own details; staff see everything. No demo hints in live mode.
 */
import { fail } from '@/lib/api/result';
import { carrierStatus, detectExceptions, scanGap, slaRisk } from '@/lib/domain/shipments';
import type { Audience, CaseRecord, ShipmentCaseRef, ShipmentRecord, ShipmentView, TrackingEvent } from '@/lib/domain/types';
import type { WorkflowContext } from '@/lib/domain/workflows';
import { iso } from '@/lib/utilities/time';
import type { Caller } from './auth';
import type { DepotFeed, Repository } from './repository';

export const audienceFor = (caller: Caller, s: ShipmentRecord): Audience =>
  caller.role !== 'customer' ? 'staff' : caller.customerId && caller.customerId === s.customerId ? 'owner' : 'public';

export async function loadShipment(repo: Repository, id: string): Promise<ShipmentRecord> {
  return (await repo.getShipment(id)) ?? fail('NOT_FOUND', `Shipment ${id} not found.`);
}

export function workflowContext(
  s: ShipmentRecord,
  events: TrackingEvent[],
  feed: DepotFeed | undefined,
  now: number,
  audience: Audience,
  extra: Partial<WorkflowContext> = {},
): WorkflowContext {
  return { s, events, gap: scanGap(s, now), carrier: carrierStatus(feed, iso(now)), now, audience, ...extra };
}

export function shipmentView(
  s: ShipmentRecord,
  cases: CaseRecord[],
  feed: DepotFeed | undefined,
  audience: Audience,
  now: number,
  customer?: ShipmentView['customer'],
): ShipmentView {
  const gap = scanGap(s, now);
  const carrier = carrierStatus(feed, iso(now));
  let exceptions = detectExceptions(s, gap, carrier, now);
  if (cases.some((c) => c.redelivery)) exceptions = exceptions.filter((e) => e.kind !== 'ATTEMPT');
  const open = cases.filter((c) => c.status !== 'RESOLVED').sort((a, b) => b.openedAt.localeCompare(a.openedAt))[0];
  const view: ShipmentView = {
    shipmentId: s.shipmentId,
    access: audience,
    status: s.status,
    origin: s.origin,
    originCode: s.originCode,
    destination: s.destination,
    destCode: s.destCode,
    expectedDelivery: s.expectedDelivery,
    lastScanAt: s.lastScanAt,
    lastLocation: s.lastLocation,
    depot: s.depot,
    serviceLevel: s.serviceLevel,
    carrierName: s.carrierName,
    weightKg: s.weightKg,
    pieces: s.pieces,
    progress: s.progress,
    pod: s.pod && (audience === 'public' ? { ...s.pod, signedBy: s.pod.signedBy ? 'the receiver' : undefined } : s.pod),
    scanGap: gap,
    slaRisk: slaRisk(s, gap, carrier, now),
    carrier,
    exceptions,
    openCaseId: open?.caseId ?? null,
    openCaseType: open?.type ?? null,
  };
  if (audience !== 'public') Object.assign(view, { address: s.address, customerRef: s.customerRef, declaredValue: s.declaredValue });
  if (audience === 'staff') Object.assign(view, { customer, customerId: s.customerId });
  return view;
}

export const caseRef = (c: CaseRecord): ShipmentCaseRef => ({
  caseId: c.caseId,
  type: c.type,
  status: c.status,
  openedAt: c.openedAt,
  nextUpdateBy: c.nextUpdateBy,
  policyId: c.policyId,
});
