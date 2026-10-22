/**
 * Contracts for the Amazon Connect contact-centre integration.
 *
 * Agent controls (accept, hold, resume, transfer, end, status) are performed in the browser by
 * Amazon Connect Streams (the embedded CCP), not by our API. Our backend receives contact events
 * (EventBridge / Kinesis) and stores a ContactRecord projection so the workspace, case audit and
 * analytics stay consistent. Callback and wrap-up attributes go through our API.
 */
import type { AgentStatus, ContactState, LexResult } from '@/lib/domain/types';
import { notConfigured } from './not-configured';

export type CcpAction = 'accept' | 'hold' | 'resume' | 'transfer' | 'end' | 'setStatus';
/** Which workspace buttons must be wired to Connect Streams (CCP) rather than our API. */
export const CCP_CONTROLLED: Record<CcpAction, string> = {
  accept: 'contact.accept()',
  hold: 'connection.hold()',
  resume: 'connection.resume()',
  transfer: 'contact.addConnection(quickConnectEndpoint)',
  end: 'connection.destroy() → ACW',
  setStatus: 'agent.setState(agentState)',
};

export interface ConnectContactEvent {
  contactId: string;
  instanceArn: string;
  eventType: 'INITIATED' | 'QUEUED' | 'CONNECTED_TO_AGENT' | 'DISCONNECTED' | 'CONTACT_DATA_UPDATED' | 'COMPLETED';
  channel: 'VOICE' | 'CHAT';
  queueArn?: string;
  agentArn?: string;
  attributes: Record<string, string>;
  timestamp: string;
}
/** Maps Connect events to the workspace's contact states. */
export const CONTACT_STATE_FROM_EVENT: Record<ConnectContactEvent['eventType'], ContactState | null> = {
  INITIATED: null,
  QUEUED: 'QUEUED',
  CONNECTED_TO_AGENT: 'CONNECTED',
  DISCONNECTED: 'ACW',
  CONTACT_DATA_UPDATED: null,
  COMPLETED: 'ENDED',
};

export interface ContactCentreAdapter {
  /** Outbound callback through a callback queue (StartOutboundVoiceContact or queue callback). */
  scheduleCallback(contactId: string, at: string, phoneE164: string): Promise<{ callbackContactId: string }>;
  /** Persist wrap-up disposition as contact attributes (UpdateContactAttributes). */
  saveWrapUp(contactId: string, attributes: Record<string, string>): Promise<void>;
  /** Start a chat contact for an assistant handoff (StartChatContact), carrying the transcript. */
  startChatHandoff(input: {
    shipmentId: string;
    customerId: string;
    transcript: string;
    attributes: Record<string, string>;
  }): Promise<{ contactId: string }>;
  agentStatus(userId: string): Promise<AgentStatus>;
}

export interface LexSessionResult extends LexResult {
  sessionState: 'Fulfilled' | 'ReadyForFulfillment' | 'InProgress' | 'Failed';
}
export interface SentimentProvider {
  /** Contact Lens real-time segments for voice; Comprehend DetectSentiment for chat text if Contact Lens chat analytics isn't enabled. */
  sentimentForTurn(text: string, languageCode: 'en'): Promise<{ label: 'POSITIVE' | 'NEGATIVE' | 'NEUTRAL' | 'MIXED'; score: number }>;
}

export class LiveContactCentre implements ContactCentreAdapter {
  scheduleCallback(): Promise<never> {
    return notConfigured('Amazon Connect');
  }
  saveWrapUp(): Promise<never> {
    return notConfigured('Amazon Connect');
  }
  startChatHandoff(): Promise<never> {
    return notConfigured('Amazon Connect');
  }
  agentStatus(): Promise<never> {
    return notConfigured('Amazon Connect');
  }
}
