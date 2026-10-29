# API contracts

Every screen talks to one HTTP API through `src/lib/api/client.ts`. The same registry
(`src/lib/api/endpoints.ts`) and Zod request schemas (`src/lib/api/contracts.ts`) are used by:

- the browser client (`/api/v1/...` on this Next.js app),
- the Next.js route handler that validates input and checks the session (`src/app/api/v1/[...path]/route.ts`),
- the **demo backend** (in-memory, `src/lib/server/demo/`), and
- the **live backend** (`src/lib/server/live/live-backend.ts`), which forwards the same path to API Gateway.

These are the app's own paths (`/api/v1/...`). The API that is actually deployed in AWS uses different paths for
the eight endpoints it implements; `LiveBackend` maps them (table in
[LIVE_INTEGRATION.md §5](LIVE_INTEGRATION.md#5-api-route-contracts-browser--bff--aws)). Response types are in
`Responses` in `contracts.ts`; domain types are in `src/lib/domain/types.ts`. Case IDs are `C-83921` (demo) or
`LR-a45e90e6c95e` (AWS).

## Envelope

```jsonc
// success
{ "ok": true, "data": { /* response type */ }, "meta": { "source": "demo", "simulated": true, "requestId": "req-…", "endpoint": "POST /cases", "latencyMs": 431, "now": 1792294860658 } }
// failure
{ "ok": false, "error": { "code": "CONFLICT", "message": "Only resolved cases can be reopened.", "retryable": false, "fields": { "reason": "…" } }, "meta": { … } }
```

- `meta.simulated = true` means no real business system was called (demo adapter). The UI labels these results **Simulated**. Only live results with `simulated: false` are shown as **Confirmed**.
- `meta.now` is the server's demo-clock time; the browser re-anchors its timers to it.
- `meta.idempotentReplay = true` when a command was answered from the idempotency store.

| Error code | HTTP | Retryable | Meaning |
|---|---|---|---|
| `VALIDATION` | 400 | no | Input failed the Zod schema or a business rule (`fields` lists offending fields) |
| `UNAUTHENTICATED` | 401 | no | No verified session (live mode) |
| `FORBIDDEN` | 403 | no | Role lacks the permission, failed CSRF check, or ownership check failed |
| `NOT_FOUND` | 404 | no | Unknown route or record |
| `CONFLICT` | 409 | no | Invalid state transition (e.g. escalating a resolved case) or duplicate |
| `RATE_LIMITED` | 429 | yes | Too many attempts (e.g. 5 wrong postcodes) |
| `UNAVAILABLE` | 503 | yes | Service error; nothing was changed |
| `NOT_CONFIGURED` | 503 | no | Live mode without the required AWS configuration. Never falls back to demo data |
| `TIMEOUT` | 504 | yes | No answer within 8 s. **The result is unknown**; the UI never shows it as done |

## Request rules

| Rule | Detail |
|---|---|
| CSRF | Every non-GET request must send `x-requested-with: logiresolve`; an `Origin` header, if present, must match the host. |
| Idempotency | Commands send `Idempotency-Key`. The client reuses the key when the user retries the same action after a timeout, so it is applied at most once. The backend stores the result for 24 h per user + endpoint + key. |
| Request ID | The client sends `x-request-id`; the server echoes it in `meta.requestId` and the `x-request-id` response header, and logs it. |
| Timeout | Browser aborts after 8 s (`AbortController`); server-to-API-Gateway calls abort after `LOGIRESOLVE_API_TIMEOUT_MS`. |
| Body size | JSON object, max 64 KB. |
| Identity | Demo: role from the `lr-role` cookie set by the demo role switcher. Live: Cognito session cookie (httpOnly), forwarded as `Authorization: Bearer` to API Gateway. Customer-facing routes may be anonymous; all others require a session. |
| Privacy | `getShipment` returns a public view (no street address, no customer details, masked signer) unless the caller owns the shipment or is staff. Customer commands from a non-owner need `verification.postcode`. |

## Route inventory

| # | Client method | Method | Path | Permission | Command | Lambda | AWS target |
|---|---|---|---|---|---|---|---|
| 1 | `getShipment` | GET | `/shipments/{shipmentId}` | customer-facing |  | lr-shipments | Lambda shipments · DynamoDB LogiResolveCore (SHIP#) |
| 2 | `getTrackingEvents` | GET | `/shipments/{shipmentId}/events` | customer-facing |  | lr-shipments | Lambda shipments · DynamoDB LogiResolveCore (EVT#) |
| 3 | `getCasesForShipment` | GET | `/shipments/{shipmentId}/cases` | customer-facing |  | lr-cases | Lambda cases · DynamoDB GSI1 (shipment → cases) |
| 4 | `listShipments` | GET | `/monitoring/shipments` | `monitor.view` |  | lr-monitoring | Lambda monitoring · DynamoDB GSI2 (depot) · EventBridge scan-gap rule |
| 5 | `getCase` | GET | `/cases/{caseId}` | `cases.view` |  | lr-cases | Lambda cases · DynamoDB LogiResolveCore (CASE#) |
| 6 | `listCases` | GET | `/cases` | `cases.view` |  | lr-cases | Lambda cases · DynamoDB GSI3 (status/priority) |
| 7 | `getMetrics` | GET | `/metrics/operations` | `ops.view` |  | lr-metrics | Lambda metrics · DynamoDB aggregates from Streams |
| 8 | `getAnalytics` | GET | `/metrics/analytics` | `analytics.view` |  | lr-metrics | Lambda metrics · DynamoDB aggregates |
| 9 | `sendAssistantMessage` | POST | `/assistant/messages` | customer-facing |  | lr-assistant-proxy | Bedrock AgentCore Runtime · Gateway tools · Knowledge Base · Guardrails · Memory |
| 10 | `createInvestigation` | POST | `/cases` | customer-facing | yes | lr-cases | Lambda cases · EventBridge CaseOpened |
| 10a | `getCaseSummary` | GET | `/cases/{caseId}/summary` | customer-facing (owner) |  | logiresolve-dev-cases | AWS `GET /cases/{caseId}` |
| 10b | `requestCaseRedelivery` | POST | `/cases/{caseId}/redelivery-request` | customer-facing (owner) | yes | logiresolve-dev-cases | AWS `POST /cases/{caseId}/redelivery` (request only) |
| 10c | `requestCaseEscalation` | POST | `/cases/{caseId}/escalation-request` | customer-facing (owner) | yes | logiresolve-dev-cases | AWS `POST /cases/{caseId}/escalate` (request only) |
| 11 | `reportDamage` | POST | `/shipments/{shipmentId}/damage-reports` | customer-facing | yes | lr-cases | Lambda cases · S3 evidence (presigned) |
| 12 | `requestRedelivery` | POST | `/shipments/{shipmentId}/redelivery` | customer-facing | yes | lr-shipment-actions | Lambda shipment-actions · carrier booking API |
| 13 | `requestAddressChange` | POST | `/shipments/{shipmentId}/address-change` | customer-facing | yes | lr-shipment-actions | Lambda shipment-actions · approval task |
| 14 | `requestHumanHandoff` | POST | `/handoffs` | customer-facing | yes | lr-contact-centre | Lambda contact-centre · Amazon Connect StartChatContact |
| 15 | `approveAction` | POST | `/cases/{caseId}/actions/current/approve` | `actions.approve` | yes | lr-case-actions | Lambda case-actions · Step Functions SendTaskSuccess |
| 16 | `rejectAction` | POST | `/cases/{caseId}/actions/current/reject` | `actions.approve` | yes | lr-case-actions | Lambda case-actions · Step Functions SendTaskFailure |
| 17 | `requestApproval` | POST | `/cases/{caseId}/approval-requests` | `cases.note` | yes | lr-case-actions | Lambda case-actions · SNS to Operations Leads |
| 18 | `escalateCase` | POST | `/cases/{caseId}/escalations` | `cases.escalate` | yes | lr-cases | Lambda cases · Connect task (optional) |
| 19 | `assignCase` | PATCH | `/cases/{caseId}/assignee` | `cases.assign` | yes | lr-cases | Lambda cases · conditional write |
| 20 | `addNote` | POST | `/cases/{caseId}/notes` | `cases.note` | yes | lr-cases | Lambda cases |
| 21 | `createUploadUrl` | POST | `/cases/{caseId}/attachments/upload-url` | `cases.note` | yes | lr-evidence | Lambda evidence · S3 presigned PUT (private bucket) |
| 22 | `addAttachment` | POST | `/cases/{caseId}/attachments` | `cases.note` | yes | lr-evidence | Lambda evidence · S3 HeadObject · GuardDuty Malware Protection result |
| 23 | `resolveCase` | POST | `/cases/{caseId}/resolve` | `cases.resolve` | yes | lr-cases | Lambda cases · EventBridge CaseResolved |
| 24 | `reopenCase` | POST | `/cases/{caseId}/reopen` | `cases.reopen` | yes | lr-cases | Lambda cases |
| 25 | `openCaseFromAlert` | POST | `/monitoring/alerts/{shipmentId}/cases` | `monitor.openCase` | yes | lr-cases | Lambda cases |
| 26 | `listContacts` | GET | `/connect/contacts` | `contacts.handle` |  | lr-contact-centre | Lambda contact-centre · Connect contact events (DynamoDB projection) |
| 27 | `getContactHistory` | GET | `/connect/contacts/history` | `contacts.handle` |  | lr-contact-centre | Lambda contact-centre · DynamoDB contact references |
| 28 | `getContact` | GET | `/connect/contacts/{contactId}` | `contacts.handle` |  | lr-contact-centre | Connect DescribeContact · Contact Lens real-time segments |
| 29 | `acceptContact` | POST | `/connect/contacts/{contactId}/accept` | `contacts.handle` | yes | n/a (CCP) | Amazon Connect Streams (CCP, in browser) |
| 30 | `holdContact` | POST | `/connect/contacts/{contactId}/hold` | `contacts.handle` | yes | n/a (CCP) | Amazon Connect Streams hold/resume (CCP) |
| 31 | `sendChatMessage` | POST | `/connect/contacts/{contactId}/messages` | `contacts.handle` | yes | n/a (CCP) | Connect Participant SendMessage |
| 32 | `transferContact` | POST | `/connect/contacts/{contactId}/transfer` | `contacts.handle` | yes | n/a (CCP) | Connect quick connect transfer (CCP) |
| 33 | `requestCallback` | POST | `/connect/contacts/{contactId}/callback` | `contacts.handle` | yes | lr-contact-centre | Connect StartOutboundVoiceContact via callback queue |
| 34 | `endContact` | POST | `/connect/contacts/{contactId}/end` | `contacts.handle` | yes | n/a (CCP) | Connect Streams end contact → ACW (CCP) |
| 35 | `completeWrapUp` | POST | `/connect/contacts/{contactId}/wrap-up` | `contacts.handle` | yes | lr-contact-centre | Connect UpdateContactAttributes · Lambda contact-centre |
| 36 | `setAgentStatus` | PUT | `/connect/agent-status` | `contacts.handle` | yes | n/a (CCP) | Amazon Connect Streams agent state (CCP) |
| 37 | `getAgentStatus` | GET | `/connect/agent-status` | `contacts.handle` |  | n/a (CCP) | Amazon Connect Streams agent state (CCP) |
| 38 | `listStaff` | GET | `/staff` | `cases.view` |  | lr-admin | Lambda staff · Cognito ListUsersInGroup |
| 39 | `getIntegrations` | GET | `/admin/integrations` | `admin.view` |  | lr-admin | Lambda admin · health checks per integration |

## Request and response details

Fields marked `?` are optional. Tracking numbers are normalised to upper case (`AU` + 6 digits).

| Client method | Request (path/query/body) | Response `data` | Notable errors | Idempotency |
|---|---|---|---|---|
| `getShipment` | `shipmentId` | `ShipmentView` (`access`: public, owner or staff) | NOT_FOUND | n/a |
| `getTrackingEvents` | `shipmentId` | `TrackingEvent[]` newest first | NOT_FOUND | n/a |
| `getCasesForShipment` | `shipmentId` | `ShipmentCaseRef[]` | NOT_FOUND | n/a |
| `listShipments` | `q? depot? risk? carrier? service?` | `MonitoringData` (items, depots, alerts, summary) | FORBIDDEN | n/a |
| `getCase` | `caseId` | `CaseView` (summary, workflow, audit, `allowedTransitions`) | NOT_FOUND | n/a |
| `listCases` | `q? status?(ACTIVE or a status) priority? type? depot? assignee?(me, unassigned, staff id) offset? limit?` | `CasePage` | FORBIDDEN | n/a |
| `getMetrics` | none | `OpsMetricsResponse` (computed from cases) | FORBIDDEN | n/a |
| `getAnalytics` | `days?(1–7) depot? type?` | `AnalyticsData` | FORBIDDEN | n/a |
| `sendAssistantMessage` | `shipmentId message(≤300) sessionId? caseId?` | `AssistantResponse` (summary, facts, policy, retrieval, guardrail, memory, proposedAction?) | VALIDATION | n/a (no side effects) |
| `createInvestigation` | `shipmentId type? reason? verification?` | `{ caseId, nextUpdateBy, priority, existing }` | CONFLICT (not eligible), VALIDATION (postcode), RATE_LIMITED | required; returns existing open case instead of duplicating |
| `getCaseSummary` | `caseId` | `CustomerCase` (status label, request flags, `canRequestRedelivery`, `canRequestEscalation`, milestones) | NOT_FOUND (also for other customers' cases in demo), FORBIDDEN (AWS) | n/a |
| `requestCaseRedelivery` | `caseId note?` | `CaseRequestResult` | CONFLICT (already requested or closed) | required |
| `requestCaseEscalation` | `caseId note?` | `CaseRequestResult` | CONFLICT (already requested, escalated or closed) | required |
| `reportDamage` | `shipmentId description? photos[{name,type,sizeKb}](≤5) verification?` | `{ caseId, nextUpdateBy, existing, photos }` | CONFLICT (not delivered) | required |
| `requestRedelivery` | `shipmentId date(YYYY-MM-DD or COLLECT) caseId? verification?` | `{ caseId, reference, date, until? }` | CONFLICT (no attempt), VALIDATION (date not offered) | required |
| `requestAddressChange` | `shipmentId unit? line? suburb? postcode? verification?` | `{ caseId, nextUpdateBy }` | CONFLICT (out for delivery) | required |
| `requestHumanHandoff` | `shipmentId messages[{speaker,text,at?}] reason?(refund, guardrail)` | `{ contactId, position, estWaitMin, existing }` | none | required; returns existing queued contact |
| `approveAction` | `caseId date? verified?` | `CaseView` | FORBIDDEN (high risk needs lead), VALIDATION (identity not verified), CONFLICT | required |
| `rejectAction` | `caseId reason?` | `CaseView` | CONFLICT | required |
| `requestApproval` | `caseId` | `CaseView` | CONFLICT | required |
| `escalateCase` | `caseId reason?` | `CaseView` | CONFLICT (resolved or already escalated) | required |
| `assignCase` | `caseId assigneeId|null` | `CaseView` | FORBIDDEN (agents: self only), VALIDATION | required |
| `addNote` | `caseId text(1–2000)` | `CaseView` | VALIDATION | required |
| `createUploadUrl` | `caseId name type sizeKb` | `{ uploadId, url|null, expiresAt, maxSizeKb }` (url is null in demo) | VALIDATION (type, size, path) | required |
| `addAttachment` | `caseId uploadId` | `CaseView` with attachment `scanStatus: PENDING_SCAN` | VALIDATION (unknown upload), CONFLICT (expired) | use `uploadId` as key |
| `resolveCase` | `caseId code note?` | `CaseView` | CONFLICT (already resolved) | required |
| `reopenCase` | `caseId reason(1–500)` | `CaseView` (status REOPENED, new SLA) | CONFLICT (not resolved), FORBIDDEN (lead only) | required |
| `openCaseFromAlert` | `shipmentId` | `{ caseId }` | CONFLICT (case already open / no exception), FORBIDDEN | required |
| `listContacts` | none | `ContactLite[]` active contacts | FORBIDDEN | n/a |
| `getContactHistory` | none | `ContactLite[]` ended and transferred | FORBIDDEN | n/a |
| `getContact` | `contactId` | `ContactView` (transcript, sentiment, handoff, cases, history) | NOT_FOUND | n/a |
| `acceptContact` | `contactId` | `ContactView` | CONFLICT (not queued, agent offline) | required |
| `holdContact` | `contactId hold` | `ContactView` | VALIDATION (chat), CONFLICT | required |
| `sendChatMessage` | `contactId text(1–500)` | `ContactView` | VALIDATION (voice), CONFLICT | required |
| `transferContact` | `contactId target` | `{ contactId, target, status: TRANSFER_REQUESTED }` | CONFLICT | required |
| `requestCallback` | `contactId when(ASAP, IN_1H, TOMORROW_AM) note?` | `ContactView` (state ACW, callback) | CONFLICT | required |
| `endContact` | `contactId` | `ContactView` (state ACW) | CONFLICT | required |
| `completeWrapUp` | `contactId disposition note? caseId?` | `{ contactId, disposition }` | CONFLICT (not in ACW), VALIDATION (case of another shipment) | required |
| `setAgentStatus` | `status(Available, Busy, Offline)` | `{ status }` | none | required |
| `getAgentStatus` | none | `{ status }` | none | n/a |
| `listStaff` | none | `StaffMember[]` (agents and leads) | FORBIDDEN | n/a |
| `getIntegrations` | none | `IntegrationsData` (readiness, policy settings, carriers) | FORBIDDEN | n/a |

## Demo-only routes (not part of the production API)

| Route | Purpose |
|---|---|
| `GET /api/demo` | Current fault-injection mode and demo clock |
| `POST /api/demo` `{ "action": "reset" }` | Rebuild the demo data and restart the demo clock |
| `POST /api/demo` `{ "action": "sim", "mode": "none|error|timeout|actions-timeout|actions-error" }` | Fault injection |
| `GET /api/health` | Liveness; reports the mode and `awsConnected: false` |

Both `/api/demo` routes return 404 when `NEXT_PUBLIC_APP_MODE` is not `demo`.

## Case status machine

`OPEN → AWAITING_APPROVAL → IN_PROGRESS → RESOLVED → REOPENED`, with `ESCALATED` reachable from any
active state. Allowed transitions are in `src/lib/domain/case-state-machine.ts` and returned per case
as `allowedTransitions`. Any other move fails with `CONFLICT`.
