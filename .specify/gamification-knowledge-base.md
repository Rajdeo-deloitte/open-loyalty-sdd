# HelloBPCL Gamification Knowledge Base

This is the implementation-oriented domain glossary and decision record for the HelloBPCL Gamified Offer Experience & Rewards Hub BRD, version 1.6. `spec.md` is normative; this document explains how its concepts map onto the reference system.

## Domain glossary

| Term | Meaning in this system |
|---|---|
| Business Unit (BU) | A BPCL business domain, initially LPG, Lubes/MAK, Retail/UFill, or a supported multi-BU combination. |
| Segment | Server-maintained customer audience membership with one or more BU mappings. A browser or event payload cannot assign its own segment. |
| Campaign | An approved, scheduled/live set of audience, qualifying action, time windows, overlap/participation limits, game mechanic, and outcome configuration. |
| Qualification event | A unique, successful, validated source event (for example an LPG payment, eligible MAK scan, or successful UFill purchase) accepted from an authorized integration. |
| Threshold/progress | The configured count/value/condition of eligible in-window events required before an entitlement is issued. |
| Entitlement | A durable, member-owned right to play a configured activity once, with its own play expiry. It is not itself a prize or a successful fulfilment. |
| Participation/outcome | The single server-generated result associated with a played entitlement. A result can be no-prize or a configured point prize in the local increment. |
| Fulfilment/redemption | Delivery and subsequent use of a winning benefit. This is separate from outcome generation and needs external integrations for vouchers/coupons/cashback. |
| Rewards Hub | The responsive member surface for relevant campaigns, progress, pending earned entitlements, completed outcomes, validity, and history. |

## Recorded decisions

1. Implement outcome ownership in the backend product behind a server-side outcome service boundary. Do not let the mobile/web client compute or choose odds/outcomes.
2. Use integer basis-point prize weights totaling 10,000 and a cryptographically secure random draw. Store the result and campaign/prize version transactionally against one entitlement.
3. Do not treat the BRD's illustrative 1% / 69% / 25% / 5% distribution as an approved default. An admin must configure an explicit campaign distribution; local seeded odds are demo fixtures only.
4. First local mechanics are Spin the Wheel and Scratch Card, with point and no-prize outcomes. Quiz scoring, voucher/coupon/cashback fulfilment, notifications, and analytics are integration/future scope.
5. Qualification, play, and prize redemption have different deadlines. Ending/pausing qualification cannot revoke a previously earned entitlement or shorten a published redemption deadline.
6. Only a trusted, unique event accepted by the API can advance a campaign. Existing event ingestion is the local integration boundary; real BPCL source-system contracts and validated events are still required.
7. Member segments and campaign audience mappings are server-side and program-scoped. Campaigns explicitly select a dynamic cohort (current segment membership at qualification) or a fixed cohort (eligible members snapshotted at approval). The local demo uses a seeded audience assignment; production segment definitions, source, refresh ownership, and approval process require BPCL confirmation.
8. Campaigns start as Draft. Approval, pause, close, rule versioning, overlap, event reuse, participation limits, and outcome changes are audited and must not rewrite rights already earned.
9. In-journey deferral is supported by a durable entitlement displayed in the Rewards Hub. The user must not repeat the action that already qualified.

## Integration and launch dependencies

- BPCL owns final eligibility rules, member verification, product/SKU catalogue, event semantics, campaign owner/approver roles, and segment membership source/freshness.
- Source systems must provide authenticated, idempotently identifiable successful LPG payment, MAK scan, UFill purchase/redemption, and any conversion events with timestamps and cancellation/reversal semantics.
- Campaign owners approve cohort, campaign objective, conversion, overlap/exclusive group, threshold, participation limits, distribution, budget/coupon inventory, play deadline, redemption deadline, and experiment controls.
- Voucher/coupon/cashback issuance and redemption require an agreed offer-platform contract. A local points award does not prove external reward fulfilment.
- Push, WhatsApp/RCS and in-app reminders require consent, frequency, language, suppression, deep-link and delivery contracts.
- Analytics require agreed treatment/control assignment, attribution windows, deduplicated transaction IDs, conversion definitions, and separation of app-channel migration from incremental sales.
- Legal/compliance owners must approve applicable promotion, odds disclosure, privacy, retention, and audit requirements before production activation.

## Non-goals of the local demonstration

The local demo does not represent live BPCL audiences, production odds, campaign approvals, source transaction validation, partner benefit fulfilment, messaging consent, production analytics, legal approval, or production readiness.

## Local implementation status

- The seeded local campaign uses the generic `order.completed` event and an explicit 50/50 no-prize/points distribution. These are demo fixtures, not BPCL policy or recommended production odds.
- The end-to-end demo verifies event qualification, deferred play, server-selected outcome, idempotent and competing play requests, history, and point-ledger consistency. The browser flow also exercises campaign preview and lifecycle controls.
- The local worker records the supported gamification outbox topics in its idempotent inbox; this confirms local message consumption only and does not send notifications or analytics to external systems.
- BPCL-specific LPG payment, MAK scan, and UFill purchase templates remain unconfigured until authoritative event and eligibility contracts are supplied. See the Phase 9 task evidence in [`tasks.md`](./tasks.md); unchecked tasks and general release gates remain open.
