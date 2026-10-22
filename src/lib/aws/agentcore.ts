/**
 * Contracts for the Bedrock AgentCore-based shipment assistant.
 *
 * Responsibility split (see docs/AWS_INTEGRATION_REQUIREMENTS.md §G):
 *  - AgentCore Runtime hosts the agent and streams its turns.
 *  - AgentCore Gateway exposes OUR business API as MCP tools; it never decides business policy.
 *  - AgentCore Identity propagates the caller (customer or staff) to every tool call.
 *  - AgentCore Memory keeps short-term conversation events per session.
 *  - Knowledge Bases retrieve policy passages; Guardrails filter input and output.
 *  - Our Lambda tools (the same handlers behind API Gateway) enforce permissions, ownership,
 *    idempotency and approval. The model's suggestion is never authorisation.
 */
import type { AssistantResponse, CustomerTool, GuardrailResult, RetrievedPassage, Role } from '@/lib/domain/types';
import { notConfigured } from './not-configured';

export interface CallerContext {
  /** Cognito `sub`, or an anonymous tracking session ID. */
  principalId: string;
  role: Role;
  /** Customer ID when the caller is a verified customer, for ownership checks in tools. */
  customerId?: string;
  /** True only after the tracking-page postcode check or a Cognito sign-in. */
  verified: boolean;
  requestId: string;
}

export interface InvokeAgentRequest {
  sessionId: string;
  shipmentId: string;
  message: string;
  caller: CallerContext;
}
export interface AgentRuntimeClient {
  /** Returns the final structured response. Streaming partial text is optional (see requirements §G Runtime). */
  invoke(req: InvokeAgentRequest, signal?: AbortSignal): Promise<AssistantResponse>;
}

/** MCP tool exposed through AgentCore Gateway. Input schemas mirror lib/api/contracts.ts. */
export interface GatewayToolDefinition {
  name: CustomerTool | 'getShipment' | 'getTrackingEvents' | 'getCasesForShipment';
  description: string;
  /** JSON Schema generated from the Zod contract at deploy time. */
  inputSchemaRef: string;
  /** Tools that change state are always proposed to the customer first and need an Idempotency-Key. */
  mutating: boolean;
  lambdaTarget: string;
}
export const GATEWAY_TOOLS: GatewayToolDefinition[] = [
  {
    name: 'getShipment',
    description: 'Read a shipment the caller may see (public view unless verified).',
    inputSchemaRef: 'getShipment',
    mutating: false,
    lambdaTarget: 'lr-shipments',
  },
  {
    name: 'getTrackingEvents',
    description: 'Read tracking events.',
    inputSchemaRef: 'getTrackingEvents',
    mutating: false,
    lambdaTarget: 'lr-shipments',
  },
  {
    name: 'getCasesForShipment',
    description: 'List case references for a shipment.',
    inputSchemaRef: 'getCasesForShipment',
    mutating: false,
    lambdaTarget: 'lr-cases',
  },
  {
    name: 'createInvestigation',
    description: 'Open an investigation after the customer consents.',
    inputSchemaRef: 'createInvestigation',
    mutating: true,
    lambdaTarget: 'lr-cases',
  },
  {
    name: 'requestRedelivery',
    description: 'Book a redelivery date the policy allows.',
    inputSchemaRef: 'requestRedelivery',
    mutating: true,
    lambdaTarget: 'lr-shipment-actions',
  },
  {
    name: 'requestAddressChange',
    description: 'Request an address change; an agent must verify and apply it.',
    inputSchemaRef: 'requestAddressChange',
    mutating: true,
    lambdaTarget: 'lr-shipment-actions',
  },
  {
    name: 'reportDamage',
    description: 'Send a damage report with uploaded photo references.',
    inputSchemaRef: 'reportDamage',
    mutating: true,
    lambdaTarget: 'lr-cases',
  },
  {
    name: 'requestHumanHandoff',
    description: 'Queue the conversation for a person in Amazon Connect chat.',
    inputSchemaRef: 'requestHumanHandoff',
    mutating: true,
    lambdaTarget: 'lr-contact-centre',
  },
];

export interface MemoryClient {
  appendTurn(sessionId: string, turn: { role: 'user' | 'assistant'; text: string; intent?: string; at: string }): Promise<void>;
  recent(sessionId: string, limit: number): Promise<{ role: 'user' | 'assistant'; text: string; intent?: string }[]>;
  /** Called on customer deletion requests and when the retention period ends. */
  deleteSession(sessionId: string): Promise<void>;
}
export interface KnowledgeBaseClient {
  retrieve(query: string, opts: { maxResults: number; filter?: { policyFamily?: string } }): Promise<RetrievedPassage[]>;
}
export interface GuardrailClient {
  checkInput(text: string): Promise<GuardrailResult>;
  checkOutput(text: string): Promise<GuardrailResult>;
}

/** Placeholder until the AgentCore Runtime is deployed and verified. */
export class LiveAgentRuntime implements AgentRuntimeClient {
  invoke(): Promise<AssistantResponse> {
    return notConfigured('Amazon Bedrock AgentCore Runtime');
  }
}
