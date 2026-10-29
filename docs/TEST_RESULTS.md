# Test results

Run on **22 Oct 2026** on macOS (Darwin 24.5), Node.js v22.20.0, Next.js 16.4.2, Chromium (Playwright 1.64.1).
All results below were produced by actually running the commands; nothing is estimated.

| Check | Command | Result |
|---|---|---|
| TypeScript (strict) | `npm run typecheck` | **Pass** — 0 errors |
| ESLint | `npm run lint` | **Pass** — 0 errors, 0 warnings |
| Prettier | `npx prettier --check .` | **Pass** (prototype CSS excluded on purpose to stay verbatim) |
| Unit, integration and component tests | `npm test` (Vitest 5.0.5) | **Pass** — 78 tests in 5 files |
| Production build | `rm -rf .next && npm run build` | **Pass** — 15 routes (10 pages + not-found + unauthorized + 3 API routes) |
| Browser tests | `npm run test:e2e` (against `next start`) | **Pass** — 63 tests (42 functional/responsive + 20 accessibility + 1 legacy link), 2.5 min |
| Accessibility (axe-core, WCAG 2.0/2.1 A + AA) | part of e2e | **Pass** — no serious or critical violations on 10 pages × light/dark |
| Responsive (390, 768, 1024, 1440 px × light/dark) | part of e2e | **Pass** — no horizontal page scroll on any of the 10 pages; screenshots saved per run under `test-results/` |
| Console and hydration errors | part of e2e (`routes.spec.ts`) | **Pass** — none on any route (expected 404 network logs for not-found lookups are excluded) |

## Final refinement pass (29 Oct 2026, latest)

Local and mock results only. No real AWS or real Cognito tests ran from this machine (no AWS credentials).

| Check | Against | Result |
|---|---|---|
| TypeScript, ESLint, Prettier | local code | Pass |
| Unit tests | local code, mocks | 202/202 (adds list-only staff deployment fallbacks, summary formats, agent summary denial) |
| Backend + staff Lambda | mocked DynamoDB | 50 pass, 16 skipped (need AWS) |
| Demo browser tests | local demo build | 72/72 (axe WCAG A/AA, 10 pages × 2 themes; 6 widths × 2 themes; touch targets; theme persistence) |
| Live browser tests | mock Cognito + mock API | 26/26 (separate customer, agent, lead and admin users; all-groups user with “Continue as”; Python-like list-only staff API; customer isolation; nav, overview, cases, monitoring, analytics, admin, agent workspace, theme, sign-out, phone drawer) |
| Dev-server console check | `next dev` + mock | 3/3 (no console errors, React warnings or Next.js issues) |
| Real AWS | deployed API | **Not run** |

## Security audit, theme and responsive pass (29 Oct 2026, later run)

Local and mock results only. No real AWS or real Cognito tests were run from this machine (no AWS credentials).

| Check | Against | Result |
|---|---|---|
| TypeScript, ESLint, Prettier | local code | Pass |
| Unit tests (`npx vitest run`) | local code, mocks | 199/199 pass (adds AI answer checks, staff summary, 56 theme-contrast pairs) |
| Backend + staff Lambda (`cd backend && npx vitest run`) | mocked DynamoDB | 50 pass, 16 skipped (need AWS) |
| Live browser tests (`npm run test:e2e:live`) | mock Cognito + mock API | 24/24 pass: separate customer, support, lead and admin users plus the all-groups user; summary denied to agents and customers; every ops nav item, overview figure, case search/preview/detail, monitoring search, analytics, admin evidence, theme switch, sign-out; phone drawer and no sideways scrolling in both themes |
| Demo browser tests (`npm run build:demo && npx playwright test`) | local demo build | 72/72 pass: axe WCAG A/AA on 10 pages × light/dark; responsive at 320, 390, 430, 768, 1024, 1440 px × light/dark; touch targets; theme persistence |
| Real AWS (`verify-live.sh`, `npm run test:aws`) | deployed API | **Not run**: needs CloudShell or credentials |

## Live integration with the deployed AWS backend (29 Oct 2026)

Run on macOS, Node.js v22.20.0, Next.js 16.4.2, Chromium (Playwright 1.64.1). No AWS credentials on this machine.

| Check | Against | Command | Result |
|---|---|---|---|
| TypeScript, ESLint, Prettier | local code | `npm run typecheck`, `npm run lint`, `npx prettier --check .` | **Pass** |
| Unit and integration tests | local code + mocks | `npm test` | **Pass**: 124 tests in 9 files (adds SRP vs AWS reference client, Cognito flows vs mock pool, sealed cookies, safe redirects, live mappers, live adapter errors/duplicates/replay, demo customer case requests) |
| Demo-mode build and browser suite | local code | `npm run build:demo`, `npm run test:e2e` | **Pass**: 17 routes + proxy; 63 browser tests (demo mode unchanged, incl. axe and responsive checks) |
| Live-mode browser suite | **mock** Cognito + mock API (`e2e/live/mock-aws.mjs`) in a real browser | `npm run test:e2e:live` | **Pass**: 20 tests (re-run 29 Oct after the strict live-mode changes: `/` → `/login`, profile-menu sign-out, real identity, “Not connected” instead of demo data). Covers sign-in; MFA; new password; forgot password; HttpOnly cookies; refresh; sign-out with revocation; tampered cookie; open redirect; CSRF; shipment, timeline and cases; investigation → redelivery → escalation with duplicate prevention; 409; assistant sanitising and verified cases; proposals requiring confirmation; 5xx and timeout; cross-customer isolation; staff MFA with the labelled console; agent restrictions; admin; demo controls hidden; 390px width; axe |
| Backend CDK slice (superseded) | local code | `cd backend && npm test` | **Pass**: 43 tests, 16 remote skipped (adds the guard that refuses the live table) |
| Deployed API rejects unauthenticated calls | **real AWS** | `curl …/v1/shipments/AU938472` | **Verified**: 401 `UnauthorizedException` on the shipment, events and case routes; 403 for `/health` (no such route) |
| Cognito web client capabilities | **real AWS** | Cognito API with a non-existent username | **Verified**: `USER_SRP_AUTH` and `REFRESH_TOKEN_AUTH` enabled; `USER_PASSWORD_AUTH`/`USER_AUTH` not enabled; no client secret; user-existence errors hidden |
| App in live mode with real config | **real AWS** (Cognito, no account) | live build on :3300 + curl / Playwright | **Verified**: `/login` renders at desktop and 390px with no console errors; `/track/AU938472` redirects to sign-in; BFF returns 401 without a session; SRP `InitiateAuth` and `PASSWORD_VERIFIER` were accepted and a non-existent user was refused (`NotAuthorizedException`); real JWKS loads |
| Real sign-in, the 8 routes through the app, assistant through the app | **real AWS** | `npm run test:aws`, `npm run test:e2e:aws` | **Not run**: needs the test customer's credentials exported in your shell (they were not, and must not be, shared in chat). Both commands skip cleanly without them |
| Positive authenticated HTTPS writes | **real AWS** | `E2E_WRITE_SHIPMENT=… npm run test:aws` | **Not run**: needs a dedicated fixture shipment; AU938472/AU938473 are deliberately protected |

### Re-run 29 Oct (roles + staff API)

| Check | Against | Result |
|---|---|---|
| Typecheck, lint, Prettier | local | **Pass** |
| Unit tests | local + mocks | **Pass**: 131 |
| Backend + staff Lambda tests | DynamoDB mock | **Pass**: 50 (16 remote skipped) |
| Live-mode browser suite | mock Cognito + mock API | **Pass**: 22 |
| Demo-mode browser suite | local | **Pass**: 63 |
| Real Cognito / real API / staff API / AI | **real AWS** | **Not run**: needs `scripts/aws/verify-live.sh` in CloudShell (staff API not yet deployed) |

## Backend dev slice (`backend/`, 27 Oct 2026)

| Check | Command | Result |
|---|---|---|
| TypeScript | `cd backend && npm run typecheck` | **Pass** |
| CDK synth + cdk-nag AwsSolutions | `npm run synth` | **Pass** — 51 resources; remaining findings acknowledged with reasons in `lib/dev-stack.ts` |
| Infrastructure assertions | `npm test` (`test/infra.test.ts`) | **Pass** — 17 tests (names, region, keys/GSIs, least privilege, logging, cost guard rails) |
| DynamoDB command shapes | `npm test` (`test/dynamo-repository.test.ts`) | **Pass** — 9 tests (transaction conditions, idempotency replay, counter, seed data) |
| Contract suite vs Lambda handlers (in-memory store) | `npm test` (`test/contract/local.test.ts`) | **Pass** — 16 tests |
| Contract suite vs deployed AWS | `npm run test:contract` | **Not run** — skipped: no AWS credentials on this machine, stack not deployed |
| `cdk diff` | `npm run diff` | **Not run** — "Unable to resolve AWS account" (no credentials) |
| Frontend live mode vs local backend | `next dev` (live) → `npm run local-api` | **Pass** — tracking page rendered from backend handlers, no console errors; found and fixed two live-adapter bugs (anonymous requests sent `Bearer undefined`; error messages read from the wrong field) and made live mode use the real clock |
| Root project after changes | typecheck, lint, Prettier, `npm test` (82), `npm run build`, Playwright (63) | **Pass** (one Playwright race in the agent test fixed by waiting for the queue refresh) |

## Issues found and fixed during testing

| Found by | Issue | Fix |
|---|---|---|
| Visual comparison | Agent workspace crashed (React #185, render loop) | Zustand selector returned a new array each render; select the stable map instead |
| Visual comparison | New seed case reasons were long enough to push the Status column out of view | Shortened the reason texts |
| Visual comparison | Nav links 1–2 px wider than the prototype (`<a>` inherits body letter-spacing, `<button>` doesn't) | `letter-spacing: normal` on migrated link classes |
| Playwright | Ops shell had no skip link (the prototype did) | Added |
| Playwright | Attempted delivery showed "Running late" instead of "We missed you" | Alert priority puts the attempt first |
| axe-core | Wordmark and rail footer accessible names didn't include their visible text | Fixed names (inherited from the prototype) |
| axe-core | Page-level footnotes on /ops and /ops/monitor had 4.32:1 contrast (prototype too) | Use the `.muted` token there |
| Code review while porting | Prototype case detail lost redelivery date options (list summary overwrote the full action) | Case view returns the full action |
| Code review while porting | Generated history could mark parcels delivered at a future time | Those parcels stay out for delivery until the delivery time |

## Visual comparison with the original HTML

`e2e/visual/capture.mjs` loads the original (`reference/original.html`, hash routes) and the migrated app on the same
viewport, theme, timezone and demo role, and saves paired screenshots for all 10 screens. Reviewed side by side at
1440 px light and 390 px dark: layouts, typography, colours, glass surfaces, pills, tables and charts match. Remaining
differences are intentional: honest AI/demo disclosures, extra data rows (Reference, Carrier), larger dataset counts,
and new controls listed in IMPLEMENTATION_STATUS.md. There is no automated pixel-diff threshold (the live clock and
dataset differ), so this comparison is a manual review.

## Warnings seen (not failures)

- `npm install`: jsdom 30 declares Node `^22.22.2`; tests pass on 22.20.0. Upgrade Node to 22.22+ or 24 LTS to silence it.
- `npm install`: ESLint 9 prints an end-of-support notice. ESLint 9 was chosen for compatibility with the plugins `eslint-config-next` depends on; check their ESLint 10 support before upgrading.
- Not run: browsers other than Chromium (Firefox/WebKit projects can be added to `playwright.config.ts`), load testing, and any test against real AWS (none is connected).

## Unit, integration and component tests (78)

- src/tests/unit/route.test.ts > API route handler > returns the envelope with request ID and simulated provenance
- src/tests/unit/route.test.ts > API route handler > rejects commands without the CSRF header or from another origin
- src/tests/unit/route.test.ts > API route handler > validates input at the boundary
- src/tests/unit/route.test.ts > API route handler > enforces permissions from the session, not the client
- src/tests/unit/route.test.ts > API route handler > returns 404 for unknown routes and records
- src/tests/unit/domain.test.ts > scan gap and delivery SLA are separate > flags an Express parcel past its 24h scan limit as a breach
- src/tests/unit/domain.test.ts > scan gap and delivery SLA are separate > marks a Standard parcel at 85% of the 48h limit as at risk
- src/tests/unit/domain.test.ts > scan gap and delivery SLA are separate > does not compute a gap for delivered, returned or out-for-delivery parcels
- src/tests/unit/domain.test.ts > scan gap and delivery SLA are separate > a scan-gap breach before the expected day is AT_RISK, not BREACHED
- src/tests/unit/domain.test.ts > scan gap and delivery SLA are separate > past the expected delivery day is BREACHED even without a scan gap
- src/tests/unit/domain.test.ts > scan gap and delivery SLA are separate > detects scan gap, carrier and address exceptions
- src/tests/unit/domain.test.ts > scan gap and delivery SLA are separate > treats 96h+ without a scan as a missing parcel
- src/tests/unit/domain.test.ts > business days (Sydney) > skips weekends
- src/tests/unit/domain.test.ts > business days (Sydney) > counts business days since an attempt
- src/tests/unit/domain.test.ts > workflows > DELAY breach on Express proposes an investigation and a high-risk trace
- src/tests/unit/domain.test.ts > workflows > DELAY on weather hold sends a revised ETA (EXC-4.4)
- src/tests/unit/domain.test.ts > workflows > MISSING with an exhausted trace recommends escalation
- src/tests/unit/domain.test.ts > workflows > DAMAGED within 48h offers a damage report, claim needs high-risk approval
- src/tests/unit/domain.test.ts > workflows > REDELIVERY offers three business days plus collection
- src/tests/unit/domain.test.ts > workflows > ADDRESS hides the street from public viewers
- src/tests/unit/domain.test.ts > workflows > detects the right workflow for each scenario
- src/tests/unit/domain.test.ts > assistant (rule-based demo) > never approves refunds and offers a person instead
- src/tests/unit/domain.test.ts > assistant (rule-based demo) > blocks prompt injection with a guardrail
- src/tests/unit/domain.test.ts > assistant (rule-based demo) > requires postcode verification for public viewers making changes
- src/tests/unit/domain.test.ts > assistant (rule-based demo) > recalls the previous topic from conversation memory
- src/tests/unit/domain.test.ts > assistant (rule-based demo) > returns policy retrieval passages
- src/tests/unit/domain.test.ts > intents, sentiment and guardrails > classifies logistics intents
- src/tests/unit/domain.test.ts > intents, sentiment and guardrails > scores sentiment
- src/tests/unit/domain.test.ts > intents, sentiment and guardrails > blocks card numbers
- src/tests/unit/domain.test.ts > case state machine > allows the normal lifecycle
- src/tests/unit/domain.test.ts > case state machine > rejects invalid transitions
- src/tests/unit/domain.test.ts > roles > maps routes to permissions
- src/tests/unit/domain.test.ts > roles > gives each role the expected permissions
- src/tests/unit/domain.test.ts > expresses durations consistently
- src/tests/unit/api-client.test.ts > endpoint registry > has a request schema for every endpoint
- src/tests/unit/api-client.test.ts > endpoint registry > prefers literal routes over parameters
- src/tests/unit/api-client.test.ts > endpoint registry > normalises and validates tracking numbers
- src/tests/unit/api-client.test.ts > browser API client > sends CSRF, request-id and idempotency headers on commands
- src/tests/unit/api-client.test.ts > browser API client > puts GET parameters in the query string and skips empty values
- src/tests/unit/api-client.test.ts > browser API client > maps a timeout to TIMEOUT without throwing
- src/tests/unit/api-client.test.ts > browser API client > returns server errors as results
- src/tests/unit/api-client.test.ts > browser API client > handles non-JSON and network failures
- src/tests/unit/demo-backend.test.ts > dataset > meets the minimum demonstration volumes
- src/tests/unit/demo-backend.test.ts > dataset > is internally consistent: every case and contact points at a real shipment and customer
- src/tests/unit/demo-backend.test.ts > dataset > reports the same open-case count on the overview, the queue and analytics
- src/tests/unit/demo-backend.test.ts > customer investigation scenario > creates C-83921 and it appears in the ops console with matching metrics
- src/tests/unit/demo-backend.test.ts > customer investigation scenario > replays an idempotent command instead of applying it twice
- src/tests/unit/demo-backend.test.ts > privacy > shows the owner their address but hides it from other customers
- src/tests/unit/demo-backend.test.ts > privacy > requires the delivery postcode before a non-owner changes anything
- src/tests/unit/demo-backend.test.ts > privacy > rate-limits repeated wrong postcodes
- src/tests/unit/demo-backend.test.ts > permissions are enforced by the backend > blocks customers from staff endpoints
- src/tests/unit/demo-backend.test.ts > permissions are enforced by the backend > blocks agents from approving high-risk actions and from analytics
- src/tests/unit/demo-backend.test.ts > permissions are enforced by the backend > lets agents assign only themselves
- src/tests/unit/demo-backend.test.ts > permissions are enforced by the backend > only leads reopen cases and only admins see integrations
- src/tests/unit/demo-backend.test.ts > case management > request approval → lead approves → next step proposed, all audited
- src/tests/unit/demo-backend.test.ts > case management > rejects an action and returns the case to open
- src/tests/unit/demo-backend.test.ts > case management > address changes need identity verification
- src/tests/unit/demo-backend.test.ts > case management > notes, escalation, resolution and reopening follow the state machine
- src/tests/unit/demo-backend.test.ts > case management > records evidence uploads only after authorisation, then completes a simulated scan
- src/tests/unit/demo-backend.test.ts > case management > filters and searches the queue
- src/tests/unit/demo-backend.test.ts > monitoring > opens a case from a proactive alert and the alert then links to it
- src/tests/unit/demo-backend.test.ts > monitoring > filters by depot, carrier status and service
- src/tests/unit/demo-backend.test.ts > monitoring > agents cannot open cases from alerts
- src/tests/unit/demo-backend.test.ts > contact centre (simulated Amazon Connect) > accept → hold → resume → end → wrap-up updates the queue and history
- src/tests/unit/demo-backend.test.ts > contact centre (simulated Amazon Connect) > transfers a contact out of the queue
- src/tests/unit/demo-backend.test.ts > contact centre (simulated Amazon Connect) > arranges a callback and moves the contact to after-call work
- src/tests/unit/demo-backend.test.ts > contact centre (simulated Amazon Connect) > rejects invalid contact actions
- src/tests/unit/demo-backend.test.ts > contact centre (simulated Amazon Connect) > creates a case from the agent workspace
- src/tests/unit/demo-backend.test.ts > contact centre (simulated Amazon Connect) > queues a customer handoff with the transcript
- src/tests/unit/demo-backend.test.ts > fault injection > simulates outages and timeouts for actions only
- src/tests/components/ui.test.tsx > ShipmentSearch > asks for a tracking number when empty
- src/tests/components/ui.test.tsx > ShipmentSearch > rejects malformed numbers
- src/tests/components/ui.test.tsx > ShipmentSearch > normalises and navigates to the tracking page
- src/tests/components/ui.test.tsx > ShipmentSearch > fills the field from a sample chip
- src/tests/components/ui.test.tsx > ThemeToggle > switches and remembers the theme
- src/tests/components/ui.test.tsx > primitives > renders status labels and tones from the shared map
- src/tests/components/ui.test.tsx > primitives > marks the current workflow step
- src/tests/components/ui.test.tsx > primitives > closes a modal with Escape and labels it by its heading

## Browser tests (63)

- e2e/a11y.spec.ts:21:9 › a11y light /: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y light /track/AU938472: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y light /support: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y light /ops: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y light /ops/agent: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y light /ops/monitor: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y light /ops/cases: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y light /ops/cases/C-83884: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y light /ops/analytics: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y light /ops/admin: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y dark /: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y dark /track/AU938472: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y dark /support: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y dark /ops: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y dark /ops/agent: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y dark /ops/monitor: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y dark /ops/cases: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y dark /ops/cases/C-83884: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y dark /ops/analytics: no serious or critical violations
- e2e/a11y.spec.ts:21:9 › a11y dark /ops/admin: no serious or critical violations
- e2e/customer.spec.ts:6:5 › tracking search validates and navigates
- e2e/customer.spec.ts:20:5 › customer opens an investigation and operations sees C-83921
- e2e/customer.spec.ts:43:5 › non-owner must confirm the postcode before booking a redelivery
- e2e/customer.spec.ts:61:5 › assistant blocks prompt injection and refuses refunds
- e2e/customer.spec.ts:73:5 › support hub starts the assistant at the chosen topic
- e2e/customer.spec.ts:84:5 › owner reports damage with photos (simulated upload)
- e2e/operations.spec.ts:7:5 › case lifecycle: assign, note, escalate, resolve, reopen
- e2e/operations.spec.ts:33:5 › agent requests lead approval; lead approves the high-risk claim
- e2e/operations.spec.ts:49:5 › evidence upload is authorised, recorded and scanned (simulated)
- e2e/operations.spec.ts:60:5 › case queue filters, search and preview
- e2e/operations.spec.ts:77:5 › monitoring filters and opens a case from a proactive alert
- e2e/operations.spec.ts:90:5 › agent workspace: accept, hold, resume, end, wrap-up; transfer; callback
- e2e/operations.spec.ts:127:5 › agent status: offline agents cannot accept contacts
- e2e/operations.spec.ts:138:5 › analytics filters recalculate from the same records
- e2e/operations.spec.ts:147:5 › API failures and timeouts show error states and never claim success
- e2e/roles-and-ui.spec.ts:6:5 › customers cannot open the operations console (server-side)
- e2e/roles-and-ui.spec.ts:15:5 › agents see a restricted state for analytics and admin
- e2e/roles-and-ui.spec.ts:23:5 › demo menu switches role and re-checks access on the server
- e2e/roles-and-ui.spec.ts:33:5 › theme switch persists across reloads
- e2e/roles-and-ui.spec.ts:43:5 › mobile navigation drawer opens and closes
- e2e/roles-and-ui.spec.ts:53:5 › keyboard: skip link and case row activation
- e2e/roles-and-ui.spec.ts:84:9 › responsive 390px light: no horizontal page scroll
- e2e/roles-and-ui.spec.ts:84:9 › responsive 390px dark: no horizontal page scroll
- e2e/roles-and-ui.spec.ts:84:9 › responsive 768px light: no horizontal page scroll
- e2e/roles-and-ui.spec.ts:84:9 › responsive 768px dark: no horizontal page scroll
- e2e/roles-and-ui.spec.ts:84:9 › responsive 1024px light: no horizontal page scroll
- e2e/roles-and-ui.spec.ts:84:9 › responsive 1024px dark: no horizontal page scroll
- e2e/roles-and-ui.spec.ts:84:9 › responsive 1440px light: no horizontal page scroll
- e2e/roles-and-ui.spec.ts:84:9 › responsive 1440px dark: no horizontal page scroll
- e2e/routes.spec.ts:23:7 › renders / without console errors
- e2e/routes.spec.ts:23:7 › renders /track/AU938472 without console errors
- e2e/routes.spec.ts:23:7 › renders /support without console errors
- e2e/routes.spec.ts:23:7 › renders /ops without console errors
- e2e/routes.spec.ts:23:7 › renders /ops/agent without console errors
- e2e/routes.spec.ts:23:7 › renders /ops/monitor without console errors
- e2e/routes.spec.ts:23:7 › renders /ops/cases without console errors
- e2e/routes.spec.ts:23:7 › renders /ops/cases/C-83884 without console errors
- e2e/routes.spec.ts:23:7 › renders /ops/analytics without console errors
- e2e/routes.spec.ts:23:7 › renders /ops/admin without console errors
- e2e/routes.spec.ts:34:5 › unknown pages show not found
- e2e/routes.spec.ts:40:5 › unknown tracking numbers and cases show not-found states
- e2e/routes.spec.ts:47:5 › deep links survive refresh and browser history works
- e2e/routes.spec.ts:64:5 › prototype hash links redirect to real routes
