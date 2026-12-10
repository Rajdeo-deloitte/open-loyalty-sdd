import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { campaignMatches } from './rule-engine';

describe('campaignMatches', () => {
  it('evaluates nested attributes and decimal comparisons', () => {
    expect(campaignMatches(
      {
        all: [
          { path: 'amount', op: 'gte', value: 0.3 },
          { path: 'attributes.channel', op: 'in', value: ['web', 'store'] },
        ],
      },
      { amount: '0.30', attributes: { channel: 'store' } },
    )).toBe(true);
  });

  it('returns false when an allowed event fact is missing', () => {
    expect(campaignMatches(
      { all: [{ path: 'attributes.channel', op: 'eq', value: 'web' }] },
      { amount: '10.00', attributes: {} },
    )).toBe(false);
  });

  it('rejects condition paths outside the event allowlist', () => {
    expect(() => campaignMatches(
      { all: [{ path: 'member.email', op: 'eq', value: 'member@example.test' }] },
      {},
    )).toThrow(BadRequestException);
  });
});
