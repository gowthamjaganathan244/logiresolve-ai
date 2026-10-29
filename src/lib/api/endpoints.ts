/**
 * One registry drives the browser client, the Next.js route handler, the demo backend, the live
 * adapter and the API documentation. Paths mirror the planned API Gateway routes.
 *
 * perm:    permission the backend enforces (no perm = customer-facing, still identity-checked).
 * command: changes business state. Commands accept an Idempotency-Key and are labelled
 *          Simulated (demo) or Confirmed (live) in the UI.
 * aws:     planned AWS target. Descriptive only; nothing here calls AWS.
 */
import type { Permission } from '@/lib/domain/roles';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH';
export interface EndpointDef {
  method: HttpMethod;
  path: string;
  perm?: Permission;
  command?: boolean;
  aws: string;
  lambda: string;
}

export const ENDPOINTS = {
  getShipment: {
    method: 'GET',
    path: '/shipments/{shipmentId}',
    aws: 'Lambda shipments · DynamoDB LogiResolveCore (SHIP#)',
    lambda: 'lr-shipments',
  },
  getTrackingEvents: {
    method: 'GET',
    path: '/shipments/{shipmentId}/events',
    aws: 'Lambda shipments · DynamoDB LogiResolveCore (EVT#)',
    lambda: 'lr-shipments',
  },
  getCasesForShipment: {
    method: 'GET',
    path: '/shipments/{shipmentId}/cases',
    aws: 'Lambda cases · DynamoDB GSI1 (shipment → cases)',
    lambda: 'lr-cases',
  },
  listShipments: {
    method: 'GET',
    path: '/monitoring/shipments',
    perm: 'monitor.view',
    aws: 'Lambda monitoring · DynamoDB GSI2 (depot) · EventBridge scan-gap rule',
    lambda: 'lr-monitoring',
  },
  getCase: {
    method: 'GET',
    path: '/cases/{caseId}',
    perm: 'cases.view',
    aws: 'Lambda cases · DynamoDB LogiResolveCore (CASE#)',
    lambda: 'lr-cases',
  },
  listCases: {
    method: 'GET',
    path: '/cases',
    perm: 'cases.view',
    aws: 'Lambda cases · DynamoDB GSI3 (status/priority)',
    lambda: 'lr-cases',
  },
  getMetrics: {
    method: 'GET',
    path: '/metrics/operations',
    perm: 'ops.view',
    aws: 'Lambda metrics · DynamoDB aggregates from Streams',
    lambda: 'lr-metrics',
  },
  getAnalytics: {
    method: 'GET',
    path: '/metrics/analytics',
    perm: 'analytics.view',
    aws: 'Lambda metrics · DynamoDB aggregates',
    lambda: 'lr-metrics',
  },
  sendAssistantMessage: {
    method: 'POST',
    path: '/assistant/messages',
    aws: 'Bedrock AgentCore Runtime · Gateway tools · Knowledge Base · Guardrails · Memory',
    lambda: 'lr-assistant-proxy',
  },
  createInvestigation: { method: 'POST', path: '/cases', command: true, aws: 'Lambda cases · EventBridge CaseOpened', lambda: 'lr-cases' },
  getCaseSummary: {
    method: 'GET',
    path: '/cases/{caseId}/summary',
    aws: 'API Gateway GET /cases/{caseId} · Lambda logiresolve-dev-cases (owner only)',
    lambda: 'logiresolve-dev-cases',
  },
  requestCaseRedelivery: {
    method: 'POST',
    path: '/cases/{caseId}/redelivery-request',
    command: true,
    aws: 'API Gateway POST /cases/{caseId}/redelivery · Lambda logiresolve-dev-cases (records a request; no carrier booking)',
    lambda: 'logiresolve-dev-cases',
  },
  requestCaseEscalation: {
    method: 'POST',
    path: '/cases/{caseId}/escalation-request',
    command: true,
    aws: 'API Gateway POST /cases/{caseId}/escalate · Lambda logiresolve-dev-cases (records a request)',
    lambda: 'logiresolve-dev-cases',
  },
  reportDamage: {
    method: 'POST',
    path: '/shipments/{shipmentId}/damage-reports',
    command: true,
    aws: 'Lambda cases · S3 evidence (presigned)',
    lambda: 'lr-cases',
  },
  requestRedelivery: {
    method: 'POST',
    path: '/shipments/{shipmentId}/redelivery',
    command: true,
    aws: 'Lambda shipment-actions · carrier booking API',
    lambda: 'lr-shipment-actions',
  },
  requestAddressChange: {
    method: 'POST',
    path: '/shipments/{shipmentId}/address-change',
    command: true,
    aws: 'Lambda shipment-actions · approval task',
    lambda: 'lr-shipment-actions',
  },
  requestHumanHandoff: {
    method: 'POST',
    path: '/handoffs',
    command: true,
    aws: 'Lambda contact-centre · Amazon Connect StartChatContact',
    lambda: 'lr-contact-centre',
  },
  approveAction: {
    method: 'POST',
    path: '/cases/{caseId}/actions/current/approve',
    perm: 'actions.approve',
    command: true,
    aws: 'Lambda case-actions · Step Functions SendTaskSuccess',
    lambda: 'lr-case-actions',
  },
  rejectAction: {
    method: 'POST',
    path: '/cases/{caseId}/actions/current/reject',
    perm: 'actions.approve',
    command: true,
    aws: 'Lambda case-actions · Step Functions SendTaskFailure',
    lambda: 'lr-case-actions',
  },
  requestApproval: {
    method: 'POST',
    path: '/cases/{caseId}/approval-requests',
    perm: 'cases.note',
    command: true,
    aws: 'Lambda case-actions · SNS to Operations Leads',
    lambda: 'lr-case-actions',
  },
  escalateCase: {
    method: 'POST',
    path: '/cases/{caseId}/escalations',
    perm: 'cases.escalate',
    command: true,
    aws: 'Lambda cases · Connect task (optional)',
    lambda: 'lr-cases',
  },
  assignCase: {
    method: 'PATCH',
    path: '/cases/{caseId}/assignee',
    perm: 'cases.assign',
    command: true,
    aws: 'Lambda cases · conditional write',
    lambda: 'lr-cases',
  },
  addNote: { method: 'POST', path: '/cases/{caseId}/notes', perm: 'cases.note', command: true, aws: 'Lambda cases', lambda: 'lr-cases' },
  createUploadUrl: {
    method: 'POST',
    path: '/cases/{caseId}/attachments/upload-url',
    perm: 'cases.note',
    command: true,
    aws: 'Lambda evidence · S3 presigned PUT (private bucket)',
    lambda: 'lr-evidence',
  },
  addAttachment: {
    method: 'POST',
    path: '/cases/{caseId}/attachments',
    perm: 'cases.note',
    command: true,
    aws: 'Lambda evidence · S3 HeadObject · GuardDuty Malware Protection result',
    lambda: 'lr-evidence',
  },
  resolveCase: {
    method: 'POST',
    path: '/cases/{caseId}/resolve',
    perm: 'cases.resolve',
    command: true,
    aws: 'Lambda cases · EventBridge CaseResolved',
    lambda: 'lr-cases',
  },
  reopenCase: {
    method: 'POST',
    path: '/cases/{caseId}/reopen',
    perm: 'cases.reopen',
    command: true,
    aws: 'Lambda cases',
    lambda: 'lr-cases',
  },
  openCaseFromAlert: {
    method: 'POST',
    path: '/monitoring/alerts/{shipmentId}/cases',
    perm: 'monitor.openCase',
    command: true,
    aws: 'Lambda cases',
    lambda: 'lr-cases',
  },
  listContacts: {
    method: 'GET',
    path: '/connect/contacts',
    perm: 'contacts.handle',
    aws: 'Lambda contact-centre · Connect contact events (DynamoDB projection)',
    lambda: 'lr-contact-centre',
  },
  getContactHistory: {
    method: 'GET',
    path: '/connect/contacts/history',
    perm: 'contacts.handle',
    aws: 'Lambda contact-centre · DynamoDB contact references',
    lambda: 'lr-contact-centre',
  },
  getContact: {
    method: 'GET',
    path: '/connect/contacts/{contactId}',
    perm: 'contacts.handle',
    aws: 'Connect DescribeContact · Contact Lens real-time segments',
    lambda: 'lr-contact-centre',
  },
  acceptContact: {
    method: 'POST',
    path: '/connect/contacts/{contactId}/accept',
    perm: 'contacts.handle',
    command: true,
    aws: 'Amazon Connect Streams (CCP, in browser)',
    lambda: 'n/a (CCP)',
  },
  holdContact: {
    method: 'POST',
    path: '/connect/contacts/{contactId}/hold',
    perm: 'contacts.handle',
    command: true,
    aws: 'Amazon Connect Streams hold/resume (CCP)',
    lambda: 'n/a (CCP)',
  },
  sendChatMessage: {
    method: 'POST',
    path: '/connect/contacts/{contactId}/messages',
    perm: 'contacts.handle',
    command: true,
    aws: 'Connect Participant SendMessage',
    lambda: 'n/a (CCP)',
  },
  transferContact: {
    method: 'POST',
    path: '/connect/contacts/{contactId}/transfer',
    perm: 'contacts.handle',
    command: true,
    aws: 'Connect quick connect transfer (CCP)',
    lambda: 'n/a (CCP)',
  },
  requestCallback: {
    method: 'POST',
    path: '/connect/contacts/{contactId}/callback',
    perm: 'contacts.handle',
    command: true,
    aws: 'Connect StartOutboundVoiceContact via callback queue',
    lambda: 'lr-contact-centre',
  },
  endContact: {
    method: 'POST',
    path: '/connect/contacts/{contactId}/end',
    perm: 'contacts.handle',
    command: true,
    aws: 'Connect Streams end contact → ACW (CCP)',
    lambda: 'n/a (CCP)',
  },
  completeWrapUp: {
    method: 'POST',
    path: '/connect/contacts/{contactId}/wrap-up',
    perm: 'contacts.handle',
    command: true,
    aws: 'Connect UpdateContactAttributes · Lambda contact-centre',
    lambda: 'lr-contact-centre',
  },
  setAgentStatus: {
    method: 'PUT',
    path: '/connect/agent-status',
    perm: 'contacts.handle',
    command: true,
    aws: 'Amazon Connect Streams agent state (CCP)',
    lambda: 'n/a (CCP)',
  },
  getAgentStatus: {
    method: 'GET',
    path: '/connect/agent-status',
    perm: 'contacts.handle',
    aws: 'Amazon Connect Streams agent state (CCP)',
    lambda: 'n/a (CCP)',
  },
  listStaff: { method: 'GET', path: '/staff', perm: 'cases.view', aws: 'Lambda staff · Cognito ListUsersInGroup', lambda: 'lr-admin' },
  getIntegrations: {
    method: 'GET',
    path: '/admin/integrations',
    perm: 'admin.view',
    aws: 'Lambda admin · health checks per integration',
    lambda: 'lr-admin',
  },
} as const satisfies Record<string, EndpointDef>;

export type EndpointName = keyof typeof ENDPOINTS;
export const ENDPOINT_NAMES = Object.keys(ENDPOINTS) as EndpointName[];

export const fillPath = (path: string, p: Record<string, unknown>) =>
  path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(String(p[k] ?? `{${k}}`)));
export const pathParamNames = (path: string) => [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);

const compiled = ENDPOINT_NAMES.map((name) => {
  const def: EndpointDef = ENDPOINTS[name];
  const keys = pathParamNames(def.path);
  const re = new RegExp('^' + def.path.replace(/\{(\w+)\}/g, '([^/]+)') + '$');
  // Literal segments outrank parameters, so /connect/contacts/history wins over /connect/contacts/{contactId}.
  const specificity = def.path.split('/').filter((s) => s && !s.startsWith('{')).length;
  return { name, def, keys, re, specificity };
}).sort((a, b) => b.specificity - a.specificity);

/** Resolve an HTTP method and path to an endpoint and its path parameters. */
export function matchEndpoint(
  method: string,
  path: string,
): { name: EndpointName; def: EndpointDef; params: Record<string, string> } | null {
  for (const c of compiled) {
    if (c.def.method !== method) continue;
    const m = path.match(c.re);
    if (!m) continue;
    const params: Record<string, string> = {};
    c.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1]!)));
    return { name: c.name, def: c.def, params };
  }
  return null;
}
