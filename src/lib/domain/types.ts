/**
 * Domain model shared by the UI, the demo backend and the future live adapters.
 * Records (…Record) are what the backend stores. Views (…View / DTOs) are what the API returns.
 */

export type Role = 'customer' | 'agent' | 'lead' | 'admin';
export type ShipmentStatus =
  'LABEL_CREATED' | 'IN_TRANSIT' | 'OUT_FOR_DELIVERY' | 'DELIVERY_ATTEMPTED' | 'DELAYED' | 'EXCEPTION' | 'DELIVERED' | 'RETURNED';
export type CaseStatus = 'OPEN' | 'AWAITING_APPROVAL' | 'IN_PROGRESS' | 'ESCALATED' | 'RESOLVED' | 'REOPENED';
export type CaseType = 'DELAY' | 'MISSING' | 'DAMAGED' | 'REDELIVERY' | 'ADDRESS';
export type Priority = 'P1' | 'P2' | 'P3';
export type ActionState = 'proposed' | 'awaiting' | 'approved' | 'running' | 'completed' | 'failed' | 'rejected' | 'denied' | 'timeout';
export type SlaRisk = 'ON_TRACK' | 'AT_RISK' | 'BREACHED' | 'ATTEMPTED' | 'DELIVERED' | 'RETURNED';
export type ServiceLevel = 'EXPRESS' | 'STANDARD';
export type CarrierState = 'OK' | 'CONGESTION' | 'WEATHER_HOLD' | 'FEED_DELAYED';
export type Risk = 'low' | 'high';
export type SentimentLabel = 'NEGATIVE' | 'NEUTRAL' | 'POSITIVE' | 'MIXED';
export type ResolutionCode =
  | 'DELIVERED'
  | 'REDELIVERY_BOOKED'
  | 'ADDRESS_UPDATED'
  | 'CLAIM_LODGED'
  | 'CUSTOMER_INFORMED'
  | 'PARCEL_LOCATED'
  | 'RETURNED_TO_SENDER'
  | 'DUPLICATE';
export type HandoffReason =
  | 'CUSTOMER_REQUESTED_AGENT'
  | 'POLICY_REQUIRES_HUMAN'
  | 'IDENTITY_VERIFICATION'
  | 'OUT_OF_POLICY_REQUEST'
  | 'REPEAT_CONTACT'
  | 'LOW_CONFIDENCE';
export type ContactState = 'QUEUED' | 'CONNECTED' | 'ON_HOLD' | 'ACW' | 'ENDED' | 'TRANSFERRED';
export type Channel = 'VOICE' | 'CHAT';
export type AgentStatus = 'Available' | 'Busy' | 'Offline';
/** Who is looking at a shipment. Public viewers know only the tracking number. */
export type Audience = 'public' | 'owner' | 'staff';

/* ---------- shipments ---------- */
export interface AddressCheck {
  ok: boolean;
  issue?: string;
  detail?: string;
}
export interface Address {
  line: string;
  suburb: string;
  state: string;
  postcode: string;
  check: AddressCheck;
}
export interface ProofOfDelivery {
  photo: boolean;
  gpsMeters?: number;
  signedBy?: string;
  safeDrop?: boolean;
}
export interface ShipmentRecord {
  shipmentId: string;
  customerId: string;
  customerRef?: string;
  status: ShipmentStatus;
  origin: string;
  originCode: string;
  destination: string;
  destCode: string;
  expectedDelivery: string;
  lastScanAt: string;
  lastLocation: string;
  depot: string;
  serviceLevel: ServiceLevel;
  carrierName: string;
  weightKg: number;
  pieces: number;
  progress: number;
  declaredValue?: number;
  pod?: ProofOfDelivery;
  address: Address;
}
export interface TrackingEvent {
  at: string;
  title: string;
  location: string;
}
export interface ScanGap {
  hours: number;
  thresholdHours: number;
  ratio: number;
  level: 'na' | 'ok' | 'risk' | 'breach';
}
export interface CarrierStatus {
  status: CarrierState;
  label: string;
  note?: string;
  updatedAt: string;
}
export interface ExceptionSignal {
  kind: 'SCAN_GAP' | 'SCAN_GAP_RISK' | 'PAST_DUE' | 'CARRIER' | 'ADDRESS' | 'ATTEMPT';
  severity: 'high' | 'medium';
  title: string;
  detail: string;
  workflow: CaseType;
}
export interface Customer {
  name: string;
  email: string;
  phone: string;
  channel: string;
}
/** Shipment as returned by the API. Private fields are present only for owners and staff. */
export interface ShipmentView {
  shipmentId: string;
  access: Audience;
  status: ShipmentStatus;
  origin: string;
  originCode: string;
  destination: string;
  destCode: string;
  expectedDelivery: string;
  lastScanAt: string;
  lastLocation: string;
  depot: string;
  serviceLevel: ServiceLevel;
  carrierName: string;
  weightKg: number;
  pieces: number;
  progress: number;
  pod?: ProofOfDelivery;
  scanGap: ScanGap;
  slaRisk: SlaRisk;
  carrier: CarrierStatus;
  exceptions: ExceptionSignal[];
  openCaseId: string | null;
  openCaseType: CaseType | null;
  /** Owner and staff only. */
  address?: Address;
  customerRef?: string;
  declaredValue?: number;
  /** Staff only. */
  customer?: Customer;
  customerId?: string;
  /** Demo mode only: lets testers complete the postcode check without knowing the data. */
  demoVerificationHint?: string;
}

/* ---------- policies and assistant ---------- */
export interface PolicyRef {
  id: string;
  title: string;
  outcome: string;
  sourceLabel: string;
}
export type ActionNeeds = 'consent' | 'date' | 'address' | 'photos';
export type CustomerTool = 'createInvestigation' | 'requestRedelivery' | 'requestAddressChange' | 'reportDamage' | 'requestHumanHandoff';
export interface ProposedAction {
  tool: CustomerTool;
  label: string;
  requiresApproval: boolean;
  risk: Risk;
  needs?: ActionNeeds;
  options?: string[];
  /** True when the viewer must confirm the delivery postcode before the action runs. */
  requiresVerification?: boolean;
}
export interface RetrievedPassage {
  policyId: string;
  source: string;
  excerpt: string;
  score: number;
}
export interface GuardrailResult {
  action: 'NONE' | 'BLOCKED';
  category?: 'PROMPT_INJECTION' | 'OTHER_CUSTOMER_DATA' | 'PAYMENT_DATA' | 'ABUSE' | 'UNSUPPORTED_ACTION';
  reason?: string;
}
export interface AssistantResponse {
  summary: string;
  facts: string[];
  policy: PolicyRef;
  proposedAction?: ProposedAction;
  escalation?: { recommended: boolean; reason: string };
  intent: { name: string; confidence: number };
  workflow: { type: CaseType; step: number; steps: string[] };
  /** Simulated Knowledge Base retrieval. Rule-based in demo mode. */
  retrieval: { engine: 'demo-rules' | 'bedrock-kb'; passages: RetrievedPassage[] };
  guardrail: GuardrailResult;
  memory: { turns: number; recalled?: string };
  /** How the answer was produced. 'demo-rules' is deterministic code, not model inference. */
  generatedBy: 'demo-rules' | 'bedrock-agent';
}

/* ---------- cases ---------- */
export type AuditKind = 'ai' | 'tool' | 'ok' | 'warn' | 'human' | 'note';
export interface AuditEntry {
  at: string;
  actor: string;
  kind: AuditKind;
  text: string;
  simulated?: boolean;
}
export interface CaseNote {
  id: string;
  at: string;
  by: string;
  text: string;
}
export type ScanStatus = 'PENDING_SCAN' | 'CLEAN' | 'INFECTED';
export interface Attachment {
  id: string;
  name: string;
  type: string;
  sizeKb: number;
  at: string;
  by: string;
  source: 'customer' | 'agent';
  scanStatus?: ScanStatus;
}
export type OpsTool =
  | 'notifyCustomer'
  | 'requestDepotTrace'
  | 'escalateToInvestigations'
  | 'lodgeDamageClaim'
  | 'requestEvidence'
  | 'requestAddressConfirmation'
  | 'applyAddressChange'
  | 'requestRedelivery'
  | 'none'
  | 'done';
export interface CaseAction {
  id: string;
  tool: OpsTool;
  label: string;
  risk: Risk;
  state: ActionState;
  requiresApproval?: boolean;
  options?: string[];
  by?: string;
  completedAt?: string;
}
export interface Resolution {
  code: ResolutionCode;
  note: string;
  at: string;
  by: string;
}
export interface CaseRecord {
  caseId: string;
  shipmentId: string;
  customerId: string;
  type: CaseType;
  priority: Priority;
  status: CaseStatus;
  depot: string;
  channel: string;
  openedAt: string;
  updatedAt: string;
  assigneeId: string | null;
  aiHandled: boolean;
  escalated: boolean;
  sentimentScore: number;
  reason: string;
  policyId: string;
  snapshot: { situation: string; facts: string[] };
  notes: CaseNote[];
  attachments: Attachment[];
  audit: AuditEntry[];
  resolution: Resolution | null;
  previousResolutions?: Resolution[];
  reopenCount: number;
  slaDueAt: string;
  nextUpdateBy: string | null;
  action: CaseAction | null;
  isNew?: boolean;
  refundRequested?: boolean;
  trace?: { status: 'REQUESTED' | 'NO_MATCH' | 'FOUND'; at: string };
  claim?: { id: string; status: 'LODGED'; at: string };
  redelivery?: { reference: string; date: string; until?: string | null };
  addressChange?: { next: Omit<Address, 'check'>; summary: string; applied: boolean; requestedAt: string };
  evidenceRefs?: string[];
}
export type SlaState = 'ON_TRACK' | 'DUE_SOON' | 'BREACHED' | 'MET' | 'MISSED';
export interface CaseSla {
  state: SlaState;
  dueAt: string;
  msLeft: number;
}
export interface CaseLite {
  caseId: string;
  shipmentId: string;
  type: CaseType;
  priority: Priority;
  status: CaseStatus;
  depot: string;
  reason: string;
  sentiment: 'negative' | 'neutral' | 'positive';
  openedAt: string;
  updatedAt: string;
  assignee: { id: string; name: string } | null;
  sla: CaseSla;
  aiHandled: boolean;
  isNew: boolean;
  reopenCount: number;
  customerName?: string;
  route: string;
  action: Pick<CaseAction, 'label' | 'state' | 'risk' | 'tool'> | null;
}
export interface CaseSummary {
  situation: string;
  facts: string[];
  policy: PolicyRef;
  recommended: string;
}
export interface CaseView extends Omit<CaseRecord, 'assigneeId' | 'isNew'>, Omit<CaseLite, 'action'> {
  summary: CaseSummary;
  workflow: { type: CaseType; label: string; steps: string[]; step: number };
  customer: Customer;
  shipment: ShipmentView;
  allowedTransitions: CaseStatus[];
}
export interface CasePage {
  items: CaseLite[];
  total: number;
  offset: number;
  limit: number;
}
export interface ShipmentCaseRef {
  caseId: string;
  type: CaseType;
  status: CaseStatus;
  openedAt: string;
  nextUpdateBy: string | null;
  policyId: string;
}

/* ---------- contacts ---------- */
export interface Utterance {
  at: string;
  speaker: 'BOT' | 'CUSTOMER' | 'AGENT' | 'SYSTEM';
  text: string;
}
export interface LexResult {
  bot: string;
  version: string;
  intent: string;
  confidence: number;
  slots: Record<string, string>;
}
export interface ContactEvent {
  at: string;
  event: 'QUEUED' | 'ACCEPTED' | 'HELD' | 'RESUMED' | 'TRANSFERRED' | 'ENDED' | 'CALLBACK_REQUESTED' | 'WRAPPED_UP' | 'MESSAGE';
  by: string;
  detail?: string;
}
export interface ContactRecord {
  contactId: string;
  channel: Channel;
  queue: string;
  state: ContactState;
  queuedAt: string;
  connectedAt?: string;
  endedAt?: string;
  customerId: string;
  shipmentId: string;
  handoffReason: HandoffReason;
  lex: LexResult;
  transcript: Utterance[];
  agentName?: string;
  transfer?: { target: string; at: string };
  callback?: { requestedFor: string; number: string; at: string };
  disposition?: string;
  history: ContactEvent[];
}
export interface ContactLite {
  contactId: string;
  channel: Channel;
  queue: string;
  state: ContactState;
  queuedAt: string;
  connectedAt?: string;
  endedAt?: string;
  customerName?: string;
  shipmentId: string;
  intent: string;
  sentiment: { score: number; label: SentimentLabel };
  agent: string | null;
  disposition?: string;
  transferTarget?: string;
}
export interface Handoff {
  reason: string;
  goal: string;
  botActions: string[];
  nextStep: string;
  tone: string;
  workflowType: CaseType;
  workflowLabel: string;
  policy: PolicyRef;
  caseId: string | null;
  canCreateCase: boolean;
}
export interface ContactView extends Omit<ContactRecord, 'transcript'>, Omit<ContactLite, 'transcript'> {
  transcript: (Utterance & { sentiment: { score: number; label: SentimentLabel } | null })[];
  sentimentTrend: number[];
  customer: Customer;
  shipment: ShipmentView;
  events: TrackingEvent[];
  cases: CaseLite[];
  handoff: Handoff;
}

/* ---------- monitoring and metrics ---------- */
export interface DepotSummary {
  depot: string;
  total: number;
  atRisk: number;
  breached: number;
  carrier: CarrierStatus;
}
export interface MonitoringAlert {
  shipmentId: string;
  depot: string;
  serviceLevel: ServiceLevel;
  route: string;
  openCaseId: string | null;
  signals: ExceptionSignal[];
  severity: 'high' | 'medium';
}
export interface MonitoringData {
  items: ShipmentView[];
  depots: DepotSummary[];
  alerts: MonitoringAlert[];
  checkedAt: string;
  summary: { inNetwork: number; atRisk: number; breached: number; alertsNoCase: number };
}
export interface DailyPoint {
  key: string;
  label: string;
  opened: number;
  resolved: number;
  aiRate: number;
  escRate: number;
  avgResH: number;
  sentiment: number;
}
export interface OpsMetrics {
  openCases: number;
  openDelta: number;
  priorityCases: number;
  unassignedP1: number;
  aiResolvedPct: number;
  aiResolvedPct24: number;
  resolved7: number;
  avgResolutionH: number;
  avgResolutionH24: number;
  awaitingApproval: number;
  slaBreached: number;
  slaDueSoon: number;
  unassigned: number;
  oldestUnassignedMs: number;
  queuedContacts: number;
  alerts: number;
}
export interface OpsMetricsResponse extends OpsMetrics {
  daily: DailyPoint[];
}
export interface AnalyticsData {
  rangeDays: number;
  filters: { depot?: string; type?: CaseType };
  daily: DailyPoint[];
  byType: [string, number][];
  byDepot: [string, number][];
  byChannel: [string, number][];
  byStatus: [string, number][];
  shipmentStatus: [string, number][];
  contacts: { handled: number; queued: number; transferred: number; voice: number; chat: number };
  total: number;
  resolved: number;
  open: number;
  slaBreaches: number;
  escalations: number;
  escalationPct: number;
  aiResolved: number;
  sentimentNet: number;
  metrics: OpsMetrics;
}
export interface StaffMember {
  id: string;
  name: string;
  role: Role;
}
export type IntegrationStatus = 'NOT_CONNECTED' | 'PLANNED' | 'DEMONSTRATION' | 'CONNECTED' | 'DEGRADED';
export interface IntegrationItem {
  name: string;
  area: string;
  detail: string;
  status: IntegrationStatus;
  envVars: string[];
  configured: boolean;
}
export interface IntegrationsData {
  mode: 'demo' | 'live';
  region: string;
  items: IntegrationItem[];
  policySettings: {
    scanLimitHours: Record<ServiceLevel, number>;
    caseSlaHours: Record<Priority, number>;
    redeliveryWindowBusinessDays: number;
    damageReportWindowHours: number;
  };
  carriers: { name: string; depots: string[]; feed: string }[];
}
