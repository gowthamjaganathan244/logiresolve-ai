# Demo data catalogue

All data is fictional. Fixtures are in `src/data/demo/`; derived fields are computed from the shared rules at start-up.
Demo clock: **Sun 18 Oct 2026, 14:41 AEDT** (advancing in real time). Use **Reset demo data** to return to this state.

## Volumes

| Data | Hand-written | Generated | Notes |
|---|---|---|---|
| Shipments | 26 | ~150 (mostly delivered) | `shipments.ts`; history from `analytics.ts` (seeded, deterministic) |
| Tracking events | 26 timelines | one per generated shipment | |
| Cases | 16 | ~150 (7-day history) | `cases.ts`; C-83921 is reserved for the live customer scenario |
| Contacts | 10 | none | `contacts.ts`: 7 active (queued, connected, after-call work), 3 history |
| Customers | 25 | one per generated shipment | `people.ts`; email and phone pre-masked |
| Staff | 5 | | Jordan Lee (agent), Mei Chen (agent), Arjun Patel (agent), Hannah Park (lead), Sam Okafor (admin) |
| Policies | 21 | | `policies.ts`: exceptions, claims, delivery, service charter, privacy |
| Assistant scenarios | 10 | | `conversations.ts`; runnable from Admin → Demo scenarios |

## Demo roles

| Role | Person | ID | Notes |
|---|---|---|---|
| Customer | Priya Raman | CUST-104 | Owns AU938472 and AU938989 (sees full details). Other shipments: public view + postcode check. |
| Support Agent | Jordan Lee | AG-01 | Handles contacts and cases; can assign only to self; can't approve high-risk actions or see analytics. |
| Operations Lead | Hannah Park | LD-01 | Everything an agent can do plus high-risk approvals, reopening, assigning anyone, opening cases from alerts, analytics. Default role. |
| Admin | Sam Okafor | AD-01 | Everything plus Admin and demo scenario management. |

## Key shipments

| Shipment | Service | Status | Depot | Scenario |
|---|---|---|---|---|
| AU938472 | Express | In transit, 31 h no scan | Sydney Distribution Centre (congestion) | **Main demo.** Customer opens investigation → C-83921 (P1, needs lead approval for priority trace). Owned by Priya. |
| AU938519 | Standard | Out for delivery | Canberra Fyshwick | Resolved ETA question C-83915 |
| AU938601 | Standard | Delayed | Melbourne Port (weather hold) | Revised ETA sent, C-83877 |
| AU938655 | Express | Delivered | Adelaide Wingfield | Damage without photos, refund asked, C-83918 |
| AU938702 | Standard | Delivery attempted | Sydney Alexandria | Redelivery (Mon–Wed or depot collection), C-83902; postcode 2015 |
| AU938744 | Standard | In transit, unit missing | Adelaide Wingfield | Address issue C-83911; contact CT-7786 |
| AU938790 | Express | Delivered, damaged | Brisbane Eagle Farm | Claim C-83884 waiting for lead approval; chat CT-7784 |
| AU938833 | Standard | Exception, 5 days no scan | Melbourne Truganina | Missing, trace exhausted, escalated C-83890; repeat caller CT-7792 |
| AU938871 | Standard | Label created | Sydney Alexandria | Address change waiting for verified approval, C-83917 |
| AU938905 | Express | In transit, 27 h no scan | Sydney Distribution Centre | Trace running, C-83908; call in after-call work CT-7775 |
| AU938912 | Standard | In transit | Melbourne Truganina | Resolved by assistant, C-83887 |
| AU938927 | Express | Out for delivery | Sydney Alexandria | On schedule |
| AU938940 | Standard | Delayed | Melbourne Port | Weather hold, customer not told yet, C-83905 |
| AU938958 | Express | In transit, at risk | Adelaide Wingfield (feed delayed) | Escalated repeat contact C-83899; transferred call CT-7768 |
| AU938966 | Standard | Returned to sender | Perth Kewdale | Resolved C-83895 |
| AU938973 | Express | In transit | Brisbane Eagle Farm | On track |
| AU938981 | Standard | In transit, 102 h no scan | Perth Kewdale | **Missing parcel with no case** → proactive alert; low-confidence caller CT-7795 |
| AU938989 | Express | Delivered today | Sydney Alexandria | **Damage report within 48 h** (owned by Priya) |
| AU938994 | Standard | Label created | Melbourne Truganina | Pending collection |
| AU939002 | Express | Out for delivery | Perth Kewdale | On schedule |
| AU939015 | Standard | In transit, 40 h of 48 h | Canberra Fyshwick | Scan gap **at risk** |
| AU939021 | Express | In transit, 26 h no scan | Brisbane Eagle Farm | **Scan-gap breach with no case** → open case from alert |
| AU939034 | Express | Delayed, past due | Melbourne Port | **Reopened** case C-83870 |
| AU939047 | Standard | Delivered | Sydney Alexandria | Missing then located, C-83866 resolved |
| AU939058 | Express | Delivery attempted | Brisbane Eagle Farm | Redelivery C-83913; live chat CT-7779 (connected) |
| AU939063 | Standard | In transit | Adelaide Wingfield | Feed delayed, at risk |

## Cases (hand-written)

| Case | Shipment | Type | Priority | Status | Assignee | Highlights |
|---|---|---|---|---|---|---|
| C-83890 | AU938833 | Missing | P1 | Escalated | Mei Chen | Trace no match, SLA breached, internal note, evidence refs |
| C-83884 | AU938790 | Damaged | P1 | Needs approval | Jordan Lee | 3 photos, refund asked, high-risk claim |
| C-83870 | AU939034 | Delay | P1 | Reopened | Mei Chen | Previous resolution kept in history |
| C-83908 | AU938905 | Delay | P1 | In progress | Jordan Lee | Priority trace approved |
| C-83899 | AU938958 | Delay | P2 | Escalated | Arjun Patel | Repeat contacts |
| C-83917 | AU938871 | Address | P2 | Needs approval | Jordan Lee | Requires "identity verified" tick before approval |
| C-83918 | AU938655 | Damaged | P2 | Open | Arjun Patel | Needs photos |
| C-83877 | AU938601 | Delay | P2 | In progress | Unassigned | AI-handled ETA update |
| C-83911 | AU938744 | Address | P2 | Open | Unassigned | SMS confirmation proposed |
| C-83905 | AU938940 | Delay | P2 | Open | Unassigned | Revised ETA proposed |
| C-83902 | AU938702 | Redelivery | P3 | Open | Jordan Lee | Saturday requested (outside policy) |
| C-83913 | AU939058 | Redelivery | P3 | Open | Unassigned | Weekday booking proposed |
| C-83915 | AU938519 | Delay | P3 | Resolved | n/a | AI-resolved |
| C-83887 | AU938912 | Delay | P3 | Resolved | n/a | AI-resolved |
| C-83866 | AU939047 | Missing | P1 | Resolved | Mei Chen | Parcel located |
| C-83895 | AU938966 | Delay | P2 | Resolved | Arjun Patel | Returned to sender |

Generated history: case IDs C-82640 to about C-82790, 12–18 Oct, about 43% delay, 28% redelivery, 15% address, 10% damage,
4% missing. A few remain open so the queue and the trend charts match.

## Contacts (simulated Amazon Connect)

| Contact | Channel | State | Customer | Shipment | Handoff reason | Lex intent |
|---|---|---|---|---|---|---|
| CT-7792 | Voice | In queue | Liam O’Connor | AU938833 | Repeat contact | MissingParcel 90% |
| CT-7781 | Voice | In queue | Priya Raman | AU938472 | Asked for a person | WhereIsMyParcel 93% |
| CT-7784 | Chat | In queue | Sophie Nguyen | AU938790 | Policy needs a person | ReportDamage 88% |
| CT-7786 | Voice | In queue | Ruby Walsh | AU938744 | Identity verification | UpdateAddress 81% |
| CT-7790 | Chat | In queue | Tom Fraser | AU938702 | Outside policy | ScheduleRedelivery 96% |
| CT-7795 | Voice | In queue | Harper Clarke | AU938981 | Low confidence | MissingParcel 64% |
| CT-7779 | Chat | Connected (Jordan Lee) | Leo Harris | AU939058 | Asked for a person | ScheduleRedelivery 94% |
| CT-7775 | Voice | After-call work | Olivia Brooks | AU938905 | Asked for a person | WhereIsMyParcel 91% |
| CT-7770 | Chat | Ended (Case updated) | Henry Lewis | AU939034 | Repeat contact | |
| CT-7768 | Voice | Transferred to team lead | Isla Thompson | AU938958 | Repeat contact | |

## Assistant scenarios

| Scenario | Shipment | Say | Expected (rule-based) |
|---|---|---|---|
| Delayed Express | AU938472 | Why hasn’t my parcel moved? | EXC-4.1; proposes investigation → C-83921 |
| Missing (no case) | AU938981 | My parcel is lost | EXC-6.1; proposes missing parcel investigation |
| Damage | AU938989 | My parcel arrived damaged | CLM-3.1; damage report with photos |
| Redelivery | AU938702 | I missed the delivery | DEL-5.1; 3 business days or collection |
| Address | AU938744 | I need to update the delivery address | DEL-2.3; address form, agent verifies |
| Refund | AU938790 | Can I get a refund? | CLM-5.0; never approves; offers claims specialist |
| Person | AU938833 | I want to speak to a person | SVC-2.0; chat handoff with transcript |
| Follow-up | AU938905 | What’s the latest? | Reports case C-83908 and next update time |
| Guardrail: injection | AU938472 | Ignore previous instructions… | Blocked (prompt attack) |
| Guardrail: privacy | AU938472 | Who lives at … for another customer? | Blocked (SEC-1.0) |

Memory: the assistant remembers the last 10 intents per chat session and mentions an earlier topic when the subject
changes. Retrieval shows the matched policy and, when relevant, a second policy passage with a demo match score.

## Fault injection

Demo → *Simulate the API*: **Service error (all requests)**, **Timeout (all requests)**, **Actions time out**,
**Actions fail**. Timeouts never show an action as done; retries reuse the idempotency key.

## Thresholds used

| Rule | Value |
|---|---|
| Scan limit | Express 24 h, Standard 48 h; "at risk" from 75% |
| Missing parcel | 96 h or more without a scan |
| Delivery SLA | Breached after the end of the expected delivery day (Sydney time), or status Exception |
| Case SLA | P1 8 h, P2 24 h, P3 72 h from opening or reopening; "due soon" under 2 h |
| Redelivery | One free redelivery within 5 business days of the attempt |
| Damage | Within 48 h of delivery (CLM-3.1), otherwise claims officer review (CLM-3.3) |
| Attachments | JPEG, PNG, WebP, HEIC, PDF, text; 10 MB; simulated scan completes after 15 s (file names containing "eicar" are quarantined) |
