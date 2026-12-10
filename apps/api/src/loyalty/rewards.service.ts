import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  LedgerDirection,
  LedgerEntryType,
  MemberStatus,
  Prisma,
  ProgramStatus,
  VoucherStatus,
} from '@prisma/client';
import { randomBytes, randomUUID } from 'node:crypto';
import { AuthenticatedPrincipal } from '../auth/principal';
import { CreateRewardDto, ValidateVoucherDto } from '../common/dto';
import { IdempotencyService } from '../common/idempotency.service';
import { PrismaService } from '../common/prisma.service';

type Tx = Prisma.TransactionClient;

@Injectable()
export class RewardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  async listRewards(programId: string): Promise<Array<Record<string, unknown>>> {
    const now = new Date();
    const rewards = await this.prisma.reward.findMany({
      where: {
        programId,
        isActive: true,
        activeFrom: { lte: now },
        OR: [{ activeTo: null }, { activeTo: { gt: now } }],
      },
      orderBy: [{ pointsCost: 'asc' }, { id: 'asc' }],
    });
    return rewards.map((reward) => ({
      id: reward.id,
      title: reward.title,
      description: reward.description,
      pointsCost: reward.pointsCost,
      stockCount: reward.stockCount,
      available: reward.stockCount === null || reward.stockCount > 0,
      voucherExpiryDays: reward.voucherExpiryDays,
    }));
  }

  async memberVouchers(principal: AuthenticatedPrincipal): Promise<Array<Record<string, unknown>>> {
    const member = await this.prisma.member.findFirst({
      where: { programId: principal.programId, authSubject: principal.sub },
      select: { id: true },
    });
    if (!member) throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member was not found' });
    const vouchers = await this.prisma.memberVoucher.findMany({
      where: { programId: principal.programId, memberId: member.id },
      include: { reward: { select: { title: true } } },
      orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
    });
    return vouchers.map((voucher) => ({
      id: voucher.id,
      code: voucher.code,
      reward: voucher.reward.title,
      status: voucher.status,
      issuedAt: voucher.issuedAt.toISOString(),
      expiresAt: voucher.expiresAt?.toISOString() ?? null,
    }));
  }

  async redeem(
    principal: AuthenticatedPrincipal,
    rewardId: string,
    key: string | undefined,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    return this.idempotency.execute(
      { programId: principal.programId, principalId: principal.sub, operation: `reward.redeem:${rewardId}` },
      key,
      { rewardId, memberSubject: principal.sub },
      async (tx) => this.redeemTransaction(tx, principal, rewardId),
    );
  }

  private async redeemTransaction(
    tx: Tx,
    principal: AuthenticatedPrincipal,
    rewardId: string,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const program = await tx.program.findUnique({ where: { id: principal.programId }, select: { status: true } });
    if (!program) throw new NotFoundException({ code: 'PROGRAM_NOT_FOUND', message: 'Program was not found' });
    if (program.status !== ProgramStatus.ACTIVE) {
      throw new ConflictException({ code: 'PROGRAM_SUSPENDED', message: 'Program is suspended' });
    }

    const member = await tx.member.findFirst({
      where: { programId: principal.programId, authSubject: principal.sub, status: MemberStatus.ACTIVE },
      include: { wallet: true },
    });
    if (!member?.wallet) throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Active member wallet was not found' });
    await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Wallet"
      WHERE id = ${member.wallet.id} AND "programId" = ${principal.programId}
      FOR UPDATE
    `;

    const now = new Date();
    const reward = await tx.reward.findFirst({
      where: {
        id: rewardId,
        programId: principal.programId,
        isActive: true,
        activeFrom: { lte: now },
        OR: [{ activeTo: null }, { activeTo: { gt: now } }],
      },
    });
    if (!reward) throw new NotFoundException({ code: 'REWARD_NOT_FOUND', message: 'Reward is unavailable' });
    const wallet = await tx.wallet.findUniqueOrThrow({ where: { id: member.wallet.id } });
    if (wallet.availableBalance < reward.pointsCost) {
      throw new UnprocessableEntityException({ code: 'INSUFFICIENT_POINTS', message: 'Insufficient available points' });
    }
    if (reward.stockCount !== null) {
      const stock = await tx.reward.updateMany({
        where: {
          id: reward.id,
          programId: principal.programId,
          stockCount: { equals: reward.stockCount, gt: 0 },
          isActive: true,
        },
        data: { stockCount: { decrement: 1 }, version: { increment: 1 } },
      });
      if (stock.count !== 1) {
        throw new ConflictException({ code: 'REWARD_UNAVAILABLE', message: 'Reward inventory is exhausted' });
      }
    }

    const entries = await tx.ledgerEntry.findMany({
      where: {
        programId: principal.programId,
        walletId: wallet.id,
        type: { in: [LedgerEntryType.EARN, LedgerEntryType.ADJUST] },
        direction: LedgerDirection.CREDIT,
        remainingAmount: { gt: 0 },
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      orderBy: [{ expiresAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    let remaining = reward.pointsCost;
    for (const entry of entries) {
      if (remaining === 0) break;
      const consumed = Math.min(entry.remainingAmount, remaining);
      remaining -= consumed;
    }
    if (remaining > 0) {
      throw new UnprocessableEntityException({ code: 'INSUFFICIENT_POINTS', message: 'Available point buckets cannot cover this redemption' });
    }

    const voucherId = randomUUID();
    const code = `${reward.voucherCodePrefix}-${randomBytes(8).toString('hex').toUpperCase()}`;
    const expiresAt = reward.voucherExpiryDays === null
      ? null
      : new Date(now.getTime() + reward.voucherExpiryDays * 86_400_000);
    const voucher = await tx.memberVoucher.create({
      data: {
        id: voucherId,
        programId: principal.programId,
        memberId: member.id,
        rewardId: reward.id,
        code,
        expiresAt,
      },
    });
    const debitEntry = await tx.ledgerEntry.create({
      data: {
        programId: principal.programId,
        walletId: wallet.id,
        type: LedgerEntryType.BURN,
        direction: LedgerDirection.DEBIT,
        amount: reward.pointsCost,
        sourceOperation: `redemption:${voucher.id}`,
        actorSubject: principal.sub,
        metadata: { rewardId: reward.id, voucherId: voucher.id },
      },
    });
    remaining = reward.pointsCost;
    for (const entry of entries) {
      if (remaining === 0) break;
      const consumed = Math.min(entry.remainingAmount, remaining);
      await tx.ledgerEntry.update({
        where: { id: entry.id },
        data: { remainingAmount: { decrement: consumed } },
      });
      await tx.burnAllocation.create({
        data: {
          programId: principal.programId,
          debitEntryId: debitEntry.id,
          earningEntryId: entry.id,
          amount: consumed,
        },
      });
      remaining -= consumed;
    }
    await tx.wallet.update({
      where: { id: wallet.id },
      data: {
        availableBalance: { decrement: reward.pointsCost },
        lifetimeSpent: { increment: reward.pointsCost },
      },
    });
    const updatedWallet = await tx.wallet.findUniqueOrThrow({ where: { id: wallet.id } });
    await tx.auditRecord.create({
      data: {
        programId: principal.programId,
        actorSubject: principal.sub,
        action: 'reward.redeemed',
        targetType: 'MemberVoucher',
        targetId: voucher.id,
        metadata: { rewardId: reward.id, pointsSpent: reward.pointsCost },
      },
    });
    return {
      status: 201,
      body: {
        voucherCode: voucher.code,
        pointsSpent: reward.pointsCost,
        newBalance: updatedWallet.availableBalance,
        expiresAt: voucher.expiresAt?.toISOString() ?? null,
      },
    };
  }

  async validateVoucher(
    principal: AuthenticatedPrincipal,
    key: string | undefined,
    input: ValidateVoucherDto,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    return this.idempotency.execute(
      { programId: principal.programId, principalId: principal.sub, operation: 'voucher.validate' },
      key,
      input,
      async (tx) => {
        const voucherId = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "MemberVoucher"
          WHERE code = ${input.code} AND "programId" = ${principal.programId}
          FOR UPDATE
        `;
        if (voucherId.length === 0) {
          throw new NotFoundException({ code: 'VOUCHER_NOT_FOUND', message: 'Voucher was not found' });
        }
        const voucher = await tx.memberVoucher.findFirst({
          where: { id: voucherId[0]!.id, programId: principal.programId },
          include: { reward: { select: { title: true } } },
        });
        if (!voucher) throw new NotFoundException({ code: 'VOUCHER_NOT_FOUND', message: 'Voucher was not found' });
        if (voucher.status !== VoucherStatus.ISSUED) {
          throw new ConflictException({ code: 'VOUCHER_ALREADY_REDEEMED', message: 'Voucher is not in an issued state' });
        }
        if (voucher.expiresAt && voucher.expiresAt <= new Date()) {
          throw new ConflictException({ code: 'VOUCHER_EXPIRED', message: 'Voucher has expired' });
        }
        const updated = await tx.memberVoucher.updateMany({
          where: { id: voucher.id, status: VoucherStatus.ISSUED },
          data: { status: VoucherStatus.REDEEMED, redeemedAt: new Date() },
        });
        if (updated.count !== 1) {
          throw new ConflictException({ code: 'VOUCHER_ALREADY_REDEEMED', message: 'Voucher is not in an issued state' });
        }
        await tx.auditRecord.create({
          data: {
            programId: principal.programId,
            actorSubject: principal.sub,
            action: 'voucher.validated',
            targetType: 'MemberVoucher',
            targetId: voucher.id,
          },
        });
        return {
          status: 200,
          body: {
            valid: true,
            status: VoucherStatus.REDEEMED,
            reward: voucher.reward.title,
            redeemedAt: new Date().toISOString(),
          },
        };
      },
    );
  }

  async createReward(
    principal: AuthenticatedPrincipal,
    key: string | undefined,
    input: CreateRewardDto,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    return this.idempotency.execute(
      { programId: principal.programId, principalId: principal.sub, operation: 'reward.create' },
      key,
      input,
      async (tx) => {
        const reward = await tx.reward.create({
          data: {
            programId: principal.programId,
            title: input.title,
            description: input.description ?? null,
            pointsCost: input.pointsCost,
            stockCount: input.stockCount ?? null,
            voucherCodePrefix: input.voucherCodePrefix ?? 'RWD',
            voucherExpiryDays: input.voucherExpiryDays ?? null,
          },
        });
        await tx.auditRecord.create({
          data: {
            programId: principal.programId,
            actorSubject: principal.sub,
            action: 'reward.created',
            targetType: 'Reward',
            targetId: reward.id,
          },
        });
        return {
          status: 201,
          body: { id: reward.id, title: reward.title, pointsCost: reward.pointsCost, stockCount: reward.stockCount },
        };
      },
    );
  }

  async listAdminRewards(programId: string): Promise<Array<Record<string, unknown>>> {
    const rewards = await this.prisma.reward.findMany({
      where: { programId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rewards.map((reward) => ({
      id: reward.id,
      title: reward.title,
      description: reward.description,
      pointsCost: reward.pointsCost,
      stockCount: reward.stockCount,
      isActive: reward.isActive,
      version: reward.version,
    }));
  }
}
