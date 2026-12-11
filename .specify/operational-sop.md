# Standard Operating Procedure: Gamification and Rewards Hub

## 1. Purpose and scope

This SOP explains the current HelloBPCL Gamification and Rewards Hub reference demo: how a program administrator configures a campaign, how a trusted integration qualifies a member, how the member plays, and how the current reward/voucher flow works.

This is an operational guide to the checked-in local demo, not a production runbook. The system is not production-ready. BPCL source-event contracts, production segment ownership, campaign governance, and coupon/voucher fulfilment integrations remain open. See the [gamification knowledge base](./gamification-knowledge-base.md) and [implementation tasks](./tasks.md).

## 2. Roles and responsibilities

| Role | Responsibility |
|---|---|
| Program administrator | Maintains audience segments and membership, configures and previews campaigns, then approves or pauses/closes campaigns. |
| Integration | Sends trusted, unique, validated business events for a member. It does not choose a campaign outcome. |
| Member | Completes the qualifying activity, views earned entitlements in the Rewards Hub, and plays before the play deadline. |
| Merchant | Validates and redeems the locally issued voucher after a member redeems a points-priced reward. |

Authorization and program scope are enforced by the API. Do not use browser-supplied member IDs, roles, segments, or outcomes as proof of eligibility.

## 3. End-to-end flow

```text
Admin configures segment and campaign
  -> Admin previews eligibility and approves campaign
  -> Integration sends qualifying event
  -> API validates event, audience, window, threshold, and limits
  -> API issues a durable pending entitlement
  -> Member opens Rewards Hub and plays
  -> API selects and saves one outcome
  -> Points prize posts to the wallet ledger, or no-prize is recorded
  -> Member sees the result and participation history
```

The browser only displays state and starts play. Eligibility, outcome selection, idempotency, and wallet effects remain server-authoritative. The wheel animation is presentation only.

## 4. SOP A — Configure and approve a campaign

### A1. Confirm campaign inputs

Before creating a campaign, the campaign owner must provide and approve:

- Business objective and conversion event.
- Eligible business unit(s), segment(s), and cohort mode.
- Qualifying event type, conditions, threshold/milestones, and qualification window/timezone.
- Whether prior events count, whether repeat cycles are allowed, participation limit, priority, and any exclusive-group/event-reuse behavior.
- Mechanic, play validity, outcome labels and distribution.
- Any reward budget, redemption terms, and external fulfilment owner.

Do not treat the sample BRD percentages or the local seed values as approved campaign defaults.

### A2. Create and assign an audience segment

1. Sign in as a **program administrator** and open `http://localhost:3000/admin`.
2. In **Create audience segment**, enter a unique segment code/name and select its business unit(s); save it.
3. In **Assign a member to a segment**, select the member and segment, choose **Add member**, and save.
4. Confirm the segment's business units overlap the campaign's target business units.

Member segment membership is server-maintained. A qualifying event cannot add a member to a segment.

### A3. Create a campaign draft

In **Build a campaign draft**, enter the approved settings:

1. Set name, objective, conversion event, qualifying event, threshold, and mechanic (**Spin the Wheel** or **Scratch Card**).
2. Set cohort mode, play validity, qualification start/end, timezone, priority, participation limit, and any approved exclusive-group behavior.
3. Select target business units and one or more eligible segments.
4. Add an exact event-attribute condition only when the approved rule requires it.
5. Configure possible outcomes. In this implementation, supported campaign outcomes are **POINTS** and **NO_PRIZE** only. Enter positive integer weights whose sum is exactly **10,000 basis points**.
6. Save as Draft. Draft campaigns do not issue entitlements.

Avoid enabling “Count eligible activity from before campaign approval”, repeat cycles, or event reuse unless those choices are explicitly approved for that campaign.

### A4. Preview and approve

1. Choose a member in **Preview member** and select **Preview eligibility**. Review the returned eligibility/progress details; preview does not grant a play.
2. Check the configured audience, dates, event, threshold, outcome distribution, and approval evidence.
3. Select **Approve**. The API sets the campaign to **SCHEDULED** when its start is in the future, or **LIVE** when it is currently in its qualification window.
4. Confirm the resulting status in the campaign list. A scheduled, paused, ended, closed, or draft campaign will not issue new entitlements.
5. Use **Pause**, **Resume**, or **Close** for campaign operations. Pausing/closing stops new qualification; it does not revoke a member's already-issued entitlement.

Approval and updates are API-authorized and audited. Campaign updates use a version; resolve stale-version conflicts by reloading the campaign and reviewing the current version rather than blindly retrying with stale data.

## 5. SOP B — Qualify a member and enable Spin the Wheel

There is no per-user “enable spin” switch. The API creates a pending entitlement only when an approved/live campaign, matching server-side segment, valid qualifying event, qualification window, threshold, and participation limits all match.

### Local demo path

The seeded demo contains a `LIVE` campaign named **Demo order Spin the Wheel**. It uses `order.completed` with a threshold of one, a seeded audience, and demo-only point/no-prize weights.

1. Obtain an access token for the local **integration** role using the local development setup.
2. Send a qualifying event to `POST /api/v1/events` with the integration bearer token and a unique `Idempotency-Key`.
3. Use the member's external ID, the configured event type, an event timestamp within the campaign window, and a unique source `referenceId`.
4. Confirm the response reports a `PENDING` gamification entitlement.
5. The member signs in at `http://localhost:3000/portal`; the pending activity appears under **Activities waiting for you**.

Example body for the seeded local campaign (replace the timestamp and unique reference for every new source event):

```json
{
  "memberExternalId": "demo-member-001",
  "eventType": "order.completed",
  "occurredAt": "2026-12-11T10:00:00Z",
  "amount": "1.00",
  "currency": "USD",
  "referenceId": "local-order-unique-reference",
  "attributes": {
    "channel": "local-demo"
  }
}
```

Only a trusted integration should call event ingestion. Replaying a request with the same idempotency key/request recovers the original result; use a new key and source reference for a genuinely new event. Do not create entitlements directly in the database.

## 6. SOP C — Member play

1. Sign in to the member portal and open the pending activity.
2. Review the campaign name and play-by deadline. The entitlement is one-time; the member does not repeat the qualifying transaction.
3. Select **Spin now** (or the matching mechanic). The API chooses and persists the outcome.
4. Review the result and participation history. A points prize is credited by the backend; a no-prize result is also saved.
5. If the request fails or the connection is lost, retry through the portal. The saved play result is recovered; it is not redrawn.

The current Figma-aligned spin screen is mobile-specific; the existing desktop portal remains in place. The seeded local campaign's point value and weights are examples only.

The `npm run demo:flow` command runs a broader end-to-end flow, but it **plays the entitlement automatically**. To inspect an unplayed pending spin in the portal, send a qualifying event without running that full flow afterward.

## 7. SOP D — Rewards, coupons, and vouchers

### What is supported now

- A Spin the Wheel/Scratch Card campaign can award **points** or **no prize**.
- A program administrator can create a points-priced reward in the reward catalogue. A member spends points to redeem it; the local system issues a voucher code. A merchant can validate that voucher at point of sale.
- The reward API supports a title, description, points cost, optional stock count, voucher-code prefix, and voucher expiry period.

### What is not supported now

Campaign prizes cannot currently issue partner coupons, imported coupon codes, cashback, or external vouchers. There is no offer-platform integration or coupon fulfillment adapter. A locally generated voucher from a points redemption is **not** the same as a coupon won on a campaign spin.

Do not configure a coupon as a points prize or tell a member that an external coupon has been issued. Campaign coupon outcomes require an approved offer-platform contract, secure code/inventory handling, idempotent fulfillment, redemption rules, and operational ownership before implementation.

## 8. API operations and bulk upload

Base URL in the local demo: `http://localhost:4000/api/v1`. See the live API documentation at `http://localhost:4000/api/docs`. Use the correct OIDC role token for every operation.

| Operation | Endpoint | Required role |
|---|---|---|
| List/create segments | `GET/POST /admin/gamification/segments` | `program-admin` |
| Assign/remove member segment | `POST /admin/gamification/members/{memberId}/segments` | `program-admin` |
| List/create campaigns | `GET/POST /admin/gamification/campaigns` | `program-admin` |
| Update campaign | `PUT /admin/gamification/campaigns/{campaignId}` | `program-admin` |
| Approve/pause/resume/close | `POST /admin/gamification/campaigns/{campaignId}/action` | `program-admin` |
| Preview eligibility | `POST /admin/gamification/campaigns/{campaignId}/preview` | `program-admin` |
| Ingest qualifying event | `POST /events` | `integration` |
| List member activities/history | `GET /gamification/me/activities`, `GET /gamification/me/history` | `member` |
| Play entitlement | `POST /gamification/me/entitlements/{entitlementId}/play` | `member` |
| List/create catalogue rewards | `GET/POST /admin/rewards` | `program-admin` |
| Redeem a points-priced reward | `POST /rewards/{rewardId}/redeem` | `member` |
| Validate a voucher | `POST /vouchers/validate` | `merchant` |

All paths above are relative to `/api/v1`. Mutating operations use the API's idempotency controls; provide an `Idempotency-Key` and preserve it when retrying the same request. Campaign updates/actions also require the current campaign version.

**Bulk upload is not implemented.** There is no campaign/coupon CSV upload or bulk-create endpoint. The available campaign, segment, assignment, and reward endpoints operate on one resource per request. A controlled client can call them sequentially, but it must retain returned IDs/versions, validate each row, use idempotency keys, respect dependencies (segment → member assignment → campaign → approval), and report row-level failures. Do not write directly to PostgreSQL to bypass the API.

Bulk coupon upload is additionally blocked by the missing coupon campaign-outcome/fulfillment integration. Before adding bulk import, define its file/API schema, all-or-nothing versus partial success behavior, dry-run validation, duplicate handling, per-row idempotency, authorization, audit, and recovery requirements.

## 9. Troubleshooting checklist

If a member cannot see a pending spin, verify in this order:

1. Campaign is approved and currently **LIVE**, not Draft, Scheduled, Paused, Ended, or Closed.
2. Event time is inside the qualification window and matches the configured trigger and conditions.
3. Member is assigned to an eligible segment; segment and campaign business units overlap.
4. Threshold and participation limits are satisfied; event/reference is valid and not a duplicate.
5. Event API response contains the expected entitlement/progress; member is signed in to the correct program.
6. For an existing entitlement, check its play expiry and whether it has already been completed.

Use the admin preview, campaign status, API response, and audit history to diagnose failures. Do not manually change campaign or entitlement rows.

## 10. Production boundary

The local demo's OIDC users, seeded campaign, event, odds, and voucher data are disposable fixtures. Before production activation, resolve the open BPCL integration and governance dependencies and the general release gates in [tasks.md](./tasks.md). This SOP does not certify security, compliance, or production readiness.
