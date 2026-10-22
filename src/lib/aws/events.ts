/**
 * EventBridge event contracts (source "logiresolve.*"). Validated with Zod on publish and consume.
 */
import { z } from 'zod';

const base = {
  occurredAt: z.string().datetime({ offset: true }),
  requestId: z.string(),
  environment: z.enum(['development', 'staging', 'production']),
};

export const EVENT_SCHEMAS = {
  'Shipment Scanned': z.object({ ...base, shipmentId: z.string(), depot: z.string(), scanType: z.string(), location: z.string() }),
  'Scan Gap Detected': z.object({
    ...base,
    shipmentId: z.string(),
    hoursSinceScan: z.number(),
    thresholdHours: z.number(),
    level: z.enum(['risk', 'breach']),
  }),
  'Delivery SLA Breached': z.object({ ...base, shipmentId: z.string(), expectedDelivery: z.string() }),
  'Case Opened': z.object({
    ...base,
    caseId: z.string(),
    shipmentId: z.string(),
    type: z.string(),
    priority: z.enum(['P1', 'P2', 'P3']),
    source: z.string(),
  }),
  'Case Status Changed': z.object({ ...base, caseId: z.string(), from: z.string(), to: z.string(), actor: z.string() }),
  'Customer Notification Requested': z.object({ ...base, caseId: z.string(), channel: z.enum(['Email', 'SMS']), templateId: z.string() }),
  'Evidence Scan Completed': z.object({ ...base, caseId: z.string(), objectKey: z.string(), result: z.enum(['CLEAN', 'INFECTED']) }),
} as const;
export type EventDetailType = keyof typeof EVENT_SCHEMAS;
export const EVENT_SOURCE = {
  shipments: 'logiresolve.shipments',
  cases: 'logiresolve.cases',
  monitoring: 'logiresolve.monitoring',
  evidence: 'logiresolve.evidence',
} as const;
