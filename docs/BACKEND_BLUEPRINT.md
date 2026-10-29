# Backend blueprint: architecture, AWS connectivity and what to build

This is the single plan for turning LogiResolve AI from demonstration mode into a real system on AWS. It covers:

1. [The complete architecture](#1-complete-architecture)
2. [How every component connects in AWS](#2-aws-connectivity-plan)
3. [What the backend must implement](#3-what-the-backend-must-implement)
4. [What is required before and during backend work](#4-what-is-required-for-the-backend)
5. [Build plan with milestones](#5-build-plan)
6. [Frontend changes for live mode](#6-frontend-changes-for-live-mode)

Per-service AWS settings (names, IAM, cost, verification) are in [AWS_INTEGRATION_REQUIREMENTS.md](AWS_INTEGRATION_REQUIREMENTS.md).
Endpoint shapes are in [API_CONTRACTS.md](API_CONTRACTS.md).

> **This is a blueprint, not the deployed system.** What actually runs in AWS (8 API routes, 4 Lambdas, DynamoDB,
> Cognito, AgentCore with a Knowledge Base) and how the app connects to it is in [LIVE_INTEGRATION.md](LIVE_INTEGRATION.md).
> The remaining 31 blueprint endpoints, the edge tier (CloudFront, WAF, Route 53), Connect, SES, S3 evidence and
> EventBridge are not deployed.

---

## 1. Complete architecture

### 1.1 System view

```
                         ┌───────────────────────────── Customers / staff (browser) ─────────────────────────────┐
                         │   Next.js UI (React)           Amazon Connect CCP (embedded, staff only)              │
                         └───────────────┬───────────────────────────────┬───────────────────────────────────────┘
                                         │ HTTPS                          │ HTTPS/WebSocket (Connect Streams)
                    ┌────────────────────▼──────────────┐                 │
  EDGE              │ Route 53 → CloudFront → AWS WAF   │                 │
  (us-east-1 certs, │ Shield Standard (automatic)       │                 │
   WAF global)      └────────────────────┬──────────────┘                 │
                                         │                                │
  WEB TIER          ┌────────────────────▼──────────────┐                 │
  (ap-southeast-2)  │ Next.js server (Amplify SSR /     │  ── Cognito managed login (OAuth2 + PKCE)
                    │ OpenNext Lambda / ECS Fargate)    │
                    │  • pages + /api/v1 BFF            │
                    │  • session cookie (httpOnly)      │
                    └────────────────────┬──────────────┘
                                         │ HTTPS + Bearer access token + x-request-id + Idempotency-Key
  API TIER          ┌────────────────────▼──────────────┐
                    │ API Gateway (REST, regional WAF,  │── Cognito authorizer
                    │ request models, throttling)       │
                    └──┬──────────┬──────────┬──────────┘
                       │          │          │  Lambda proxy integration
  SERVICE TIER  ┌──────▼───┐┌─────▼────┐┌────▼─────┐┌──────────┐┌──────────┐┌──────────┐┌──────────┐
  (Lambda,      │shipments ││ cases +  ││monitoring││ evidence ││ contact- ││assistant ││  admin   │
   Node 22)     │+ ingest  ││ actions  ││ metrics  ││          ││ centre   ││  proxy   ││ (health) │
                └────┬─────┘└────┬─────┘└────┬─────┘└────┬─────┘└────┬─────┘└────┬─────┘└──────────┘
                     │           │           │           │           │           │
  DATA / EVENTS ┌────▼───────────▼───────────▼───┐  ┌────▼─────┐      │      ┌────▼──────────────────────┐
                │ DynamoDB  logiresolve-core     │  │ S3       │      │      │ Bedrock AgentCore         │
                │ (+ Streams → metrics, events)  │  │ evidence │      │      │  Runtime ─ Memory         │
                └──────────────┬─────────────────┘  │ +GuardDuty│     │      │  Gateway → lr-agent-tools │
                               │                    └──────────┘      │      │  Identity, Guardrails, KB │
                ┌──────────────▼─────────────────┐                    │      └───────────────────────────┘
                │ EventBridge bus + Scheduler    │◄──── Connect contact events
                │ → SQS → notifications (SES/SNS)│                    │
                └────────────────────────────────┘      ┌─────────────▼─────────────┐
                                                        │ Amazon Connect + Lex V2   │
  EXTERNAL      Carrier APIs / scan feeds ──► ingest    │ + Contact Lens (+Polly TTS)│
                                                        └───────────────────────────┘
  CROSS-CUTTING  IAM roles · KMS · CloudWatch logs/metrics/alarms · X-Ray · CloudTrail · Secrets Manager / Parameter Store · Budgets
```

### 1.2 Layers and responsibilities

| Layer | Component | Owns | Never does |
|---|---|---|---|
| Edge | Route 53, CloudFront, WAF, Shield | DNS, TLS, caching static files, blocking abusive traffic, rate limits | Business logic |
| Web | Next.js app (this repo) | Pages, UI state, sign-in redirect and session cookie, BFF route `/api/v1/*` that forwards to the API with the user's token | Talk to DynamoDB/S3/Bedrock directly; hold AWS credentials |
| Identity | Cognito | Users, groups (roles), MFA, tokens | Business permissions (the backend checks those) |
| API | API Gateway | Authentication, schema validation, throttling, routing, access logs | Decisions about data |
| Services | Lambda functions | All business rules: permissions, ownership, workflows, state machine, idempotency, audit | Trust anything the browser says about role or ownership |
| Data | DynamoDB, S3 | Source of truth for shipments, events, cases, contacts, evidence | — |
| Async | EventBridge, Scheduler, SQS | Scan-gap checks, notifications, metrics aggregation, contact events | Synchronous user requests |
| AI | Bedrock AgentCore, Knowledge Bases, Guardrails | Understanding the customer, retrieving policy, proposing one action | Approving or executing actions without the customer's click and a Lambda re-check |
| Contact centre | Connect, Lex, Contact Lens | Calls, chats, queues, routing, agent state, transcripts | Case data (it references cases via contact attributes) |

### 1.3 Backend services (bounded contexts)

| Service | Lambdas | Routes / triggers | Data it owns |
|---|---|---|---|
| **Shipments** | `lr-shipments`, `lr-tracking-ingest` | `GET /shipments/*`; carrier webhook/batch | `SHIP#`, `EVT#`, `DEPOT#` feed |
| **Cases** | `lr-cases`, `lr-case-actions`, `lr-shipment-actions` | `/cases*`, `/shipments/{id}/damage-reports|redelivery|address-change`, `/monitoring/alerts/{id}/cases` | `CASE#`, `NOTE#`, `AUDIT#`, `IDEM#` |
| **Monitoring and metrics** | `lr-monitoring`, `lr-scan-gap-evaluator`, `lr-metrics` | `GET /monitoring/shipments`, `/metrics/*`; schedule; DynamoDB Streams | `METRIC#`, risk fields on `SHIP#` |
| **Evidence** | `lr-evidence` | `/cases/{id}/attachments*`; GuardDuty result events | `UPLOAD#`, `ATT#`, S3 objects |
| **Notifications** | `lr-notifications` | SQS from EventBridge | — (sends via SES/SNS) |
| **Assistant** | `lr-assistant-proxy`, `lr-agent-tools`, agent package in AgentCore Runtime | `POST /assistant/messages`; Gateway tool calls | AgentCore Memory |
| **Contact centre** | `lr-contact-centre`, `lr-lex-fulfilment`, `lr-sentiment` (optional) | `/connect/*`, `/handoffs`; Connect events; Lex code hook | `CONTACT#` |
| **Admin** | `lr-admin` | `/health`, `/staff`, `/admin/integrations` | — |

All services share two packages extracted from this repo: **domain rules** (`src/lib/domain`) and **contracts**
(`src/lib/api/endpoints.ts`, `src/lib/api/contracts.ts`). That is what keeps the live backend behaving exactly like the demo.

### 1.4 Proposed repository layout (monorepo)

```
logiresolve/
  apps/web/                  ← this Next.js app (move src/ here)
  packages/domain/           ← src/lib/domain + src/lib/utilities/time.ts (pure TS, no AWS)
  packages/contracts/        ← endpoint registry + Zod schemas + response types + JSON-schema export
  packages/backend-core/     ← shared Lambda middleware: auth context, validation, idempotency, errors, logging, repo helpers
  services/
    shipments/  cases/  monitoring/  evidence/  notifications/  contact-centre/  assistant/  admin/
                             ← one folder per service: handlers, repository, tests
  agent/                     ← shipment assistant package for AgentCore Runtime (prompt, tool wiring, output schema)
  infra/                     ← AWS CDK app: one stack per concern (Edge, Identity, Data, Api, Services, Ai, ContactCentre, Observability)
  tests/contract/            ← the same scenarios as src/tests/unit/demo-backend.test.ts, run against the real API
  .github/workflows/         ← CI (typecheck, lint, unit, e2e, a11y) and CD (cdk deploy per environment)
```

Use npm workspaces (or pnpm). The demo backend stays in `apps/web` so demo mode keeps working.

### 1.5 Key request flows

**A. Customer opens an investigation (AU938472 → C-83921)**

1. Browser → `POST /api/v1/cases` on the Next.js server (CSRF header, idempotency key).
2. Next.js reads the session cookie, attaches `Authorization: Bearer <access token>` (or none for anonymous), forwards to API Gateway.
3. API Gateway validates the body against the model, checks the token if present, invokes `lr-cases`.
4. `lr-cases`: builds the caller context → checks idempotency (`IDEM#`) → loads `SHIP#` → computes audience (public/owner/staff) → if public, checks `verification.postcode` (and the attempt counter) → runs the DELAY workflow assessment (shared domain code) → confirms the customer action is `createInvestigation` → `TransactWriteItems`: put `CASE#` (condition: not exists), put `AUDIT#` entries, put `IDEM#` → emits `Case Opened` to EventBridge → returns `CaseCreated`.
5. EventBridge: P1 rule → SNS to Operations Leads; notification rule → SQS → `lr-notifications` → SES email "investigation opened".
6. Ops console lists the case via `GET /cases` (GSI3), metrics update through the Streams aggregator.

**B. Lead approves a high-risk action**

`POST /cases/{id}/actions/current/approve` → `lr-case-actions`: requires `actions.approve.high` from the Cognito group →
conditional update on `version` and `action.state IN (proposed, awaiting)` → performs the tool side effect (e.g. carrier
trace API through Secrets Manager credentials) → audit entries marked `simulated: false` → next step proposed from the
workflow → `Case Status Changed` event. A timeout here returns `TIMEOUT`; the UI keeps the same idempotency key on retry.

**C. Assistant turn**

Browser → BFF → `POST /assistant/messages` → `lr-assistant-proxy` (rate limit, caller context) → `InvokeAgentRuntime`
(session = chat session) → agent: Guardrail input check → Memory read → Knowledge Base retrieve (policy passages with
`policyId`) → read tools via Gateway (`getShipment`, events, cases; Lambda applies the caller's audience) → model produces
the `AssistantResponse` JSON with at most one `proposedAction` → Guardrail output check → Memory write → response.
**No state changes in this call.** If the customer clicks approve, the browser calls the normal command endpoint (flow A).

**D. Evidence upload**

`POST .../attachments/upload-url` → `lr-evidence` validates and returns a 5-minute presigned PUT → browser PUTs to S3 →
`POST .../attachments {uploadId}` → `HeadObject` check → `ATT#` with `PENDING_SCAN` → GuardDuty Malware Protection tags the
object → `Evidence Scan Completed` → `lr-evidence` sets `CLEAN` / `INFECTED` (quarantine).

**E. Call or chat with an agent**

Customer chat handoff: `POST /handoffs` → `lr-contact-centre` → `StartChatContact` with attributes (`shipmentId`,
`caseId`, `handoffReason`, transcript reference). Voice: phone → Connect flow → Lex `ParcelHelpBot` (code hook
`lr-lex-fulfilment`) → queue. Agent accepts/holds/transfers/ends **in the embedded CCP**; Connect contact events →
EventBridge → `lr-contact-centre` updates `CONTACT#` → `GET /connect/contacts` feeds the workspace. Wrap-up →
`POST .../wrap-up` → `UpdateContactAttributes` + case audit.

**F. Proactive monitoring**

EventBridge Scheduler (every 15 min) → `lr-scan-gap-evaluator` queries GSI2 (active shipments by depot) → computes scan
gap and SLA risk with the shared domain code → updates risk fields → emits `Scan Gap Detected` / `Delivery SLA Breached`
→ `GET /monitoring/shipments` shows alerts; a lead opens a case from an alert (flow A, source = Monitoring).

### 1.6 Environments

| Environment | AWS account | App mode | Data | Deploys from |
|---|---|---|---|---|
| Local | none (or dev via SSO) | demo | in-memory fixtures | `npm run dev` |
| dev | dev | live | seeded from demo fixtures | every merge to `main` |
| staging | staging | live | anonymised test data | release branch / tag `rc-*` |
| production | prod | live | real | tag `v*` with manual approval |

---

## 2. AWS connectivity plan

### 2.1 Connection matrix

Every arrow in the system, what protocol it uses, how it authenticates and which permission allows it.

| # | From | To | Protocol | Authentication | Permission / control |
|---|---|---|---|---|---|
| 1 | Browser | CloudFront (`<domain>`) | HTTPS (TLS 1.2+) | none / session cookie | WAF web ACL (us-east-1), Shield Standard |
| 2 | CloudFront | Next.js host | HTTPS | Origin custom header secret or AWS-managed (Amplify) | Only CloudFront can reach the origin |
| 3 | Browser | Cognito managed login | HTTPS redirect | OAuth2 Authorization Code + PKCE | App client callback URLs allow-list |
| 4 | Next.js server | Cognito token endpoint | HTTPS | Public client + PKCE verifier | — |
| 5 | Next.js server | API Gateway (`api.<domain>/v1`) | HTTPS | `Authorization: Bearer <Cognito access token>` | Cognito authorizer + scopes; regional WAF; throttling |
| 6 | API Gateway | Lambda | AWS internal | Resource-based policy | `lambda:InvokeFunction` granted to the API only |
| 7 | Lambda | DynamoDB | AWS SDK (HTTPS) | IAM execution role | Table + index ARNs, action-scoped (`GetItem`, `Query`, `UpdateItem`, …) |
| 8 | Lambda | S3 evidence | AWS SDK / presigned URL | IAM role (presign uses the role) | Prefix-scoped `evidence/*`, KMS key grants |
| 9 | Browser | S3 evidence (upload) | HTTPS PUT | Presigned URL (5 min, content-type + checksum bound) | Bucket CORS allows app origins, PUT only |
| 10 | S3 | GuardDuty Malware Protection | AWS internal | Service role | Protection plan on the bucket |
| 11 | Lambda | EventBridge | AWS SDK | IAM role | `events:PutEvents` on the bus ARN |
| 12 | EventBridge / Scheduler | Lambda, SQS | AWS internal | Target role / resource policy | Per-rule targets with DLQ |
| 13 | `lr-assistant-proxy` | AgentCore Runtime | HTTPS (SigV4) | IAM role | `bedrock-agentcore:InvokeAgentRuntime` on the runtime ARN |
| 14 | AgentCore Runtime | Bedrock models, Memory, KB, Guardrails | AWS internal | Runtime execution role | `bedrock:InvokeModel*`, `bedrock:Retrieve`, `bedrock:ApplyGuardrail`, memory actions |
| 15 | AgentCore Gateway | `lr-agent-tools` | AWS internal | Gateway IAM role | `lambda:InvokeFunction` on tool Lambdas only |
| 16 | Agent → tools | caller identity | — | AgentCore Identity propagates `CallerContext` | Lambda enforces audience, ownership, eligibility |
| 17 | Lambda | Amazon Connect APIs | AWS SDK | IAM role | `connect:StartChatContact`, `UpdateContactAttributes`, `DescribeContact`, callback APIs on the instance ARN |
| 18 | Browser (staff) | Connect CCP | HTTPS / WebSocket | Connect login (SAML via Cognito/IdP or Connect users) | Approved origins on the instance |
| 19 | Connect | Lex V2 → `lr-lex-fulfilment` | AWS internal | Bot association, Lex invoke permission | Bot alias associated to the instance |
| 20 | Connect | EventBridge | AWS internal | — | Contact events rule → `lr-contact-centre` |
| 21 | Carrier systems | `lr-tracking-ingest` | HTTPS webhook (or SFTP/S3 batch) | API key + IP allow-list, or mTLS | Separate API Gateway route/usage plan |
| 22 | Lambda | Carrier booking/trace APIs | HTTPS | Carrier credentials from Secrets Manager | `secretsmanager:GetSecretValue` on that secret |
| 23 | `lr-notifications` | SES / SNS | AWS SDK | IAM role | `ses:SendEmail` on the verified identity, `sns:Publish` |
| 24 | All | CloudWatch, X-Ray | AWS internal | Execution roles | Logs, metrics, traces |
| 25 | GitHub Actions | AWS (deploy) | HTTPS | OIDC → `logiresolve-{env}-github-deploy` | Trust limited to repo + branch/environment |

### 2.2 Networking

- **No VPC is required** for the recommended design: API Gateway, Lambda, DynamoDB, S3, EventBridge, Bedrock, AgentCore
  and Connect are all public AWS endpoints reached over TLS with IAM authentication. This avoids NAT Gateway cost.
- A VPC becomes necessary only if you choose **Aurora PostgreSQL (pgvector)** for the knowledge base, or **ECS Fargate**
  hosting. Then: 2 private subnets across AZs, VPC endpoints (DynamoDB gateway endpoint, S3 gateway endpoint, interface
  endpoints for Secrets Manager/Bedrock if Lambdas move into the VPC), security groups allowing only the needed ports.
- The Next.js host is reachable only through CloudFront (origin protection header or Amplify-managed).
- The API is public over HTTPS but only usable with a valid Cognito token (except public tracking routes, which still
  return the public view only and are rate-limited by WAF).

### 2.3 IAM role map

| Role | Trusted by | Allowed to |
|---|---|---|
| `logiresolve-{env}-github-deploy` | GitHub OIDC (repo + branch) | Assume CDK bootstrap roles; deploy `LogiResolve-*` stacks |
| `logiresolve-{env}-web-runtime` | Amplify / Lambda / ECS task | Read its own SSM parameters; **no data access** |
| `lr-{function}-{env}` (×16) | Lambda | Only the table/index, bucket prefix, bus, secret or API it needs (see AWS_INTEGRATION_REQUIREMENTS §D) |
| `logiresolve-{env}-agent-runtime` | AgentCore | Invoke the chosen model, KB retrieve, guardrail, memory, gateway |
| `logiresolve-{env}-agent-gateway` | AgentCore Gateway | Invoke `lr-agent-tools` |
| `logiresolve-{env}-kb-service` | Bedrock KB | Read the KB docs bucket, embedding model, vector store write |
| `logiresolve-{env}-scheduler` | EventBridge Scheduler | Invoke `lr-scan-gap-evaluator` |
| Admin / Developer / ReadOnly permission sets | IAM Identity Center | Human access, MFA |

### 2.4 Configuration and secrets

| Kind | Where it lives | Examples |
|---|---|---|
| Browser-public build values | Amplify/CI environment | `NEXT_PUBLIC_APP_MODE`, `NEXT_PUBLIC_APP_ENV`, `NEXT_PUBLIC_AWS_REGION` |
| Server identifiers (not secret) | SSM Parameter Store `/logiresolve/{env}/...` → injected at runtime | API base URL, Cognito pool/client/domain/issuer, AgentCore/KB/Guardrail IDs, Connect instance, bucket/table/bus names |
| Real secrets | Secrets Manager `logiresolve/{env}/...` | Session cookie encryption key, carrier API credentials, Connect CCP origin header secret if used |
| AWS credentials | **Nowhere** — IAM roles only | — |

### 2.5 Regions

| Resource | Region |
|---|---|
| Everything by default | ap-southeast-2 (Sydney) |
| CloudFront certificate, CloudFront WAF web ACL | us-east-1 (AWS requirement) |
| Bedrock model | ap-southeast-2 or an Australian cross-region inference profile — verify for the chosen model |
| AgentCore, Connect features, Polly voices, S3 Vectors | ap-southeast-2 — verify each at build time |

---

## 3. What the backend must implement

### 3.1 Cross-cutting middleware (`packages/backend-core`)

Every handler goes through the same pipeline. Use **Powertools for AWS Lambda (TypeScript)** for logging, tracing,
metrics and idempotency rather than writing them by hand.

| Step | What it does | Notes |
|---|---|---|
| Request context | Read `x-request-id`, API Gateway authorizer claims → `{ principalId, role, customerId, verified }` | Role from `cognito:groups` via `roleFromGroups()` (`src/lib/aws/identity.ts`); anonymous = public customer |
| Validation | Parse path/query/body with the Zod schema for the endpoint | Same `schemas` object the app uses |
| Permission | `hasPerm(role, endpoint.perm)` | Same `ROLES/PERMS` table as the demo |
| Idempotency | For commands: lookup/store `IDEM#{principal}#{endpoint}#{key}` (24 h TTL) | Powertools Idempotency with the DynamoDB persistence layer |
| Business handler | Calls domain functions + repository | Port of `src/lib/server/demo/handlers.ts`, one function per endpoint |
| Concurrency | `ConditionExpression` on `version` and allowed status | `assertTransition()` from the case state machine before writing |
| Audit | Append `AUDIT#` items with actor, time, requestId, `simulated: false` | Same text formats as the demo |
| Events | `PutEvents` for state changes | Schemas in `src/lib/aws/events.ts` |
| Errors | Map to the envelope and HTTP codes in API_CONTRACTS.md | `ApiFailure` → `{ ok:false, error }` |
| Observability | Structured log line, metric, trace annotation with requestId | Never log bodies, tokens or personal data |

### 3.2 Endpoint implementation checklist (39 routes)

| Service | Endpoints to implement | Port from demo | Extra work in live |
|---|---|---|---|
| Shipments | `getShipment`, `getTrackingEvents`, `getCasesForShipment` | `views.ts` `shipmentView`, handlers | Real data from carrier ingest; audience from Cognito claims |
| Monitoring | `listShipments` | handler + `detectExceptions` | Query GSI2 per depot instead of scanning memory |
| Cases (read) | `getCase`, `listCases`, `listStaff` | `caseView`, `caseLite`, list filters | GSI3/GSI4 pagination with cursors; staff from Cognito groups (cached) |
| Metrics | `getMetrics`, `getAnalytics` | `computeOpsMetrics`, `computeDaily` | Pre-aggregated `METRIC#` items from Streams (no full scans) |
| Customer commands | `createInvestigation`, `reportDamage`, `requestRedelivery`, `requestAddressChange`, `requestHumanHandoff` | handlers incl. `requireVerified` | Carrier booking API; Connect `StartChatContact`; postcode attempt counter in DynamoDB |
| Case commands | `approveAction`, `rejectAction`, `requestApproval`, `escalateCase`, `assignCase`, `addNote`, `resolveCase`, `reopenCase`, `openCaseFromAlert` | handlers + state machine | Real tool side effects (trace, claim, SMS, notify); SNS to leads |
| Evidence | `createUploadUrl`, `addAttachment` | handlers | Real presigned PUT, HeadObject check, GuardDuty result handler |
| Contacts (API side) | `listContacts`, `getContactHistory`, `getContact`, `requestCallback`, `completeWrapUp` | `contactView`, handlers | Projection from Connect events; Contact Lens segments; callback queue |
| Contacts (CCP side) | `acceptContact`, `holdContact`, `sendChatMessage`, `transferContact`, `endContact`, `setAgentStatus`, `getAgentStatus` | — | Done in the browser by Connect Streams; API just records/reads the resulting state |
| Assistant | `sendAssistantMessage` | `assistantRespond` (becomes the agent's spec and test oracle) | AgentCore Runtime + Gateway tools |
| Admin | `getIntegrations`, `/health` | handler | Real health checks; CONNECTED only when the check passes |

### 3.3 Background jobs

| Job | Trigger | Does |
|---|---|---|
| Scan-gap evaluator | Scheduler, every 15 min | Recompute scan gap / SLA risk for active shipments; emit alerts |
| Tracking ingest | Carrier webhook / batch | Validate and store scan events; update shipment status and `lastScanAt` |
| Metrics aggregator | DynamoDB Streams | Maintain daily counts by depot/type (opened, resolved, AI-resolved, escalated, durations, sentiment) |
| Notifications | SQS | Send templated email/SMS; record "customer updated" in the case audit; set `nextUpdateBy` |
| Evidence scan result | EventBridge (GuardDuty) | Update `scanStatus`, quarantine infected files |
| Contact projection | EventBridge (Connect) | Keep `CONTACT#` state, agent, timestamps, disposition |
| Retention | Scheduler, daily | Delete/expire per approved retention (transcripts, evidence, memory) |
| KB sync | S3 upload in KB bucket | Start ingestion job; record policy version |

### 3.4 Data model (summary)

Single table `logiresolve-{env}-core`; full item list and indexes in AWS_INTEGRATION_REQUIREMENTS §E.

```
PK                         SK                          entity
SHIP#AU938472              META                        shipment (+ GSI2 when active, GSI5 by customer)
SHIP#AU938472              EVT#2026-10-17T07:41#e1     tracking event
CASE#C-83921               META                        case (+ GSI1 by shipment, GSI3 queue, GSI4 assignee)
CASE#C-83921               NOTE#…  AUDIT#…  ATT#…       notes, audit trail, attachments
CONTACT#CT-7792            META                        contact projection
CUST#CUST-104              PROFILE                     masked customer profile
UPLOAD#UP-…                META                        upload authorisation (TTL 15 min)
IDEM#{principal}#{ep}#{k}  META                        idempotency record (TTL 24 h)
METRIC#DAY#2026-10-18      DEPOT#…#TYPE#…              daily aggregates
DEPOT#Melbourne Port       FEED                        carrier/depot status
```

### 3.5 Backend acceptance criteria

The backend is "done" for an endpoint when:

1. The contract test for it (ported from `src/tests/unit/demo-backend.test.ts`) passes against the deployed dev API.
2. A request without the required permission gets `FORBIDDEN`; a stale `version` gets `CONFLICT`.
3. Repeating a command with the same idempotency key returns the same result without a second write.
4. The audit trail has an entry with the request ID.
5. Logs contain the request ID and no personal data; a metric and a trace exist.
6. The Playwright suite passes against staging in live mode for the screens that use it.

---

## 4. What is required for the backend

### 4.1 Decisions you must make first

| Decision | Options | Recommendation |
|---|---|---|
| Hosting for the Next.js app | Amplify SSR / OpenNext on Lambda / ECS Fargate | Amplify if it supports Next 16 at build time, else OpenNext |
| API Gateway type | REST / HTTP | REST (WAF + request validation) |
| IaC | CDK / Terraform | CDK in TypeScript |
| Database | DynamoDB single table / Aurora | DynamoDB single table |
| KB vector store | S3 Vectors / Aurora pgvector / OpenSearch Serverless | S3 Vectors if available in region, else pgvector |
| Model | Claude Sonnet-class + Haiku-class on Bedrock | As recommended, AU data residency if available |
| Staff login | Cognito users / federated SSO (Entra ID, Google) | Cognito first, federation later |
| Carrier integration method | Webhook / API polling / file batch | Depends on carriers (needed from you) |

### 4.2 AWS access and resources

- AWS accounts (dev, staging, prod) with IAM Identity Center, budgets and CloudTrail — see AWS_INTEGRATION_REQUIREMENTS §A.
- Approval to create: Cognito, API Gateway, Lambda, DynamoDB, S3, KMS, EventBridge, SQS, SNS, SES, CloudWatch, WAF,
  CloudFront, ACM, Route 53, Secrets Manager, Parameter Store (core); Bedrock model access, AgentCore, Knowledge Bases,
  Guardrails (AI); Connect, Lex, Contact Lens (contact centre).
- Domain name and DNS control (for `<domain>`, `api.`, `auth.`).
- Service quota checks (Lambda concurrency, Bedrock tokens per minute, Connect numbers, SES production access).

### 4.3 Software and libraries

| Need | Choice |
|---|---|
| Runtime | Node.js 22 LTS on Lambda arm64 |
| Language | TypeScript 5.9 strict (same as the app) |
| AWS SDK | AWS SDK for JavaScript v3: `@aws-sdk/client-dynamodb` + `lib-dynamodb`, `client-s3` + `s3-request-presigner`, `client-eventbridge`, `client-sns`, `client-sesv2`, `client-secrets-manager`, `client-ssm`, `client-connect`, `client-connectparticipant`, `client-bedrock-agentcore`, `client-bedrock-agent-runtime`, `client-cognito-identity-provider` |
| Lambda utilities | Powertools for AWS Lambda (TypeScript): Logger, Tracer, Metrics, Idempotency, Parameters, Batch |
| Validation | Zod 4 (shared contracts), `zod-to-json-schema` for API Gateway models and Gateway tool schemas |
| JWT (Next.js server) | `jose` for verifying Cognito tokens (JWKS) |
| Connect desktop | `amazon-connect-streams` (and `amazon-connect-chatjs` for chat) in the agent workspace |
| IaC | `aws-cdk-lib` v2, `constructs`; cdk-nag for security checks |
| Bundling | esbuild (via CDK `NodejsFunction`) |
| Testing | Vitest (unit + contract), Playwright (e2e), `aws-sdk-client-mock` for SDK unit tests, DynamoDB Local or a dev table for integration |
| Agent | AgentCore-compatible agent framework (e.g. Strands Agents, TypeScript or Python) packaged for Runtime |

### 4.4 Business inputs the backend depends on

From [PROJECT_INFORMATION_NEEDED.md](PROJECT_INFORMATION_NEEDED.md), the ones that block backend code:

| Input | Blocks |
|---|---|
| Approved thresholds and SLAs (scan limits, case SLAs, missing rule, damage window, redelivery window) | Domain rules and monitoring |
| Approval matrix (what is high risk, who approves) | `lr-case-actions` |
| Refund/claims process and the claims team's system | Claim lodgement tool |
| Carrier API docs, credentials (via Secrets Manager), event formats, sandbox | Tracking ingest, trace and redelivery tools |
| Identity verification rules (anonymous vs signed-in customers) | Shipment privacy and customer commands |
| Data retention and deletion rules | TTLs, lifecycle rules, retention job |
| Real policy documents with owners and versions | Knowledge Base and assistant |
| Notification templates and sender domain | `lr-notifications`, SES setup |
| Contact-centre hours, queues, number, recording/consent wording | Connect flows |
| Budget and expected volumes | Capacity, rate limits, model choice |

### 4.5 People and skills

| Role | Responsibility |
|---|---|
| Backend developer (TypeScript, Lambda, DynamoDB) | Services, middleware, repositories, contract tests |
| Cloud/DevOps (CDK, IAM, CI/CD) | Accounts, stacks, pipelines, monitoring |
| AI engineer | Agent package, prompts, tools, KB, guardrails, evaluation set |
| Contact-centre specialist | Connect instance, flows, Lex bot, CCP embedding |
| Product owner / operations lead | Business rule approvals, policy documents, acceptance |
| Security/privacy reviewer | Threat model, retention, Privacy Act review |

One person can cover several roles for a portfolio build; the order in §5 lets you build it incrementally.

---

## 5. Build plan

| Milestone | Scope | Exit criteria |
|---|---|---|
| **M0 Foundation** (week 1) | Accounts, SSO, budgets, CloudTrail, GuardDuty, GitHub OIDC, CDK bootstrap, monorepo restructure (`apps/web`, `packages/domain`, `packages/contracts`) | CI deploys an empty stack to dev; app still passes all tests in demo mode |
| **M1 Identity** (week 2) | Cognito pool, groups, app client; Next.js `/auth/*` routes with PKCE; session cookie; `getSession()` verifies tokens in live mode | Each role signs in and sees the right screens; customers can't open `/ops` |
| **M2 API + data core** (weeks 3–4) | API Gateway, `backend-core` middleware, DynamoDB table/GSIs, seed script, `lr-shipments`, `lr-cases` (read), `lr-admin` health | Tracking and case screens work in dev live mode on seeded data |
| **M3 Case workflows** (weeks 5–6) | All case commands, `lr-case-actions`, idempotency, audit, EventBridge, SNS to leads, `lr-metrics` + Streams aggregator, `lr-monitoring` + scan-gap evaluator | Ported contract tests pass; Playwright case/monitoring/analytics specs pass in live mode |
| **M4 Evidence + notifications** (week 7) | S3 + KMS + GuardDuty, `lr-evidence`, SES/SNS, `lr-notifications` | EICAR quarantined, clean file usable; notification email received |
| **M5 Carrier integration** (week 8+) | `lr-tracking-ingest`, carrier trace/booking tools | Real scan events update shipments; redelivery booked through carrier sandbox |
| **M6 Assistant** (weeks 9–10) | Bedrock model access, agent package, AgentCore Runtime/Gateway/Identity/Memory, KB with approved policies, Guardrails, `lr-assistant-proxy`, `lr-agent-tools` | 10 demo scenarios + red-team set meet the agreed pass rate; no action without approval |
| **M7 Contact centre** (weeks 11–12) | Connect instance, queues, flows, Lex bot, Contact Lens, CCP embedded, `lr-contact-centre`, `lr-lex-fulfilment` | Real test call and chat handled end to end from the agent workspace |
| **M8 Production readiness** (week 13) | CloudFront, ACM, Route 53, WAF (edge + regional), dashboards, alarms, runbooks, retention jobs, load test, security review | Game day passes; WAF blocks scripted abuse; rollback tested; go-live approval |

Timings assume one or two developers and that business inputs arrive on time.

---

## 6. Frontend changes for live mode

The UI and API client don't change. These are the only app-side tasks:

| Change | Where |
|---|---|
| Sign-in/out routes with PKCE, token refresh, verified session | `src/app/auth/*`, `src/lib/auth/session.ts` (replace `sessionFromCookieValue` for live mode with JWT verification via `jose`) |
| Hide demo controls and role switcher in live | Already gated by `isDemoMode()`; add a real "Sign in" flow to `CustomerNav` |
| Use the presigned URL in uploads | `AttachmentsCard` and the assistant damage form: PUT the file to `auth.url` when it isn't null |
| Embed Connect CCP | `AgentWorkspace`: replace accept/hold/transfer/end/status calls with Connect Streams; keep callback and wrap-up API calls |
| Live integration status | Admin uses `getIntegrations` from `lr-admin` health checks (`src/lib/server/live/health.ts`) |
| Provenance | Live results already show **Confirmed** because `meta.simulated` is false |
