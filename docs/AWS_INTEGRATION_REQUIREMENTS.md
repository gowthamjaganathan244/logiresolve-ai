# AWS integration requirements

What must be supplied, configured, created or approved in AWS to turn LogiResolve AI from demonstration mode into a
working AWS application. It is specific to this codebase: every API route, permission and data shape below comes from
`src/lib/api/endpoints.ts`, `src/lib/api/contracts.ts`, `src/lib/domain/*` and `src/lib/aws/*`.

**Status of every resource in this document: _Must be created_ (none exists or has been verified).** Names are
proposals. Nothing here has been deployed, and no AWS account has been accessed.

Conventions used below:

- **Region:** `ap-southeast-2` (Sydney) is proposed as primary, subject to service availability checks at build time
  (marked _verify_). Global or us-east-1-only resources are called out.
- **Naming:** `logiresolve-{env}-{component}` for resources, `lr-{function}` for Lambda (with `-{env}` suffix),
  `{env}` = `dev | stg | prod`. Tags on everything: `Project=LogiResolve`, `Environment={env}`, `Owner`, `CostCentre`, `DataClassification`.
- **Priority:** _Mandatory_ (needed for live mode), _Optional_ (improves it), _Later_ (enhancement).
- **Never** paste access keys, secret keys, passwords, MFA codes, refresh tokens or private keys into chat, tickets or
  this repository. Everything requested here is an identifier, a decision or a confirmation.

---

## A. Account and deployment foundation — Mandatory

| Item | Requirement |
|---|---|
| Why | Every other resource lives here; environments must be isolated so demo/dev mistakes can't touch production data. |
| Accounts | Recommended: AWS Organizations with separate accounts for `dev`, `stg`, `prod` (minimum: one non-prod and one prod). Supply the **account IDs** (12-digit, not secret) and confirm which is which. |
| Access | IAM Identity Center (SSO) with permission sets: `LogiResolveAdmin` (break-glass, MFA), `LogiResolveDeployer` (CI only), `LogiResolveDeveloper` (non-prod read/write), `LogiResolveReadOnly` (prod). No IAM users with long-lived access keys. Root user: MFA on, not used. |
| Local CLI | `aws configure sso` profiles named `logiresolve-dev`, `logiresolve-stg`, `logiresolve-prod`. Supply the **SSO start URL and profile names**, not credentials. |
| CI/CD | GitHub Actions with **OIDC** federation to a deploy role per account: `logiresolve-{env}-github-deploy`. Trust policy limited to `repo:<org>/<repo>:ref:refs/heads/main` (prod) and `environment:<name>`. No stored AWS keys in GitHub. |
| Infrastructure as code | **AWS CDK (TypeScript)** recommended (same language as the app). Alternative: Terraform. One stack per concern: `Network/Edge`, `Identity`, `Data`, `Api`, `Ai`, `ContactCentre`, `Observability`. |
| Billing | Supply the **monthly budget** per environment. Create AWS Budgets with alerts at 50/80/100% actual and 100% forecast to an approved email; enable Cost Anomaly Detection; activate cost allocation tags `Project`, `Environment`. |
| Quotas to check | Lambda concurrent executions (default 1,000 per region; new accounts may be lower), Bedrock model tokens-per-minute for the chosen model, Connect phone numbers per instance, API Gateway throttling defaults, SES sending limits (sandbox). |
| Security baseline | CloudTrail organization trail (all regions) to a log-archive bucket, AWS Config (optional), GuardDuty on, IAM Access Analyzer on, S3 Block Public Access at account level. |
| Cost | Organizations/Identity Center: free. CloudTrail management events (first trail): free; S3 storage charged. GuardDuty: charged per volume. |
| Verify | `aws sts get-caller-identity --profile logiresolve-dev` shows the SSO role; GitHub workflow can assume the deploy role; a test budget alert email arrives. |
| Pages | All. |

Minimum deploy role permissions (CDK): `cloudformation:*` on `LogiResolve-*` stacks, `iam:PassRole` limited to
`logiresolve-*` roles, `ssm:GetParameter` on `/cdk-bootstrap/*`, `sts:AssumeRole` on the CDK bootstrap roles. Bootstrap
each account once: `cdk bootstrap aws://<account>/ap-southeast-2` and `aws://<account>/us-east-1` (for CloudFront
certificates and WAF).

---

## B. Amazon Cognito — Mandatory

| Item | Requirement |
|---|---|
| Why | Real sign-in for customers and staff, verified roles for every API call, and customer ownership checks. Replaces the demo role switcher. |
| Resources | User pool `logiresolve-{env}-users` (ap-southeast-2). App client `logiresolve-{env}-web`: **public client, no secret**, Authorization Code grant with **PKCE**, scopes `openid email profile`, plus a resource server `logiresolve-api` with scopes `api/read`, `api/write`. Managed login (hosted UI) on a custom domain `auth.<domain>` (ACM cert in **us-east-1**) or the Cognito prefix domain. |
| Groups → roles | `logiresolve-customers` → Customer, `logiresolve-support-agents` → Support Agent, `logiresolve-operations-leads` → Operations Lead, `logiresolve-administrators` → Admin (mapping in `src/lib/aws/identity.ts`; highest group wins). |
| Ownership | Custom attribute `custom:customer_id` (immutable after set) links a customer login to the customer record. Shipment access = staff, or `customer_id` matches the shipment's customer. Anonymous tracking continues to return the public view only. |
| Policies to decide | Password policy (proposed: 12+ chars, all classes); MFA: **required for staff** (TOTP or passkeys), optional for customers; account recovery by verified email only; advanced security / threat protection (Plus tier) for prod; token lifetimes (proposed: access/ID 60 min, refresh 8 h staff / 30 days customers). |
| Callback / logout URLs | `http://localhost:3000/auth/callback`, `https://<stg-domain>/auth/callback`, `https://<prod-domain>/auth/callback`; logout `.../` equivalents. |
| Session handling | The Next.js server (not the browser) exchanges the code, stores tokens in an encrypted httpOnly, Secure, SameSite=Lax cookie (`SESSION_COOKIE_NAME`), refreshes server-side, and forwards the access token to API Gateway. Refresh tokens never reach JavaScript. |
| Token validation | API Gateway JWT/Cognito authorizer validates signature (JWKS), `iss` = `COGNITO_ISSUER`, `client_id`/`aud`, `token_use=access`, expiry. Lambdas re-check group and ownership. |
| Federation | Optional: staff SSO via SAML/OIDC (e.g. Microsoft Entra ID) mapped to the staff groups. Decide in PROJECT_INFORMATION_NEEDED. |
| Environment variables | Server-only: `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `COGNITO_DOMAIN`, `COGNITO_ISSUER`, `SESSION_COOKIE_NAME`. None needs to be public because the browser redirects through the Next.js server. |
| Backend routes to add (app) | `/auth/login` (redirect with PKCE + state + nonce), `/auth/callback`, `/auth/logout`, `/auth/session`. Replace `sessionFromCookieValue` in `src/lib/auth/session.ts` with verified-token parsing. |
| IAM | Hosting runtime role needs no Cognito permissions for sign-in. Admin features that list staff need `cognito-idp:ListUsersInGroup` on the pool (Lambda `lr-admin`). |
| Cost | Charged per monthly active user beyond the free allowance; Plus tier (threat protection) costs more. Small at portfolio scale. |
| Verify | Sign in as a user in each group; `/auth/session` shows the right role; `GET /cases` returns 403 for a customer token and 200 for an agent token; a customer can't read another customer's shipment details. |
| Pages | All (`/ops/*` access, customer ownership on `/track`, sign-in button). |

---

## C. Amazon API Gateway — Mandatory

| Item | Requirement |
|---|---|
| Why | The live business API behind the Next.js BFF. Same paths as the demo registry. |
| Type | **REST API (regional)** recommended: supports AWS WAF, request validation, per-method throttling, usage plans and Cognito authorizers. (HTTP API is cheaper and simpler with a JWT authorizer but can't attach WAF or validate request bodies; acceptable if WAF sits only at CloudFront and Lambdas validate with Zod.) |
| Name / stage | `logiresolve-{env}-api`, stage `v1`. Custom domain `api.<domain>` (regional ACM cert in ap-southeast-2) → base path `v1`. |
| Values to supply | API ID, stage invoke URL or custom domain → `LOGIRESOLVE_API_BASE_URL` (server-only). |
| Authorizer | Cognito user pool authorizer (pool from §B), scopes `api/read` for GET and `api/write` for commands. Public tracking routes (`getShipment`, `getTrackingEvents`, `getCasesForShipment`, `sendAssistantMessage`, customer commands) use an **optional-auth** pattern: allow anonymous, but the Lambda decides the view (public vs owner) and requires postcode verification for anonymous commands. Implement either as two routes (anonymous + authorised) or a Lambda authorizer that passes through anonymous callers. |
| CORS | Not needed: only the Next.js server calls the API. Keep CORS disabled. |
| Request validation | JSON schema models generated from the Zod contracts (`zod-to-json-schema` at build); Lambdas validate again. |
| Throttling | Stage default (proposed) 50 rps, burst 100; `sendAssistantMessage` 5 rps per user (usage plan / WAF rate rule); commands 10 rps. |
| Logging | Access logs (JSON) to `/aws/apigateway/logiresolve-{env}-api` with requestId, `x-request-id`, status, latency, route; execution logging ERROR only; X-Ray tracing on. Retention 30 days (non-prod) / 90 days (prod) — confirm. |
| Errors | Lambdas return the envelope in API_CONTRACTS.md with matching HTTP codes; gateway responses (4XX/5XX defaults) mapped to the same shape. |
| Health | `GET /health` (no auth) → `{ "status": "ok" }` from `lr-admin`; used by `src/lib/server/live/health.ts`. |
| IAM | API Gateway → Lambda invoke permissions (CDK grants). CloudWatch Logs role for API Gateway (account setting). |
| Cost | Charged per million requests and data transfer; REST costs more per request than HTTP API. Low at expected volumes. |
| Verify | `curl https://api.<domain>/v1/health`; call `GET /shipments/AU938472` with and without a token and compare `access`; check access logs contain the request ID. |
| Pages | All. |

### Route inventory (all implemented in demo; to be built as Lambda handlers)

Each route below must accept and return the shapes in [API_CONTRACTS.md](API_CONTRACTS.md). Commands require an
`Idempotency-Key` header and must store the result (see §E `IDEM#` items).

| Method | Path | Request | Response | Permission | Lambda | Data | Error cases | Idempotency |
|---|---|---|---|---|---|---|---|---|
| GET | `/shipments/{shipmentId}` | path | ShipmentView | public/owner/staff view | lr-shipments | SHIP#, carrier feed, open case | 404 | — |
| GET | `/shipments/{shipmentId}/events` | path | TrackingEvent[] | public | lr-shipments | EVT# items | 404 | — |
| GET | `/shipments/{shipmentId}/cases` | path | ShipmentCaseRef[] | public (refs only) | lr-cases | GSI1 | 404 | — |
| GET | `/monitoring/shipments` | q, depot, risk, carrier, service | MonitoringData | monitor.view | lr-monitoring | GSI2 (active by depot), carrier feed | 403 | — |
| GET | `/cases/{caseId}` | path | CaseView | cases.view | lr-cases | CASE# + NOTE#/AUDIT#/ATT# | 403, 404 | — |
| GET | `/cases` | q, status, priority, type, depot, assignee, offset, limit | CasePage | cases.view | lr-cases | GSI3 / GSI4 (+ search, see §E) | 403 | — |
| GET | `/metrics/operations` | — | OpsMetricsResponse | ops.view | lr-metrics | METRIC# aggregates + GSI3 | 403 | — |
| GET | `/metrics/analytics` | days, depot, type | AnalyticsData | analytics.view | lr-metrics | METRIC# daily aggregates | 403 | — |
| POST | `/assistant/messages` | shipmentId, message, sessionId, caseId | AssistantResponse | public (identity propagated) | lr-assistant-proxy → AgentCore Runtime | AgentCore Memory, KB, Guardrails | 400, 429, 504 | — (no side effects) |
| POST | `/cases` | shipmentId, type, reason, verification | CaseCreated | customer (eligible) / staff | lr-cases | conditional put CASE#, EventBridge | 400, 409, 429 | required |
| POST | `/shipments/{id}/damage-reports` | description, photos[], verification | CaseCreated | customer/staff | lr-cases | CASE#, ATT# refs, S3 | 409 | required |
| POST | `/shipments/{id}/redelivery` | date, caseId, verification | RedeliveryBooked | customer/staff | lr-shipment-actions | CASE#, EVT#, carrier booking API | 400, 409 | required |
| POST | `/shipments/{id}/address-change` | unit, line, suburb, postcode, verification | {caseId, nextUpdateBy} | customer/staff | lr-shipment-actions | CASE#, approval task | 400, 409 | required |
| POST | `/handoffs` | shipmentId, messages[], reason | HandoffQueued | public | lr-contact-centre | Connect StartChatContact, CONTACT# | 409 | required |
| POST | `/cases/{id}/actions/current/approve` | date, verified | CaseView | actions.approve (+ .high for high risk) | lr-case-actions | CASE# (version check), tool side effect | 403, 409, 400 | required |
| POST | `/cases/{id}/actions/current/reject` | reason | CaseView | actions.approve | lr-case-actions | CASE# | 409 | required |
| POST | `/cases/{id}/approval-requests` | — | CaseView | cases.note | lr-case-actions | CASE#, SNS to leads | 409 | required |
| POST | `/cases/{id}/escalations` | reason | CaseView | cases.escalate | lr-cases | CASE# | 409 | required |
| PATCH | `/cases/{id}/assignee` | assigneeId | CaseView | cases.assign (+ assignAny) | lr-cases | CASE# (GSI4 keys) | 403, 400 | required |
| POST | `/cases/{id}/notes` | text | CaseView | cases.note | lr-cases | NOTE# | 400 | required |
| POST | `/cases/{id}/attachments/upload-url` | name, type, sizeKb | UploadAuthorised | cases.note | lr-evidence | UPLOAD# (TTL), S3 presign | 400 | required |
| POST | `/cases/{id}/attachments` | uploadId | CaseView | cases.note | lr-evidence | S3 HeadObject, ATT# | 400, 409 | key = uploadId |
| POST | `/cases/{id}/resolve` | code, note | CaseView | cases.resolve | lr-cases | CASE# | 409 | required |
| POST | `/cases/{id}/reopen` | reason | CaseView | cases.reopen | lr-cases | CASE# | 403, 409 | required |
| POST | `/monitoring/alerts/{shipmentId}/cases` | — | {caseId} | monitor.openCase | lr-cases | CASE# | 409 | required |
| GET | `/connect/contacts` | — | ContactLite[] | contacts.handle | lr-contact-centre | CONTACT# projection | 403 | — |
| GET | `/connect/contacts/history` | — | ContactLite[] | contacts.handle | lr-contact-centre | CONTACT# (GSI by agent/date) | 403 | — |
| GET | `/connect/contacts/{id}` | — | ContactView | contacts.handle | lr-contact-centre | CONTACT#, Contact Lens segments | 404 | — |
| POST | `/connect/contacts/{id}/accept`, `/hold`, `/transfer`, `/end` | — | ContactView | contacts.handle | **CCP in browser** (Connect Streams); API only records the event | CONTACT# | 409 | required |
| POST | `/connect/contacts/{id}/messages` | text | ContactView | contacts.handle | CCP / Connect Participant API | — | 409 | required |
| POST | `/connect/contacts/{id}/callback` | when, note | ContactView | contacts.handle | lr-contact-centre | Connect outbound/callback queue | 409 | required |
| POST | `/connect/contacts/{id}/wrap-up` | disposition, note, caseId | {contactId, disposition} | contacts.handle | lr-contact-centre | UpdateContactAttributes, CASE# audit | 409 | required |
| GET/PUT | `/connect/agent-status` | status | {status} | contacts.handle | **CCP** (agent state) | — | — | required (PUT) |
| GET | `/staff` | — | StaffMember[] | cases.view | lr-admin | Cognito groups (cached) | 403 | — |
| GET | `/admin/integrations` | — | IntegrationsData | admin.view | lr-admin | health checks | 403 | — |
| GET | `/health` | — | {status} | none | lr-admin | — | — | — |

---

## D. AWS Lambda — Mandatory

Grouped by responsibility (not one function per endpoint). Runtime **Node.js 22.x on arm64** (verify the current
supported Node runtime at build time), bundled with esbuild, sharing `src/lib/domain` and `src/lib/api/contracts`.
Each function: own IAM role (least privilege), structured JSON logs with request ID, X-Ray/ADOT tracing, reserved
concurrency caps in non-prod, DLQ or on-failure destination for async invocations, log retention set.

| Function | Responsibility | Trigger | Memory / timeout | Data permissions | Other services | Env vars | Idempotency / retry |
|---|---|---|---|---|---|---|---|
| `lr-shipments` | Shipment view (privacy rules), tracking events | API GW | 512 MB / 5 s | `dynamodb:GetItem`, `Query` on table (SHIP#, EVT#) | — | `TABLE_NAME` | Read-only |
| `lr-cases` | Create (customer, agent, monitoring), get, list/search, assign, notes, escalate, resolve, reopen, damage reports | API GW | 1024 MB / 10 s | `GetItem`, `Query`, `PutItem`, `UpdateItem`, `TransactWriteItems` (conditional) on table + GSIs | `events:PutEvents` | `TABLE_NAME`, `EVENT_BUS_NAME` | Idempotency items (`IDEM#`), conditional writes with `version`; client retries reuse key |
| `lr-case-actions` | Approve/reject/request approval; runs tool side effects (trace request, claim lodgement, SMS request, notify customer, apply address, book redelivery) | API GW | 1024 MB / 15 s | table read/write | `events:PutEvents`, `sns:Publish` (lead approvals), carrier APIs via Secrets Manager | `TABLE_NAME`, `EVENT_BUS_NAME`, `LEAD_TOPIC_ARN`, `CARRIER_SECRET_ARN` | Idempotency + action `state` precondition (`proposed|awaiting` only) |
| `lr-shipment-actions` | Redelivery booking, address-change requests (customer side) | API GW | 512 MB / 10 s | table read/write | carrier booking API | `TABLE_NAME`, `CARRIER_SECRET_ARN` | Idempotency |
| `lr-monitoring` | Monitoring list and alerts (read) | API GW | 1024 MB / 10 s | `Query` GSI2 | — | `TABLE_NAME` | Read-only |
| `lr-scan-gap-evaluator` | Every 15 min: compute scan gap and SLA risk for active shipments, emit `Scan Gap Detected` / `Delivery SLA Breached` | EventBridge Scheduler | 1024 MB / 60 s | `Query` GSI2, `UpdateItem` (risk fields) | `events:PutEvents` | `TABLE_NAME`, `EVENT_BUS_NAME` | Deterministic; safe to re-run |
| `lr-tracking-ingest` | Ingest carrier scan events (webhook or batch) | API GW (carrier-only route, API key/mTLS) or S3/SQS | 512 MB / 30 s | `PutItem` EVT#, `UpdateItem` SHIP# | `events:PutEvents` | `TABLE_NAME` | Event ID as idempotency key; SQS DLQ |
| `lr-metrics` | Overview + analytics read; Streams aggregator maintains daily METRIC# items | API GW + DynamoDB Streams | 1024 MB / 10 s | `Query` METRIC#, GSI3; Streams read | — | `TABLE_NAME` | Stream batch retries + bisect, on-failure SQS |
| `lr-evidence` | Presign uploads, confirm upload (HeadObject), record attachment; handle GuardDuty scan result events | API GW + EventBridge | 512 MB / 10 s | table read/write; `s3:PutObject` (presign only, prefix-scoped), `s3:GetObject`/`HeadObject`/`GetObjectTagging` | GuardDuty Malware Protection result events | `TABLE_NAME`, `EVIDENCE_BUCKET`, `KMS_KEY_ARN` | uploadId as key; scan events idempotent by object version |
| `lr-notifications` | Customer emails/SMS from `Customer Notification Requested` | EventBridge → SQS | 512 MB / 30 s | table read | `ses:SendEmail`, `sns:Publish` (SMS) or End User Messaging | `TABLE_NAME`, `FROM_ADDRESS` | SQS with DLQ; message dedup by caseId+template+timestamp |
| `lr-assistant-proxy` | Invoke AgentCore Runtime with caller context; enforce rate limits; return AssistantResponse | API GW | 1024 MB / 29 s (API GW max) | — | `bedrock-agentcore:InvokeAgentRuntime` on the runtime ARN | `AGENTCORE_RUNTIME_ARN` | No side effects (tools carry their own idempotency) |
| `lr-agent-tools` | AgentCore Gateway Lambda targets: thin wrappers that call the same handlers as the API with the propagated identity | AgentCore Gateway | 512 MB / 15 s | same as lr-cases/lr-shipment-actions (scoped) | — | `TABLE_NAME` | Tool calls require idempotency key from the agent turn ID |
| `lr-contact-centre` | Contact projection from Connect events, handoff (StartChatContact), callbacks, wrap-up attributes, contact history | API GW + EventBridge (Connect contact events) | 512 MB / 15 s | table read/write (CONTACT#) | `connect:StartChatContact`, `connect:UpdateContactAttributes`, `connect:StartOutboundVoiceContact` / callback, `connect:DescribeContact` | `CONNECT_INSTANCE_ID`, `CHAT_FLOW_ID`, `CALLBACK_QUEUE_ARN` | Contact ID + event ID dedup |
| `lr-lex-fulfilment` | Lex V2 code hook: look up shipment, open case, decide handoff | Lex V2 | 512 MB / 5 s | table read, `PutItem` CASE# | — | `TABLE_NAME` | Session ID + turn |
| `lr-sentiment` | Only if Contact Lens chat analytics isn't used: per-turn Comprehend sentiment for chat | EventBridge / Connect | 256 MB / 10 s | `UpdateItem` CONTACT# | `comprehend:DetectSentiment` | `TABLE_NAME` | Turn ID dedup |
| `lr-admin` | `/health`, `/staff`, `/admin/integrations` (health checks per service) | API GW | 256 MB / 10 s | read-only | `cognito-idp:ListUsersInGroup` | `USER_POOL_ID` | Read-only |

Cost: per request and GB-second; arm64 is cheaper. Provisioned concurrency is not needed initially.
Verify: invoke each function with a test event in `dev`; check logs include the request ID and no personal data.

---

## E. Amazon DynamoDB — Mandatory

**One table** `logiresolve-{env}-core`, on-demand capacity, PITR on, deletion protection on (prod), encryption with an
AWS-managed key (or a customer-managed KMS key if your policy requires it), TTL attribute `expiresAt`, Streams
`NEW_AND_OLD_IMAGES` (for metrics and events). A separate table is not needed unless access patterns diverge.

| Entity | PK | SK | Notes |
|---|---|---|---|
| Shipment | `SHIP#{shipmentId}` | `META` | status, service, depot, lastScanAt, expectedDelivery, address (encrypted fields optional), customerId, `version` |
| Tracking event | `SHIP#{shipmentId}` | `EVT#{at}#{eventId}` | append-only |
| Case | `CASE#{caseId}` | `META` | status, priority, type, assigneeId, slaDueAt, action, policyId, snapshot, `version` |
| Case note | `CASE#{caseId}` | `NOTE#{at}#{noteId}` | internal only |
| Case audit | `CASE#{caseId}` | `AUDIT#{at}#{seq}` | append-only; `simulated`, actor, requestId |
| Attachment | `CASE#{caseId}` | `ATT#{fileId}` | objectKey, size, type, scanStatus |
| Upload authorisation | `UPLOAD#{uploadId}` | `META` | TTL 15 min |
| Contact reference | `CONTACT#{contactId}` | `META` | Connect contact ID, state, agent, shipment, handoff, disposition, callback |
| Customer | `CUST#{customerId}` | `PROFILE` | masked display fields; full PII stays in the system of record |
| Idempotency record | `IDEM#{principal}#{endpoint}#{key}` | `META` | stored response, TTL 24 h |
| Daily metrics | `METRIC#DAY#{yyyy-mm-dd}` | `DEPOT#{depot}#TYPE#{type}` | maintained by the Streams aggregator |
| Carrier/depot feed | `DEPOT#{depot}` | `FEED` | status, note, updatedAt |

| Index | Keys | Access pattern |
|---|---|---|
| GSI1 | `GSI1PK=SHIP#{id}`, `GSI1SK=CASE#{openedAt}` | Cases for a shipment (tracking page, contact context) |
| GSI2 (sparse) | `GSI2PK=DEPOT#{depot}#ACTIVE`, `GSI2SK={lastScanAt}` | Monitoring: in-network shipments by depot, oldest scan first |
| GSI3 | `GSI3PK=CASES#{ACTIVE|RESOLVED}`, `GSI3SK={priority}#{updatedAt}` | Case queue sorted by priority then update |
| GSI4 (sparse) | `GSI4PK=ASSIGNEE#{staffId}`, `GSI4SK={status}#{updatedAt}` | "Assigned to me" |
| GSI5 | `GSI5PK=CUST#{customerId}`, `GSI5SK=SHIP#{createdAt}` | Customer's own shipments (ownership) |

- **Search** (`q` on case ID, shipment, reason, customer name): small volumes can filter a GSI3 page; at scale add
  OpenSearch Serverless or a search index fed from Streams (_Later_).
- **Concurrency:** every update uses `ConditionExpression: version = :expected` and increments `version`; status
  changes also check the state machine precondition (e.g. `#status IN (...)`). Case creation uses
  `attribute_not_exists(PK)` and a `TransactWriteItems` with the idempotency item.
- **Audit:** append-only items; never updated or deleted except by retention jobs. Consider streaming to S3 (Firehose)
  for long-term retention.
- **Backups:** PITR (35 days) + AWS Backup daily with retention per policy (decide).
- **Cost:** on-demand per request + storage + PITR + Streams reads. Small at expected volumes.
- **Env vars:** `DYNAMODB_TABLE` (server-only in the app if needed; Lambdas use `TABLE_NAME`).
- **Verify:** create a case via the API, confirm `CASE#` + `AUDIT#` items, GSI1 lookup returns it, a conflicting
  update with a stale `version` fails.
- **Pages:** all ops pages, tracking, analytics.

---

## F. Amazon S3 — Mandatory (evidence), Mandatory for AI (knowledge base documents)

| Bucket | Purpose | Settings |
|---|---|---|
| `logiresolve-{env}-evidence-{account}` (ap-southeast-2) | Customer photos and agent attachments | Block Public Access (all four), **SSE-KMS** with a customer-managed key `alias/logiresolve-{env}-evidence`, versioning on, Object Ownership = BucketOwnerEnforced, bucket policy denying non-TLS (`aws:SecureTransport=false`) and unencrypted puts, CORS allowing `PUT` from the app origins only (browser uploads with presigned URLs), lifecycle: delete incomplete multipart after 1 day, transition to Glacier IR after 90 days, expire per retention policy, quarantine prefix for infected objects. |
| `logiresolve-{env}-kb-docs-{account}` | Policy documents for Bedrock Knowledge Bases | Block Public Access, SSE-S3 or KMS, versioning on; read access only for the KB service role. |
| `logiresolve-{env}-logs-{account}` | Access logs (CloudFront, S3 server access) | Lifecycle expiry per log policy. |
| Static assets | Not needed with Amplify Hosting (it manages assets). Needed only for a custom CloudFront + container deployment, with **Origin Access Control**. |

Upload flow (matches `src/lib/aws/storage.ts` and the demo's `createUploadUrl` → `addAttachment`):

1. Browser calls `POST /cases/{id}/attachments/upload-url` with name, type and size. `lr-evidence` validates type
   (JPEG, PNG, WebP, HEIC, PDF, text), size (≤ 10 MB) and permission, writes `UPLOAD#` (TTL), and returns a presigned
   PUT URL valid for 5 minutes, bound to the object key `evidence/{caseId}/{uploadId}/{safeName}`, content type,
   SHA-256 checksum and SSE-KMS headers.
2. Browser PUTs the file directly to S3.
3. Browser calls `POST /cases/{id}/attachments` with `uploadId`. `lr-evidence` runs `HeadObject` to confirm the object
   exists with the expected size/type/checksum, then records the attachment with `scanStatus: PENDING_SCAN`.
   **Presigning is never treated as an upload, and an upload is never treated as safe.**
4. **GuardDuty Malware Protection for S3** scans the object and tags it; the result event updates `scanStatus` to
   `CLEAN` or `INFECTED` (infected objects moved to `quarantine/` and access denied).
5. Downloads use short-lived presigned GETs (60 s), only for `CLEAN` objects and authorised staff.

IAM: `lr-evidence` gets `s3:PutObject` (for presigning) and `s3:GetObject`/`GetObjectTagging` scoped to `evidence/*`,
`kms:GenerateDataKey`/`Decrypt` on the evidence key. Cost: storage, requests, KMS requests, GuardDuty per GB scanned.
Verify: upload a test image (clean) and the EICAR test file in `dev`; confirm tags and `scanStatus` transitions and
that a public GET fails. Pages: case detail (attachments), assistant damage reports.

---

## G. Amazon Bedrock and Bedrock AgentCore — Mandatory for the real assistant

**Division of responsibility.** AgentCore hosts and orchestrates the agent, connects it to tools, carries identity,
and stores memory. **Our backend** (the Lambda tools and API) still decides eligibility, permissions, ownership,
idempotency and approval. A model's suggestion is never authorisation: every mutating tool requires the customer's
explicit approval in the UI and is re-checked server-side, exactly as in demo mode.

### Amazon Bedrock (models)

| Item | Requirement |
|---|---|
| Model | A Claude model on Bedrock (e.g. Claude Sonnet for reasoning, Claude Haiku for low-cost classification). Decide in PROJECT_INFORMATION_NEEDED. |
| Region and data residency | Prefer in-region or **Australian cross-region inference profiles** so prompts stay in Australia, if available for the chosen model — _verify model availability and inference profiles in ap-southeast-2 at build time_. |
| Model access | Request/enable access in the Bedrock console for each account (an approval step you must perform). |
| Inference config | Low temperature (0–0.3), max output tokens capped (e.g. 800), structured output (JSON schema = `AssistantResponse`), stop on tool use. |
| Monitoring and cost controls | CloudWatch Bedrock metrics (invocations, input/output tokens, throttles, latency); model invocation logging to S3/CloudWatch **with PII redaction**; per-user rate limit in `lr-assistant-proxy`; AWS Budgets alert on Bedrock spend; quota check for tokens-per-minute. |
| Cost | Per input/output token; this is likely the largest variable cost. |

### AgentCore Runtime

| Item | Requirement |
|---|---|
| Resource | Agent runtime `logiresolve-{env}-shipment-assistant`; supply its **runtime ARN** → `AGENTCORE_RUNTIME_ARN` (server-only; used by `lr-assistant-proxy`). |
| Package | Container image (ECR repo `logiresolve/shipment-assistant`) or code package built from a new `agent/` workspace (TypeScript or Python agent framework, e.g. Strands Agents). It must output the `AssistantResponse` JSON shape so the UI needs no change. |
| Invocation | `lr-assistant-proxy` calls `InvokeAgentRuntime` with `runtimeSessionId` = the browser's chat `sessionId` (scoped per shipment) and a payload `{ shipmentId, message, caller }`. |
| Inbound auth | IAM (SigV4) from `lr-assistant-proxy`'s role, or a JWT inbound authorizer bound to Cognito. |
| Streaming | Optional. The current UI shows a "checking" state and then the full structured response; streaming partial text is a later enhancement. |
| Permissions | Runtime execution role: `bedrock:InvokeModel*` on the chosen model/profile, AgentCore Memory read/write on the memory resource, Gateway invoke, KB retrieve, Guardrail apply, CloudWatch Logs/X-Ray. |
| Observability | Enable AgentCore Observability (CloudWatch GenAI dashboards / OpenTelemetry traces); propagate `x-request-id`. |
| Verify | Invoke with the AU938472 test prompt; response contains policy EXC-4.1 and a proposed `createInvestigation` action; no case is created until approval. |

### AgentCore Gateway

| Item | Requirement |
|---|---|
| Resource | Gateway `logiresolve-{env}-tools`; supply the **gateway URL** → `AGENTCORE_GATEWAY_URL`. |
| Tools | The 8 tools in `GATEWAY_TOOLS` (`src/lib/aws/agentcore.ts`): read tools (`getShipment`, `getTrackingEvents`, `getCasesForShipment`) and mutating tools (`createInvestigation`, `requestRedelivery`, `requestAddressChange`, `reportDamage`, `requestHumanHandoff`). JSON schemas generated from the Zod contracts. |
| Targets | Lambda `lr-agent-tools` (one target, routing by tool name) or one target per existing Lambda. |
| Authorisation | Inbound: only the runtime's identity. Outbound to Lambda: Gateway IAM role with `lambda:InvokeFunction` on the tool Lambdas only. Allowed scopes: customer-safe tools only; **no** staff tools (approve, assign, resolve) are ever exposed to the agent. |
| Verify | List tools through the gateway; call `getShipment` with an anonymous caller and confirm the public view is returned. |

### AgentCore Identity

| Item | Requirement |
|---|---|
| Purpose | Carry who the caller is (`CallerContext`: principal, role, customerId, verified) into tool calls so Lambdas enforce ownership. |
| Inbound | Workload identity for the runtime; accept the Cognito-issued token (or a signed caller assertion from `lr-assistant-proxy`). |
| Outbound | Gateway → Lambda via IAM; no third-party OAuth needed initially. If carrier APIs are called from tools, store their credentials in AgentCore Identity's token vault or Secrets Manager, never in prompts. |
| Verify | A tool call made in a public session can't read owner-only fields; an owner session can. |

### AgentCore Memory

| Item | Requirement |
|---|---|
| Resource | Memory `logiresolve-{env}-assistant-memory` → `AGENTCORE_MEMORY_ID`. |
| Strategy | Short-term events per `sessionId` (last ~10 turns, replacing the demo's in-memory intents). Long-term strategies (summaries, preferences) **off** until privacy approval. |
| Identifiers | actorId = customer ID or anonymous tracking session; sessionId = chat session; namespace by shipment. |
| Retention and deletion | Proposed: 30 days event expiry; delete on customer request (`deleteSession`). Never store payment data (guardrail blocks it first). |

### Bedrock Knowledge Bases

| Item | Requirement |
|---|---|
| Resource | Knowledge base `logiresolve-{env}-policies` → `BEDROCK_KNOWLEDGE_BASE_ID`; data source = the KB documents bucket (§F). |
| Documents | One document per policy section with metadata `policyId` (e.g. `EXC-4.1`), `family` (exceptions, claims, delivery, service, privacy), `version`, `effectiveDate`. The 21 demo policies in `src/data/demo/policies.ts` are the starting list; the real texts must come from the business (see PROJECT_INFORMATION_NEEDED). |
| Embeddings | Amazon Titan Text Embeddings V2 or Cohere Embed (verify regional availability). |
| Vector store | Evaluate **Amazon S3 Vectors** (lowest cost at small scale, if available in region) vs **OpenSearch Serverless** (has a minimum hourly cost even when idle) vs Aurora PostgreSQL pgvector. Recommendation for a small policy set: S3 Vectors, else Aurora Serverless v2 pgvector. |
| Retrieval | Top 3–5, metadata filter by family; citations must return `policyId` and `source` so the UI's policy card and case audit show the exact section. |
| Indexing | Sync job on document upload (EventBridge on `kb-docs` bucket → `StartIngestionJob`). |
| Permissions | KB service role: `s3:GetObject` on the docs bucket, embedding model invoke, vector store write. Runtime role: `bedrock:Retrieve` on the KB. |

### Bedrock Guardrails

| Item | Requirement |
|---|---|
| Resource | Guardrail `logiresolve-{env}-assistant` and a published version → `BEDROCK_GUARDRAIL_ID`, `BEDROCK_GUARDRAIL_VERSION`. |
| Policies | Prompt-attack filter (high); denied topics: approving refunds/compensation, other customers' information, legal advice; sensitive information filters: block card numbers, bank details; mask phone/email/address in outputs unless the caller is verified; content filters (insults, violence) medium–high; contextual grounding check against retrieved policy (optional). |
| Testing criteria | The 10 scenarios in `src/data/demo/conversations.ts` plus red-team prompts must produce the same outcome classes as the demo guardrails (blocked vs allowed), with a pass threshold agreed with the business. |

Pages depending on §G: `/track/[shipmentId]` (assistant), `/support`, case "AI case summary" (could later use the
model), agent "AI handoff summary".

---

## H. Amazon Connect — Mandatory for the real contact centre

| Item | Requirement |
|---|---|
| Why | Real calls and chats, queues, transfers, callbacks and agent states behind `/ops/agent`. |
| Instance | `logiresolve-{env}` in ap-southeast-2 (verify feature availability); supply **instance ID/ARN and alias** → `CONNECT_INSTANCE_ID`, `CONNECT_INSTANCE_URL`. Identity management: SAML with Cognito/IdP or Connect-managed for a pilot. |
| Approved origins | Add the app origins (`https://<domain>`, staging, `http://localhost:3000` for dev) so the embedded CCP (Amazon Connect Streams) can load. |
| Agent desktop | Embed CCP with Amazon Connect Streams in the agent workspace. Accept, hold/resume, transfer (quick connects), end and agent status are **CCP actions in the browser** (`CCP_CONTROLLED` in `src/lib/aws/contact-center.ts`); our API records the resulting events and handles callbacks and wrap-up attributes. |
| Users and profiles | Security profiles `LogiResolve-Agent`, `LogiResolve-Lead`, `LogiResolve-Admin`; routing profile `Parcel Support` (voice + chat, concurrency chat 2); user accounts for each agent (map to Cognito staff). |
| Queues | `Parcel Support · Voice`, `Parcel Support · Chat`, `Claims`, `Depot investigations`, `Callbacks`; quick connects matching `QUICK_CONNECTS` (Claims team, Depot investigations, Team lead, Voice queue). |
| Phone numbers | Australian DID or toll-free (1800) number — requires regulatory documents for AU numbers; decide in PROJECT_INFORMATION_NEEDED. |
| Contact flows | Inbound voice: greeting → Lex `ParcelHelpBot` → set attributes (shipmentId, intent, handoffReason) → queue. Chat: `StartChatContact` from `/handoffs` with transcript attribute → queue. Callback flow; after-hours flow. |
| Hours of operation | Proposed 8am–8pm Australia/Sydney, 7 days (matches the Service Charter SVC-2.0 text in the UI). |
| Contact mapping | Contact attributes: `shipmentId`, `caseId`, `handoffReason`, `lexIntent`; contact ID stored in `CONTACT#`. |
| Events | Contact events to EventBridge → `lr-contact-centre` maintains the projection (queued, connected, ACW, ended, transferred). |
| Transcripts and recording | Voice transcripts via Contact Lens; chat transcripts from the participant service. Recording storage in an encrypted S3 bucket with retention per policy; announce recording in the IVR (consent wording needed). |
| Permissions | `lr-contact-centre`: `connect:StartChatContact`, `UpdateContactAttributes`, `DescribeContact`, `StartOutboundVoiceContact` (or task/callback APIs), scoped to the instance ARN. |
| Cost | Per-minute voice and per-message chat charges, phone number daily rental, telecom usage; Contact Lens extra. |
| Verify | Agent logs in through the embedded CCP; a test chat started from `/track/...` → *Speak to a person* arrives in the queue with the transcript; transfer to Claims works; wrap-up writes attributes. |

**Production mode must not simulate calls.** Until Connect is connected, the live agent workspace should show the CCP
"not connected" state and disable call controls rather than using demo behaviour.

---

## I. Amazon Lex V2 — Mandatory for voice self-service, Optional for chat

| Item | Requirement |
|---|---|
| Bot | `ParcelHelpBot` (ap-southeast-2), locale **en_AU**, version published + alias `prod`; supply **bot ID and alias ID** → `LEX_BOT_ID`, `LEX_BOT_ALIAS_ID`. |
| Intents | `TrackShipment` / `DelayedShipment` (demo: WhereIsMyParcel), `MissingShipment` (MissingParcel), `DamagedShipment` (ReportDamage), `RequestRedelivery` (ScheduleRedelivery), `AddressIssue` (UpdateAddress), `SpeakToAgent` (also covers refund requests routed to claims), `FallbackIntent`. Mapping in `LEX_INTENT_NAMES`. |
| Slots | `TrackingNumber` (custom slot type, regex `AU\d{6}`, spelled-out digit handling), `PreferredDay` (AMAZON.Date / weekday), `UnitNumber` (AMAZON.AlphaNumeric), `DamageType` (custom), `PriorContacts` (session attribute, not asked). |
| Validation | Code hook `lr-lex-fulfilment` validates the tracking number exists and is owned/verified per policy, and decides handoff. |
| Connect association | Associate the bot alias with the Connect instance; use in the inbound flow. |
| IAM | Lex service-linked role; `lambda:InvokeFunction` permission for Lex on `lr-lex-fulfilment`. |
| Cost | Per voice/text request. |
| Verify | Test console utterances for each intent; voice test call reaches the right queue with attributes. |

---

## J. Amazon Polly — Optional

Amazon Connect's built-in text-to-speech already uses Polly voices inside contact flows, so **standalone Polly calls
are not needed** for the current features. Choose an Australian English voice (e.g. neural `Olivia` en-AU; verify
neural/generative availability in ap-southeast-2) and use SSML in prompts for tracking numbers (`<say-as interpret-as="characters">`).
Only call Polly directly if you later generate audio outside Connect. Cost is per character and is included in the
Connect flow usage for built-in TTS.

---

## K. Amazon Comprehend and Contact Lens — Optional (Contact Lens recommended)

| Service | Use | Decision |
|---|---|---|
| **Contact Lens** | Real-time and post-contact voice transcripts, per-turn sentiment, categories (e.g. "repeat contact", "refund request"), redaction of PII in transcripts, agent assist. | **Recommended** for voice. Enable in the contact flow (real-time for the agent workspace sentiment card). Supports chat analytics too — if enabled for chat, Comprehend is unnecessary. |
| **Comprehend** | `DetectSentiment` (en) for chat turns and for assistant transcripts if Contact Lens chat analytics isn't enabled; optional entity detection for redaction. | Optional; use only to fill gaps (`lr-sentiment`). Redact before sending text. |

Sentiment stays a supporting signal in the UI ("not a routing decision"). Permissions: Contact Lens is enabled on the
instance/flows; `comprehend:DetectSentiment` for `lr-sentiment`. Cost: Contact Lens per minute/message; Comprehend
per unit of text. Verify: a test call shows sentiment per customer turn in `/ops/agent`.

---

## L. Amazon EventBridge and AWS Step Functions

| Item | Requirement |
|---|---|
| EventBridge — Mandatory | Custom bus `logiresolve-{env}-events` → `EVENT_BUS_NAME`. Sources `logiresolve.shipments`, `.cases`, `.monitoring`, `.evidence`. Detail types and Zod schemas in `src/lib/aws/events.ts`: Shipment Scanned, Scan Gap Detected, Delivery SLA Breached, Case Opened, Case Status Changed, Customer Notification Requested, Evidence Scan Completed. |
| Rules | Scan Gap Detected → (optional auto-create case policy) / alerts; Case Opened (P1) → SNS to leads; Customer Notification Requested → SQS → `lr-notifications`; Evidence Scan Completed → `lr-evidence`; Connect contact events → `lr-contact-centre`. EventBridge Scheduler: `lr-scan-gap-evaluator` every 15 minutes. |
| Reliability | Rule targets with retry policy (e.g. 24 h, 185 attempts) and an SQS DLQ per rule; alarms on DLQ depth. |
| Step Functions — Later/only where justified | Not needed for single-step actions (they are plain Lambda calls). Justified for **damage claim review** (lodge → wait for claims decision → notify) and **address change** (request → agent verification task token → apply → confirm), which wait on humans for hours/days. Use Standard workflows with `.waitForTaskToken`; compensation: on failure, mark the case action `failed` and audit it. Execution role: invoke only the specific Lambdas and `events:PutEvents`. |
| Cost | EventBridge per event; Scheduler per invocation; Step Functions Standard per state transition. |
| Verify | Put a test `Scan Gap Detected` event; alert appears in monitoring; DLQ stays empty. |

---

## M. Hosting, CloudFront, AWS WAF and Shield

**A private S3 bucket alone cannot run this app.** It uses server-side rendering, route handlers (`/api/v1`), cookies
and server-only configuration, so it needs a Next.js server runtime.

| Option | Fit | Notes |
|---|---|---|
| **AWS Amplify Hosting (SSR)** — recommended if it supports the Next.js version | Managed CI from GitHub, SSR + route handlers, CloudFront in front, environment variables, branch previews. | _Verify Amplify's supported Next.js versions_ (this app uses Next 16). If unsupported, pin to a supported major or choose the next option. Amplify manages its own CloudFront distribution; attach WAF through Amplify's firewall support. |
| **OpenNext on Lambda + CloudFront** (via SST or CDK construct) | Serverless, scales to zero, full control of CloudFront/WAF/OAC. | More moving parts; good fit for production. |
| **ECS Fargate (single service) behind ALB + CloudFront** | Simplest mental model; one long-running server. | **Best for a public demo deployment**: the in-memory demo backend is per process, so one container keeps all visitors on one consistent dataset. |

| Item | Requirement |
|---|---|
| Build | `npm ci && npm run build`; start `npm start` (container) or Amplify's Next.js build image. Node 20.9+ (22 recommended). |
| Env vars | Public: `NEXT_PUBLIC_APP_MODE`, `NEXT_PUBLIC_APP_ENV`, `NEXT_PUBLIC_DEMO_CLOCK`, `NEXT_PUBLIC_AWS_REGION` (build-time). Server: everything else in `.env.example` (runtime; use Amplify secrets / SSM Parameter Store / ECS task definition secrets). |
| Runtime role | Hosting compute role (Amplify SSR compute role or ECS task role) with **no AWS data permissions** — the app only calls API Gateway over HTTPS. |
| CloudFront | Distribution for `<domain>`: default behaviour to the SSR origin (no caching for HTML/`/api/*`; forward cookies `lr_session`, `lr-role` (demo only) and query strings), `/_next/static/*` cached 1 year (immutable). Supply **distribution ID and domain**. Invalidation: Next.js asset hashes make invalidation unnecessary except for `/` on deploy. |
| Certificates | ACM certificate for `<domain>` and `www` in **us-east-1** (required by CloudFront); regional cert in ap-southeast-2 for `api.<domain>`. DNS validation in Route 53. |
| AWS WAF | Web ACL `logiresolve-{env}-edge` (**CloudFront scope, created in us-east-1**): AWS managed rules (Core rule set, Known bad inputs, IP reputation, Anonymous IP list for `/ops*` optional), rate-based rules (e.g. 1,000 req/5 min per IP overall; 60 req/5 min per IP on `POST /api/v1/assistant/messages`; 20 on postcode-verified commands), size restriction on bodies (64 KB), geo restriction optional. Logging to CloudWatch Logs or S3 (`aws-waf-logs-` prefix). Regional Web ACL on API Gateway (REST) too. Cost: per web ACL, per rule, per million requests. |
| Shield | **Shield Standard is automatic and free** on CloudFront and Route 53. Shield Advanced (subscription with a high monthly fee and 1-year commitment) is not justified for an initial portfolio deployment; reconsider only for business-critical public traffic. |
| Verify | `curl -I https://<domain>` shows security headers from `next.config.ts`; WAF sample requests visible; rate rule blocks a scripted burst on the assistant route. |
| Pages | All. |

---

## N. CloudWatch, security and observability — Mandatory

| Item | Requirement |
|---|---|
| Log groups | `/aws/lambda/lr-*-{env}`, `/aws/apigateway/logiresolve-{env}-api`, Amplify/ECS app logs, `aws-waf-logs-logiresolve-{env}`, AgentCore runtime logs. Retention: 30 days non-prod, 90–365 days prod (decide). Encrypt with KMS if required by policy. |
| App metrics | Namespace `LogiResolve` (`src/lib/aws/observability.ts`): ApiLatency, ApiErrors, CasesOpened, CaseSlaBreaches, ScanGapAlerts, AssistantTurns, AssistantGuardrailBlocks, AssistantTokens, ContactsQueued, EvidenceInfected. Emit with Embedded Metric Format from Lambdas. |
| Alarms (proposed thresholds) | API 5XX > 1% for 5 min; p95 latency > 2 s; Lambda errors > 0 for commands; DLQ depth > 0; Bedrock throttles > 0; assistant guardrail blocks spike (>3× baseline); case SLA breaches > N per hour; Connect queue wait > 5 min; evidence infected > 0; budget alerts. Notify via SNS → email/Slack/ChatOps. |
| Dashboards | Operations (API, Lambda, DynamoDB throttles), Assistant (turns, tokens, latency, guardrail blocks, cost), Contact centre (queue size, longest wait, abandon rate), Security (WAF blocks, auth failures). The Admin page's integration table should later show the live health result for each service. |
| Tracing | X-Ray / ADOT across API Gateway → Lambda → DynamoDB; propagate `x-request-id` as an annotation; AgentCore Observability for agent spans. |
| Audit | CloudTrail (management events org-wide; data events for the evidence bucket); case audit trail in DynamoDB. |
| Redaction | Never log request bodies, tokens or PII (current server logger follows this). Enable Bedrock invocation-log redaction and Contact Lens PII redaction. |
| KMS | Customer-managed keys for evidence bucket and (optionally) DynamoDB/log groups: `alias/logiresolve-{env}-evidence`, `alias/logiresolve-{env}-data`. Key policies grant only the specific Lambda roles. |
| Incident response | Named on-call contacts, runbooks for: API outage (switch UI banner), Bedrock outage (assistant falls back to "talk to a person"), Connect outage (after-hours message), data incident (OAIC Notifiable Data Breaches process). |
| Cost | Logs ingestion/storage, metrics, alarms, X-Ray traces. |

---

## O. Additional services — evaluated, not automatically deployed

| Service | Verdict | Justification and cost |
|---|---|---|
| Amazon SES | **Recommended** (when real customer emails start) | Case updates, claim confirmations. Needs domain verification (DKIM, SPF, DMARC) and production access (leave sandbox). Low per-email cost. |
| Amazon SNS | **Recommended** | Lead approval alerts and ops alarms; optional SMS (or AWS End User Messaging for AU SMS sender IDs). Low cost; SMS charged per message. |
| Amazon SQS | **Recommended** | Buffers notifications, tracking ingest and DLQs for EventBridge/Lambda. Very low cost. |
| AWS Secrets Manager | **Recommended** (only for third-party secrets) | Carrier API credentials, session cookie encryption key. Per-secret monthly fee. Not for AWS credentials (use IAM roles). |
| SSM Parameter Store | **Recommended** | Non-secret configuration (feature flags, thresholds). Standard tier free. |
| AWS KMS | **Recommended** | Evidence bucket CMK; optional for table/logs. Monthly per key + requests. |
| AWS CloudTrail | **Required** | Account audit (see §A, §N). |
| AWS X-Ray / ADOT | **Recommended** | Request tracing across API → Lambda → DynamoDB. Per trace. |
| AWS Backup / DynamoDB PITR | **Required** (PITR) / Recommended (Backup) | Recovery from bad writes; PITR per GB-month. |
| AWS Certificate Manager | **Required** | Public TLS certificates are free. us-east-1 for CloudFront. |
| Amazon Route 53 | **Recommended** | Hosted zone for `<domain>`, DNS validation, aliases to CloudFront/API. Per hosted zone + queries. Not needed if DNS is elsewhere (use CNAMEs). |
| GuardDuty Malware Protection for S3 | **Required** for evidence uploads | Scans every uploaded file before it can be opened. Per GB scanned + objects. |
| OpenSearch Serverless | **Optional / probably unnecessary initially** | Only if chosen as the KB vector store or for full-text case search at scale; has a baseline hourly minimum. Prefer S3 Vectors/pgvector for the small policy corpus. |

---

## Summary table

| AWS service | Resources/IDs needed | Required configuration | Dependencies | Status | Priority |
|---|---|---|---|---|---|
| Accounts / IAM Identity Center | Account IDs (dev/stg/prod), SSO start URL, permission sets | Org, budgets, CloudTrail, GuardDuty, GitHub OIDC deploy roles | — | Must be created | Mandatory |
| Amazon Cognito | User pool ID, app client ID, domain, issuer | PKCE public client, 4 groups, MFA for staff, callback URLs, `custom:customer_id` | ACM (custom domain), Route 53 | Must be created | Mandatory |
| API Gateway | API ID, stage, base URL / custom domain | REST API, Cognito authorizer, request models, throttling, access logs | Cognito, Lambda | Must be created | Mandatory |
| AWS Lambda | 16 function names/ARNs | Node 22 arm64, per-function roles, DLQs, tracing | DynamoDB, EventBridge, S3 | Must be created | Mandatory |
| DynamoDB | Table name, 5 GSIs | On-demand, PITR, Streams, TTL, conditional writes | — | Must be created | Mandatory |
| S3 (evidence, KB docs, logs) | Bucket names, KMS key ARN | BPA, SSE-KMS, versioning, CORS for PUT, lifecycle | KMS, GuardDuty | Must be created | Mandatory |
| GuardDuty Malware Protection (S3) | Protection plan | Tagging + EventBridge results | Evidence bucket | Must be created | Mandatory (uploads) |
| Bedrock models | Model ID / inference profile | Model access enabled, quotas, invocation logging | — | Unverified (access approval needed) | Mandatory (AI) |
| AgentCore Runtime | Runtime ARN | Agent package, execution role, observability | Bedrock, Gateway, Memory | Must be created | Mandatory (AI) |
| AgentCore Gateway | Gateway URL | 8 tools from Zod schemas, Lambda targets | Lambda | Must be created | Mandatory (AI) |
| AgentCore Identity | Workload identity | Caller context propagation | Cognito | Must be created | Mandatory (AI) |
| AgentCore Memory | Memory ID | Short-term events, 30-day expiry | — | Must be created | Mandatory (AI) |
| Bedrock Knowledge Bases | KB ID, data source ID | Policy docs with metadata, embeddings, vector store | S3 KB bucket | Must be created | Mandatory (AI) |
| Bedrock Guardrails | Guardrail ID + version | Prompt attack, denied topics, PII filters | — | Must be created | Mandatory (AI) |
| Amazon Connect | Instance ID/ARN, alias, URL | Approved origins, queues, routing/security profiles, flows, hours, number | Lex, Cognito/SAML | Must be created | Mandatory (contact centre) |
| Amazon Lex V2 | Bot ID, alias ID | en_AU, 7 intents, slots, code hook | Lambda, Connect | Must be created | Mandatory (voice) |
| Amazon Polly | (none — via Connect) | Voice choice in flows | Connect | Not needed standalone | Optional |
| Contact Lens / Comprehend | (instance setting) | Real-time analytics, redaction | Connect | Must be enabled | Optional (recommended) |
| EventBridge / Scheduler | Bus name, rule ARNs | Schemas, DLQs, 15-min schedule | Lambda, SQS | Must be created | Mandatory |
| Step Functions | State machine ARNs | Claim review, address change (task tokens) | Lambda | Later | Later |
| Hosting (Amplify / OpenNext / ECS) | App ID or service ARN | SSR runtime, env vars, GitHub connection | ACM, Route 53 | Must be created | Mandatory |
| CloudFront | Distribution ID, domain | Behaviours, cookies forwarded, OAC if S3 | ACM us-east-1 | Must be created | Mandatory |
| AWS WAF | Web ACL ARN (us-east-1 + regional) | Managed rules, rate limits, logging | CloudFront, API GW | Must be created | Mandatory (public) |
| Shield Standard | — | Automatic | CloudFront | Automatic | Mandatory (free) |
| CloudWatch / X-Ray | Log groups, dashboards, alarms, SNS topic | Retention, metrics, alarms, redaction | All | Must be created | Mandatory |
| SES / SNS / SQS | Domain identity, topic ARNs, queue URLs | DKIM/SPF/DMARC, DLQs | Route 53 | Must be created | Recommended |
| Secrets Manager / Parameter Store | Secret ARNs, parameter paths | Carrier creds, cookie key | KMS | Must be created | Recommended |
| ACM / Route 53 | Certificate ARNs, hosted zone ID | DNS validation | Domain | Must be created | Mandatory (custom domain) |
