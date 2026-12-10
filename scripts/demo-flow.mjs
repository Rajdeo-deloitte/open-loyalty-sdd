const apiBaseUrl = process.env.API_BASE_URL ?? 'http://localhost:4000/api/v1';
const issuer = process.env.OIDC_ISSUER ?? 'http://localhost:8080/realms/open-loyalty-demo';
const timestamp = new Date().toISOString();
const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const requestIds = [];

async function getAccessToken(username, password) {
  const body = new URLSearchParams({
    client_id: 'loyalty-demo-cli',
    grant_type: 'password',
    username,
    password,
  });
  const response = await fetch(`${issuer}/protocol/openid-connect/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!response.ok) throw new Error(`Could not authenticate demo role ${username} (${response.status})`);
  const result = await response.json();
  if (typeof result.access_token !== 'string') throw new Error(`Identity provider returned no access token for ${username}`);
  return result.access_token;
}

async function apiRequest(step, token, path, { method = 'GET', body, idempotencyKey } = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const requestId = response.headers.get('x-request-id');
  if (requestId) requestIds.push({ step, requestId });
  if (!response.ok) {
    const details = await response.text();
    throw new Error(`${step} failed with HTTP ${response.status}: ${details}`);
  }
  return response.status === 204 ? null : response.json();
}

async function verifyMemberRoleDenied(step, token, path) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const requestId = response.headers.get('x-request-id');
  if (requestId) requestIds.push({ step, requestId });
  if (response.status !== 403) throw new Error(`${step} expected HTTP 403, received HTTP ${response.status}`);
  report(step, 'HTTP 403');
}

async function attemptPlay(token, path, idempotencyKey) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'idempotency-key': idempotencyKey,
    },
  });
  const requestId = response.headers.get('x-request-id');
  if (requestId) requestIds.push({ step: 'Competing gamification play', requestId });
  const body = await response.json();
  return { idempotencyKey, status: response.status, body };
}

function report(step, detail) {
  console.log(`PASS ${step}${detail ? ` — ${detail}` : ''}`);
}

async function main() {
  const memberToken = await getAccessToken('demo-member', 'DemoMember-Only-123!');
  const integrationToken = await getAccessToken('demo-integration', 'DemoIntegration-Only-123!');
  const adminToken = await getAccessToken('demo-admin', 'DemoAdmin-Only-123!');
  const merchantToken = await getAccessToken('demo-merchant', 'DemoMerchant-Only-123!');

  const member = await apiRequest('Verify demo member enrollment', memberToken, '/members/me');
  if (!member.id || member.status !== 'ACTIVE') throw new Error('Seeded demo member is not active');
  report('Verify demo member enrollment', `member ${member.id}`);
  await verifyMemberRoleDenied('Verify member admin-role denial', memberToken, '/admin/program');
  await verifyMemberRoleDenied(
    'Verify member gamification-admin denial',
    memberToken,
    '/admin/gamification/campaigns',
  );

  const eventKey = `demo-event-${runId}`;
  const eventBody = {
    memberExternalId: 'demo-member-001',
    eventType: 'order.completed',
    occurredAt: timestamp,
    amount: '1.00',
    currency: 'USD',
    referenceId: `demo-order-${runId}`,
    attributes: { channel: 'local-demo' },
  };
  const event = await apiRequest('Award points for an order', integrationToken, '/events', {
    method: 'POST',
    idempotencyKey: eventKey,
    body: eventBody,
  });
  if (event.pointsAwarded < 1) throw new Error('The demo order did not earn points');
  report('Award points for an order', `${event.pointsAwarded} points`);
  const eventRetry = await apiRequest('Retry the same event idempotently', integrationToken, '/events', {
    method: 'POST',
    idempotencyKey: eventKey,
    body: eventBody,
  });
  if (eventRetry.eventId !== event.eventId || eventRetry.newBalance !== event.newBalance) {
    throw new Error('Event retry did not return the original result');
  }
  report('Retry the same event idempotently', 'original result returned');

  const entitlement = event.gamificationEntitlements?.find((item) => item.status === 'PENDING');
  if (!entitlement) throw new Error('The qualifying event did not issue a pending gamification entitlement');
  report('Qualify member for Spin the Wheel', `entitlement ${entitlement.id}`);

  const activities = await apiRequest('Load Rewards Hub activities', memberToken, '/gamification/me/activities');
  const pendingActivity = activities.activities.find((item) => item.id === entitlement.id && item.status === 'PENDING');
  if (!pendingActivity) throw new Error('Qualified entitlement is missing from member activities');
  report('Load Rewards Hub activities', 'pending entitlement visible');

  const memberBeforePlay = await apiRequest('Read wallet before play', memberToken, '/members/me');
  const playPath = `/gamification/me/entitlements/${entitlement.id}/play`;
  const attempts = await Promise.all([
    attemptPlay(memberToken, playPath, `demo-game-play-a-${runId}`),
    attemptPlay(memberToken, playPath, `demo-game-play-b-${runId}`),
  ]);
  const successfulAttempts = attempts.filter((attempt) => attempt.status === 200);
  const rejectedAttempts = attempts.filter((attempt) => attempt.status === 409);
  if (successfulAttempts.length !== 1 || rejectedAttempts.length !== 1) {
    throw new Error('Competing play requests did not produce exactly one saved outcome');
  }
  const winningAttempt = successfulAttempts[0];
  if (!winningAttempt) throw new Error('No competing play request produced an outcome');
  const playKey = winningAttempt.idempotencyKey;
  const gameResult = winningAttempt.body;
  if (
    gameResult.entitlementId !== entitlement.id
    || gameResult.status !== 'COMPLETED'
    || !['POINTS', 'NO_PRIZE'].includes(gameResult.outcome?.type)
  ) {
    throw new Error('Gamification play returned an unexpected outcome');
  }
  report('Play the qualified activity', `${gameResult.outcome.type}: ${gameResult.outcome.label}`);
  report('Reject competing play key', 'HTTP 409; only one draw persisted');

  const gameRetry = await apiRequest('Retry the same play idempotently', memberToken, playPath, {
    method: 'POST',
    idempotencyKey: playKey,
  });
  if (
    gameRetry.entitlementId !== gameResult.entitlementId
    || gameRetry.outcome?.type !== gameResult.outcome?.type
    || gameRetry.outcome?.label !== gameResult.outcome?.label
    || gameRetry.playedAt !== gameResult.playedAt
  ) {
    throw new Error('Play retry did not return the saved outcome');
  }
  report('Retry the same play idempotently', 'original outcome returned');

  const gameHistory = await apiRequest('Verify gamification history', memberToken, '/gamification/me/history');
  const savedActivity = gameHistory.find((item) => item.id === entitlement.id);
  if (
    !savedActivity
    || savedActivity.status !== 'COMPLETED'
    || savedActivity.outcome?.label !== gameResult.outcome.label
  ) {
    throw new Error('Gamification history does not contain the saved outcome');
  }
  report('Verify gamification history', 'completed outcome persisted');

  const memberAfterPlay = await apiRequest('Read wallet after play', memberToken, '/members/me');
  const walletDelta = memberAfterPlay.wallet.availableBalance - memberBeforePlay.wallet.availableBalance;
  const ledgerAfterPlay = await apiRequest('Verify gamification ledger', memberToken, '/members/me/ledger');
  if (gameResult.outcome.type === 'POINTS') {
    if (
      walletDelta !== gameResult.outcome.pointsAwarded
      || !ledgerAfterPlay.items.some((entry) =>
        entry.type === 'EARN'
        && entry.direction === 'CREDIT'
        && entry.amount === gameResult.outcome.pointsAwarded
        && new Date(entry.createdAt).getTime() >= new Date(gameResult.playedAt).getTime() - 1000,
      )
    ) {
      throw new Error('Point outcome was not reflected in the wallet and earning ledger');
    }
    report('Verify gamification ledger', `${gameResult.outcome.pointsAwarded} points credited once`);
  } else {
    if (walletDelta !== 0) throw new Error('A no-prize outcome unexpectedly changed the wallet balance');
    report('Verify gamification ledger', 'no-prize outcome did not change points');
  }

  const reward = await apiRequest('Create a single-use demo reward', adminToken, '/admin/rewards', {
    method: 'POST',
    idempotencyKey: `demo-reward-${runId}`,
    body: {
      title: `Demo reward ${runId}`,
      description: 'Disposable local demo reward',
      pointsCost: 25,
      stockCount: 1,
      voucherCodePrefix: 'DEMO',
      voucherExpiryDays: 30,
    },
  });
  report('Create a single-use demo reward', reward.title);

  const availableRewards = await apiRequest('Read member reward catalog', memberToken, '/rewards');
  const catalogReward = availableRewards.find((item) => item.id === reward.id);
  if (!catalogReward) throw new Error('Created demo reward is not visible in the member catalog');

  const redemption = await apiRequest('Redeem reward', memberToken, `/rewards/${reward.id}/redeem`, {
    method: 'POST',
    idempotencyKey: `demo-redemption-${runId}`,
  });
  if (typeof redemption.voucherCode !== 'string' || redemption.pointsSpent !== 25) {
    throw new Error('Reward redemption returned an unexpected result');
  }
  report('Redeem reward', `${redemption.pointsSpent} points spent`);
  const redemptionRetry = await apiRequest('Retry the same redemption idempotently', memberToken, `/rewards/${reward.id}/redeem`, {
    method: 'POST',
    idempotencyKey: `demo-redemption-${runId}`,
  });
  if (redemptionRetry.voucherCode !== redemption.voucherCode || redemptionRetry.newBalance !== redemption.newBalance) {
    throw new Error('Redemption retry did not return the original result');
  }
  report('Retry the same redemption idempotently', 'original voucher returned');

  const validation = await apiRequest('Validate voucher at point of sale', merchantToken, '/vouchers/validate', {
    method: 'POST',
    idempotencyKey: `demo-voucher-${runId}`,
    body: { code: redemption.voucherCode },
  });
  if (validation.valid !== true || validation.status !== 'REDEEMED') {
    throw new Error('POS voucher validation returned an unexpected result');
  }
  report('Validate voucher at point of sale', 'valid and redeemed');

  const ledger = await apiRequest('Verify member ledger', memberToken, '/members/me/ledger');
  if (!ledger.items.some((entry) => entry.type === 'EARN') || !ledger.items.some((entry) => entry.type === 'BURN')) {
    throw new Error('Member ledger does not contain both earning and redemption entries');
  }
  report('Verify member ledger', 'earning and redemption entries persisted');

  console.log(`Voucher outcome: ${validation.status}`);
  for (const { step, requestId } of requestIds) console.log(`Request ID (${step}): ${requestId}`);
}

main().catch((error) => {
  console.error(`Demo flow failed: ${error instanceof Error ? error.message : 'Unexpected error'}`);
  process.exitCode = 1;
});
