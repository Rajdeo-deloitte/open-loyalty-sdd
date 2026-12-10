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
  Prisma,
  ProgramStatus,
} from '@prisma/client';
import Decimal from 'decimal.js';
import { randomUUID } from 'node:crypto';
import { AuthenticatedPrincipal } from '../auth/principal';
import {
  CampaignTestDto,
  CreateCampaignDto,
  CreateTierDto,
  ProgramPatchDto,
  UpdateCampaignDto,
  UpdateTierDto,
  WalletAdjustmentDto,
} from '../common/dto';
import { IdempotencyService } from '../common/idempotency.service';
import { PrismaService } from '../common/prisma.service';
import { campaignMatches, validateCampaignConditions } from '../loyalty/rule-engine';

type Tx = Prisma.TransactionClient;

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  async getProgram(programId: string): Promise<Record<string, unknown>> {
    const program = await this.prisma.program.findUnique({
      where: { id: programId },
      include: { currencyRates: { orderBy: [{ currency: 'asc' }, { effectiveFrom: 'desc' }] } },
    });
    if (!program) throw new NotFoundException({ code: 'PROGRAM_NOT_FOUND', message: 'Program was not found' });
    return {
      id: program.id,
      name: program.name,
      currencyName: program.currencyName,
      defaultExpirationDays: program.defaultExpirationDays,
      timezone: program.timezone,
      status: program.status,
      currencyRates: program.currencyRates.map((rate) => ({
        currency: rate.currency,
        pointsPerUnit: rate.pointsPerUnit.toString(),
        effectiveFrom: rate.effectiveFrom.toISOString(),
        effectiveTo: rate.effectiveTo?.toISOString() ?? null,
      })),
    };
  }

  async patchProgram(
    principal: AuthenticatedPrincipal,
    key: string | undefined,
    input: ProgramPatchDto,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    return this.idempotency.execute(
      { programId: principal.programId, principalId: principal.sub, operation: 'program.patch' },
      key,
      input,
      async (tx) => {
        const updated = await tx.program.update({
          where: { id: principal.programId },
          data: input,
        });
        await tx.auditRecord.create({
          data: {
            programId: principal.programId,
            actorSubject: principal.sub,
            action: 'program.updated',
            targetType: 'Program',
            targetId: updated.id,
            metadata: input as Prisma.InputJsonValue,
          },
        });
        return {
          status: 200,
          body: {
            id: updated.id,
            name: updated.name,
            currencyName: updated.currencyName,
            defaultExpirationDays: updated.defaultExpirationDays,
            timezone: updated.timezone,
          },
        };
      },
    );
  }

  async listCampaigns(programId: string): Promise<Array<Record<string, unknown>>> {
    const campaigns = await this.prisma.campaign.findMany({
      where: { programId },
      orderBy: [{ priority: 'desc' }, { name: 'asc' }],
    });
    return campaigns.map((campaign) => ({
      id: campaign.id,
      name: campaign.name,
      triggerEvent: campaign.triggerEvent,
      conditionsJson: campaign.conditionsJson,
      rewardType: campaign.rewardType,
      rewardValue: campaign.rewardValue.toString(),
      maxAwardPoints: campaign.maxAwardPoints,
      priority: campaign.priority,
      stackable: campaign.stackable,
      activeFrom: campaign.activeFrom.toISOString(),
      activeTo: campaign.activeTo?.toISOString() ?? null,
      isActive: campaign.isActive,
      version: campaign.version,
    }));
  }

  async createCampaign(
    principal: AuthenticatedPrincipal,
    key: string | undefined,
    input: CreateCampaignDto,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    validateCampaignConditions(input.conditionsJson);
    this.validateCampaignDates(input.activeFrom, input.activeTo);
    return this.idempotency.execute(
      { programId: principal.programId, principalId: principal.sub, operation: 'campaign.create' },
      key,
      input,
      async (tx) => {
        const campaign = await tx.campaign.create({
          data: {
            programId: principal.programId,
            name: input.name,
            triggerEvent: input.triggerEvent,
            conditionsJson: input.conditionsJson as Prisma.InputJsonValue,
            rewardType: input.rewardType as CampaignRewardType,
            rewardValue: new Prisma.Decimal(input.rewardValue),
            maxAwardPoints: input.maxAwardPoints ?? null,
            priority: input.priority ?? 0,
            stackable: input.stackable ?? true,
            activeFrom: input.activeFrom ? new Date(input.activeFrom) : new Date(),
            activeTo: input.activeTo ? new Date(input.activeTo) : null,
          },
        });
        await this.audit(tx, principal, 'campaign.created', 'Campaign', campaign.id);
        return { status: 201, body: { id: campaign.id, name: campaign.name, version: campaign.version } };
      },
    );
  }

  async updateCampaign(
    principal: AuthenticatedPrincipal,
    campaignId: string,
    key: string | undefined,
    input: UpdateCampaignDto,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const { version, ...changes } = input;
    if (changes.conditionsJson) validateCampaignConditions(changes.conditionsJson);
    this.validateCampaignDates(changes.activeFrom, changes.activeTo);
    return this.idempotency.execute(
      { programId: principal.programId, principalId: principal.sub, operation: `campaign.update:${campaignId}` },
      key,
      input,
      async (tx) => {
        const update: Prisma.CampaignUpdateManyMutationInput = {
          version: { increment: 1 },
          ...(changes.name !== undefined ? { name: changes.name } : {}),
          ...(changes.triggerEvent !== undefined ? { triggerEvent: changes.triggerEvent } : {}),
          ...(changes.conditionsJson !== undefined ? { conditionsJson: changes.conditionsJson as Prisma.InputJsonValue } : {}),
          ...(changes.rewardType !== undefined ? { rewardType: changes.rewardType as CampaignRewardType } : {}),
          ...(changes.rewardValue !== undefined ? { rewardValue: new Prisma.Decimal(changes.rewardValue) } : {}),
          ...(changes.maxAwardPoints !== undefined ? { maxAwardPoints: changes.maxAwardPoints } : {}),
          ...(changes.priority !== undefined ? { priority: changes.priority } : {}),
          ...(changes.stackable !== undefined ? { stackable: changes.stackable } : {}),
          ...(changes.activeFrom !== undefined ? { activeFrom: new Date(changes.activeFrom) } : {}),
          ...(changes.activeTo !== undefined ? { activeTo: changes.activeTo ? new Date(changes.activeTo) : null } : {}),
        };
        const result = await tx.campaign.updateMany({
          where: { id: campaignId, programId: principal.programId, version },
          data: update,
        });
        if (result.count !== 1) {
          const exists = await tx.campaign.findFirst({ where: { id: campaignId, programId: principal.programId }, select: { id: true } });
          if (!exists) throw new NotFoundException({ code: 'CAMPAIGN_NOT_FOUND', message: 'Campaign was not found' });
          throw new ConflictException({ code: 'STALE_VERSION', message: 'Campaign has changed; reload before updating' });
        }
        await this.audit(tx, principal, 'campaign.updated', 'Campaign', campaignId);
        const updated = await tx.campaign.findUniqueOrThrow({ where: { id: campaignId } });
        return { status: 200, body: { id: updated.id, name: updated.name, version: updated.version } };
      },
    );
  }

  async testCampaign(
    programId: string,
    campaignId: string,
    input: CampaignTestDto,
  ): Promise<Record<string, unknown>> {
    this.validateCurrencyPrecision(input.amount, input.currency);
    const campaign = await this.prisma.campaign.findFirst({ where: { id: campaignId, programId } });
    if (!campaign) throw new NotFoundException({ code: 'CAMPAIGN_NOT_FOUND', message: 'Campaign was not found' });
    const occurredAt = new Date(input.occurredAt);
    const rate = await this.prisma.currencyRate.findFirst({
      where: {
        programId,
        currency: input.currency,
        effectiveFrom: { lte: occurredAt },
        OR: [{ effectiveTo: null }, { effectiveTo: { gt: occurredAt } }],
      },
      orderBy: { effectiveFrom: 'desc' },
    });
    if (!rate) throw new UnprocessableEntityException({ code: 'CURRENCY_RATE_UNAVAILABLE', message: 'No rate exists for the sample event time' });
    const matches = campaignMatches(campaign.conditionsJson, {
      eventType: input.eventType,
      amount: input.amount,
      currency: input.currency,
      attributes: input.attributes ?? {},
    });
    let multiplier = new Decimal(1);
    if (input.memberId) {
      const member = await this.prisma.member.findFirst({
        where: { id: input.memberId, programId },
        include: { tier: true },
      });
      if (!member) throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member was not found' });
      if (member.tier) multiplier = new Decimal(member.tier.earnMultiplier.toString());
    }
    const base = new Decimal(input.amount).mul(rate.pointsPerUnit.toString());
    const raw = campaign.rewardType === CampaignRewardType.FIXED
      ? new Decimal(campaign.rewardValue.toString())
      : campaign.rewardType === CampaignRewardType.MULTIPLIER
        ? base.mul(campaign.rewardValue.toString())
        : base.mul(campaign.rewardValue.toString()).div(100);
    const capped = campaign.maxAwardPoints === null
      ? raw.mul(multiplier)
      : Decimal.min(raw.mul(multiplier), campaign.maxAwardPoints);
    return {
      matches,
      campaignId: campaign.id,
      calculatedPoints: matches ? capped.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber() : 0,
      sideEffects: false,
    };
  }

  async listTiers(programId: string): Promise<Array<Record<string, unknown>>> {
    const tiers = await this.prisma.tier.findMany({
      where: { programId },
      orderBy: [{ minPointsThreshold: 'asc' }, { id: 'asc' }],
    });
    return tiers.map((tier) => ({
      id: tier.id,
      name: tier.name,
      minPointsThreshold: tier.minPointsThreshold,
      evaluationWindowDays: tier.evaluationWindowDays,
      earnMultiplier: tier.earnMultiplier.toString(),
      version: tier.version,
    }));
  }

  async createTier(
    principal: AuthenticatedPrincipal,
    key: string | undefined,
    input: CreateTierDto,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    return this.idempotency.execute(
      { programId: principal.programId, principalId: principal.sub, operation: 'tier.create' },
      key,
      input,
      async (tx) => {
        const tier = await tx.tier.create({
          data: {
            programId: principal.programId,
            name: input.name,
            minPointsThreshold: input.minPointsThreshold,
            evaluationWindowDays: input.evaluationWindowDays,
            earnMultiplier: new Prisma.Decimal(input.earnMultiplier),
          },
        });
        await this.audit(tx, principal, 'tier.created', 'Tier', tier.id);
        return { status: 201, body: { id: tier.id, name: tier.name, version: tier.version } };
      },
    );
  }

  async updateTier(
    principal: AuthenticatedPrincipal,
    tierId: string,
    key: string | undefined,
    input: UpdateTierDto,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const { version, ...changes } = input;
    return this.idempotency.execute(
      { programId: principal.programId, principalId: principal.sub, operation: `tier.update:${tierId}` },
      key,
      input,
      async (tx) => {
        const update: Prisma.TierUpdateManyMutationInput = {
          version: { increment: 1 },
          ...(changes.name !== undefined ? { name: changes.name } : {}),
          ...(changes.minPointsThreshold !== undefined ? { minPointsThreshold: changes.minPointsThreshold } : {}),
          ...(changes.evaluationWindowDays !== undefined ? { evaluationWindowDays: changes.evaluationWindowDays } : {}),
          ...(changes.earnMultiplier !== undefined ? { earnMultiplier: new Prisma.Decimal(changes.earnMultiplier) } : {}),
        };
        const result = await tx.tier.updateMany({ where: { id: tierId, programId: principal.programId, version }, data: update });
        if (result.count !== 1) throw new ConflictException({ code: 'STALE_VERSION', message: 'Tier was changed or is unavailable' });
        await this.audit(tx, principal, 'tier.updated', 'Tier', tierId);
        const tier = await tx.tier.findFirstOrThrow({ where: { id: tierId, programId: principal.programId } });
        return { status: 200, body: { id: tier.id, name: tier.name, version: tier.version } };
      },
    );
  }

  async adjustWallet(
    principal: AuthenticatedPrincipal,
    memberId: string,
    key: string | undefined,
    input: WalletAdjustmentDto,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    return this.idempotency.execute(
      { programId: principal.programId, principalId: principal.sub, operation: `wallet.adjust:${memberId}` },
      key,
      input,
      async (tx) => {
        const member = await tx.member.findFirst({
          where: { id: memberId, programId: principal.programId },
          include: { wallet: true },
        });
        if (!member?.wallet) throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member wallet was not found' });
        await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "Wallet"
          WHERE id = ${member.wallet.id} AND "programId" = ${principal.programId}
          FOR UPDATE
        `;
        const wallet = await tx.wallet.findUniqueOrThrow({ where: { id: member.wallet.id } });
        if (input.direction === 'DEBIT' && wallet.availableBalance < input.amount) {
          throw new UnprocessableEntityException({ code: 'INSUFFICIENT_POINTS', message: 'Adjustment would overdraw the wallet' });
        }
        const debit = input.direction === 'DEBIT';
        const entry = await tx.ledgerEntry.create({
          data: {
            programId: principal.programId,
            walletId: wallet.id,
            type: LedgerEntryType.ADJUST,
            direction: debit ? LedgerDirection.DEBIT : LedgerDirection.CREDIT,
            amount: input.amount,
            remainingAmount: debit ? 0 : input.amount,
            actorSubject: principal.sub,
            reason: input.reason,
            sourceOperation: `adjust:${randomUUID()}`,
          },
        });
        if (debit) {
          let remaining = input.amount;
          const credits = await tx.ledgerEntry.findMany({
            where: {
              programId: principal.programId,
              walletId: wallet.id,
              direction: LedgerDirection.CREDIT,
              remainingAmount: { gt: 0 },
              OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
            },
            orderBy: [{ expiresAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }, { id: 'asc' }],
          });
          for (const credit of credits) {
            if (remaining === 0) break;
            const amount = Math.min(credit.remainingAmount, remaining);
            await tx.ledgerEntry.update({ where: { id: credit.id }, data: { remainingAmount: { decrement: amount } } });
            await tx.burnAllocation.create({
              data: { programId: principal.programId, debitEntryId: entry.id, earningEntryId: credit.id, amount },
            });
            remaining -= amount;
          }
          if (remaining > 0) {
            throw new UnprocessableEntityException({ code: 'INSUFFICIENT_POINTS', message: 'Eligible buckets cannot cover this adjustment' });
          }
        }
        const updated = await tx.wallet.update({
          where: { id: wallet.id },
          data: { availableBalance: { [debit ? 'decrement' : 'increment']: input.amount } },
        });
        await tx.auditRecord.create({
          data: {
            programId: principal.programId,
            actorSubject: principal.sub,
            action: 'wallet.adjusted',
            targetType: 'Member',
            targetId: member.id,
            reason: input.reason,
            metadata: { entryId: entry.id, amount: input.amount, direction: input.direction },
          },
        });
        return { status: 201, body: { ledgerEntryId: entry.id, newBalance: updated.availableBalance } };
      },
    );
  }

  async listAudit(programId: string, cursor?: string): Promise<Record<string, unknown>> {
    const rows = await this.prisma.auditRecord.findMany({
      where: { programId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 51,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, 50);
    return {
      items: page.map((row) => ({
        id: row.id,
        actorSubject: row.actorSubject,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
        metadata: row.metadata,
      })),
      nextCursor: rows.length > 50 ? page.at(-1)?.id ?? null : null,
    };
  }

  private async audit(
    tx: Tx,
    principal: AuthenticatedPrincipal,
    action: string,
    targetType: string,
    targetId: string,
  ): Promise<void> {
    await tx.auditRecord.create({
      data: {
        programId: principal.programId,
        actorSubject: principal.sub,
        action,
        targetType,
        targetId,
      },
    });
  }

  private validateCampaignDates(activeFrom?: string, activeTo?: string): void {
    if (activeFrom && activeTo && new Date(activeTo) <= new Date(activeFrom)) {
      throw new BadRequestException({ code: 'INVALID_CAMPAIGN_INTERVAL', message: 'activeTo must be later than activeFrom' });
    }
  }

  private validateCurrencyPrecision(amount: string, currency: string): void {
    const digits = new Intl.NumberFormat('en', { style: 'currency', currency })
      .resolvedOptions().maximumFractionDigits ?? 2;
    if ((amount.split('.')[1]?.length ?? 0) > digits) {
      throw new BadRequestException({ code: 'INVALID_AMOUNT_PRECISION', message: 'amount has too many fractional digits for its currency' });
    }
  }
}
