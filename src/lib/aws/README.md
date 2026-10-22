# AWS integration contracts

Typed interfaces for the AWS services LogiResolve will use. **Nothing in this folder calls AWS.**
Each `Live…` class is a placeholder that fails with `NOT_CONFIGURED` until the real adapter is
written in the integration phase. Screens never import from here; only server-side adapters do.

| File | Service(s) |
|---|---|
| `agentcore.ts` | Bedrock AgentCore Runtime, Gateway (tools), Identity, Memory, Knowledge Bases, Guardrails |
| `contact-center.ts` | Amazon Connect (Streams/CCP + APIs), Lex V2, Contact Lens, Comprehend |
| `storage.ts` | Private S3 evidence bucket, presigned URLs, GuardDuty Malware Protection results |
| `identity.ts` | Cognito user pool, group → role mapping, token claims |
| `events.ts` | EventBridge event schemas (Zod) |
| `observability.ts` | CloudWatch metric names and log fields |
