# Live integration: Next.js app + deployed AWS backend

How the LogiResolve AI frontend connects to the AWS backend that is actually deployed in account
`465078122271`, region `ap-southeast-2` (Sydney). Updated 29 Oct 2026.

> **29 Oct update:** four-role sign-in with roles verified against `cognito:groups`, secure role switching, and a
> staff API (`/staff/*`, Lambda `logiresolve-dev-staff`) that is **written and tested locally but not yet deployed**.
> See [§14](#14-roles-staff-api-and-the-aws-changes-to-run).

**Status words used here**

- **VERIFIED WORKING**: tested against the real system that matters (named in the evidence).
- **IMPLEMENTED BUT UNVERIFIED**: code and automated tests exist, but the end-to-end behaviour hasn't been confirmed against real AWS.
- **PENDING**: not implemented.

The seven-tier design in [BACKEND_BLUEPRINT.md](BACKEND_BLUEPRINT.md) is a plan. This document describes what exists.

---

## 1. Deployed AWS inventory

The backend was built and deployed separately, from AWS CloudShell (`~/LogiResolve`). Its Lambda source isn't in
this repository. The resources below were supplied by the project owner with their test evidence. This machine has
no AWS credentials, so only the public behaviour was re-checked from here (see §8).

| Service | Resource | Notes |
|---|---|---|
| API Gateway (REST) | `18pvkex1t4`, stage `v1`, deployment `g1mu1s` | `https://18pvkex1t4.execute-api.ap-southeast-2.amazonaws.com/v1`. Cognito user pool authorizer `z6jhq5` on every route. No `/health` route, no CORS (the app calls it server-side only). |
| Lambda | `logiresolve-dev-shipments` (Node.js 22) | Shipment lookup |
| Lambda | `logiresolve-dev-events` (Node.js 22) | Tracking events |
| Lambda | `logiresolve-dev-cases` (Node.js 22) | Case read, investigation, redelivery request, escalation request (ownership by `custom:customer_id`) |
| Lambda | `logiresolve-dev-assistant` (Python 3.12) | Calls the AgentCore runtime, returns `answer`, `verifiedCases`, `caseStatusChecked`, `aiAnswerFiltered` |
| DynamoDB | `logiresolve-dev-core` (PK, SK) | Synthetic shipments, events, cases, case audit records |
| Cognito | User pool `ap-southeast-2_36ZOu7T92`; web client `2ggjef1a71qqam6pahq6tfcbsm`; CLI test client `6ti54kcu7m4ei9rn3feb7d98s2` | Groups `logiresolve-customers`, `-support-agents`, `-operations-leads`, `-administrators`. Web client: public (no secret), `USER_SRP_AUTH` and `REFRESH_TOKEN_AUTH` enabled, `USER_PASSWORD_AUTH` and `USER_AUTH` not enabled. No managed login domain found. |
| Bedrock AgentCore | Runtime `LogiResolve_default_agent-ZEE0TWFrMT` (READY, HTTP); Memory `LogiResolve_default_agentMemory-1cgUFV6Hi4` | Strands agent on Amazon Nova Lite (`amazon.nova-lite-v1:0`) with tools `get_demo_shipment` and `search_logistics_policies` |
| Bedrock Knowledge Base | `3LUN7T5FUA` (data source `IX0XTVN9AI`) | 5 synthetic logistics SOPs; S3 Vectors bucket `logiresolve-dev-kb-vectors`, index `logiresolve-logistics-512` |

Not deployed: CloudFront, WAF, Route 53, a hosting service for the Next.js app, Amazon Connect, SES, S3 evidence
uploads, EventBridge, and 31 of the 39 endpoints in the blueprint.

> The CDK app in [`backend/`](../backend/README.md) is an earlier, separate design that was **never deployed**. It
> reuses the names `logiresolve-dev-core` and `logiresolve-dev-api`, so it now refuses to synthesise for account
> 465078122271 and its seed script refuses to touch a table with that name.

## 2. Architecture

```
Browser ──HTTPS──▶ Next.js (server: BFF + proxy) ──▶ Amazon Cognito (SRP sign-in, refresh, revoke)
   │  only HttpOnly cookies          │
   │  (sealed session)               └──ID token──▶ API Gateway 18pvkex1t4 (Cognito authorizer)
   │                                                    ├─ Lambda shipments / events / cases ──▶ DynamoDB logiresolve-dev-core
   │                                                    └─ Lambda assistant ──▶ AgentCore runtime (Nova Lite, Strands)
   │                                                                              ├─ tool: DynamoDB shipment lookup
   │                                                                              └─ tool: Knowledge Base 3LUN7T5FUA (S3 Vectors)
```

- **Browser**: never sees tokens, passwords, AWS credentials or the API URL. It calls only `/api/v1/*` and `/api/auth/*` on the same origin.
- **`src/proxy.ts`** (live mode):
  - every page except `/login` and `/unauthorized` needs a session, so opening `/` with no valid session goes to `/login`;
  - signed-in users opening `/login` go to their dashboard (staff `/ops`, customers `/`);
  - refreshes the Cognito tokens before the ID token expires;
  - clears tampered or expired sessions.
- **Profile menu (top right)** in the customer nav and the ops top bar shows the Cognito user, their role and source
  group, and **Sign out**.
- **`/api/auth/[action]`**: sign-in with SRP, MFA and other challenges, forgot and reset password, and sign-out (revokes the refresh token).
- **`/api/v1/[...path]`** (BFF): verifies the session, validates input with the shared Zod contracts, then routes each endpoint:

| Route | Endpoints | Served by |
|---|---|---|
| `live` | `getShipment`, `getTrackingEvents`, `getCasesForShipment`, `getCaseSummary`, `createInvestigation`, `requestCaseRedelivery`, `requestCaseEscalation`, `sendAssistantMessage` | `LiveBackend` → deployed API (no fallback) |
| `unavailable` | Everything else: staff case queue and case detail, monitoring, metrics, analytics, contact centre, staff list, integrations, damage report, address change, live-chat handover, date-specific redelivery booking | `503 NOT_CONFIGURED`, shown as **Not connected**. No demo data, no fallback |

Demo mode (`NEXT_PUBLIC_APP_MODE=demo`, the default) is unchanged: everything runs on the in-memory demo backend.

## 3. Authentication (Amazon Cognito)

**Why sign-in happens on the server and not through Cognito managed login.** The pool's OIDC metadata lists only the
regional `cognito-idp` endpoints, which don't host a login page, so no managed login domain is configured. The web
client does allow `USER_SRP_AUTH`. The branded `/login` page therefore posts to this app's server, which runs the SRP
exchange with Cognito:
- The password is used only to compute the SRP proof. It isn't stored or logged, and it's never sent to Cognito.
- The SRP maths is checked against AWS's reference client in `src/tests/unit/srp.test.ts`.

If you later add a managed login domain, an authorization code + PKCE flow can replace this. See §10.

**Flow**

1. `/login` → `POST /api/auth/login` (CSRF header, origin check, per-IP and per-email attempt limits).
2. Cognito: `InitiateAuth USER_SRP_AUTH` → `RespondToAuthChallenge PASSWORD_VERIFIER`.
3. Any further challenge is answered on the same page:
   - `SOFTWARE_TOKEN_MFA`, `SMS_MFA`, `EMAIL_OTP` or `SELECT_MFA_TYPE`;
   - `NEW_PASSWORD_REQUIRED` (accounts created by an admin);
   - `MFA_SETUP` (authenticator app: secret key and `otpauth://` link).

   The pending challenge session lives in a sealed, HttpOnly cookie for 5 minutes.
4. The ID token is verified with `aws-jwt-verify`:
   - RS256 signature against the pool's JWKS;
   - issuer;
   - audience = web client ID;
   - `token_use=id`;
   - expiry.
5. Tokens are sealed with AES-256-GCM (key derived from `SESSION_SECRET`). They're split across `lr_session.0…3`
   cookies set as HttpOnly, `SameSite=Lax` and `Secure`, and the session has an absolute limit of 12 hours.
6. Each request: the proxy refreshes with `REFRESH_TOKEN_AUTH` when the ID token has under 2 minutes left. Pages and
   the BFF verify the ID token again before trusting it.
7. Sign-out: `RevokeToken` (refresh token), then the cookies are cleared, then `/login?reason=signed-out`.
8. Forgot password: `ForgotPassword` → `ConfirmForgotPassword`. The reply never reveals whether an account exists.

Redirects after sign-in accept only same-site relative paths (`safeNext`). There is no public sign-up.

The API Gateway authorizer validates **ID tokens**, so the BFF sends the raw ID token in `Authorization`
(`LOGIRESOLVE_API_AUTH_SCHEME=bearer` switches to `Bearer <token>` if the authorizer is ever changed).

## 4. Roles and permissions

| | Customer | Support agent | Operations lead | Administrator |
|---|---|---|---|---|
| Cognito group | `logiresolve-customers` (+ `custom:customer_id`) | `logiresolve-support-agents` | `logiresolve-operations-leads` | `logiresolve-administrators` |
| After sign-in | `/` | `/ops` | `/ops` | `/ops` |
| Track own shipment, timeline, cases (AWS) | Yes | — | — | — |
| Open investigation, request redelivery or escalation (AWS) | Yes, own cases, after confirmation | — | — | — |
| Assistant (AWS AgentCore) | Yes, own shipments | — | — | — |
| Another customer's shipment or case | Refused by the API (403); the app shows "isn't linked to your account" | — | — | — |
| Ops overview, case queue and detail, monitoring, contact centre | No (server-side denied) | Page opens; **Not connected** (no staff API) | Same | Same |
| Analytics | No | No | Page opens; Not connected | Page opens; Not connected |
| Admin | No | No | No | Page opens; Not connected |
| Customer shipments via the AWS API | — | **No**: the API only serves the owner; the app explains this | No | No |

- A user in no LogiResolve group gets the least-privileged customer view.
- The four demo personas (Priya, Jordan, Hannah, Sam) exist only in demo mode. In live mode the name, role and group
  shown are the signed-in Cognito user's.
- Groups only drive navigation and page access. The deployed Lambdas enforce ownership with `custom:customer_id`.
- Staff have no backend RBAC yet. Read-across-customers APIs for staff must be built and enforced in the backend, not the UI.

## 5. API route contracts (browser → BFF → AWS)

The browser contract is unchanged and typed in `src/lib/api/endpoints.ts` and `src/lib/api/contracts.ts`. Three
customer endpoints were added. The mapping lives in `src/lib/server/live/live-backend.ts` and `mappers.ts`.

| App endpoint (BFF path) | Deployed route | Request sent | App response |
|---|---|---|---|
| `getShipment` `GET /api/v1/shipments/{id}` | `GET /shipments/{shipmentId}` | — | `ShipmentView`; derived scan gap and exceptions; fields the API doesn't send are listed in `unavailable` and shown as "Not provided" |
| `getTrackingEvents` `GET …/events` | `GET /shipments/{shipmentId}/events` | — | `TrackingEvent[]`, newest first |
| `getCasesForShipment` `GET …/cases` | `GET /shipments/{shipmentId}/cases` | — | `ShipmentCaseRef[]` with the backend status (e.g. `ESCALATION_REQUESTED`) kept for display |
| `getCaseSummary` `GET /api/v1/cases/{caseId}/summary` | `GET /cases/{caseId}` | — | `CustomerCase` with `canRequestRedelivery` and `canRequestEscalation` |
| `createInvestigation` `POST /api/v1/cases` | `POST /cases/investigation` | `{ shipmentId, reason }` | `{ caseId, existing }`; a 409 that names the open case becomes `existing: true` |
| `requestCaseRedelivery` `POST /api/v1/cases/{caseId}/redelivery-request` | `POST /cases/{caseId}/redelivery` | `{}` (or `{ reason }`) | `CaseRequestResult`; 409 → "already requested" |
| `requestCaseEscalation` `POST /api/v1/cases/{caseId}/escalation-request` | `POST /cases/{caseId}/escalate` | `{}` (or `{ reason }`) | `CaseRequestResult`; 409 → "already requested" |
| `sendAssistantMessage` `POST /api/v1/assistant/messages` | `POST /assistant/message` | `{ shipmentId, message }` | `AssistantResponse` with `verified { cases, caseStatusChecked, answerFiltered }` |

**Errors.**

| Response | What the app does |
|---|---|
| 400 | Short backend message shown |
| 401 | "Session expired" |
| 403 | Customer: "not linked to your account". Staff: explains that backend RBAC is missing |
| 404 | Not found |
| 409 | Conflict |
| 429 | Rate limited |
| 5xx | Generic message; the backend detail is never shown |
| Timeout, 8 s (assistant 25 s) | "Result unknown" for commands |

**Duplicate submissions.** Commands carry an `Idempotency-Key`. The BFF replays a retried key for 10 minutes instead of
writing twice, and the buttons disable while a request runs.

**Field mapping is defensive.** The Lambda sources aren't in this repository, so the mappers accept the likely field
names (`shipment.lastScanAt`, `events[].timestamp`, `cases[].status`, `verifiedCases[]` and so on). `npm run test:aws`
saves the real responses to `test-results/aws/contract-capture.json`, so the mapping can be confirmed.

## 6. DynamoDB entities (as reported for `logiresolve-dev-core`)

| Entity | Key (reported) | Used by |
|---|---|---|
| Shipment | `PK=SHIP#<id>`, `SK=META` (customerId, status, origin, destination, serviceLevel, last scan) | shipments Lambda, assistant tool `get_demo_shipment` |
| Tracking event | under the shipment partition | events Lambda |
| Case | case ID `LR-<12 hex>`; statuses seen: `ESCALATION_REQUESTED`, `REDELIVERY_REQUESTED` | cases Lambda, assistant `verifiedCases` |
| Case audit | written with case changes | cases Lambda |

Synthetic records: AU938472 (CUST-104, IN_TRANSIT, Sydney NSW → Melbourne VIC, EXPRESS, case `LR-a45e90e6c95e`
ESCALATION_REQUESTED) and AU938473 (CUST-104, DELIVERY_EXCEPTION, case `LR-a6761f972d71` REDELIVERY_REQUESTED).
Exact item layouts weren't available here.

## 7. Assistant: AgentCore and Knowledge Base flow

```
Panel → POST /api/v1/assistant/messages → BFF ─┬─ POST /assistant/message ─▶ assistant Lambda ─▶ AgentCore runtime
                                               │                                  (Nova Lite + Strands tools + KB 3LUN7T5FUA)
                                               └─ GET /shipments/{id} (facts, for app rules)
```

Safety rules in the app (`src/lib/server/live/assistant.ts`, `mappers.ts`):

- **The answer is shown only as text.** Reasoning tags (`<thinking>`, including split or unclosed ones), event-stream
  packets and other markup are removed. React escapes the result, and the text is never parsed for facts or actions.
- **Case facts come only from `verifiedCases`.** If `caseStatusChecked` is false, the panel says case status wasn't
  checked rather than trusting the prose. If `aiAnswerFiltered` is true, it says part of the answer was replaced.
- **Proposed actions come from app rules, not the AI.** The rules use verified shipment data (scan gap or exception)
  and verified cases, and the panel labels each proposal that way. The proposals are:
  - open an investigation (when there's no open case);
  - request a redelivery or an escalation on the open case (when the customer asks).

  Each needs an explicit click, and only that click calls the case API. AI output never causes a write.
- **Refunds, compensation and claims** are always answered with "people decide this".
- **No live-chat handover yet.** The panel says so and points to escalation instead.
- **No new retention.** No conversation retention or new AgentCore Memory strategy was turned on by this work. The
  privacy notice says messages are sent to the agent in Sydney.
- **Synthetic SOPs.** The five Knowledge Base SOPs are synthetic and aren't presented as official carrier policy.

## 8. Verification status

| Item | Status | Evidence |
|---|---|---|
| 8 API routes deployed with Cognito auth (GETs 200, duplicate writes 409, assistant 200) | **VERIFIED WORKING** (by the project owner, Oct 2026) | Owner's authenticated HTTPS tests and direct Lambda invocations |
| API rejects unauthenticated calls | **VERIFIED WORKING** (from this machine) | `GET /shipments/AU938472` etc. → 401 `UnauthorizedException`; `GET /health` → 403 (no such route) |
| Web client allows SRP + refresh, not plain password auth; no client secret; user-existence errors hidden | **VERIFIED WORKING** (from this machine) | Cognito API responses to a non-existent username |
| App sign-in against the real pool | **IMPLEMENTED BUT UNVERIFIED** for a real account | The live build ran against the real pool: `InitiateAuth` and `PASSWORD_VERIFIER` were accepted and a non-existent account was refused (`NotAuthorizedException`); the JWKS loads. A successful real sign-in needs the test customer's password (§9) |
| BFF ↔ 8 routes, mapping, errors, duplicates, assistant rendering | **IMPLEMENTED BUT UNVERIFIED** against AWS | Unit tests and 19 real-browser tests against the local mock (`e2e/live/mock-aws.mjs`), which mimics the documented behaviour but not necessarily the exact response shapes |
| Positive authenticated HTTPS write path (create → redelivery → escalation) | **PENDING** | Needs a dedicated fixture shipment (§9). AU938472/AU938473 are deliberately not used |
| Staff and admin users in Cognito | **PENDING** (not inspected) | No AWS credentials here; the app supports them (MFA included) once they exist |
| Hosting | **PENDING** | Not deployed; see §10 |

## 9. Run it against the real backend

1. `.env.local` (gitignored) holds the live settings: the real IDs plus a random `SESSION_SECRET`. To recreate it, use
   the live block in [.env.example](../.env.example) and `openssl rand -base64 48`. Delete it to return to demo mode.
2. Restart the server (`npm run dev`, or `npm run build && npm start`). Opening http://localhost:3000 then goes to
   `/login`. For demo-mode builds and tests use `npm run build:demo`.
3. Contract check from your shell. The password goes into your own shell only:
   ```bash
   read -r "E2E_CUSTOMER_EMAIL?Customer email: "; read -rs "E2E_CUSTOMER_PASSWORD?Password: "; echo
   export E2E_CUSTOMER_EMAIL E2E_CUSTOMER_PASSWORD
   npm run test:aws            # read-only; writes test-results/aws/contract-capture.json
   npm run test:e2e:aws        # real browser against the running app (read-only)
   ```
4. Positive write tests: create a synthetic fixture shipment in AWS CloudShell with
   [`scripts/aws/fixture-shipment.sh`](../scripts/aws/fixture-shipment.sh). The script:
   - copies AU938472's items to the new ID, changing nothing else;
   - only writes conditionally, so nothing is overwritten;
   - refuses AU938472/AU938473 and any other account.

   Then run `E2E_WRITE_SHIPMENT=<id> npm run test:aws` on your Mac. Each run opens a case on that shipment, so use
   a new ID next time (AU900002, …).
5. Staff and admin: add users to the staff groups in the Cognito console, with TOTP MFA recommended. They sign in at
   the same `/login`.

## 10. Hosting (prepared, not deployed)

The app is a standard Next.js 16 server (`npm run build && npm start`, Node 20.9+).

| Option | What it needs | Cost and approval |
|---|---|---|
| **AWS Amplify Hosting (SSR)** in ap-southeast-2 | Connect the Git repository; set the §9 environment variables as Amplify secrets (`SESSION_SECRET`) and environment variables | Pay per build minute, request and GB served (small for a portfolio). Needs your approval to create |
| Any Node host / container | Same environment variables; HTTPS required (the session cookies are `Secure`) | — |

When hosting is added:
- add the deployed origin to any Cognito settings if you switch to managed login;
- keep `SESSION_COOKIE_INSECURE` unset;
- add a custom domain and WAF only after a cost review.

Optional: create a Cognito managed login domain and allow the authorization code grant with PKCE on the web client.
That's a later change.

## 11. Security notes and limitations

- **Tokens and secrets.** Tokens are only in sealed HttpOnly cookies; the browser bundle contains no secrets.
  `SESSION_SECRET` must be set per environment and rotated if leaked (rotating it signs everyone out).
- **Request protection.**
  - CSRF: custom header + origin check on all state-changing BFF and auth requests.
  - Security headers and CSP: unchanged (`next.config.ts`).
- **Attempt limiting.** Sign-in attempts are limited per process (10 per 5 minutes per IP, 8 per email), on top of
  Cognito's own limits. Use WAF or a shared store when running several instances.
- **The BFF's idempotency replay cache is per process.** The backend's 409 rules remain the real duplicate protection.
- **Staff RBAC isn't in the backend.** Staff screens show "Not connected" in live mode; no demo data is used.
- **Unconfirmed API shapes.** Field mapping is unconfirmed until `npm run test:aws` is run; unknown fields show as "Not provided".
- **Assistant model.** It runs on Amazon Nova Lite. Answers can be wrong, which is why case facts come from `verifiedCases`.
- **Cost.** The A$50/month target is a planning number. A budget alert isn't a spending cap.

## 12. Demo walkthrough (live)

1. Open `/` and track **AU938472**. You're asked to sign in; use the CUST-104 test customer.
2. The tracking page loads from AWS:
   - In transit, Sydney → Melbourne, Express, with the scan-gap alert;
   - the timeline;
   - **Your cases**: `LR-a45e90e6c95e`, *Escalation requested*, with the escalation button disabled.
3. Ask the assistant "What is my shipment and investigation status?" You get an AgentCore answer (Nova Lite, with SOP
   citations in the text) plus the **Verified case records** from the case database.
4. Open **AU938473**: *Redelivery requested*. Repeating the request is refused with 409.
5. Sign out. The refresh token is revoked and `/track/…` asks you to sign in again.
6. Optional, as a staff user: `/ops` opens with a *staff APIs aren't connected yet* notice; the staff screens show
   *Not connected* rather than demo data.

## 13. Portfolio description

> **LogiResolve AI**: an Australian parcel-support platform built with Next.js 16 and AWS. Customers sign in with
> Amazon Cognito (server-side SRP, MFA, sealed HttpOnly sessions with automatic refresh). They track shipments,
> review and act on delivery cases, and ask an AI assistant. The assistant is a Strands agent on Amazon Bedrock
> AgentCore (Amazon Nova Lite) that retrieves shipment data from DynamoDB and logistics SOPs from a Bedrock Knowledge
> Base on S3 Vectors. Requests flow through a typed backend-for-frontend to a Cognito-authorised API Gateway and
> Lambda services in Sydney. Case facts are taken from verified backend records, never from model prose, and every
> state-changing action needs the customer's confirmation. Staff consoles are
> connected once backend RBAC and staff APIs exist.

Claim only what §8 marks as verified.

## 14. Roles, staff API and the AWS changes to run

### Four roles, one sign-in

- The `/login` page offers **Customer, Support Agent, Operations Lead, Administrator**. The choice is a *request*:
  - After Cognito verifies the password, the app accepts the role only if the verified ID token's `cognito:groups`
    contains the matching group.
  - Otherwise it revokes the new tokens and explains which roles the account can use.
- **Several groups:** a user in several groups (e.g. one test user in all four) works in one role at a time. The
  profile menu (top right) lists only the roles their groups grant, and `POST /api/auth/role` re-checks the groups
  before switching.
- **Active role:** stored in the sealed session cookie. It's re-validated against the verified token on every
  request, and the BFF enforces the active role's permissions before calling AWS.
- **Separate users:** separate users per role still work. Create them privately with
  `scripts/aws/create-staff-user.sh agent|lead|admin|customer`; email and password are typed at hidden prompts.

### Staff API (`aws/staff-api/index.mjs` → Lambda `logiresolve-dev-staff`)

| Route | Who (checked in the Lambda from the token's groups) | Feeds |
|---|---|---|
| `GET /staff/summary` | agents, leads, admins | counts (diagnostics) |
| `GET /staff/cases` | agents, leads, admins | Cases queue, Overview, Analytics |
| `GET /staff/cases/{caseId}` | agents, leads, admins | Case detail (with audit, shipment, events) |
| `GET /staff/shipments` | agents, leads, admins | Monitoring, Overview, Analytics |
| `GET /staff/shipments/{shipmentId}` | agents, leads, admins | Tracking page for staff (shipment, events, cases) |
| `POST /staff/shipments` | administrators only | creates synthetic test shipments: clones AU938472's items, never overwrites, refuses AU938472/AU938473 |

Customer routes and their ownership checks are unchanged. A customer can't call `/staff/*`: the BFF refuses it
(403), and so does the Lambda.

**What the backend doesn't track.** Priority, SLA, assignment, sentiment, AI resolution and contact-centre data show
"—", "Not tracked" or 0, and the console says so.

**Still unavailable in live mode, marked "Not connected":**
- case actions (assign, approve, resolve, notes, evidence);
- the agent workspace (no Amazon Connect);
- admin integrations and the staff list;
- damage reports, address changes and live-chat handover.

### AI assistant

The Lambda's conflict filter (`aiAnswerFiltered=true`) can't be diagnosed from here, because its source isn't in this
repository. `scripts/aws/diagnose-assistant.sh` downloads it, read-only, and prints the filter logic and recent logs.

Until the Lambda is fixed, the app replaces a filtered or empty answer with a summary built **only** from verified
shipment and case records, labelled as such. It never shows the withheld text and never invents a status.

### Run order in AWS CloudShell (Sydney)

Upload `scripts/aws/*.sh` and `aws/staff-api/index.mjs` to one folder, then run:

1. `bash inspect-aws.sh`: read-only; table key patterns, routes, Lambdas, client flows, users per group.
2. `bash deploy-staff-api.sh`: shows the plan; then `bash deploy-staff-api.sh --apply` creates the Lambda, role and
   routes and deploys to `v1`.
3. `bash create-staff-user.sh agent` / `lead` / `admin`: optional separate users.
4. `bash verify-live.sh --write AU900001 --seed 3`: real Cognito token; checks the 8 routes, 4 AI questions, the
   staff routes, positive writes on the fixture, and creates and reads back 3 shipments through the API. Prints
   PASS/FAIL. Run `bash fixture-shipment.sh create AU900001` first if AU900001 doesn't exist.
5. `bash diagnose-assistant.sh`: the AI filter diagnosis.

Each script checks the account (465078122271) first and never prints tokens or passwords.

### Verification status (29 Oct)

| Item | Status |
|---|---|
| Four-role login, refusal of ungranted roles, role switching, sign-out | Implemented; verified against the **mock** (22 browser tests); **unverified on real Cognito** |
| Staff Lambda authorisation and shaping | Unit-tested against a DynamoDB mock (7 tests); **not deployed** |
| Staff screens in the app | Verified against the mock; **unverified against AWS** until the staff API is deployed |
| Grounded assistant summary when the answer is filtered | Unit-tested; root cause in the Lambda **not yet diagnosed** |

## 15. Security audit, live data accuracy, AI answers and the Graphite & Signal Orange theme (29 Oct 2026)

### Security changes

- `SESSION_COOKIE_INSECURE=1` is now honoured only by `next dev`; production builds always set `Secure` (`src/lib/auth/config.ts`). The live browser tests run without it (Chromium accepts `Secure` cookies on `http://localhost`).
- New permission `ops.summary` (operations leads and administrators). `GET /staff/summary` is refused to support agents by the BFF (`live-backend.ts`, before any AWS call) **and** by the staff Lambda (`aws/staff-api/index.mjs`, before the table scan). The sidebar only asks for it when the role holds the permission.
- Audited and unchanged (already correct): ID token verified with aws-jwt-verify (RS256 signature, issuer, `aud` = web client, `token_use=id`, expiry, JWKS rotation); roles only from verified `cognito:groups`, re-checked on every request; sealed AES-256-GCM HttpOnly `SameSite=Lax` cookies with refresh 2 minutes before expiry and an absolute lifetime; CSRF header + Origin check on every mutation; logout revokes the refresh token and clears every cookie; no tokens in browser storage, URLs or logs; `safeNext` blocks off-site redirects; security headers and CSP.

### Live data accuracy

- Overview (leads, admins): open cases and shipment counts from `GET /staff/summary`, case-status and shipment-status bars from the same summary, scan-gap alerts from `/staff/shipments`. No “Healthy” badge, no “% within SLA”, no unassigned count, AI resolution shows “Not tracked”.
- Support agents see the case queue and a note that the summary is limited to leads and administrators.
- Analytics: SLA, AI resolution, resolution time, sentiment, channel and contact-centre series show “Not tracked” instead of zero lines.
- Monitoring: carrier shows “No carrier feed” (was “Operating normally”); the risk rules don't treat the missing feed as a carrier problem.
- Admin (live): connection status from evidence only: Cognito “Verified” (this request's token passed verification), staff API “Responded” (summary call succeeded), customer APIs “Not checked here”; permission matrix with group names; every app endpoint with its AWS route or “No AWS API”.

### AI assistant (app side; AgentCore, Nova Lite, Strands and the KB are unchanged)

What was wrong (from the code; confirm with `diagnose-assistant.sh`):

1. The agent's prose was shown almost verbatim, so Nova Lite's email habits (subject line, “Dear customer”, “Best regards, [Your Name]”, policy citations) reached the chat.
2. Nothing checked the prose against the records: an invented delivery date or case ID would have been shown.
3. Delivery-date questions depended on the agent knowing the shipment; if the Lambda doesn't pass the record into the agent's context, the agent can only guess or hedge.
4. The Lambda's conflict filter (`aiAnswerFiltered`) replaces whole answers; its rules aren't visible without the Lambda source.

What the app now does (`src/lib/server/live/answer-quality.ts`, `assistant.ts`):

- Tidies replies: removes subject lines, greetings, “thank you for reaching out”, sign-offs, `[Your Name]`, team signatures, citation lines and markdown; trims over 700 characters at a sentence end.
- Withholds a reply that names a date not in the verified shipment/case records, or a case ID the backend didn't return, and answers from the records instead (the panel says why).
- Answers “when will it arrive?” from the record: original expected date, days late, scan gap, whether an updated estimate exists (only if the API returns `revisedEta`/`revisedDelivery`/`updatedEta`…), case status. The agent's reply (if it passed the checks) is under “AI assistant's reply”.
- Staff using the assistant get shipment facts through the staff API.
- `LOGIRESOLVE_ASSISTANT_DEBUG=1` (dev server only, never production) logs the raw and tidied answer, filter flags and verified cases to the server console.

Recommended agent instruction change (apply in your AgentCore agent after review; not done by this app):

> Reply in 2–4 short sentences, in plain conversational English. No greeting, subject line, sign-off or signature. Use only the shipment and case facts provided in the context; if a date or status isn't provided, say you don't have it. Never estimate a new delivery date. Mention a policy only when the customer asks about it.

The Lambda should also put the shipment record (status, expected delivery, last scan, location) and `verifiedCases` into the agent's context, so the agent and the conflict filter work from the same facts.

### Theme and responsive layout

- `src/styles/theme.css` (loaded last): graphite and orange tokens for light and dark, solid bordered surfaces (no glass, gradients, blobs or pointer sheen), compact spacing, orange only for primary actions, active navigation, focus and milestones. Contrast is tested in `src/tests/unit/theme-contrast.test.ts` (56 pairs, WCAG AA).
- Appearance control: System / Light / Dark; a saved choice applies before first paint; System follows the OS.
- Phones: drawer navigation (Escape closes, closes on navigation), 44 px targets on touch screens, bottom-sheet dialogs, tighter top bar at 320–360 px. The agent queue is no longer sticky (it overlapped the context panels).

### Checking with real AWS

`verify-live.sh` now sets expected results from the signed-in user's groups, so you can run it once per separate user (`create-staff-user.sh` creates them) as a real role-isolation test, and it prints the assistant's full answers, including “When can I expect my delivery?”. The staff Lambda must be redeployed (`deploy-staff-api.sh --apply`) for the summary restriction to apply in AWS.

## 16. Staff access with the deployed Python staff Lambda, sign-in redesign and the premium theme (29 Oct 2026)

### What the deployed staff API looks like (as reported; not verified from this machine)

The deployed staff Lambda is **Python** and serves `GET /staff/shipments`, `GET /staff/cases` and `GET /staff/summary`. The app also used `GET /staff/shipments/{shipmentId}` and `GET /staff/cases/{caseId}` (from the Node.js `aws/staff-api/index.mjs`), which are **not deployed**. That explains:

- **Administrator denied on `/track/AU938472`** and **"You don't have access" on case detail**: the app called the detail routes; API Gateway answered 403. (Root cause confirmed in code; confirm the 403 body with `verify-live.sh`.)
- **`/ops` "couldn't load operations data"**: the summary parser required `shipments`/`cases` number fields; a different summary format made the whole overview fail. (Likely; confirm the field names with `verify-live.sh`, which now prints them.)

Fixes in the app (no AWS change needed):

- Staff tracking and case detail fall back to the list routes when a detail route answers 403/404. The list routes are group-checked by the staff Lambda, so nothing is bypassed. Tracking events: staff detail route if deployed; otherwise the owner route (works only for the user's own shipments); otherwise "Not connected", never invented. Case audit is marked unavailable without the detail route.
- `/staff/summary` accepts common field names (`shipments`/`totalShipments`/`shipment_count`, nested `summary`/`counts`/`totals`). If it fails or can't be read, the overview counts from the lists and says so.
- Lists accept `items`, `Items`, `records`, `results` or a single unknown array key, instead of silently showing nothing.

Prepared (not deployed) backend change: `scripts/aws/deploy-staff-api.sh` now adds **only** the two missing detail routes, on a **separate** Node.js function `logiresolve-dev-staff-detail` (read-only IAM). It skips existing methods, never re-points the Python Lambda's routes, refuses to overwrite a non-Node function, backs up the API export and the code/config of every Lambda behind `/staff/*` before changing anything, and has `--rollback`.

### "customer104@example.com shown as Administrator"

Most likely cause (unverified): that account **is** in all four groups. On 29 Oct the user added user `691e04c8-50f1-7066-ab8c-779ef099f1c6` to all four groups in CloudShell, and the old login page let it choose Administrator. Frontend mapping and server checks were re-tested: a role is only ever granted from verified `cognito:groups`. Confirm with `bash check-user-groups.sh customer104@example.com`; the script also prints how to remove the staff groups.

### Sign-in and account menu

- No role picker before sign-in. Cognito authenticates; the server derives roles from the verified groups. One role: straight to its dashboard. Several: “Continue as” lists only the granted roles (each choice goes through the server's role check).
- Two-column login (brand panel with ambient orange light; glass sign-in card), single column on phones, show/hide password.
- Account menu: name, email, verified role, switch between granted roles, account details (groups), sign out.

### Live pages

- Agent workspace (live): open-case queue from `/staff/cases`, the selected case's shipment, events and cases, shipment lookup, and clear "not available" cards for staff case actions and Amazon Connect.
- Case detail (live): no Escalate/Resolve/Assign/Notes controls (no staff case API); priority, assignee and SLA shown as not recorded; case tables drop those empty columns.
- One-line live strip instead of the long banner.

### Theme

Geist; dark canvas gradient `#0D1117 → #202A35`, charcoal `#12161C` and graphite `#20262E` surfaces, orange `#FF791F`/`#FFAD70`; light `#F4F6F8` with white cards and accessible orange `#C45107`. Corners: cards 18px, assistant/dialogs/login 22px, controls 12px, nested 10px. Liquid Glass (blur, thin rim, layered shadow, solid fallback) only on the assistant, login card, account menu, dialogs and floating menus; diffused orange light behind the assistant, the login brand panel and the home hero. 56 contrast pairs tested (WCAG AA).

### Dev-server check

`npx playwright test -c playwright.devcheck.config.ts` runs `next dev` in live mode against the mock and fails on console errors, React warnings or the Next.js issue indicator for customer, lead and administrator pages. It found and fixed: the case filters requesting `/api/v1/staff` (no AWS API: 503) in live mode.

### CloudShell, in order

1. `bash check-user-groups.sh customer104@example.com`: groups of that account (read-only).
2. `bash verify-live.sh`: real token; prints every route's status, the staff responses' field names and the assistant's full answers. Send the output.
3. `bash deploy-staff-api.sh` (plan) → review → `bash deploy-staff-api.sh --apply`: adds the two detail routes (backup first; `--rollback` undoes).
4. `bash verify-live.sh` again; then once per separate test user (`create-staff-user.sh agent|lead|admin`).
5. `bash diagnose-assistant.sh`: assistant Lambda source and logs for the backend AI review.
