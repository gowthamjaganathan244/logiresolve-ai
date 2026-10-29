# LogiResolve AI — Final release report (29 Oct 2026)

**Scope.** Web-first portfolio release: tracking history, case consistency, monitoring, the AI assistant, four Cognito roles,
production readiness and release materials.

**Where the tests ran.** Everything below ran on the development Mac.

- **LOCAL** results come from the code itself: type check, lint, formatting, unit tests and builds.
- **MOCKED** results come from browser tests against `e2e/live/mock-aws.mjs`, which imitates Cognito and the deployed API routes.
- **No REAL AWS test has run from this machine.** It has no AWS credentials, and no test account passwords were shared, by design.

Real-AWS verification is listed as a blocker below, with the exact commands to run in CloudShell.

## Results

| # | Area | LOCAL | MOCKED | REAL AWS |
|---|---|---|---|---|
| 1 | Tracking history | PASS | PASS | NOT RUN |
| 2 | Case consistency | PASS | PASS | NOT RUN |
| 3 | Four-role permissions | PASS | PASS | NOT RUN |
| 4 | AI assistant | PASS | PASS | NOT RUN |
| 5 | Production build | PASS | — | — |
| 6 | Responsive UI | — | PASS | — |
| 7 | Live AWS verification | — | — | **BLOCKED** (needs CloudShell) |
| 8 | Public deployment | — | — | **BLOCKED** (no hosting configured) |
| 9 | README and portfolio demo | PASS | — | — |

What each result is based on:

1. **Tracking history**
   - LOCAL: unit tests for the event mapper (field names, `{ items }` envelope, DynamoDB-typed values, undated events) and for the staff detail and `/events` routes.
   - MOCKED: browser tests cover populated, other-format, genuinely empty, failed and denied histories.
2. **Case consistency**
   - LOCAL: unit tests check that only recorded priority, service level and delivery risk are shown.
   - MOCKED: a browser test checks that the AU938472 / LR-a45e90e6c95e case page, tracking page and overview agree.
3. **Four-role permissions**
   - LOCAL: unit tests for the server-side role, permission and session checks.
   - MOCKED: browser tests sign in as a separate customer, agent, lead and admin user, plus a multi-group user. They cover direct URLs, 401/403 responses, customer isolation, sign-out and session refresh.
4. **AI assistant**
   - LOCAL: unit tests for reply tidying, record checks, delivery-date answers and unsupported-action detection.
   - MOCKED: browser tests cover a multi-turn chat, loading, retry, errors and phone layout.
5. **Production build:** `next build` for both live and demo mode succeeds.
6. **Responsive UI:** browser tests at 320, 375/390, 430, 768, 1024 and 1440px in both themes, plus axe accessibility checks on 10 pages × 2 themes.
7. **Live AWS verification:** blocked; see "Real AWS verification" below.
8. **Public deployment:** blocked; see "Deployment" below.
9. **README and portfolio demo:** the README is updated, including the demo walkthrough.

### Test commands and counts

| Command | Kind | Result |
|---|---|---|
| `npx tsc --noEmit` | LOCAL | PASS |
| `npx eslint .` | LOCAL | PASS, 0 problems |
| `npx prettier --check .` | LOCAL | PASS |
| `npx vitest run` | LOCAL | **210/210** |
| `cd backend && npx vitest run` | LOCAL (mocked DynamoDB) | 50 passed; 16 skipped because they need AWS |
| `npm run build:live` / `npm run build:demo` | LOCAL | Both compiled |
| `npx playwright test -c playwright.live.config.ts` | MOCKED | **31/31** |
| `npx playwright test -c playwright.devcheck.config.ts` (`next dev`: console errors, React warnings, Next.js issue indicator) | MOCKED | **3/3**, none found |
| `npx playwright test` (demo mode: functional, axe, responsive, themes) | LOCAL | **72/72** |
| `npm run test:aws`, `npm run test:e2e:aws`, `scripts/aws/verify-live.sh` | REAL AWS | NOT RUN (no credentials here) |

## Root causes found and fixed

### Tracking history said "No scans yet"

Two app-side causes are confirmed in code:

1. **Valid events were dropped.** The event mapper discarded any event lacking either a timestamp or a description, and it read only a few field names.
2. **Events failures were mishandled.** A failed events request took down the whole tracking page, and a misread response showed as an empty history.

Fixes:

- The mapper now reads `occurredAt`, `timestamp`, `eventTime` and similar time fields; `description`, `status` and `eventType` for the description; and location as text, an object or a DynamoDB-typed value. It also reads the `events`, `items`, `history` and `scans` envelopes.
- Events with no time are kept and marked "Time not recorded". Events are sorted newest first.
- The timeline has its own states:
  - loading skeleton;
  - "No access to this tracking history";
  - "Tracking history not connected";
  - "Tracking history unavailable", with a retry button;
  - "No tracking scans recorded yet", shown only for a successful response with zero events.
- Staff tracking tries, in order:
  1. `GET /staff/shipments/{id}`, accepted wrapped or unwrapped;
  2. `GET /staff/shipments/{id}/events`;
  3. the customer route, which works only for the user's own shipments because the API enforces ownership;
  4. otherwise an honest "not connected".

**Real-data confirmation is pending.** `verify-live.sh` prints the event count and field names for AU938472.

### Case details were invented

- **Priority (P3 · Low) and sentiment (Neutral):** the live case mapper filled these with demo defaults, and the page displayed them. Priority now shows only if the case record has one. Sentiment shows "Sentiment not tracked".
- **Service level (Standard):** a missing service level defaulted to Standard. It's now read from `serviceLevel`, `serviceType` or `service_type`, and otherwise shows "Service not provided".
- **Delivery risk (On track):** with no expected delivery date, the shipment was reported "On track". It's now "Not assessed" in that case. An expected date in the past gives "Breached".
- **Last scan:** the case page now shows the shipment's recorded status and last scan.
- **Summary label:** "AI case summary · Rule-based demo summary" is now "Case summary · Record-based summary from the AWS case and shipment records". It is deterministic app logic, not AI.
- **Controls:** live case pages show no Assign, Notes, Escalate, Resolve or attachments controls, because there's no staff case API.
- **Safe dates:** date formatting no longer crashes on records without a date; it shows "—". Before, the monitoring page crashed on a shipment with no scan.

### Monitoring

1. **Counts disagreed (6 vs 7).** "In network" counted undelivered shipments, while the depot cards counted all shipments. Both now count undelivered shipments; the table is labelled "all statuses".
2. **AU900001 showed "Case: None".** The case link came only from an `openCaseId` field on `/staff/shipments`, which the deployed list apparently doesn't carry. Links now come from `GET /staff/cases`, the newest open case per shipment. "Alerts without an open case" uses the same data.
3. **"Open delayed shipment case" led to "Not connected".** There is no staff case-creation API. `POST /cases/investigation` is the customer's owner-only route, so it isn't reused for staff. In live mode the button is replaced by an explanation; demo mode is unchanged.
4. **Scan threshold presented as an SLA.** The 24h Express / 48h Standard checks are now labelled as LogiResolve app rules, not contracted SLAs. "SLA risk" is now "Delivery risk", and the filter includes "Not assessed".

### AI assistant

- **Replies are tidied:** no greeting, sign-off, placeholder or SOP citation; status codes become plain words; "hasn't moved" becomes "hasn't had a tracking update".
- **No redundant advice:** "check your case" is dropped when the backend has already checked the case.
- **Unsupported claims are withheld.** A reply is replaced by an answer built from the records when it names a date or case not on file, or claims an action or outcome the records don't show. The panel says so in one line.
- **One answer bubble per reply.** The verified facts, case badges (coloured by status) and the answer's source are in one collapsed "Details" section.
- **Case statuses read as plain sentences**, for example "Your case LR-a45e90e6c95e has an escalation request on file."
- **"When will it arrive?"** is answered from the record:
  - the original date and how late it is;
  - the scan gap;
  - whether an updated estimate exists. It never invents one.
- **Unchanged:** AgentCore, the assistant Lambda, `verifiedCases` and the confirmation before any customer action.

### The customer104 account shown as Administrator (unverified)

Most likely, the account is in all four groups: on 29 Oct, user `691e04c8-50f1-7066-ab8c-779ef099f1c6` was added to all four in CloudShell. The app grants roles only from verified `cognito:groups`. The old login page let that account choose Administrator; login no longer offers a role picker. Confirm with `bash check-user-groups.sh customer104@example.com`.

## Real AWS verification (run in AWS CloudShell)

Upload `scripts/aws/*.sh` to one CloudShell folder. Every script checks it's in account 465078122271, and none prints passwords or tokens.

```bash
# 1. Which groups the customer104 account is in (read-only)
bash check-user-groups.sh customer104@example.com

# 2. Every route with a real Cognito token: the 8 customer routes, the staff list and detail routes including
#    /staff/shipments/AU938472/events, response field names, event counts, the assistant's full answers,
#    and a 401 with no token. Expected codes follow the signed-in user's groups.
bash verify-live.sh                    # as the all-groups user

# 3. Role isolation with separate users (email and password typed at hidden prompts)
bash create-staff-user.sh agent        # likewise: lead, admin; or customer
bash verify-live.sh                    # once per user. Customer-only: staff routes must return 403;
                                       # support-only: /staff/summary must return 403

# 4. Optional test shipments in DynamoDB (conditional writes, tagged isTestFixture)
bash fixture-shipment.sh seed 5        # AU900101–AU900105; remove with: bash fixture-shipment.sh unseed 5
```

The staff detail routes are already deployed. **Don't run `deploy-staff-api.sh`.** Paste the outputs of steps 1–3 to confirm the real response formats.

## Deployment

No hosting is configured in this repository: no Amplify app, Vercel project or container service, and no deployment credentials on this machine. Nothing was deployed, and no public URL exists yet.

The app needs a Node.js server. It handles sign-in and proxies AWS calls, so a static host won't work.

**Option A: container.** A `Dockerfile` and `.dockerignore` are included. The image build itself wasn't tested here (Docker isn't installed). The same `next start` production server passed the live browser suite.

```bash
docker build -t logiresolve-ai .
# .env.production holds the variables listed below (never commit it)
docker run -p 3000:3000 --env-file .env.production logiresolve-ai
```

You can run the image on AWS App Runner or ECS Fargate in ap-southeast-2, behind HTTPS. These services are billed, so that's your decision.

**Option B: AWS Amplify Hosting (Next.js SSR).**

1. In the Amplify console, choose **Host web app**, connect the Git repository and pick branch `main`.
2. Build command: `npm ci && npm run build`. Add `NEXT_PUBLIC_APP_MODE=live` as a build-time variable.
3. Add the runtime variables listed below as environment variables or secrets.
4. Deploy, then open the Amplify `https://…amplifyapp.com` URL.

Check Amplify's support for Next.js 16 and the Node.js `proxy.ts` first.

**Runtime variables** (values from `.env.local`; never commit them):

- `NEXT_PUBLIC_APP_MODE=live` (build time)
- `LOGIRESOLVE_API_BASE_URL=https://18pvkex1t4.execute-api.ap-southeast-2.amazonaws.com/v1`
- `AWS_REGION=ap-southeast-2`
- `COGNITO_USER_POOL_ID=ap-southeast-2_36ZOu7T92`
- `COGNITO_CLIENT_ID=2ggjef1a71qqam6pahq6tfcbsm`
- `SESSION_SECRET`: new, at least 32 characters, from `openssl rand -base64 48`
- Do **not** set `SESSION_COOKIE_INSECURE`. It's ignored in production anyway.

**After deploying, verify:**

- `https://<host>/login` loads over HTTPS;
- sign-in works with a customer-only account and with a staff account;
- `https://<host>/api/v1/shipments/AU938472` returns 401 without a session;
- the response headers include `Strict-Transport-Security` from the host, and the app's CSP and `X-Frame-Options`.

**Public deployment stays FAIL until a real URL is verified.**

## Remaining blockers

1. **Real AWS checks** (`verify-live.sh` per role) need CloudShell. That is where the real event and case response formats get confirmed.
2. **Public hosting:** choose option A or B and provide the hosting account.
3. **Not implemented** (shown as such, never simulated in live mode):
   - staff case actions (create from alert, assign, notes, resolve), file attachments;
   - Amazon Connect, Lex, Polly;
   - carrier feeds, approval workflows, monitoring alarms;
   - priority, SLA, sentiment and assignment data.
4. **Screenshots** for the README are placeholders (`docs/screenshots/*.png`).

## Files changed in this release pass

- **Tracking:**
  - `src/lib/server/live/mappers.ts`: events, DynamoDB-typed values, service level, delivery risk
  - `src/lib/server/live/live-backend.ts`: staff detail and `/events` routes, case links, fallbacks
  - `src/components/tracking/TrackingCards.tsx`: timeline states, wording
  - `src/components/tracking/TrackView.tsx`
  - `src/lib/utilities/time.ts`: safe date formatting
- **Cases:**
  - `src/lib/server/live/staff-mappers.ts`: recorded priority only, case links, wrapped or plain detail responses, consistent counts
  - `src/components/cases/CaseDetailView.tsx`: record-based summary, no invented fields, no attachments or actions in live mode
  - `src/components/cases/CaseTable.tsx`, `CasesView.tsx`
  - `src/lib/domain/types.ts`, `status-maps.ts`, `shipments.ts`
- **Monitoring:**
  - `src/components/monitoring/MonitorView.tsx`
  - `src/lib/api/contracts.ts`: "Not assessed" filter
- **Assistant:**
  - `src/lib/server/live/answer-quality.ts`, `assistant.ts`
  - `src/components/assistant/AssistantPanel.tsx`
  - `src/styles/theme.css`: chat bubble, details and case-badge styles only
- **Wording:** `src/components/support/SupportHub.tsx`
- **Tests:**
  - `src/tests/unit/assistant-quality.test.ts`, `live-backend.test.ts`, `staff-mappers.test.ts`
  - `e2e/live/live.spec.ts`, `e2e/live/mock-aws.mjs`
  - `e2e/customer.spec.ts`
- **AWS scripts:** `scripts/aws/verify-live.sh` (staff `/events` route, event counts, field names), `scripts/aws/fixture-shipment.sh` (`seed` / `unseed`)
- **Release:**
  - `README.md`
  - `Dockerfile`, `.dockerignore`, `public/.gitkeep`
  - `docs/FINAL_RELEASE_REPORT.md`
