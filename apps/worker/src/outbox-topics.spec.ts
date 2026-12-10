import assert from 'node:assert/strict';
import test from 'node:test';
import { isSupportedOutboxTopic } from './outbox-topics';

test('accepts loyalty and gamification outbox topics', () => {
  assert.equal(isSupportedOutboxTopic('loyalty.event.accepted'), true);
  assert.equal(isSupportedOutboxTopic('gamification.entitlement.created'), true);
  assert.equal(isSupportedOutboxTopic('gamification.outcome.recorded'), true);
});

test('rejects unknown outbox topics', () => {
  assert.equal(isSupportedOutboxTopic('unknown.topic'), false);
});
