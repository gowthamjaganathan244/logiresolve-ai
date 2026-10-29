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
/** UNKNOWN: live mode, no expected delivery date on record, so delivery risk can't be assessed. */
export type SlaRisk = 'ON_TRACK' | 'AT_RISK' | 'BREACHED' | 'ATTEMPTED' | 'DELIVERED' | 'RETURNED' | 'UNKNOWN';
export type ServiceLevel = 'EXPRESS' | 'STANDARD';
/** NOT_CONNECTED: live mode, where the AWS backend has no carrier feed. */
export type CarrierState = 'OK' | 'CONGESTION' | 'WEATHER_HOLD' | 'FEED_DELAYED' | 'NOT_CONNECTED';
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
  /** Live mode: fields the AWS API didn't provide (shown as "Not provided", never guessed). */
  unavailable?: ('expectedDelivery' | 'lastScanAt' | 'lastLocation' | 'parcel' | 'carrierName' | 'depot' | 'route' | 'service')[];
  /** Live mode: the status exactly as the AWS API returned it. */
  backendStatus?: string;
  /** Live mode: an updated delivery estimate, only when the API returns one separate from expectedDelivery. */
  revisedDelivery?: string;
}

/* ---------- policies and assistant ---------- */
export interface PolicyRef {
  id: string;
  title: string;
  outcome: string;
  sourceLabel: string;
}
export type ActionNeeds = 'consent' | 'date' | 'address' | 'photos';
export type CustomerTool =
  | 'createInvestigation'
  | 'requestRedelivery'
  | 'requestAddressChange'
  | 'reportDamage'
  | 'requestHumanHandoff'
  | 'requestCaseRedelivery'
  | 'requestCaseEscalation';
export interface ProposedAction {
  tool: CustomerTool;
  label: string;
  requiresApproval: boolean;
  risk: Risk;
  needs?: ActionNeeds;
  options?: string[];
  /** True when the viewer must confirm the delivery postcode before the action runs. */
  requiresVerification?: boolean;
  /** Case the action applies to (case-level requests). */
  caseId?: string;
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
  /** Demo: the matched policy. Live: absent (the agent cites SOPs inside its answer). */
  policy?: PolicyRef;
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
  /**
   * Live mode: case records the backend looked up itself (authoritative, unlike the model's prose).
   * caseStatusChecked=false means the answer must not be read as a statement about existing cases.
   */
  verified?: {
    cases: VerifiedCase[];
    caseStatusChecked: boolean;
    answerFiltered: boolean;
    proposalSource?: 'app-rules';
    /** 'verified-records': the summary is built from records only (delivery-date question, or the agent's answer was withheld or empty). */
    summarySource?: 'agent' | 'verified-records';
    /**
     * Why the summary came from records: the Lambda filtered the answer ('filtered'), it was empty,
     * it named a date or case the records don't contain, it claimed an action or case outcome the
     * records don't show, or the question was about the delivery date.
     */
    summaryReason?: 'eta-question' | 'filtered' | 'empty' | 'unverified-date' | 'unknown-case' | 'unverified-action';
    /** The agent's reply, tidied (no greeting, sign-off or citations). Only set when it passed the checks. */
    agentReply?: string;
  };
}
export interface VerifiedCase {
  caseId: string;
  status: string;
  statusLabel: string;
  type?: string;
  updatedAt?: string;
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
  /** Requests a customer made on the case (requests only; staff decide what happens). */
  customerRequests?: { redelivery?: string; escalation?: string };
}
export type SlaState = 'ON_TRACK' | 'DUE_SOON' | 'BREACHED' | 'MET' | 'MISSED';
export interface CaseSla {
  state: SlaState;
  dueAt: string;
  msLeft: number;
  /** Live mode: the AWS backend doesn't track case SLAs. */
  untracked?: boolean;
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
  /** Live mode: priority, SLA and assignment aren't tracked by the AWS backend; statusLabel is its own status. */
  untracked?: boolean;
  statusLabel?: string;
  /** Live mode: the case record itself carries a priority (otherwise priority isn't shown). */
  priorityRecorded?: boolean;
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
  /** Live mode: no case-detail route is deployed, so the audit history couldn't be loaded. */
  auditUnavailable?: boolean;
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
  /** Live mode: the backend's own status and a readable label for it (e.g. ESCALATION_REQUESTED). */
  backendStatus?: string;
  statusLabel?: string;
}
/** A customer's view of one of their cases (GET /cases/{caseId}/summary). */
export interface CustomerCase {
  caseId: string;
  shipmentId: string;
  typeLabel: string;
  /** Normalised for app logic; statusLabel is what the person sees. */
  status: CaseStatus;
  statusLabel: string;
  backendStatus?: string;
  reason?: string;
  openedAt?: string;
  updatedAt?: string;
  redeliveryRequestedAt?: string | null;
  escalationRequestedAt?: string | null;
  canRequestRedelivery: boolean;
  canRequestEscalation: boolean;
  history: { at?: string; text: string }[];
}
export interface CaseRequestResult {
  caseId: string;
  status: CaseStatus;
  statusLabel: string;
  backendStatus?: string;
  message: string;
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
  /** Live mode: measures the AWS backend doesn't record. Shown as "Not tracked", never as 0 or 100%. */
  untracked?: UntrackedMetric[];
}
export type UntrackedMetric = Exclude<keyof OpsMetrics, 'untracked' | 'openCases' | 'resolved7' | 'awaitingApproval' | 'alerts'>;
/** Live mode: GET /staff/summary, counted by the staff Lambda from the DynamoDB table. */
export interface StaffSummary {
  shipments: number;
  cases: number;
  openCases: number;
  shipmentsByStatus: [string, number][];
  casesByStatus: [string, number][];
  generatedAt: string;
  /** 'summary': GET /staff/summary. 'lists': counted from /staff/cases and /staff/shipments because the summary wasn't usable. */
  source?: 'summary' | 'lists';
}
export interface OpsMetricsResponse extends OpsMetrics {
  daily: DailyPoint[];
  summary?: StaffSummary;
  /** Live mode: why the summary couldn't be used (the counts then come from the case and shipment lists). */
  summaryProblem?: string;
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
  /** Live mode: series and totals the AWS backend doesn't record. */
  untracked?: ('slaBreaches' | 'aiResolved' | 'aiRate' | 'escRate' | 'avgResH' | 'sentiment' | 'contacts' | 'byChannel')[];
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
