# Implementation status

Status keys: **Done** (implemented and tested in demo mode) · **Simulated** (works end to end with demo adapters;
labelled Simulated in the UI) · **Contract only** (typed interface ready, no live implementation) · **Not started**.

## 1. Migration inventory (prototype → Next.js)

Source: `LogiResolve AI (2).html` (2,776 lines; ~730 lines CSS, ~2,040 lines JS), kept as `reference/original.html`.

| Prototype part | Lines | Migrated to |
|---|---|---|
| Design tokens (light, dark, manual theme, premium pass) | 9–49, 438–450 | `src/styles/tokens.css` (verbatim) |
| Component CSS (base, customer, ops, v2, v3) | 51–436, 451–732 | `src/styles/prototype.css` (verbatim, original order) |
| Clock and formatting (`fmt`, `dayKey`) | 738–766 | `src/lib/utilities/time.ts` (server-authoritative clock, AEDT/AEST aware) |
| Type definitions (JSDoc) | 768–793 | `src/lib/domain/types.ts` (strict TypeScript) |
| Endpoint registry (35 endpoints) | 795–838 | `src/lib/api/endpoints.ts` (39 endpoints: +callback, contact history, agent status read, upload URL) |
| API client, HTTP transport | 840–881 | `src/lib/api/client.ts` (fetch, AbortController, idempotency, request IDs) + `src/lib/server/live/live-backend.ts` |
| Roles and permissions | 884–899 | `src/lib/domain/roles.ts` (+ `demo.manage`, route permission map) |
| Service rules, depots, carrier labels, resolution codes | 902–909 | `src/lib/domain/rules.ts` |
| Policy library (19) | 911–932 | `src/data/demo/policies.ts` (21, with excerpts/keywords for retrieval) + `src/lib/domain/policies.ts` |
| Scan gap, SLA risk, exceptions, business days | 935–970 | `src/lib/domain/shipments.ts` (Sydney weekday maths, privacy-aware text) |
| Five workflows | 972–1096 | `src/lib/domain/workflows.ts` |
| Agent guides | 1098–1107 | `src/lib/domain/workflows.ts` |
| Lex intents, Comprehend sentiment (mock) | 1109–1132 | `src/lib/domain/intents.ts` |
| Assistant orchestration (mock Bedrock) | 1134–1156 | `src/lib/domain/assistant.ts` (+ guardrails, retrieval, memory) |
| Metrics | 1158–1186 | `src/lib/domain/metrics.ts` |
| Demo data (14 shipments, 7 cases, 5 contacts) | 1188–1332 | `src/data/demo/{shipments,people,cases,contacts}.ts` (26 / 16 / 10) |
| Seeded history (~150 cases) | 1334–1406 | `src/data/demo/analytics.ts` |
| Mock server (DTOs, handlers, fault injection) | 1408–1701 | `src/lib/server/demo/{db,views,handlers,backend}.ts` (server-side, case state machine) |
| Status maps | 1712–1726 | `src/lib/domain/status-maps.ts` |
| Icon set and brand mark | 1728–1775 | `src/components/ui/Icon.tsx` (generated from the original SVG paths) |
| Theme toggle with view transition | 1781–1795 | `src/components/ui/ThemeToggle.tsx` + no-flash bootstrap |
| Hash router | 1797–1833 | Next.js App Router; old hash links redirect (`LegacyHashRedirect`) |
| Shells, sidebar, top bar | 1835–1871 | `src/components/navigation/*`, `(customer)` and `(operations)` layouts |
| Shared states, provenance, metric card, stepper, SLA text | 1873–1911 | `src/components/ui/*` |
| Toast, modal, demo menu, ticker | 1913–1940 | `Toaster`, `Modal`, `DemoControls`, `useNow` |
| Home, track, assistant | 1942–2162 | `app/(customer)/*`, `components/tracking/*`, `components/assistant/*`, `hooks/useAssistant.ts` |
| Support | 2164–2192 | `components/support/SupportHub.tsx` |
| Not found / denied | 2193–2199 | `app/not-found.tsx`, `lib/auth/guard.tsx`, ops layout |
| Charts | 2202–2228 | `components/analytics/Charts.tsx` (SVG, no library) |
| Case table, overview, cases, case detail, modals | 2231–2438 | `components/cases/*`, `components/ops/OverviewView.tsx` |
| Analytics | 2440–2460 | `components/analytics/AnalyticsView.tsx` |
| Agent workspace | 2462–2590 | `components/contact-center/AgentWorkspace.tsx` |
| Monitoring | 2592–2631 | `components/monitoring/MonitorView.tsx` |
| Admin | 2633–2656 | `components/admin/AdminView.tsx` |
| Event delegation, forms | 2658–2765 | React handlers, React Hook Form + Zod |
| Pointer specular effect | 2767–2770 | `components/navigation/Effects.tsx` |

## 2. Feature tracker

| Area | Feature | Status | Notes / tests |
|---|---|---|---|
| Routing | All 10 routes, not-found, unauthorized, loading, error boundaries | Done | `routes.spec.ts` |
| Routing | Refresh, back/forward, deep links, legacy hash links | Done | `routes.spec.ts` |
| UI | Visual parity (light/dark, glass, typography, icons) | Done | Manual screenshot review (TEST_RESULTS.md) |
| UI | Responsive 390/768/1024/1440, mobile drawer | Done | `roles-and-ui.spec.ts` |
| UI | Theme switching with persistence, reduced motion | Done | unit + e2e |
| UI | Accessibility (WCAG 2.1 AA automated, keyboard, skip links, focus trap) | Done | `a11y.spec.ts`, keyboard test |
| UI | Demo mode indicator, role switcher, fault injection, reset | Done | e2e |
| Customer | Tracking search with validation | Done | component + e2e |
| Customer | Shipment overview, route, timeline, scan-gap bar, POD, exception alerts | Done | e2e |
| Customer | Public vs owner view, postcode verification, rate limit | Done (new) | unit + e2e |
| Customer | Support hub topics → assistant | Done | e2e |
| Assistant | Intent, workflow, facts, policy check, proposed action with approval steps | Simulated | rule-based, labelled |
| Assistant | Investigation, redelivery, address change, damage report (photo metadata), handoff | Simulated | e2e |
| Assistant | Guardrails, KB retrieval display, memory recall | Simulated (new) | unit + e2e |
| Assistant | Timeouts/failures never shown as done; idempotent retries | Done | unit + e2e |
| Cases | Queue, filters, search, pagination, preview, keyboard | Done | e2e |
| Cases | Detail: AI summary, action approval/rejection, request lead approval, high-risk rules | Simulated | e2e |
| Cases | Assign (agent self-only), notes, escalate, resolve, reopen, audit, SLA countdown | Done | unit + e2e |
| Cases | State machine with invalid-transition errors; REOPENED status | Done (new) | unit |
| Cases | Evidence upload (authorise → upload → confirm → scan) | Simulated (new flow) | unit + e2e |
| Monitoring | Metrics, depot cards, filters, scan gap vs SLA risk, alerts, open case from alert | Done | unit + e2e |
| Contact centre | Queue, accept, hold/resume, transfer, end, wrap-up, chat reply | Simulated | unit + e2e |
| Contact centre | Callback, agent status rules, contact history, recently handled | Simulated (new) | unit + e2e |
| Contact centre | Handoff summary, guide with identity step, Lex intent/slots, sentiment trend | Simulated | e2e |
| Analytics | KPIs, trends, by type/depot/status/channel, shipment status, contact activity, filters | Done | e2e |
| Admin | Integration readiness (never "connected" in demo), policy/SLA settings, carriers, users, audit/app settings, permissions matrix, endpoint map, demo scenarios | Done | e2e |
| API | Registry, Zod validation, envelope, CSRF, request IDs, idempotency, timeouts | Done | unit |
| Security | Server-side route guards, API permission checks, privacy views, masked data, CSP and security headers | Done | unit + e2e |
| Live mode | Cognito sign-in: branded `/login`, server-side SRP, MFA (TOTP/SMS/email, setup), new password, forgot/reset, sign-out with token revocation | Implemented; **real-pool sign-in unverified** | Unit (SRP vs AWS reference client, flows vs mock pool) + live browser tests (mock); real pool accepted the SRP exchange and refused a non-existent user |
| Live mode | Sealed HttpOnly session cookies, token refresh and protected routes (`src/proxy.ts`), safe redirects, CSRF | Implemented; verified against mock | `auth.test.ts`, `e2e/live/live.spec.ts` |
| Live mode | Shipment, events, case refs, case summary from the deployed API | Implemented; **unverified against AWS** | `live-backend.test.ts`, `live-mappers.test.ts`, live browser tests (mock). Run `npm run test:aws` |
| Live mode | Create investigation, request redelivery, request escalation (confirm dialogs, duplicate prevention, refresh after success) | Implemented; **unverified against AWS** | Same; positive AWS write test needs a fixture shipment |
| Live mode | Assistant via `POST /assistant/message` (AgentCore): sanitised answer, verified cases, app-rule proposals with confirmation | Implemented; **unverified against AWS** | Same |
| Live mode | Strict AWS-only data: endpoints without an AWS API show “Not connected” (no demo fallback); real Cognito identity in a top-right profile menu with Sign out; every page requires sign-in | Done (verified against mock) | Live browser tests |
| Live mode | Four-role sign-in verified against `cognito:groups`; role switching for multi-group users | Implemented; verified against mock | `e2e/live/live.spec.ts`, `staff-mappers.test.ts` |
| Live mode | Staff API `/staff/*` (Lambda `logiresolve-dev-staff`, group-checked) feeding cases, case detail, monitoring, overview, analytics, staff tracking | Implemented and tested locally; **not deployed** | `aws/staff-api`, `backend/test/staff-api.test.ts`, `scripts/aws/deploy-staff-api.sh` |
| Live mode | Staff case actions, contact centre, admin integrations | Not started | Marked “Not connected” |
| Live mode | Hosting (Amplify/other) | Not started | Prepared only: docs/LIVE_INTEGRATION.md §10 |
| AWS (deployed separately) | API Gateway 18pvkex1t4 (8 routes), Lambdas, DynamoDB, Cognito, AgentCore + Knowledge Base | Deployed by owner | Owner's evidence; unauthenticated behaviour re-checked from here (401) |
| AWS dev slice (`backend/`) | Earlier CDK design | **Superseded, never deployed** | Guarded against the live account |
| Live mode | Connect Streams (CCP) embedding | Not started | Out of MVP scope (simulated contact centre) |
| AWS | Connect, S3 evidence, EventBridge, SES, CloudFront/WAF | Not started | Contracts only (`src/lib/aws/*`) |

## 3. Intentional changes from the prototype

| Change | Reason |
|---|---|
| Hash routes became real routes | Required; old links redirect |
| Mock server moved from the browser to the Next.js server | Server-side permission enforcement, shared state across screens and refreshes |
| Assistant, case summary and handoff texts say they are rule-based demo output | Never present rules as model inference |
| Admin integration status: Demonstration / Planned instead of "Not connected · mock" | Clearer, and never "Connected" from configuration |
| Public tracking view hides street, customer details and signer; non-owner changes need the postcode | "Anonymous tracking must show only public information" |
| New statuses: REOPENED (case), RETURNED (shipment) | Required demo states |
| Callback button, contact history, offline agents can't accept | Required contact-centre functions |
| Case detail shows reference, carrier, evidence references, scan status, previous resolutions | Required case data |
| Analytics filters and extra breakdowns | "Analytics filtering" requirement |
| Admin: settings, carriers, users, audit preferences, demo scenarios | Required admin sections |
| Attempted delivery alert takes priority over "Running late" | Points the customer at the action they can take |
| Two footnotes use `.muted` instead of `.faint` | Contrast (WCAG AA) |
| Redelivery date options now appear in case detail | Prototype bug: the list summary overwrote the full action |

## 4. Known limitations

- Demo data lives in server memory: one copy per server process, reset on restart. Serverless hosting would give each
  instance its own copy (see the roadmap for public demo hosting).
- Photo and attachment "uploads" record name, type and size only; file contents never leave the browser in demo mode.
- Search is a substring match over case ID, shipment, reason and customer name.
- The toast shows the latest message only (as in the prototype).
- Visual comparison is a reviewed screenshot pair per screen, not an automated pixel diff.
- Browser tests run on Chromium only.
- Google Fonts are loaded from Google (as in the prototype); self-host them if external requests aren't allowed.
