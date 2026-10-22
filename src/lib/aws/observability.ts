/** CloudWatch metric names (namespace "LogiResolve") and structured log fields. */
export const METRIC_NAMESPACE = 'LogiResolve';
export const METRICS = {
  apiLatencyMs: 'ApiLatency',
  apiErrors: 'ApiErrors',
  commandsSimulated: 'CommandsSimulated',
  casesOpened: 'CasesOpened',
  slaBreaches: 'CaseSlaBreaches',
  scanGapAlerts: 'ScanGapAlerts',
  assistantTurns: 'AssistantTurns',
  assistantGuardrailBlocks: 'AssistantGuardrailBlocks',
  assistantTokens: 'AssistantTokens',
  contactsQueued: 'ContactsQueued',
  evidenceInfected: 'EvidenceInfected',
} as const;
/** Every server log line carries these fields and never request bodies, tokens or personal data. */
export const LOG_FIELDS = ['level', 'msg', 'requestId', 'endpoint', 'status', 'latencyMs', 'role', 'code'] as const;
