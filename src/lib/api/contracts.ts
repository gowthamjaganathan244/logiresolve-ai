/**
 * Typed request contracts (validated with Zod at the API boundary) and response types for every
 * endpoint in the registry. The browser client, the demo backend and the live adapter all use
 * these, so a contract change is a compile error everywhere it matters.
 */
import { z } from 'zod';
import type { EndpointName } from './endpoints';
import type {
  AgentStatus,
  AnalyticsData,
  AssistantResponse,
  CaseLite,
  CasePage,
  CaseRequestResult,
  CustomerCase,
  CaseView,
  ContactLite,
  ContactView,
  IntegrationsData,
  MonitoringData,
  OpsMetricsResponse,
  ShipmentCaseRef,
  ShipmentView,
  StaffMember,
  TrackingEvent,
} from '@/lib/domain/types';

export const TRACKING_ID_RE = /^AU\d{6}$/;
/** Demo cases are C-83921; cases created by the AWS backend are LR-a45e90e6c95e. */
export const CASE_ID_RE = /^(C-\d{5}|LR-[A-Za-z0-9]{6,40})$/;
export const CONTACT_ID_RE = /^CT-\d{4}$/;

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max.toLocaleString('en-AU')} characters.`);
const shipmentId = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase().replace(/\s+/g, ''))
  .pipe(z.string().regex(TRACKING_ID_RE, 'Tracking numbers start with AU followed by 6 digits, like AU938472.'));
const caseId = z.string().regex(CASE_ID_RE, 'Case IDs look like C-83921 or LR-a45e90e6c95e.');
const contactId = z.string().regex(CONTACT_ID_RE, 'Contact IDs look like CT-7792.');
const caseType = z.enum(['DELAY', 'MISSING', 'DAMAGED', 'REDELIVERY', 'ADDRESS']);
const verification = z
  .object({
    postcode: z
      .string()
      .trim()
      .regex(/^\d{4}$/, 'Enter the 4-digit delivery postcode.'),
  })
  .optional();
const optionalText = (max: number) => text(max).optional();
const emptyToUndef = <T extends z.ZodTypeAny>(s: T) => z.preprocess((v) => (v === '' || v === null ? undefined : v), s.optional());

export const schemas = {
  getShipment: z.object({ shipmentId }),
  getTrackingEvents: z.object({ shipmentId }),
  getCasesForShipment: z.object({ shipmentId }),
  listShipments: z.object({
    q: optionalText(20),
    depot: optionalText(60),
    risk: emptyToUndef(z.enum(['ON_TRACK', 'AT_RISK', 'BREACHED', 'ATTEMPTED', 'UNKNOWN'])),
    carrier: emptyToUndef(z.enum(['OK', 'CONGESTION', 'WEATHER_HOLD', 'FEED_DELAYED', 'NOT_CONNECTED'])),
    service: emptyToUndef(z.enum(['EXPRESS', 'STANDARD'])),
  }),
  getCase: z.object({ caseId }),
  listCases: z.object({
    q: optionalText(80),
    status: emptyToUndef(z.enum(['ACTIVE', 'OPEN', 'AWAITING_APPROVAL', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED', 'REOPENED'])),
    priority: emptyToUndef(z.enum(['P1', 'P2', 'P3'])),
    type: emptyToUndef(caseType),
    depot: optionalText(60),
    assignee: optionalText(20),
    offset: z.coerce.number().int().min(0).max(10000).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
  }),
  getMetrics: z.object({}),
  getAnalytics: z.object({
    days: z.coerce.number().int().min(1).max(7).optional(),
    depot: optionalText(60),
    type: emptyToUndef(caseType),
  }),
  sendAssistantMessage: z.object({
    shipmentId,
    message: text(300).min(1, 'Type a message first.'),
    sessionId: z
      .string()
      .regex(/^[a-zA-Z0-9-]{8,64}$/)
      .optional(),
    caseId: caseId.nullish(),
  }),
  createInvestigation: z.object({ shipmentId, type: caseType.optional(), reason: optionalText(300), verification }),
  getCaseSummary: z.object({ caseId }),
  requestCaseRedelivery: z.object({ caseId, note: optionalText(300) }),
  requestCaseEscalation: z.object({ caseId, note: optionalText(300) }),
  reportDamage: z.object({
    shipmentId,
    description: optionalText(300),
    photos: z
      .array(
        z.object({
          name: text(120).min(1),
          type: z.string().regex(/^image\//, 'Photos must be images.'),
          sizeKb: z.number().min(0).max(10240, 'Photos must be 10 MB or smaller.'),
        }),
      )
      .max(5, 'Attach up to 5 photos.')
      .default([]),
    verification,
  }),
  requestRedelivery: z.object({
    shipmentId,
    date: z.string().regex(/^(\d{4}-\d{2}-\d{2}|COLLECT)$/, 'Choose a redelivery day.'),
    caseId: caseId.optional(),
    verification,
  }),
  requestAddressChange: z.object({
    shipmentId,
    unit: optionalText(10),
    line: optionalText(120),
    suburb: optionalText(60),
    postcode: emptyToUndef(
      z
        .string()
        .trim()
        .regex(/^\d{4}$/, 'Postcodes have 4 digits.'),
    ),
    verification,
  }),
  requestHumanHandoff: z.object({
    shipmentId,
    reason: z.enum(['refund', 'guardrail']).optional(),
    messages: z
      .array(z.object({ at: z.string().optional(), speaker: z.enum(['CUSTOMER', 'BOT']), text: text(600) }))
      .max(40)
      .default([]),
  }),
  approveAction: z.object({
    caseId,
    date: z
      .string()
      .regex(/^(\d{4}-\d{2}-\d{2}|COLLECT)$/)
      .optional(),
    verified: z.boolean().optional(),
  }),
  rejectAction: z.object({ caseId, reason: optionalText(500) }),
  requestApproval: z.object({ caseId }),
  escalateCase: z.object({ caseId, reason: optionalText(500) }),
  assignCase: z.object({
    caseId,
    assigneeId: z
      .string()
      .regex(/^[A-Z]{2}-\d{2}$/)
      .nullable(),
  }),
  addNote: z.object({ caseId, text: text(2000).min(1, 'Write a note first.') }),
  createUploadUrl: z.object({ caseId, name: text(120).min(1), type: z.string().max(100), sizeKb: z.number().min(0) }),
  addAttachment: z.object({ caseId, uploadId: z.string().regex(/^UP-[A-Za-z0-9]+$/) }),
  resolveCase: z.object({
    caseId,
    code: z.enum(
      [
        'DELIVERED',
        'REDELIVERY_BOOKED',
        'ADDRESS_UPDATED',
        'CLAIM_LODGED',
        'CUSTOMER_INFORMED',
        'PARCEL_LOCATED',
        'RETURNED_TO_SENDER',
        'DUPLICATE',
      ],
      {
        message: 'Choose a resolution.',
      },
    ),
    note: optionalText(1000),
  }),
  reopenCase: z.object({ caseId, reason: text(500).min(1, 'Give a reason for reopening.') }),
  openCaseFromAlert: z.object({ shipmentId }),
  listContacts: z.object({}),
  getContactHistory: z.object({}),
  getContact: z.object({ contactId }),
  acceptContact: z.object({ contactId }),
  holdContact: z.object({ contactId, hold: z.boolean() }),
  sendChatMessage: z.object({ contactId, text: text(500).min(1, 'Write a message first.') }),
  transferContact: z.object({ contactId, target: text(80).min(1) }),
  requestCallback: z.object({ contactId, when: z.enum(['ASAP', 'IN_1H', 'TOMORROW_AM']), note: optionalText(300) }),
  endContact: z.object({ contactId }),
  completeWrapUp: z.object({
    contactId,
    disposition: text(60).min(1, 'Choose a disposition code.'),
    note: optionalText(1000),
    caseId: caseId.optional(),
  }),
  setAgentStatus: z.object({ status: z.enum(['Available', 'Busy', 'Offline']) }),
  getAgentStatus: z.object({}),
  listStaff: z.object({}),
  getIntegrations: z.object({}),
} satisfies Record<EndpointName, z.ZodTypeAny>;

export type Params<N extends EndpointName> = z.input<(typeof schemas)[N]>;
export type ParsedParams<N extends EndpointName> = z.output<(typeof schemas)[N]>;

export interface CaseCreated {
  caseId: string;
  nextUpdateBy: string | null;
  priority?: string;
  existing: boolean;
  photos?: number;
}
export interface RedeliveryBooked {
  caseId: string;
  reference: string;
  date: string;
  until?: string | null;
}
export interface HandoffQueued {
  contactId: string;
  position: number;
  estWaitMin: number;
  existing: boolean;
}
export interface UploadAuthorised {
  uploadId: string;
  /** Live mode: presigned S3 PUT URL. Demo mode: null, nothing is uploaded anywhere. */
  url: string | null;
  expiresAt: string;
  maxSizeKb: number;
}

export interface Responses {
  getShipment: ShipmentView;
  getTrackingEvents: TrackingEvent[];
  getCasesForShipment: ShipmentCaseRef[];
  listShipments: MonitoringData;
  getCase: CaseView;
  listCases: CasePage;
  getMetrics: OpsMetricsResponse;
  getAnalytics: AnalyticsData;
  sendAssistantMessage: AssistantResponse;
  createInvestigation: CaseCreated;
  getCaseSummary: CustomerCase;
  requestCaseRedelivery: CaseRequestResult;
  requestCaseEscalation: CaseRequestResult;
  reportDamage: CaseCreated;
  requestRedelivery: RedeliveryBooked;
  requestAddressChange: { caseId: string; nextUpdateBy: string };
  requestHumanHandoff: HandoffQueued;
  approveAction: CaseView;
  rejectAction: CaseView;
  requestApproval: CaseView;
  escalateCase: CaseView;
  assignCase: CaseView;
  addNote: CaseView;
  createUploadUrl: UploadAuthorised;
  addAttachment: CaseView;
  resolveCase: CaseView;
  reopenCase: CaseView;
  openCaseFromAlert: { caseId: string };
  listContacts: ContactLite[];
  getContactHistory: ContactLite[];
  getContact: ContactView;
  acceptContact: ContactView;
  holdContact: ContactView;
  sendChatMessage: ContactView;
  transferContact: { contactId: string; target: string; status: 'TRANSFER_REQUESTED' };
  requestCallback: ContactView;
  endContact: ContactView;
  completeWrapUp: { contactId: string; disposition: string };
  setAgentStatus: { status: AgentStatus };
  getAgentStatus: { status: AgentStatus };
  listStaff: StaffMember[];
  getIntegrations: IntegrationsData;
}
export type Response<N extends EndpointName> = Responses[N];
export type { CaseLite };
