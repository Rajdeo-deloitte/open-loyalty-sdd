# Product Specification: OpenLoyalty OSS

Status: normative product behavior for the first production release. The requirements are provider-neutral except where the reference stack is stated in `plan.md`. “Must” is mandatory. Any omitted behavior affecting money/points, access control, tenant isolation, privacy, or data retention must be resolved before implementation.

## 1. Product scope and defaults

- One installation hosts multiple loyalty programs. A `Program` is the tenant boundary. A program has a configured display name, point name, supported currencies and exact currency-to-point conversion rates, default point expiry, timezone, and status.
- Points are non-cash, integer units. Monetary event amounts are decimal values with an ISO 4217 currency and no more fractional digits than that currency's ISO minor-unit scale. A configured rate means points per one major currency unit and is versioned with a UTC effective interval. Use the rate active at `occurredAt`; persist its version with the event. Unsupported currencies, out-of-range timestamps, and invalid/negative amounts are rejected.
- A program starts with configured tiers, at least one base tier, campaigns, and rewards. Seed/demo records are development-only and must not be required for production startup.
- The initial release includes member enrollment and profile, wallet and ledger, event-based earning, campaign evaluation, tier evaluation, reward redemption, vouchers, program administration, audit, and operational controls. Payment processing, cash-out, stored-value wallets, and a visual campaign rule builder are out of scope.
- The system must support configurable policies but must not silently vary core balance, expiry, authorization, or idempotency behavior between environments.
- Event timestamps more than five minutes in the future are rejected. Backdated events are accepted only when the currency-rate and campaign-rule versions active at the event time are available; otherwise reject them without side effects.

## 2. Actors, identity, and authorization

Authenticate human users with an external OIDC provider. Authenticate trusted integrations with scoped service credentials. Map authenticated identities to program membership and roles server-side. The minimum roles are:

| Role | Allowed scope |
|---|---|
| Platform operator | Cross-program operational administration; no routine access to member PII or point mutation without an audited, separately authorized action. |
| Program administrator | Manage members, tiers, campaigns, rewards, inventory, and audited wallet adjustments only in assigned programs. |
| Member | Read and act on their own profile, wallet, ledger, rewards, and vouchers. |
| Integration client | Submit events for assigned programs and, where granted, manage members. Cannot administer campaigns/tiers/rewards or adjust balances. |
| Merchant/POS client | Validate vouchers for assigned program/location. Cannot read wallets or member PII. |

Every endpoint must enforce both role and resource-level authorization. Member endpoints derive the member from the authenticated identity; a caller cannot access another member by changing an ID. If an administrative or integration operation accepts a member ID, verify that it belongs to the caller's authorized program. Return `404` for inaccessible cross-program resources where existence disclosure is possible.

## 3. Domain and invariants

- **Program:** Tenant root; configuration includes point name, currency conversion rates, expiration policy, timezone, and active/suspended state. A suspended program cannot mutate loyalty state.
- **Member:** Belongs to one program; has at least one of a program-unique external identity or email; each supplied identity is unique within the program. Email and phone are optional personal data. Member status is `ACTIVE` or `SUSPENDED`; each member has a non-guessable public/card identifier. Personally identifying fields are private.
- **Wallet:** Exactly one per member; contains integer available/pending balances and derived lifetime totals. Pending balance remains zero until a separately specified pending-points feature is approved. `lifetimeEarned` is gross `EARN`; `lifetimeSpent` is gross `BURN`; expiry and adjustments do not change either total. Available balance is credits plus earns minus burns, expiries, and debit adjustments. It is program-scoped through its member. Posted balances are materialized views of ledger effects, not an independent source of truth.
- **Ledger entry:** Immutable, signed business record for earn, burn, expiry, or adjustment; stores positive point amount, direction/type, available bucket remainder where applicable, source event/operation, expiry, actor/reason when relevant, and timestamps. Enforce uniqueness for an externally identified source operation. Adjustments require a reason and authorized actor.
- **Campaign:** Program-owned rule with trigger, validated condition document, reward calculation (`FIXED`, `MULTIPLIER`, or `PERCENTAGE`), effective interval, priority, active state, and optional maximum award in points per campaign per event. Conditions use a safe allowlisted rule grammar; never evaluate arbitrary code.
- **Tier:** Program-owned level with threshold, qualifying evaluation window, multiplier, and benefits. Exactly one current tier applies to an active member; the base tier is the fallback.
- **Reward:** Program-owned catalog item with positive integer point cost, active interval/state, optional finite inventory, and issuance/expiry policy.
- **Voucher:** Unique, unguessable secret code tied to one member, reward, program, and issuance; state transition is one-way from issued to redeemed or expired. Store only what is needed to validate it securely; do not expose voucher secrets in logs.
- **Idempotency record, audit record, event/outbox record:** Persisted according to the reliability, security, and retention requirements in this document and the constitution.

All program-owned records and uniqueness rules must prevent cross-program references. The implementation schema must reflect this even if a starter/reference schema does not.

## 4. Points, campaigns, and expiry semantics

1. Convert monetary amounts using the program's configured rate for the event currency: `basePoints = amount × pointsPerMajorCurrencyUnit`. Use decimal arithmetic, never binary floating point. Apply campaign calculations to the converted base points.
2. Evaluate only active campaigns for the event's program and event type whose effective interval contains the event timestamp. Evaluate the validated conditions against a bounded, typed event payload.
3. Campaign calculations are: `FIXED` = `rewardValue` points; `MULTIPLIER` = `basePoints × rewardValue`; `PERCENTAGE` = `basePoints × rewardValue / 100`. Apply the member's tier multiplier to each campaign result, then apply that campaign's optional maximum-award cap, then round each campaign award to the nearest integer point, ties away from zero. For multiple matches, apply all stackable campaigns and sum their awards; if one or more matching campaigns are non-stackable, apply only the highest-priority non-stackable campaign (stable campaign ID breaks ties) plus all stackable matches. Return applied campaign IDs. A zero-point result creates no earn entry.
4. Persist the accepted event and all resulting earning entries, wallet change, and outbox work atomically. One event can create multiple earning buckets so each campaign's expiry/reason remains auditable.
5. Award expiry is determined from the program policy at the event's `occurredAt` and saved on the earning bucket. A bucket is expired when `expiresAt <= operationTime`; all operations use UTC timestamps. Expired buckets cannot be spent.
6. Burns consume unexpired positive buckets by earliest `expiresAt`, then `createdAt`, then immutable entry ID. Non-expiring buckets are consumed after expiring buckets. Record each bucket consumption immutably (for example with linked debit allocations); do not mutate a posted earn entry. If the member has insufficient eligible points, reject the complete operation.
7. Expiration processing is idempotent and uses the same wallet serialization as burns. It posts an expiry debit for the remaining amount of each due bucket exactly once.
8. Tier qualification defaults to gross `EARN` entries posted inside the tier's rolling window; burns, expiry, and manual adjustments do not change qualification. The tier multiplier for an event is the member's tier at the start of that event transaction. Recalculate and persist any tier change in the same transaction after the award; the newly qualified tier applies to subsequent events. A retryable scheduled reconciliation recalculates tiers as rolling windows advance and may downgrade a member when no longer qualified. Threshold ties resolve to the highest qualifying tier. Tier changes are audited.

## 5. API contract

All endpoints are under `/api/v1`, use JSON, return a stable error envelope, validate request and response schemas, and document authentication, authorization, status codes, and examples in OpenAPI. All timestamps are RFC 3339 UTC. Use opaque UUIDs or equivalent non-sequential identifiers. Paginated endpoints use stable cursor pagination, bounded page size, and deterministic ordering.

### Common response and error behavior

- Success responses contain only fields needed by the caller; never expose internal database fields or another tenant's data.
- Errors use `{ "error": { "code": "STABLE_CODE", "message": "Safe description", "requestId": "..." } }`. Validation errors may include field paths, but not secrets or raw rejected payloads.
- Required statuses include `400` malformed/invalid input, `401` unauthenticated, `403` forbidden, `404` unavailable/not found, `409` idempotency conflict or state conflict, `422` business-rule rejection (including insufficient points), `429` rate limit, and `500/503` unexpected/unavailable service.
- Every response includes or propagates a request/correlation ID. OpenAPI describes all response codes and idempotency behavior.

### Members and self-service

- `POST /members` — Authorized program administrator or integration enrolls a member. Idempotent. Creates a base-tier member and zero-balance wallet atomically. Duplicate program identity/email returns a documented conflict; it never creates duplicates.
- `GET /admin/program` — Program administrator reads their program configuration.
- `PATCH /admin/program` — Program administrator updates allowed display, timezone, and policy settings; currency/rate changes are versioned, future-effective, and audited. A rate version cannot overlap another version for the same currency. Platform-level program creation/suspension is restricted to platform operators and must be audited.
- `GET /members/me` — Member's own profile, tier progress, and wallet summary.
- `GET /admin/members/{memberId}` — Program administrator reads an authorized member profile and summary.
- `GET /members/me/ledger` and `GET /admin/members/{memberId}/ledger` — Cursor-paginated ledger; member self-access or authorized admin access only. Do not return private campaign conditions or other members' data.
- Member suspension blocks earning/redemption and authenticated member actions but does not erase ledger history. Define explicit reactivation behavior.

### Events and earning

- `POST /events` — Integration client submits `{ memberExternalId or memberId, eventType, occurredAt, amount, currency, referenceId, attributes }`; `referenceId` is required and unique per program and integration source. Program scope comes from credentials, not request body. Require `Idempotency-Key`. Validate size, currency, identity, timestamps, and allowlisted attributes.
- Same event identity/reference within a program cannot be awarded twice, even if a caller changes its idempotency key. A repeated event with identical canonical content returns the original result; a conflicting payload returns `409`.
- Successful creation returns `201` with stable event ID, points awarded, resulting balance, and applied campaign IDs. No matching award returns a documented accepted/no-award outcome without creating a zero-value ledger entry.
- `GET /admin/events/{eventId}` — Authorized audit/support view; redact sensitive attributes.

### Rewards and vouchers

- `GET /rewards` — List active rewards in the authenticated member's program, with availability and point cost; no cross-program query parameter.
- `POST /rewards/{rewardId}/redeem` — Authenticated member redeems for self; require `Idempotency-Key`. In one transaction verify member/reward state and program, serialize wallet, verify points and stock, consume FIFO buckets, decrement finite stock, create voucher, and persist the idempotent response.
- A failed redemption changes neither balance, inventory, nor voucher state. Insufficient points returns `422 INSUFFICIENT_POINTS`; depleted stock returns a stable `409 REWARD_UNAVAILABLE`.
- `POST /vouchers/validate` — Merchant/POS client submits a voucher code. Verify assigned program/location, expiry, and current state; atomically transition `ISSUED` to `REDEEMED`. Repeated validation returns a stable already-redeemed conflict/result and never redeems twice. Never reveal member PII.
- `GET /members/me/vouchers` — Member's vouchers with safe status and expiry; only the owner can retrieve the full voucher code.

### Program administration

- `POST /platform/programs`, `GET /platform/programs/{programId}`, and `PATCH /platform/programs/{programId}/status` — Platform operator only. Creation requires unique program configuration and an initial base tier. Status changes are audited; suspension blocks program mutations while preserving reads needed for support and export.
- CRUD for campaigns, tiers, and rewards is restricted to program administrators, validated, audited, and program-scoped. Destructive deletion of records referenced by history is disallowed; deactivate/archive instead.
- CRUD means `GET` collection, `POST` collection, `GET` by ID, and `PATCH` by ID under `/admin/campaigns`, `/admin/tiers`, and `/admin/rewards`. No hard-delete endpoint is provided.
- `POST /admin/campaigns/{campaignId}/test` evaluates a sample event without side effects and indicates matched conditions and calculated award.
- `POST /admin/members/{memberId}/wallet-adjustments` requires idempotency key, positive integer amount, explicit `CREDIT` or `DEBIT` direction, mandatory reason, and authorized actor. Adjustment and audit record commit atomically.
- `GET /admin/audit` is program-scoped, cursor-paginated, and restricted to authorized administrators.
- Administrative writes use optimistic versioning or equivalent conflict detection and return `409` on stale updates.

## 6. Idempotency, events, and retention

- State-changing endpoints require `Idempotency-Key` (1–128 printable ASCII characters). Scope it to program, authenticated principal, and operation. Bind it to a canonical request hash.
- Retain completed idempotency outcomes for at least 24 hours; business event/reference uniqueness is retained for the full event-retention period. Same key + same request returns the original status/body; same key + different request returns `409 IDEMPOTENCY_KEY_REUSED`. Apply this rule to every state-changing API, including member enrollment, admin writes, adjustments, and POS validation.
- Concurrent duplicate requests must have one business effect. The durable database record is authoritative; Redis is optional acceleration only.
- Event delivery and background jobs use durable outbox/inbox semantics, bounded retries with backoff, dead-letter visibility, and operator replay that preserves idempotency.
- Define configurable retention periods for PII, raw event attributes, audit records, idempotency records, and operational logs. Support a privacy export and deletion/anonymization workflow that removes or pseudonymizes personal data while preserving legally required immutable financial/loyalty history. Document operator-controlled retention and legal holds.
- Never run automated deletion until explicit retention values are configured for that deployment. The local demo retains data until an operator resets its development database. Production retention values must be approved by the operator's legal/compliance owner before enabling any purge job.

## 7. Non-functional requirements

Unless a deployment explicitly adopts stricter targets, the generated implementation must meet these initial targets and verify them under documented load:

- Availability target: 99.9% monthly for API and member portal, excluding planned maintenance and external identity-provider outages.
- Performance target: p95 under 300 ms for reads and under 750 ms for synchronous writes at the agreed reference load; asynchronous tier/expiry work is visible as pending and completes within 5 minutes under normal operation.
- Recovery objectives: database RPO no greater than 15 minutes and RTO no greater than 4 hours. Backups must be encrypted, access-controlled, and restore-tested.
- Scale target: sustain 100 requests/second and 10 concurrent wallet mutations per program without lost updates, overspending, or tenant leakage. Load tests must report environment and workload; operators may supply higher targets.
- Accessibility: member and admin web flows meet WCAG 2.2 AA for supported screens and keyboard usage.
- Operability: structured redacted logs, metrics, traces, readiness/liveness checks, actionable alerts for failed jobs/reconciliation/latency/availability, and documented dashboards/runbooks. Do not use PII or secrets as metric labels.
- Compatibility: API changes are versioned and backward-compatible within `/api/v1`; breaking changes require a new version and migration plan.

## 8. Acceptance criteria

These are release-blocking behaviors and must be automated where possible against PostgreSQL and the deployed API, not only mocked.

1. **Concurrent burn:** Starting with 100 points and an available 80-point reward, submit two concurrent redemptions with distinct keys. Exactly one returns `201`, one returns `422 INSUFFICIENT_POINTS`, final balance is 20, stock decrements once, and one voucher exists.
2. **FIFO and expiry:** With 50 points expiring first and 100 later, burn 70. The earliest bucket is fully consumed and the later bucket retains 80. A bucket expired at the operation timestamp is not spendable.
3. **Campaign and tier:** A 100-point fixed award with 1.5 tier multiplier awards 150 points; the ledger and response agree. Multiple campaign matches follow the stacking/priority rules above and produce deterministic results.
4. **Idempotent event retry:** Retry a successful event with the same key and payload. Response status/body are identical and there is one event effect, one set of earning entries, and one balance increase. Reuse the key with a changed payload returns `409` and no effect.
5. **Duplicate source event:** Submit the same program/reference event with a different idempotency key. No second award is created; conflicting content returns `409`.
6. **Atomic failed redemption:** Force stock, voucher creation, or transaction failure. Balance, bucket allocations, stock, voucher, and final idempotency state remain consistent; retry follows the documented result.
7. **Tenant isolation:** A principal scoped to program A cannot list, read, mutate, redeem, validate, or infer resources belonging to program B by altering IDs, query parameters, headers, or queued job payloads.
8. **Role enforcement:** Member, integration, merchant, and program administrator each receive only their allowed actions. Unauthorized adjustment, campaign mutation, or voucher validation has no side effect and is audited where appropriate.
9. **Voucher race:** Concurrent POS validation of one issued voucher results in exactly one redemption. Later attempts return the documented stable state conflict without exposing PII.
10. **Outbox/job recovery:** Simulate worker outage after a database commit, restart workers, and verify eventual single processing, observable retries, and no lost/double business effect.
11. **Reconciliation and restore:** Inject a detectable materialized-balance discrepancy and verify an alert/report without history rewrite. Restore a production-like encrypted backup and verify data integrity against the documented RPO/RTO.
12. **Security and operations:** CI passes type-check, lint, unit/integration/API/e2e tests, dependency and secret scans, and production build. Readiness fails when required dependencies are unavailable; health endpoints disclose no secrets.

## 9. HelloBPCL Gamification and Rewards Hub

This section adds the BRD `Gamified_Offer_Experience_Rewards_Hub`, version 1.6, to the loyalty platform scope. It is normative for the HelloBPCL gamification feature. The BRD's sample outcome percentages are illustrative only and must never be treated as defaults.

### 9.1 Campaign and audience model

- Gamification is campaign-led, not an always-on transaction incentive. The system issues no entitlement unless an approved campaign is within its qualification window, the member belongs to its configured eligible segment, and a validated qualifying event satisfies its trigger, conditions, threshold, and participation limits.
- A campaign has a stable ID and version, owner, business objective, conversion event, business unit(s), segment audience, mechanic (`SPIN_WHEEL` or `SCRATCH_CARD` in the first increment), qualifying event type, safe condition rules, threshold, qualification window and timezone, play window, redemption validity, priority, overlap/exclusive-group rules, and per-member participation limit.
- Campaign lifecycle supports Draft, Approved, Scheduled, Live, Paused, Ended, and Closed. Draft campaigns cannot issue entitlements. Approval is an audited program-administrator action. A pause or qualification end prevents new qualification and acquisition promotion but does not revoke already earned play or reward validity.
- Segments map members to one or more business units and campaigns to eligible segments. Segment membership is maintained by an authorized program process; it is not inferred from a client-supplied member ID or event payload. Revalidate membership at qualification. Campaign cohort mode and whether pre-campaign activity counts must be explicit configuration, not silent defaults.
- Qualification counts only successful, validated, unique, in-window source events. Failed, cancelled, pending, or duplicate transactions do not count. Thresholds support one-off triggers and configurable milestones such as 10 valid MAK scans, one UFill purchase, or three UFill purchases. Repeat cycles are explicit and capped by the per-member participation limit.
- Campaign overlap follows explicit priority, exclusive-group, event-reuse, and stacking configuration. The safe default is no event reuse within an exclusive group and one entitlement for a qualifying event; additional stacking must be explicitly approved. Retries and repeated app access never create a second qualification or entitlement.
- Persist qualification evidence and an immutable campaign/rule version snapshot sufficient to explain the entitlement. Changing or closing a campaign cannot retroactively change conditions, play deadlines, or outcomes promised to an existing entitlement.

### 9.2 Participation, outcomes, and fulfilment

- An eligible activity can be played immediately or deferred through the Rewards Hub. The activity and its qualification progress remain discoverable until its separately stated play deadline. Closing or ending a campaign does not shorten that deadline.
- Each entitlement can produce at most one outcome. A repeat with the same idempotency key and request returns the original result; a different key cannot redraw an already completed entitlement. A lost connection can recover the recorded outcome from server state.
- Outcomes are selected only on the backend using a cryptographically secure random source. Campaigns must define explicit integer basis-point weights whose total is exactly 10,000. The client cannot choose, predict, submit, or alter the draw. Persist the selected outcome and campaign/prize configuration version atomically with participation.
- The BRD's example distribution (1%, 69%, 25%, 5%) is not a product default. Campaign creation must supply an approved distribution; absent or invalid distributions cannot be approved or played.
- The platform includes a backend weighted-randomizer implementation behind a server-side outcome service boundary. The first local implementation supports point prizes and explicit no-prize outcomes. Voucher/coupon/cashback fulfilment, offer-platform connectivity, notification delivery, and enterprise analytics require their respective integrations and are not represented as complete by a local demo.
- Track participation/outcome status separately from fulfilment and redemption status. Point prizes post to the existing immutable points ledger in the same transaction as the outcome. External prize fulfilment must be idempotent and preserve the winning record if fulfilment is pending or fails.
- Spin the Wheel and Scratch Card use the same server-side entitlement/outcome contract; animation and scratch reveal are presentation only. Quiz mechanics are future scope and must not be exposed as playable until a separate quiz-answer and scoring specification is approved.
- Qualification validity, play validity, and reward redemption validity are separate timestamps, are returned to the user before participation, and are checked independently by the backend.

### 9.3 Member and administrator experiences

- The customer-facing Rewards Hub is a responsive experience shared across mobile and desktop. It shows relevant business-unit categories, live eligible campaigns, locked campaigns with safe progress/conditions, pending earned activities, outcome/fulfilment history, and a useful empty state. A locked campaign never implies that an entitlement exists.
- In-journey participation may be launched after a successful qualifying event. Skipping or closing the prompt preserves the earned entitlement for later play from the Rewards Hub; it must not repeat the qualifying transaction.
- Campaign/activity cards show the qualifying action, remaining progress, mechanic, reward terms, and distinct qualification, play, and redemption deadlines. Deep links lead to the relevant app journey where an integration provides one.
- Program administration supports segment/BU mapping, campaign draft/configuration, outcome weights, preview/simulation, approval, pause/close, and auditable version changes. API authorization is authoritative; hiding UI controls is not security.
- Maintain a traceable history of qualified, pending, played, expired, won, fulfilled, and redeemed outcomes. Do not expose another member's identity or outcome.
- Notifications and customer-care integrations are future integration points. Any future reminder must be consent-aware, frequency-limited, and re-check eligibility/completion/deadlines immediately before dispatch.

### 9.4 Gamification acceptance criteria

13. **Campaign-gated qualification:** No activity or entitlement is issued without an approved, currently qualifying campaign, matching program/segment, and valid in-window event. Rejected, duplicate, cancelled, or out-of-window events do not increment progress.
14. **Thresholds and repeat limits:** A campaign configured for one, three, or ten valid events unlocks only at the configured threshold. Duplicate source references do not increment progress; repeat cycles obey the campaign's explicit per-member limit.
15. **Audience and overlap:** Members see only campaigns for their server-side segment/business-unit membership. Campaign priority/exclusive-group/event-reuse settings are deterministic; a qualifying event does not create unintended duplicate entitlements.
16. **Deferred activity and deadlines:** A member may leave an earned opportunity pending and later play it before its play expiry, including after qualification has ended. Expired play is blocked; a separate valid prize redemption deadline remains unchanged.
17. **Outcome integrity:** A configured distribution must total exactly 10,000 basis points. The backend records a single selected outcome for one entitlement, credits any point prize atomically, and retries cannot produce another draw or ledger credit.
18. **Play recovery and role boundary:** A disconnected/retried play returns the persisted outcome; a member cannot play another member's entitlement, and a non-member cannot access member activity/history endpoints.
19. **Campaign operations:** Draft, approval, scheduled/live, pause, end, and close behavior is audited. Pausing/ending prevents new qualification while preserving previously earned validity.
20. **Responsive Rewards Hub:** Member flow works with keyboard and assistive technology on supported mobile and desktop widths; locked, pending, completed, expired, fulfilment, error, and empty states are distinguishable.
21. **External boundaries:** Local point/no-prize outcomes are exercised end-to-end. The implementation documents, but does not claim completion of, external event-source, voucher/coupon fulfilment, notification, and analytics integrations.
