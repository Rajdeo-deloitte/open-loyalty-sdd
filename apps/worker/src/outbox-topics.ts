const supportedTopics = new Set([
  'loyalty.event.accepted',
  'gamification.entitlement.created',
  'gamification.outcome.recorded',
]);

export function isSupportedOutboxTopic(topic: string): boolean {
  return supportedTopics.has(topic);
}
