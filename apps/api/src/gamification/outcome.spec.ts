import { describe, expect, it } from 'vitest';
import { validatePrizeDistribution } from './outcome';
import { selectPrize } from './outcome';

const prizes = [
  { label: 'No prize', outcomeType: 'NO_PRIZE' as const, weightBasisPoints: 7000 },
  { label: 'Points', outcomeType: 'POINTS' as const, pointsAmount: 25, weightBasisPoints: 3000 },
];

describe('gamification outcome distribution', () => {
  it('requires an explicit valid distribution and valid prize payloads', () => {
    expect(() => validatePrizeDistribution(prizes)).not.toThrow();
    expect(() => validatePrizeDistribution([
      { ...prizes[0]!, pointsAmount: null },
      prizes[1]!,
    ])).not.toThrow();
    expect(() => validatePrizeDistribution([{ ...prizes[0]!, weightBasisPoints: 6999 }, prizes[1]!])).toThrow();
    expect(() => validatePrizeDistribution([{ ...prizes[0]!, pointsAmount: 1 }, prizes[1]!])).toThrow();
    expect(() => validatePrizeDistribution([
      { outcomeType: 'POINTS', weightBasisPoints: 3000 },
      prizes[0]!,
    ])).toThrow();
  });

  it('selects by server-generated bucket boundaries', () => {
    expect(selectPrize(prizes, 0)?.label).toBe('No prize');
    expect(selectPrize(prizes, 6999)?.label).toBe('No prize');
    expect(selectPrize(prizes, 7000)?.label).toBe('Points');
    expect(selectPrize(prizes, 9999)?.label).toBe('Points');
    expect(() => selectPrize(prizes, 10_000)).toThrow(RangeError);
  });
});
