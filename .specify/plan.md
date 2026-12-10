# Target Technical Architecture and Implementation Constraints

This is a constrained reference architecture, not a deployed system. Components may be substituted only if the implementation still meets every requirement and acceptance criterion in `spec.md` and `constitution.md`. Do not add product scope merely because a library supports it.

## 1. Repository and deployable units

Use a TypeScript monorepo with pinned, mutually compatible dependency versions and reproducible lockfile:

```text
apps/
  api/          NestJS REST API and OpenAPI
  web/          Next.js member and program-admin application
  worker/       BullMQ consumers and scheduled reconciliation/expiry
packages/
  contracts/    Shared generated API types only; no database access
  config/       Validated shared configuration, if needed
  test-utils/   Test fixtures and integration helpers
```

The API, web application, and worker are separate deployable processes. PostgreSQL is the system of record; Redis is a cache/queue coordination component, not a business-data authority. Local Compose is for development/test dependencies only and must include a `demo` profile with an OIDC-compatible local identity provider (Keycloak is the reference choice). Import only local demo identities/roles in that profile; keep it disabled in production. Production deployment manifests, secret integration, network policy, and environment-specific sizing are implementation deliverables, not implied by the local Compose file.

API modules should follow domain boundaries: identity/access, programs, members, wallets/ledger, events/campaigns, tiers, rewards/vouchers, idempotency/outbox, audit, and health/operations. Controllers perform transport validation and authorization orchestration; domain services enforce invariants; repositories encapsulate persistence. The web application calls only the API and uses server-side session handling appropriate to OIDC; never expose service credentials to browsers.

## 2. Persistence model and schema rules

Generate and migrate the Prisma model from `spec.md`; the checked-in starter schema is a reference snapshot only. At minimum, model program, membership, wallet, ledger entry, burn allocation (or equivalent immutable bucket-consumption record), event receipt, campaign, tier, reward, voucher, idempotency record, outbox job, and audit record.

- Use database foreign keys and unique constraints for tenant-safe references, one wallet per member, program-unique identity/event references, unique voucher code, and idempotency scope.
- Carry `programId` on tenant-owned records where it strengthens isolation and indexing; use composite foreign keys/constraints or equivalent application guarantees to prevent cross-program relationships.
- Use integer point columns, exact decimal monetary/rate columns, UTC timestamp columns, explicit status enums, and indexes for actual access patterns and due-work scans.
- Make immutable history append-only at the application and database-permission boundary. Avoid cascading deletion of ledger, audit, event, or voucher history.
- Store campaign rules as versioned, validated JSON. Persist the rule version/snapshot or sufficient evaluation inputs with an event so historical awards can be explained after a campaign changes.
- Write reviewed, forward-only production migrations. Prefer expand/migrate/contract for changes requiring compatibility; never run destructive migration commands automatically during service startup.

## 3. Transaction and concurrency strategy

All wallet mutation flows use a single PostgreSQL transaction. Acquire the wallet row lock before reading spendable balance or eligible buckets; then perform eligibility checks, immutable ledger/allocation inserts, wallet materialization update, related inventory/voucher changes, durable idempotency outcome, and outbox insert as one unit. Keep lock acquisition order consistent across flows to reduce deadlocks. Retry only known transient serialization/deadlock failures with bounded jitter and the same idempotency identity.

Use Prisma interactive transactions and a parameterized raw query for row locking where Prisma lacks an equivalent. For example, use the transaction client's parameterized raw-query API to select the wallet row with `FOR UPDATE`; never concatenate user-controlled values into SQL. Verify locking behavior with integration tests using concurrent database connections. Do not rely on Redis locks for ledger correctness.

Record burn allocations separately from immutable earning entries. A materialized `remainingAmount` may be maintained for efficient FIFO selection only if the append-only allocation records remain the auditable source of consumption and reconciliation can verify the projection.

## 4. Idempotency, events, and jobs

Implement a durable idempotency service backed by PostgreSQL with unique scope `(programId, principalId, operation, key)`, canonical request hash, state, response status/body, and expiry. A request reserves its key atomically; simultaneous requests wait for or return the single completed result. A hash mismatch is `409`. Commit the completed response in the same transaction as the business effect. Use Redis only as an optimization.

Use a transactional outbox: business transaction inserts an outbox message; a publisher dispatches it to BullMQ; consumers record idempotent completion. Provide bounded retry/backoff, failure visibility, dead-letter handling, and safe operator replay. Scheduled tier reconciliation and point expiry must be restart-safe and use the same domain services/locking rules as synchronous API operations.

Never put raw PII, voucher secrets, or authorization tokens into queue payloads. Queue messages should contain opaque record IDs and tenant IDs, validated again by the worker against persisted data.

## 5. Authentication, API, and web application

- Integrate with an external OIDC provider. Validate tokens/session and map subject to server-side program memberships and roles. Document local development identity separately; do not ship a bypass authentication mode to production.
- For local end-to-end testing, use the Compose `demo` profile's OIDC provider and isolated realm. Seeded demo identities and credentials must be clearly marked local-only, excluded from production configuration, and blocked from production seed commands.
- Apply program/role/resource authorization centrally and in domain service entry points for workers. Use deny-by-default guards and automated negative tests.
- Generate OpenAPI from DTOs and publish it as a build artifact. Generate web client types from the contract rather than duplicating request/response definitions.
- Validate all input with strict schemas, reject unknown security-sensitive fields, set payload/attribute limits, and return the stable error envelope from `spec.md`.
- Configure CORS, cookies, CSRF defenses, security headers, request IDs, rate limits, and trusted proxy behavior explicitly per environment.
- Web routes include member self-service and program administration. Admin navigation/actions are permission-gated, but API authorization is authoritative. Avoid storing access tokens in browser local storage.
- QR codes may encode opaque voucher/card identifiers only; never encode PII or bearer credentials without expiry/rotation and a documented threat model.

## 6. Reliability, security, and operations

- Load config through a validated typed configuration layer; fail startup when required settings are missing or unsafe. Do not silently use development defaults in production.
- Add liveness and readiness endpoints. Readiness checks required dependencies without leaking credentials; liveness does not fail merely because a downstream service is temporarily unavailable.
- Emit structured redacted logs, request-correlated traces, service and business metrics, and alerts for API SLOs, queue lag/failures, expiry backlog, reconciliation drift, and database capacity.
- Apply TLS, secret manager integration, least-privilege service identities, encrypted backups, dependency/secret scanning, and controlled database migrations.
- Provide operational docs for deploy, rollback/recovery, key rotation, backup/restore, dead-letter replay, data export/deletion, and incident response. Test restoration and recovery against the objectives in `spec.md`.
- Production deployment must include resource limits, graceful shutdown, rolling/blue-green compatibility, persistent database storage, private service networking, and explicit backup retention. Do not expose PostgreSQL or Redis publicly.

## 7. Verification architecture

Use unit tests for deterministic domain calculations; PostgreSQL integration tests for constraints, transaction rollback, locking, and migrations; API tests for contract/auth/tenant boundaries; and end-to-end tests for complete member/admin/POS flows. Add load tests for the specified workload, failure-injection tests for worker/retry behavior, and a documented backup restore exercise. Tests must use isolated data and must not point at production.

CI gates: formatting, lint, strict type-check, unit tests, PostgreSQL integration/API/e2e tests, migration validation, OpenAPI compatibility checks, dependency and secret scans, and production builds. Release workflows require reviewed migration artifacts and deployment/rollback approval.

## 8. Gamification and Rewards Hub extension

The HelloBPCL BRD extends the loyalty product with a campaign-controlled gamification capability. Keep it as a bounded domain module that composes with the existing member identity, program scope, event receipts, idempotency, ledger, audit, and outbox rather than treating a game result as a browser-side reward.

```text
Validated BU event -> campaign/segment qualification -> durable entitlement
  -> member starts play (idempotent) -> backend weighted outcome
  -> immutable participation result -> point ledger or fulfilment boundary
  -> responsive Rewards Hub / participation history

Program admin -> segment and BU mapping -> campaign draft -> preview
  -> audited approval -> schedule/pause/close -> qualification rules + prize weights
```

- Store gamification campaigns, segment mappings, qualification evidence, entitlements, and configured prizes in PostgreSQL with program-scoped foreign keys and uniqueness constraints.
- Evaluate qualification against trusted `EventReceipt` records and server-side member-segment assignments; the API client cannot supply an eligible segment or outcome. The accepted event and any qualification/entitlement effects commit atomically.
- Use an explicit campaign lifecycle, immutable version snapshots, fixed event-reference deduplication, and separate qualification/play/redemption timestamps. Pause/end stops new qualification without revoking outstanding rights.
- Put outcome generation behind a server-side service boundary. Use `node:crypto` secure random selection over explicitly configured basis-point weights totaling 10,000; never copy illustrative BRD odds into defaults. Persist the draw/result with the entitlement under PostgreSQL transaction and idempotency.
- The local implementation supports point awards and no-prize outcomes. Partner coupon/voucher/cashback fulfillment and messaging/analytics remain adapters/integrations, not fabricated local success.
- The web client presents an accessible responsive wheel/scratch interaction but never computes odds or selects a reward. It loads activities, progress, history, validity windows, and results from authenticated API endpoints.
- Program administration owns campaign configuration and approval; API role/program guards and domain checks enforce the boundary. All campaign and segment changes are audited.

## 9. Gamification implementation boundary

The first increment uses the existing integration event endpoint as the validated source-event boundary and uses seeded local segment membership for a repeatable demo. Production activation requires BPCL-approved segment definitions, source-system event contracts, campaign approval ownership, outcome distributions, and prize fulfilment ownership. Do not substitute fabricated business integrations or claim those dependencies have been completed.
