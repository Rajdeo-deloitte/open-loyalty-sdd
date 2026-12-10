import { BadRequestException } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { GamificationPrizeDto } from './gamification.dto';

interface PrizeDefinition {
  outcomeType: 'POINTS' | 'NO_PRIZE';
  pointsAmount?: number | null;
  weightBasisPoints: number;
}

export function validatePrizeDistribution(prizes: readonly PrizeDefinition[]): void {
  if (prizes.length < 2 || prizes.reduce((total, prize) => total + prize.weightBasisPoints, 0) !== 10_000) {
    throw new BadRequestException({
      code: 'INVALID_PRIZE_DISTRIBUTION',
      message: 'Campaign outcome weights must be positive and total exactly 10,000 basis points',
    });
  }
  for (const prize of prizes) {
    if (prize.outcomeType === 'POINTS'
      && (prize.pointsAmount === undefined || prize.pointsAmount === null || !Number.isInteger(prize.pointsAmount) || prize.pointsAmount < 1)) {
      throw new BadRequestException({
        code: 'INVALID_PRIZE_CONFIGURATION',
        message: 'Point outcomes require a positive integer pointsAmount',
      });
    }
    if (prize.outcomeType === 'NO_PRIZE' && prize.pointsAmount != null) {
      throw new BadRequestException({
        code: 'INVALID_PRIZE_CONFIGURATION',
        message: 'No-prize outcomes cannot include pointsAmount',
      });
    }
  }
}

export function secureDrawBucket(): number {
  return randomInt(10_000);
}

export function selectPrize<T extends Pick<GamificationPrizeDto, 'weightBasisPoints'>>(
  prizes: readonly T[],
  drawBucket: number,
): T {
  if (!Number.isInteger(drawBucket) || drawBucket < 0 || drawBucket >= 10_000) {
    throw new RangeError('drawBucket must be an integer from 0 to 9999');
  }
  let boundary = 0;
  for (const prize of prizes) {
    boundary += prize.weightBasisPoints;
    if (drawBucket < boundary) return prize;
  }
  throw new RangeError('Prize weights do not cover the draw bucket');
}
