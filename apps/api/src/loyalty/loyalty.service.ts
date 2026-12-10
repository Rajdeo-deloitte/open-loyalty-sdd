import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  CampaignRewardType,
  LedgerDirection,
  LedgerEntryType,
  MemberStatus,
  Prisma,
  ProgramStatus,
} from '@prisma/client';
import Decimal from 'decimal.js';
import { createHash, randomUUID } from 'node:crypto';
import { AuthenticatedPrincipal } from '../auth/principal';
import { EnrollMemberDto, EventIngestionDto } from '../common/dto';
import { IdempotencyService } from '../common/idempotency.service';
import { PrismaService } from '../common/prisma.service';
import { campaignMatches } from './rule-engine';
import { GamificationService } from '../gamification/gamification.service';

type Tx = Prisma.TransactionClient;

interface EventResponse {
  eventId: string;
  pointsAwarded: number;
  newBalance: number;
  matchedCampaigns: string[];
  gamificationEntitlements: Array<Record<string, unknown>>;
}

@Injectable()
export class LoyaltyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly gamification: GamificationService,
  ) {}

  async enrollMember(
    principal: AuthenticatedPrincipal,
    key: string | undefined,
    input: EnrollMemberDto,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    if (!input.externalId?.trim() && !input.email?.trim()) {
      throw new BadRequestException({ code: 'MEMBER_IDENTITY_REQUIRED', message: 'Provide an external ID or email' });
    }

    return this.idempotency.execute(
      { programId: principal.programId, principalId: principal.sub, operation: 'member.enroll' },
      key,
      input,
      async (tx) => {
        await this.assertProgramActive(tx, principal.programId);
        const baseTier = await tx.tier.findFirst({
          where: { programId: principal.programId, minPointsThreshold: 0 },
          orderBy: [{ minPointsThreshold: 'asc' }, { id: 'asc' }],
        });
        if (!baseTier) {
          throw new ConflictException({ code: 'BASE_TIER_MISSING', message: 'The program does not have a base tier' });
        }
        try {
          const member = await tx.member.create({
            data: {
              programId: principal.programId,
              externalId: input.externalId?.trim() || null,
              email: input.email?.trim().toLowerCase() || null,
              phone: input.phone?.trim() || null,
              loyaltyCardCode: `CARD-${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`,
              tierId: baseTier.id,
              wallet: { create: {} },
            },
            include: { wallet: true, tier: true },
          });
          return {
            status: 201,
            body: {
              id: member.id,
              email: member.email,
              status: member.status,
              tier: member.tier?.name ?? baseTier.name,
              wallet: { availableBalance: member.wallet?.availableBalance ?? 0 },
            },
          };
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            throw new ConflictException({ code: 'MEMBER_ALREADY_EXISTS', message: 'A member with this program identity already exists' });
          }
          throw error;
        }
      },
    );
  }

  async memberSelf(principal: AuthenticatedPrincipal): Promise<Record<string, unknown>> {
    const member = await this.prisma.member.findFirst({
      where: { programId: principal.programId, authSubject: principal.sub },
      include: { wallet: true, tier: true },
    });
    if (!member) throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member was not found' });
    const tiers = await this.prisma.tier.findMany({
      where: { programId: principal.programId },
      orderBy: [{ minPointsThreshold: 'asc' }, { id: 'asc' }],
    });
    const currentPoints = await this.qualifyingPoints(this.prisma, member.id, principal.programId, member.tier?.evaluationWindowDays ?? 365, new Date());
    const nextTier = tiers.find((tier) => tier.minPointsThreshold > currentPoints);
    return {
      id: member.id,
      email: member.email,
      phone: member.phone,
      loyaltyCardCode: member.loyaltyCardCode,
      status: member.status,
      tier: member.tier ? { name: member.tier.name, earnMultiplier: member.tier.earnMultiplier.toString() } : null,
      tierProgress: {
        qualifyingPoints: currentPoints,
        nextTier: nextTier?.name ?? null,
        pointsToNextTier: nextTier ? Math.max(0, nextTier.minPointsThreshold - currentPoints) : 0,
      },
      wallet: member.wallet ? {
        availableBalance: member.wallet.availableBalance,
        pendingBalance: member.wallet.pendingBalance,
        lifetimeEarned: member.wallet.lifetimeEarned,
        lifetimeSpent: member.wallet.lifetimeSpent,
      } : null,
    };
  }

  async listMembers(principal: AuthenticatedPrincipal, cursor?: string): Promise<Record<string, unknown>> {
    const records = await this.prisma.member.findMany({
      where: { programId: principal.programId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 51,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: { wallet: true, tier: true },
    });
    const hasMore = records.length > 50;
    const page = records.slice(0, 50);
    return {
      items: page.map((member) => ({
        id: member.id,
        externalId: member.externalId,
        email: member.email,
        status: member.status,
        tier: member.tier?.name ?? null,
        availableBalance: member.wallet?.availableBalance ?? 0,
      })),
      nextCursor: hasMore ? page.at(-1)?.id ?? null : null,
    };
  }

  async getMember(principal: AuthenticatedPrincipal, memberId: string): Promise<Record<string, unknown>> {
    const member = await this.prisma.member.findFirst({
      where: { id: memberId, programId: principal.programId },
      include: { wallet: true, tier: true },
    });
    if (!member) throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member was not found' });
    return {
      id: member.id,
      externalId: member.externalId,
      email: member.email,
      phone: member.phone,
      status: member.status,
      tier: member.tier?.name ?? null,
      wallet: member.wallet ? {
        availableBalance: member.wallet.availableBalance,
        pendingBalance: member.wallet.pendingBalance,
        lifetimeEarned: member.wallet.lifetimeEarned,
        lifetimeSpent: member.wallet.lifetimeSpent,
      } : null,
    };
  }

  async ledger(
    programId: string,
    memberId: string,
    cursor?: string,
  ): Promise<Record<string, unknown>> {
    const member = await this.prisma.member.findFirst({ where: { id: memberId, programId }, include: { wallet: true } });
    if (!member?.wallet) throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member was not found' });
    const entries = await this.prisma.ledgerEntry.findMany({
      where: { programId, walletId: member.wallet.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 51,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const hasMore = entries.length > 50;
    const page = entries.slice(0, 50);
    return {
      items: page.map((entry) => ({
        id: entry.id,
        type: entry.type,
        direction: entry.direction,
        amount: entry.amount,
        createdAt: entry.createdAt.toISOString(),
        expiresAt: entry.expiresAt?.toISOString() ?? null,
        reason: entry.reason,
      })),
      nextCursor: hasMore ? page.at(-1)?.id ?? null : null,
    };
  }

  async memberLedger(
    principal: AuthenticatedPrincipal,
    cursor?: string,
  ): Promise<Record<string, unknown>> {
    const member = await this.prisma.member.findFirst({
      where: { programId: principal.programId, authSubject: principal.sub },
      select: { id: true },
    });
    if (!member) throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member was not found' });
    return this.ledger(principal.programId, member.id, cursor);
  }

  async ingestEvent(
    principal: AuthenticatedPrincipal,
    key: string | undefined,
    input: EventIngestionDto,
  ): Promise<{ status: number; body: EventResponse }> {
    const occurredAt = new Date(input.occurredAt);
    if (!Number.isFinite(occurredAt.getTime())) {
      throw new BadRequestException({ code: 'INVALID_EVENT_TIME', message: 'occurredAt must be a valid timestamp' });
    }
    if (occurredAt.getTime() > Date.now() + 300_000) {
      throw new UnprocessableEntityException({ code: 'EVENT_TIME_IN_FUTURE', message: 'occurredAt cannot be more than five minutes in the future' });
    }
    if (!input.memberId && !input.memberExternalId) {
      throw new BadRequestException({ code: 'MEMBER_IDENTITY_REQUIRED', message: 'Provide memberId or memberExternalId' });
    }
    if (Buffer.byteLength(JSON.stringify(input.attributes ?? {}), 'utf8') > 8192) {
      throw new BadRequestException({ code: 'EVENT_ATTRIBUTES_TOO_LARGE', message: 'Event attributes exceed the 8 KB limit' });
    }
    this.validateCurrencyPrecision(input.amount, input.currency);

    return this.idempotency.execute(
      { programId: principal.programId, principalId: principal.sub, operation: 'event.ingest' },
      key,
      input,
      async (tx) => this.ingestEventTransaction(tx, principal, input, occurredAt),
    );
  }

  private async ingestEventTransaction(
    tx: Tx,
    principal: AuthenticatedPrincipal,
    input: EventIngestionDto,
    occurredAt: Date,
  ): Promise<{ status: number; body: EventResponse }> {
    await this.assertProgramActive(tx, principal.programId);
    const member = await tx.member.findFirst({
      where: {
        programId: principal.programId,
        status: MemberStatus.ACTIVE,
        ...(input.memberId ? { id: input.memberId } : { externalId: input.memberExternalId! }),
      },
      include: { wallet: true, tier: true },
    });
    if (!member?.wallet) throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Active member was not found' });
    await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Wallet"
      WHERE id = ${member.wallet.id} AND "programId" = ${principal.programId}
      FOR UPDATE
    `;
    const lockedMember = await tx.member.findFirstOrThrow({
      where: { id: member.id, programId: principal.programId, status: MemberStatus.ACTIVE },
      include: { wallet: true, tier: true },
    });
    const lockedWallet = lockedMember.wallet;
    if (!lockedWallet) throw new ConflictException({ code: 'WALLET_MISSING', message: 'Member wallet is unavailable' });
    const canonicalHash = createHash('sha256')
      .update(JSON.stringify({
        memberId: member.id,
        eventType: input.eventType,
        occurredAt: occurredAt.toISOString(),
        amount: input.amount,
        currency: input.currency,
        referenceId: input.referenceId,
        attributes: input.attributes ?? {},
      }))
      .digest('hex');
    const duplicate = await tx.eventReceipt.findUnique({
      where: {
        programId_sourceClient_referenceId: {
          programId: principal.programId,
          sourceClient: principal.sub,
          referenceId: input.referenceId,
        },
      },
    });
    if (duplicate) {
      if (duplicate.canonicalHash !== canonicalHash) {
        throw new ConflictException({ code: 'EVENT_REFERENCE_REUSED', message: 'This source reference was already used with different event data' });
      }
      const saved = duplicate.result as EventResponse | null;
      if (saved) return { status: 201, body: saved };
      throw new ConflictException({ code: 'EVENT_RESULT_UNAVAILABLE', message: 'The original event result is unavailable' });
    }

    const program = await tx.program.findUnique({ where: { id: principal.programId } });
    if (!program) throw new NotFoundException({ code: 'PROGRAM_NOT_FOUND', message: 'Program was not found' });
    const rate = await tx.currencyRate.findFirst({
      where: {
        programId: principal.programId,
        currency: input.currency,
        effectiveFrom: { lte: occurredAt },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: occurredAt } }],
      },
      orderBy: { effectiveFrom: 'desc' },
    });
    if (!rate) {
      throw new UnprocessableEntityException({ code: 'CURRENCY_RATE_UNAVAILABLE', message: 'No currency rate exists for this event time' });
    }
    const campaigns = await tx.campaign.findMany({
      where: {
        programId: principal.programId,
        triggerEvent: input.eventType,
        isActive: true,
        activeFrom: { lte: occurredAt },
        OR: [{ activeTo: null }, { activeTo: { gt: occurredAt } }],
      },
      orderBy: [{ priority: 'desc' }, { id: 'asc' }],
    });
    const eventFacts = {
      eventType: input.eventType,
      amount: input.amount,
      currency: input.currency,
      attributes: input.attributes ?? {},
    };
    const matched = campaigns.filter((campaign) => campaignMatches(campaign.conditionsJson, eventFacts));
    const stackable = matched.filter((campaign) => campaign.stackable);
    const nonStackable = matched.filter((campaign) => !campaign.stackable)
      .sort((left, right) => right.priority - left.priority || left.id.localeCompare(right.id));
    const applied = [...stackable, ...nonStackable.slice(0, 1)];
    const tier = lockedMember.tier ?? await tx.tier.findFirst({
      where: { programId: principal.programId, minPointsThreshold: 0 },
      orderBy: { minPointsThreshold: 'asc' },
    });
    const tierMultiplier = new Decimal(tier?.earnMultiplier.toString() ?? '1');
    const basePoints = new Decimal(input.amount).mul(rate.pointsPerUnit.toString());

    const event = await tx.eventReceipt.create({
      data: {
        programId: principal.programId,
        memberId: member.id,
        sourceClient: principal.sub,
        referenceId: input.referenceId,
        eventType: input.eventType,
        occurredAt,
        amount: new Prisma.Decimal(input.amount),
        currency: input.currency,
        attributes: (input.attributes ?? {}) as Prisma.InputJsonValue,
        canonicalHash,
        rateSnapshot: rate.pointsPerUnit,
      },
    });

    const now = new Date();
    const expiry = new Date(occurredAt.getTime() + program.defaultExpirationDays * 86_400_000);
    let pointsAwarded = 0;
    let availableDelta = 0;
    for (const campaign of applied) {
      let rawAward: Decimal;
      switch (campaign.rewardType) {
        case CampaignRewardType.FIXED:
          rawAward = new Decimal(campaign.rewardValue.toString());
          break;
        case CampaignRewardType.MULTIPLIER:
          rawAward = basePoints.mul(campaign.rewardValue.toString());
          break;
        case CampaignRewardType.PERCENTAGE:
          rawAward = basePoints.mul(campaign.rewardValue.toString()).div(100);
          break;
      }
      let finalAward = rawAward.mul(tierMultiplier);
      if (campaign.maxAwardPoints !== null) finalAward = Decimal.min(finalAward, campaign.maxAwardPoints);
      const points = finalAward.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
      if (points <= 0) continue;

      const earnEntry = await tx.ledgerEntry.create({
        data: {
          programId: principal.programId,
          walletId: lockedWallet.id,
          eventId: event.id,
          type: LedgerEntryType.EARN,
          direction: LedgerDirection.CREDIT,
          amount: points,
          remainingAmount: expiry > now ? points : 0,
          expiresAt: expiry,
          sourceOperation: `event:${event.id}:campaign:${campaign.id}`,
          metadata: {
            campaignId: campaign.id,
            campaignName: campaign.name,
            tierId: tier?.id ?? null,
            tierMultiplier: tierMultiplier.toString(),
            ruleVersion: campaign.version,
          },
        },
      });
      if (expiry > now) {
        availableDelta += points;
      } else {
        const expirationEntry = await tx.ledgerEntry.create({
          data: {
            programId: principal.programId,
            walletId: lockedWallet.id,
            eventId: event.id,
            type: LedgerEntryType.EXPIRE,
            direction: LedgerDirection.DEBIT,
            amount: points,
            sourceOperation: `expire:${earnEntry.id}`,
            reason: 'Points were already expired when the backdated event was processed',
          },
        });
        await tx.burnAllocation.create({
          data: {
            programId: principal.programId,
            debitEntryId: expirationEntry.id,
            earningEntryId: earnEntry.id,
            amount: points,
          },
        });
      }
      pointsAwarded += points;
    }

    await tx.wallet.update({
      where: { id: lockedWallet.id },
      data: {
        availableBalance: { increment: availableDelta },
        lifetimeEarned: { increment: pointsAwarded },
      },
    });
    const wallet = await tx.wallet.findUniqueOrThrow({ where: { id: lockedWallet.id } });
    const gamificationEntitlements = await this.gamification.qualifyEvent(tx, {
      id: event.id,
      programId: event.programId,
      memberId: event.memberId,
      eventType: event.eventType,
      occurredAt: event.occurredAt,
      amount: event.amount.toString(),
      currency: event.currency,
      attributes: event.attributes,
    });
    const result: EventResponse = {
      eventId: event.id,
      pointsAwarded,
      newBalance: wallet.availableBalance,
      matchedCampaigns: applied.map((campaign) => campaign.name),
      gamificationEntitlements,
    };
    await tx.eventReceipt.update({
      where: { id: event.id },
      data: {
        pointsAwarded,
        result: result as unknown as Prisma.InputJsonValue,
      },
    });
    await this.recalculateTier(tx, principal.programId, member.id, lockedMember.tierId, now);
    await tx.outboxMessage.create({
      data: {
        programId: principal.programId,
        topic: 'loyalty.event.accepted',
        payload: { eventId: event.id },
      },
    });
    return { status: 201, body: result };
  }

  async qualifyingPoints(
    tx: Tx | PrismaService,
    memberId: string,
    programId: string,
    windowDays: number,
    at: Date,
  ): Promise<number> {
    const start = new Date(at.getTime() - windowDays * 86_400_000);
    const aggregate = await tx.ledgerEntry.aggregate({
      where: {
        programId,
        type: LedgerEntryType.EARN,
        direction: LedgerDirection.CREDIT,
        wallet: { memberId },
        createdAt: { gte: start, lte: at },
      },
      _sum: { amount: true },
    });
    return aggregate._sum.amount ?? 0;
  }

  private async recalculateTier(
    tx: Tx,
    programId: string,
    memberId: string,
    oldTierId: string | null,
    at: Date,
  ): Promise<void> {
    const tiers = await tx.tier.findMany({
      where: { programId },
      orderBy: [{ minPointsThreshold: 'desc' }, { id: 'asc' }],
    });
    let nextTierId: string | null = null;
    for (const tier of tiers) {
      const points = await this.qualifyingPoints(tx, memberId, programId, tier.evaluationWindowDays, at);
      if (points >= tier.minPointsThreshold) {
        nextTierId = tier.id;
        break;
      }
    }
    if (!nextTierId || nextTierId === oldTierId) return;
    await tx.member.update({ where: { id: memberId }, data: { tierId: nextTierId } });
    await tx.auditRecord.create({
      data: {
        programId,
        actorSubject: 'system:tier-evaluation',
        action: 'member.tier.changed',
        targetType: 'Member',
        targetId: memberId,
        metadata: { fromTierId: oldTierId, toTierId: nextTierId },
      },
    });
  }

  private async assertProgramActive(tx: Tx, programId: string): Promise<void> {
    const program = await tx.program.findUnique({ where: { id: programId }, select: { status: true } });
    if (!program) throw new NotFoundException({ code: 'PROGRAM_NOT_FOUND', message: 'Program was not found' });
    if (program.status !== ProgramStatus.ACTIVE) {
      throw new ConflictException({ code: 'PROGRAM_SUSPENDED', message: 'Program is suspended' });
    }
  }

  private validateCurrencyPrecision(amount: string, currency: string): void {
    let fractionDigits: number;
    try {
      fractionDigits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
    } catch {
      throw new BadRequestException({ code: 'INVALID_CURRENCY', message: 'currency must be a supported ISO 4217 code' });
    }
    const amountFractionDigits = amount.split('.')[1]?.length ?? 0;
    if (amountFractionDigits > fractionDigits) {
      throw new BadRequestException({ code: 'INVALID_AMOUNT_PRECISION', message: 'amount has more fractional digits than the currency supports' });
    }
  }
}
