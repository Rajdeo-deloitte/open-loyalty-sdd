# Implementation Tasks and Release Gates

Execute tasks in order within each phase. A task is complete only when its acceptance checks pass and the implementation is linked to the applicable requirements in `spec.md`. Generated code that has not been run, tested, and reviewed is not complete. Do not mark an acceptance criterion passed without recorded test evidence.

## Phase 0 — Resolve decisions and define the delivery baseline

- [x] **T0.1 — Establish implementation baseline.** Use Node.js 22 LTS and npm workspaces for the local reference setup; pin the runtime with `.nvmrc` and the package manager in the root manifest. Use PostgreSQL, Redis, and a Keycloak demo profile locally. Production hosting and OIDC provider are deliberately deferred until the production deployment phase; keep the OIDC integration provider-agnostic.
- [x] **T0.2 — Review spec consistency.** Reviewed the spec, plan, starter schema, and acceptance criteria. The starter schema is explicitly non-authoritative; the mapping below links normative requirement areas to implementation tasks and release tests.
- [x] **T0.3 — Define API and data policies.** Currency rates are exact points per major currency unit with non-overlapping future-effective versions; event references are unique per program and integration source; member identity is program-unique by external ID/email. Reject event times more than five minutes in the future; accept backdated events only if rate/campaign history exists. Never purge automatically until explicit retention values are configured; local demo data persists until manually reset. Audit is program-scoped and admin-restricted. Production alert thresholds are configured to the spec SLOs and reviewed before deployment.

**Requirement-to-task/test map:**

| Requirement area | Implementation tasks | Acceptance evidence |
|---|---|---|
| Identity, roles, and program isolation | T2.1, T2.2, T2.5, T6.5 | AC7, AC8 |
| Member lifecycle and privacy | T4.1, T6.3, T7.5 | AC7, AC12 |
| Ledger, balances, FIFO, expiry, and idempotency | T3.1–T3.6, T5.2 | AC1, AC2, AC4, AC6, AC11 |
| Events, campaign math, and tiers | T4.2–T4.5 | AC3–AC5, AC10 |
| Rewards, inventory, and vouchers | T5.1–T5.4 | AC1, AC6, AC9 |
| API, web, accessibility, and contracts | T6.1–T6.5 | AC7, AC8, AC12 |
| Operations, security, reliability, and recovery | T1.3–T1.4, T7.1–T7.5, T8.1–T8.3 | AC10–AC12 |
| Performance and release gates | T8.1–T8.3 | AC12 and documented load/recovery evidence |

**Exit gate:** For the local-demo scope, no unresolved security, tenant isolation, ledger, rounding, idempotency, timestamp, or retention behavior remains. Production hosting/provider and legal retention values remain explicitly deferred and block production release, not local implementation.

## Current local-demo verification checkpoint

This evidence is a progress record, not completion of any Phase 1–8 task or release gate:

- Verified with Node.js `v25.2.1` and npm `11.6.2`; the required Node.js 22 runtime was not available, so Node 22 compatibility is not yet verified.
- PostgreSQL, Redis, and Keycloak reached healthy status; the current Prisma schema migration applied and the development seed completed.
- `npm test`: 7 focused tests passed (5 API tests and 2 worker topic-allowlist tests).
- `npm run typecheck`: API, web, and worker passed.
- `npm run build`: API, web, and worker production builds passed.
- `npm run demo:flow`: passed seeded-member verification, role denial, event earning and idempotent retry, gamification qualification/play/concurrent conflict/same-key recovery/history, reward redemption and retry, POS voucher validation, and ledger verification.
- `npm run test:e2e`: passed the same live-service flow; direct database inspection showed 3 published outbox messages, 3 processed inbox receipts, and 0 dead-letter messages.
- Manually verified Keycloak member sign-in, portal wallet/ledger display, and member denial from the admin UI. Worker outbox-to-inbox processing was observed for a demo event.
- Re-ran the complete local stack after adding gamification topic handling: all 11 gamification outbox records had inbox receipts, the BullMQ queue had 21 completed and 0 failed jobs, and the demo flow passed. One pre-fix local failed entitlement job was retried and verified; automated safe replay, dead-letter visibility, and alerting remain incomplete under T7.1.
- `npm audit --omit=dev` still reports six advisories (one moderate, five high), including Prisma dependency-chain issues and the Next.js 15/PostCSS chain; dependency security gates are not passed.

The full acceptance suite, concurrency/tenant/privacy tests, complete API and UI scope, security/dependency gates, production operations, recovery, performance, and Phases 7–8 remain incomplete. Keep the corresponding task checkboxes unchecked until their stated acceptance checks pass.

## Phase 1 — Repository foundation and secure configuration

- [ ] **T1.1 — Create reproducible monorepo.** Add API, web, worker, shared contract, and test utilities; pin runtime/tool versions and commit a lockfile. Add local PostgreSQL/Redis development dependencies and safe example configuration. Add a `demo` Compose profile with a local OIDC provider and importable development-only realm; do not make demo authentication available in production.
- [ ] **T1.2 — Add quality automation and developer commands.** Configure formatting, lint, strict type-check, unit/integration/e2e commands, production builds, dependency/secret scans, and CI. Provide root npm scripts `dev`, `build`, `lint`, `typecheck`, `test`, `test:e2e`, `db:migrate:dev`, `db:seed:demo`, and `demo:flow`. `dev` starts API, web, and worker together; `demo:flow` runs a repeatable local end-to-end business flow. Document commands, ports, environment variables, and required local services in README and `.specify/local-development.md`.
- [ ] **T1.3 — Validate configuration and process lifecycle.** Implement typed config validation, safe startup failure for missing production settings, graceful shutdown, request/correlation IDs, and redacted structured logging.
- [ ] **T1.4 — Add health and security baseline.** Implement liveness/readiness, secure headers, explicit CORS/CSRF/cookie/proxy settings, request limits, and rate-limit configuration. Verify no endpoint leaks configuration or secrets.

**Exit gate:** Clean checkout can install from lockfile, run required checks, and build all deployable units. Production config cannot silently fall back to development credentials.

## Phase 2 — Identity, program scoping, persistence, and migrations

- [ ] **T2.1 — Implement identity and authorization.** Integrate OIDC validation and server-side role/program membership mapping. Add deny-by-default guards and reusable resource-level checks for human and service principals.
- [ ] **T2.2 — Implement tenant-safe persistence model.** Model programs, members, wallets, ledger entries, immutable burn allocations, events, campaigns, tiers, rewards, vouchers, idempotency, outbox, and audit records. Add tenant-safe constraints, unique keys, foreign keys, and query indexes.
- [ ] **T2.3 — Create production-safe migrations.** Add reviewed initial migration, migration validation in CI, expand/contract guidance, and migration execution separate from application startup. Do not seed production demo data.
- [ ] **T2.4 — Add controlled development seed.** Create clearly development-only sample program, tiers, campaigns, rewards, and non-production OIDC identities for member, program administrator, integration, and merchant roles. Require explicit opt-in, use documented local-only credentials, and prevent seed execution in production.
- [ ] **T2.5 — Verify tenant isolation.** Add API/service/database tests for cross-program read, write, relation, cache, idempotency, and queued-job access. Include negative tests for forged IDs and program headers.

**Exit gate:** All program-owned references are tenant-safe; authorization tests prove no cross-program access; clean database migration and development seed are reproducible.

## Phase 3 — Ledger, balances, idempotency, and audit

- [ ] **T3.1 — Implement durable idempotency.** Reserve scoped keys atomically in PostgreSQL, bind canonical request hashes, handle concurrent requests, persist original responses with the business transaction, expire records per policy, and return a conflict for key reuse with a different payload.
- [ ] **T3.2 — Implement ledger posting.** Implement atomic credit, burn, expiry, and adjustment operations using integer points, immutable entries, positive amounts with explicit direction, exact balance projections, source-operation uniqueness, and auditable actor/reason metadata.
- [ ] **T3.3 — Implement wallet serialization and FIFO.** Lock wallets in PostgreSQL before checking spendable funds. Record immutable burn allocations by earliest expiry/creation/ID. Ensure expired buckets are excluded and no operation can overspend.
- [ ] **T3.4 — Implement expiry and reconciliation.** Add idempotent scheduled expiry and balance/bucket reconciliation. Report discrepancies with actionable alerts; never silently repair or rewrite the ledger.
- [ ] **T3.5 — Implement audit trail.** Record privileged changes and wallet adjustments with actor, program, target, reason, timestamp, and correlation ID. Enforce access controls and prevent ordinary application roles from altering audit history.
- [ ] **T3.6 — Prove database behavior.** Add PostgreSQL integration tests for concurrent burns, rollback after injected failure, FIFO allocation, expiry-vs-burn races, duplicate idempotency keys, and projection reconciliation.

**Exit gate:** Acceptance criteria 1, 2, 6, and relevant parts of 4 and 11 pass against PostgreSQL using independent concurrent connections.

## Phase 4 — Members, events, campaign evaluation, and tiers

- [ ] **T4.1 — Implement member lifecycle.** Add authorized idempotent enrollment, self-profile, admin lookup, ledger pagination, suspension/reactivation, privacy export, and anonymization flows.
- [ ] **T4.2 — Implement campaign rule validation.** Define versioned allowlisted condition schema, bounds/complexity limits, effective intervals, stacking/priority behavior, and side-effect-free campaign simulation. Never execute arbitrary expressions.
- [ ] **T4.3 — Implement event ingestion.** Validate event inputs and program currency; enforce source reference uniqueness independently of idempotency key; calculate awards with exact decimal arithmetic and specified rounding; atomically store event, earnings, wallet projection, idempotent response, and outbox work.
- [ ] **T4.4 — Implement tier progression.** Calculate rolling-window qualifying earned points, resolve threshold ties, change tier deterministically, and schedule retryable reconciliation. Preserve the tier/rule snapshot needed to explain historic awards.
- [ ] **T4.5 — Verify earning flows.** Test campaign + tier stacking, multiple matching campaigns, no-award events, duplicate/conflicting source events, currency rejection, rounding boundaries, suspended members, and retry after worker outage.

**Exit gate:** Acceptance criteria 3, 4, 5, and 10 pass; responses, ledger entries, tier state, and event history agree.

## Phase 5 — Rewards, redemption, and POS vouchers

- [ ] **T5.1 — Implement catalog and inventory administration.** Add program-scoped reward CRUD/deactivation, optimistic concurrency, inventory validation, and audited changes.
- [ ] **T5.2 — Implement atomic redemption.** Verify caller ownership and program, serialize wallet, check points and stock, consume FIFO buckets, decrement inventory, issue voucher, and persist idempotent response in one transaction.
- [ ] **T5.3 — Implement voucher lifecycle.** Generate cryptographically unguessable codes, store/compare safely, enforce program/location authorization and expiry, transition issued to redeemed once, and prevent PII disclosure.
- [ ] **T5.4 — Verify redemption and POS races.** Test insufficient balance, exhausted inventory, concurrent redemptions, duplicate idempotent redemption, transaction rollback, expired voucher, cross-program code, and concurrent POS validation.

**Exit gate:** Acceptance criteria 1, 6, and 9 pass with no double spend, inventory drift, duplicate voucher, or information leak.

## Phase 6 — API contract and web experiences

- [ ] **T6.1 — Complete REST API and OpenAPI.** Implement all endpoints and stable error/status behavior in `spec.md`; publish generated OpenAPI and enforce compatibility checks in CI.
- [ ] **T6.2 — Build typed web API client.** Generate types/client from OpenAPI. Ensure browser code has no database access or service secrets and handles expired sessions and API errors safely.
- [ ] **T6.3 — Build member portal.** Implement accessible profile, wallet/ledger, tier progress, rewards, redemption, and voucher flows. Restrict data to the authenticated member and avoid encoding PII/secrets in QR codes.
- [ ] **T6.4 — Build program administration.** Implement permission-gated member lookup, campaigns and simulation, tiers, rewards/inventory, wallet adjustment with mandatory reason, and audit views.
- [ ] **T6.5 — Verify full user journeys and local demo.** Add browser/API end-to-end coverage for enrollment, event award, member views, redemption, POS validation, admin changes, role denial, and tenant isolation. Implement `npm run demo:flow` to run a repeatable, development-only enrollment → event earning → reward redemption → voucher validation journey and verify persisted results.

**Exit gate:** OpenAPI is complete; accessibility and end-to-end checks pass; every UI authorization boundary is also enforced by the API.

## Phase 7 — Operations, privacy, and production deployment

- [ ] **T7.1 — Add outbox and worker operations.** Implement durable dispatch, idempotent consumers, bounded retries/backoff, dead-letter visibility, safe replay, and queue-lag/failure alerts.
- [ ] **T7.2 — Add telemetry and runbooks.** Add redacted logs, traces, SLO metrics, dashboards/alerts, deployment/rollback, incident, key-rotation, expiry backlog, reconciliation, and dead-letter procedures.
- [ ] **T7.3 — Add backup and recovery.** Configure encrypted backups/retention, least-privilege restore access, and automated integrity checks. Perform and document a restore test meeting the specified RPO/RTO.
- [ ] **T7.4 — Add production deployment assets.** Provide environment-specific deployment configuration with private database/cache networking, TLS, managed secrets, resource limits, graceful rolling deployment, persistent storage, migration gate, and no public database/cache exposure.
- [ ] **T7.5 — Complete privacy/security controls.** Verify retention schedules, export/anonymization and legal-hold behavior, PII redaction, access review, vulnerability/dependency/secret scanning, and security-sensitive audit coverage.

**Exit gate:** Operators can deploy, observe, recover, rotate secrets, and execute privacy workflows using documented procedures; restore and rollback have been exercised.

## Phase 8 — Release qualification

- [ ] **T8.1 — Run acceptance suite.** Execute every numbered acceptance criterion in `spec.md` and attach reproducible test evidence.
- [ ] **T8.2 — Run performance and resilience tests.** Verify the specified throughput/latency/concurrency targets, worker restart and dependency outage behavior, and bounded resource use. Record test environment, workload, and results.
- [ ] **T8.3 — Review and release.** Complete code/security review, migration review, OpenAPI review, dependency/license review, threat-model review, operational readiness review, and production deployment approval. Record any deviations and obtain explicit acceptance; do not claim a failed or skipped gate passed.

**Release gate:** All mandatory requirements and acceptance tests pass, recovery procedures are tested, and there are no unresolved critical/high security findings. Any exception has an owner, mitigation, and approved expiry.

## Phase 9 — HelloBPCL Gamification and Rewards Hub

These tasks implement the BRD extension in `spec.md` sections 9.1–9.4. They are additional to the general loyalty tasks above. Local demo evidence does not close external-integration or production gates.

- [x] **T9.1 — Model campaign audiences and durable qualifications.** Add program-scoped business-unit segments/memberships, gamification campaigns, campaign lifecycle/version, qualification evidence, one-time entitlements, and prize configurations with safe relational constraints. Add migrations and local demo fixtures.
- [ ] **T9.2 — Implement campaign eligibility and milestone evaluation.** Consume only validated, unique source events; check approved/live window, member segment, conditions, threshold, event reuse/priority, repeat cycles, and per-member limits. Persist progress/evidence and entitlements atomically with source event/idempotency. Cover LPG payment, valid MAK scan, and one-/three-purchase UFill templates without treating example values as global defaults. **Remaining:** BPCL-owned event contracts and authoritative LPG/MAK/UFill templates have not been supplied; the local demo proves only the generic order-event path.
- [x] **T9.3 — Implement secure backend participation.** Add member-scoped activity/history and idempotent play endpoints. Validate configured 10,000-basis-point distributions, use server-side cryptographically secure weighted selection, persist one immutable result, and atomically post points prizes to the ledger. Test competing play keys and retry/network recovery.
- [ ] **T9.4 — Implement campaign administration.** Add segment and campaign configuration APIs, preview/simulation, approval, pause/close, overlap controls, outcome setup, optimistic versioning, and audit history. Default campaigns to Draft and prevent unauthorized or cross-program changes. **Remaining:** overlap/exclusive-group behavior and stale-version conflict handling still need focused automated acceptance coverage; local browser smoke covered draft creation, preview, approval, pause/resume/close, and audit display.
- [x] **T9.5 — Build responsive customer Rewards Hub.** Add business-unit categories, locked/progress/live cards, pending in-journey entitlements, wheel/scratch presentation, deadlines, outcome/fulfilment history, error/empty states, and mobile/desktop accessibility. Keep outcome and eligibility decisions server-authoritative.
- [x] **T9.6 — Add local end-to-end demo and acceptance evidence.** Extend the repeatable demo flow to qualify a member, defer/play a spin or scratch entitlement, retry safely, and verify persisted campaign, one outcome, point ledger, role denial, and history. Add focused unit/integration/API tests and update task statuses only for checks actually run.
- [x] **T9.7 — Record integration and launch blockers.** Document BPCL-approved segment/cohort ownership, event-source contracts, campaign approval governance, production outcome distributions, offer/voucher fulfilment, consent-aware messaging, analytics/conversion attribution, and legal review. Do not mark external integration or production launch ready without owners and verified contracts.

### Phase 9 local verification evidence

- Prisma validation/client generation and migration status passed; the demo seed completed against local PostgreSQL.
- `npm test`: 5 focused API unit tests passed. `npm run typecheck` and `npm run build` passed for API, web, and worker.
- `npm run demo:flow` passed qualification, activity visibility, one-result concurrent-play enforcement (one `200`, one `409`), same-key recovery, history, role denial, points-ledger checks, reward redemption, idempotent retry, and POS voucher validation. Runs observed both configured point and no-prize outcomes.
- Browser verification covered the customer spin/result journey, campaign preview and admin draft/approve/pause/resume/close, and mobile width 390px. A mobile admin overflow was corrected and rechecked with no horizontal overflow; desktop layout was also checked. This was a browser smoke check, not a formal WCAG audit.
- The Figma mobile spin experience was manually checked at 360×991 (pre-spin) and 360×787 (result), including the 8.5-second wheel overlay, focus containment/restoration, Escape-to-close before play, reduced-motion completion without the animation delay, no horizontal overflow at 360px/390px, and no mobile experience rendered at 1280px. Figma Dev Mode was unavailable and no desktop Before spin frame was supplied, so the existing desktop portal was preserved. Receipt and Gaana coupon details in the design board are not rendered because the local API does not provide those benefits.
- These checks do **not** close T9.2's source-specific BPCL templates/contracts, external integrations, or any production release gate.

**Exit gate:** Tasks 9.1–9.6 pass their local acceptance checks, and task 9.7's unresolved external dependencies are explicitly reported. This gate establishes a local reference feature only, not production readiness.
