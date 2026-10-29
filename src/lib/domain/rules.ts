import type { CarrierState, HandoffReason, Priority, ResolutionCode, ServiceLevel } from './types';

/** Scan-gap limits: hours without a scan before a shipment is investigated. Separate from delivery SLA. */
export const SCAN_LIMIT_H: Record<ServiceLevel, number> = { EXPRESS: 24, STANDARD: 48 };
/** A scan gap at or above this share of the limit is "at risk". */
export const SCAN_RISK_RATIO = 0.75;
/** Case-handling SLA by priority, in hours from when the case was opened (or reopened). */
export const CASE_SLA_H: Record<Priority, number> = { P1: 8, P2: 24, P3: 72 };
/** A case is "due soon" when less than this much SLA time is left. */
export const SLA_DUE_SOON_MS = 2 * 36e5;
export const REDELIVERY_WINDOW_BUSINESS_DAYS = 5;
export const DAMAGE_REPORT_WINDOW_H = 48;
export const MAX_ATTACHMENT_KB = 10 * 1024;
export const ATTACHMENT_TYPES = /^(image\/(jpeg|png|webp|heic)|application\/pdf|text\/plain)$/;

export const DEPOTS = [
  'Sydney Distribution Centre',
  'Sydney Alexandria',
  'Melbourne Truganina',
  'Melbourne Port',
  'Brisbane Eagle Farm',
  'Canberra Fyshwick',
  'Adelaide Wingfield',
  'Perth Kewdale',
] as const;

export const CARRIER_LABEL: Record<CarrierState, string> = {
  OK: 'Operating normally',
  CONGESTION: 'Depot congestion',
  WEATHER_HOLD: 'Weather hold',
  FEED_DELAYED: 'Feed delayed',
  NOT_CONNECTED: 'No carrier feed',
};

export const RESOLUTION_CODES: Record<ResolutionCode, string> = {
  DELIVERED: 'Delivered',
  REDELIVERY_BOOKED: 'Redelivery booked',
  ADDRESS_UPDATED: 'Address updated',
  CLAIM_LODGED: 'Claim lodged with claims team',
  CUSTOMER_INFORMED: 'Customer informed, no fault',
  PARCEL_LOCATED: 'Parcel located and moving',
  RETURNED_TO_SENDER: 'Returned to sender',
  DUPLICATE: 'Duplicate case',
};

export const HANDOFF_LABEL: Record<HandoffReason, string> = {
  CUSTOMER_REQUESTED_AGENT: 'Customer asked for a person',
  POLICY_REQUIRES_HUMAN: 'Policy needs a person (claim)',
  IDENTITY_VERIFICATION: 'Receiver identity must be verified',
  OUT_OF_POLICY_REQUEST: 'Request is outside policy',
  REPEAT_CONTACT: 'Repeat contact, still unresolved',
  LOW_CONFIDENCE: 'Bot wasn’t confident about the request',
};

export const QUICK_CONNECTS = ['Claims team', 'Depot investigations', 'Team lead (Hannah Park)', 'Parcel Support · Voice queue'] as const;
export const DISPOSITIONS = ['Resolved on contact', 'Case created', 'Case updated', 'Escalated', 'Callback required'] as const;
export const ESCALATION_REASONS = [
  'Customer asked for a person',
  'Policy doesn’t cover this situation',
  'Possible claim or refund',
  'Repeat contact, still unresolved',
] as const;

export const priorityFor = (type: string, service: ServiceLevel): Priority =>
  type === 'MISSING' || (type === 'DELAY' && service === 'EXPRESS') ? 'P1' : type === 'REDELIVERY' ? 'P3' : 'P2';
