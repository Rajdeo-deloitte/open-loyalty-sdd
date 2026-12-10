import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  GamificationCampaignStatus,
  GamificationEntitlementStatus,
  GamificationFulfillmentStatus,
  GamificationMechanic,
  GamificationOutcomeType,
  LedgerDirection,
  LedgerEntryType,
  MemberStatus,
  Prisma,
  ProgramStatus,
} from '@prisma/client';
import { AuthenticatedPrincipal } from '../auth/principal';
import { IdempotencyService } from '../common/idempotency.service';
import { PrismaService } from '../common/prisma.service';
import { campaignMatches, validateCampaignConditions } from '../loyalty/rule-engine';
import {
  AssignMemberSegmentDto,
  CampaignActionDto,
  CreateGamificationCampaignDto,
  CreateProgramSegmentDto,
  GamificationPreviewDto,
  UpdateGamificationCampaignDto,
} from './gamification.dto';
import { secureDrawBucket, selectPrize, validatePrizeDistribution } from './outcome';

type Tx = Prisma.TransactionClient;

interface QualifyingEvent {
  id: string;
  programId: string;
  memberId: string;
  eventType: string;
  occurredAt: Date;
  amount: string;
  currency: string;
  attributes: Prisma.JsonValue | null;
}

function isRecord(value: Prisma.JsonValue | null): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function effectiveStatus(
  status: GamificationCampaignStatus,
  from: Date,
  to: Date,
  at = new Date(),
): GamificationCampaignStatus {
  if (
    status === GamificationCampaignStatus.DRAFT
    || status === GamificationCampaignStatus.PAUSED
    || status === GamificationCampaignStatus.CLOSED
  ) {
    return status;
  }
  if (at >= to || status === GamificationCampaignStatus.ENDED) return GamificationCampaignStatus.ENDED;
  if (at < from) return GamificationCampaignStatus.SCHEDULED;
  return GamificationCampaignStatus.LIVE;
}

@Injectable()
export class GamificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  async listSegments(programId: string): Promise<Array<Record<string, unknown>>> {
    const segments = await this.prisma.programSegment.findMany({
      where: { programId },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      include: { _count: { select: { members: true, campaigns: true } } },
    });
    return segments.map((segment) => ({
      id: segment.id,
      code: segment.code,
      name: segment.name,
      businessUnits: segment.businessUnits,
      isActive: segment.isActive,
      memberCount: segment._count.members,
      campaignCount: segment._count.campaigns,
      version: segment.version,
    }));
  }

  async createSegment(
    principal: AuthenticatedPrincipal,
    key: string | undefined,
    input: CreateProgramSegmentDto,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    return this.idempotency.execute(
      { programId: principal.programId, principalId: principal.sub, operation: 'gamification.segment.create' },
      key,
      input,
      async (tx) => {
        const segment = await tx.programSegment.create({
          data: {
            programId: principal.programId,
            code: input.code,
            name: input.name,
            businessUnits: input.businessUnits,
          },
        });
        await this.audit(tx, principal, 'gamification.segment.created', 'ProgramSegment', segment.id);
        return { status: 201, body: { id: segment.id, code: segment.code, name: segment.name } };
      },
    );
  }

  async assignMemberSegment(
    principal: AuthenticatedPrincipal,
    memberId: string,
    key: string | undefined,
    input: AssignMemberSegmentDto,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    return this.idempotency.execute(
      {
        programId: principal.programId,
        principalId: principal.sub,
        operation: `gamification.member-segment:${memberId}:${input.segmentId}:${input.action}`,
      },
      key,
      input,
      async (tx) => {
        const [member, segment] = await Promise.all([
          tx.member.findFirst({ where: { id: memberId, programId: principal.programId }, select: { id: true } }),
          tx.programSegment.findFirst({ where: { id: input.segmentId, programId: principal.programId, isActive: true } }),
        ]);
        if (!member || !segment) {
          throw new NotFoundException({ code: 'SEGMENT_OR_MEMBER_NOT_FOUND', message: 'Member or segment was not found' });
        }
        if (input.action === 'ASSIGN') {
          await tx.memberSegment.upsert({
            where: {
              programId_memberId_segmentId: {
                programId: principal.programId,
                memberId,
                segmentId: input.segmentId,
              },
            },
            create: {
              programId: principal.programId,
              memberId,
              segmentId: input.segmentId,
              assignedBy: principal.sub,
            },
            update: { assignedBy: principal.sub, assignedAt: new Date() },
          });
        } else {
          await tx.memberSegment.deleteMany({
            where: { programId: principal.programId, memberId, segmentId: input.segmentId },
          });
        }
        await this.audit(tx, principal, `gamification.member-segment.${input.action.toLowerCase()}`, 'Member', memberId);
        return { status: 200, body: { memberId, segmentId: input.segmentId, action: input.action } };
      },
    );
  }

  async listAdminCampaigns(programId: string): Promise<Array<Record<string, unknown>>> {
    const campaigns = await this.prisma.gamificationCampaign.findMany({
      where: { programId },
      include: { segments: { include: { segment: true } }, prizes: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
    });
    return campaigns.map((campaign) => this.campaignResponse(campaign));
  }

  async createCampaign(
    principal: AuthenticatedPrincipal,
    key: string | undefined,
    input: CreateGamificationCampaignDto,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    this.validateCampaignInput(input);
    return this.idempotency.execute(
      { programId: principal.programId, principalId: principal.sub, operation: 'gamification.campaign.create' },
      key,
      input,
      async (tx) => {
        await this.validateSegmentSelection(tx, principal.programId, input.segmentIds, input.businessUnits);
        const campaign = await tx.gamificationCampaign.create({
          data: {
            programId: principal.programId,
            name: input.name,
            objective: input.objective,
            conversionEvent: input.conversionEvent,
            businessUnits: input.businessUnits,
            mechanic: input.mechanic as GamificationMechanic,
            triggerEvent: input.triggerEvent,
            conditionsJson: input.conditionsJson as Prisma.InputJsonValue,
            qualificationThreshold: input.qualificationThreshold,
            qualificationFrom: new Date(input.qualificationFrom),
            qualificationTo: new Date(input.qualificationTo),
            timezone: input.timezone,
            includePriorEvents: input.includePriorEvents,
            playWindowDays: input.playWindowDays,
            priority: input.priority,
            exclusiveGroup: input.exclusiveGroup ?? null,
            allowEventReuse: input.allowEventReuse,
            repeatable: input.repeatable,
            participationLimit: input.participationLimit,
            cohortMode: input.cohortMode,
          },
        });
        await this.replaceCampaignConfiguration(tx, principal.programId, campaign.id, input);
        await this.audit(tx, principal, 'gamification.campaign.created', 'GamificationCampaign', campaign.id);
        return { status: 201, body: { id: campaign.id, name: campaign.name, status: campaign.status, version: campaign.version } };
      },
    );
  }

  async updateCampaign(
    principal: AuthenticatedPrincipal,
    campaignId: string,
    key: string | undefined,
    input: UpdateGamificationCampaignDto,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    this.validateCampaignInput(input);
    return this.idempotency.execute(
      {
        programId: principal.programId,
        principalId: principal.sub,
        operation: `gamification.campaign.update:${campaignId}`,
      },
      key,
      input,
      async (tx) => {
        const current = await tx.gamificationCampaign.findFirst({
          where: { id: campaignId, programId: principal.programId },
          select: { id: true, version: true, status: true },
        });
        if (!current) throw new NotFoundException({ code: 'CAMPAIGN_NOT_FOUND', message: 'Campaign was not found' });
        if (current.status !== GamificationCampaignStatus.DRAFT) {
          throw new ConflictException({ code: 'CAMPAIGN_NOT_DRAFT', message: 'Only draft campaigns can be reconfigured' });
        }
        if (current.version !== input.version) {
          throw new ConflictException({ code: 'STALE_VERSION', message: 'Campaign has changed; reload before updating' });
        }
        await this.validateSegmentSelection(tx, principal.programId, input.segmentIds, input.businessUnits);
        await tx.gamificationCampaign.update({
          where: { programId_id: { programId: principal.programId, id: campaignId } },
          data: {
            name: input.name,
            objective: input.objective,
            conversionEvent: input.conversionEvent,
            businessUnits: input.businessUnits,
            mechanic: input.mechanic as GamificationMechanic,
            triggerEvent: input.triggerEvent,
            conditionsJson: input.conditionsJson as Prisma.InputJsonValue,
            qualificationThreshold: input.qualificationThreshold,
            qualificationFrom: new Date(input.qualificationFrom),
            qualificationTo: new Date(input.qualificationTo),
            timezone: input.timezone,
            includePriorEvents: input.includePriorEvents,
            playWindowDays: input.playWindowDays,
            priority: input.priority,
            exclusiveGroup: input.exclusiveGroup ?? null,
            allowEventReuse: input.allowEventReuse,
            repeatable: input.repeatable,
            participationLimit: input.participationLimit,
            cohortMode: input.cohortMode,
            version: { increment: 1 },
          },
        });
        await this.replaceCampaignConfiguration(tx, principal.programId, campaignId, input);
        await this.audit(tx, principal, 'gamification.campaign.updated', 'GamificationCampaign', campaignId);
        return { status: 200, body: { id: campaignId, version: input.version + 1, status: 'DRAFT' } };
      },
    );
  }

  async changeCampaignAction(
    principal: AuthenticatedPrincipal,
    campaignId: string,
    key: string | undefined,
    input: CampaignActionDto,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    return this.idempotency.execute(
      {
        programId: principal.programId,
        principalId: principal.sub,
        operation: `gamification.campaign.action:${campaignId}`,
      },
      key,
      input,
      async (tx) => {
        const campaign = await tx.gamificationCampaign.findFirst({
          where: { id: campaignId, programId: principal.programId },
          include: { prizes: true, segments: { include: { segment: true } } },
        });
        if (!campaign) throw new NotFoundException({ code: 'CAMPAIGN_NOT_FOUND', message: 'Campaign was not found' });
        if (campaign.version !== input.version) {
          throw new ConflictException({ code: 'STALE_VERSION', message: 'Campaign has changed; reload before updating' });
        }
        const now = new Date();
        let nextStatus: GamificationCampaignStatus;
        switch (input.action) {
          case 'APPROVE':
            if (campaign.status !== GamificationCampaignStatus.DRAFT) {
              throw new ConflictException({ code: 'INVALID_CAMPAIGN_TRANSITION', message: 'Only a draft campaign can be approved' });
            }
            validatePrizeDistribution(campaign.prizes);
            if (campaign.cohortMode === 'FIXED') {
              const eligibleSegments = campaign.segments.filter(({ segment }) =>
                segment.isActive && segment.businessUnits.some((unit) => campaign.businessUnits.includes(unit)),
              );
              if (eligibleSegments.length === 0) {
                throw new ConflictException({ code: 'CAMPAIGN_AUDIENCE_EMPTY', message: 'Campaign has no active audience segments' });
              }
              const memberships = await tx.memberSegment.findMany({
                where: {
                  programId: principal.programId,
                  segmentId: { in: eligibleSegments.map(({ segment }) => segment.id) },
                  segment: { isActive: true },
                  member: { status: MemberStatus.ACTIVE },
                },
                select: { memberId: true },
                distinct: ['memberId'],
              });
              if (memberships.length === 0) {
                throw new ConflictException({ code: 'CAMPAIGN_AUDIENCE_EMPTY', message: 'Campaign audience has no eligible members to snapshot' });
              }
              await tx.gamificationCampaignAudience.createMany({
                data: memberships.map(({ memberId }) => ({
                  programId: principal.programId,
                  campaignId,
                  memberId,
                })),
                skipDuplicates: true,
              });
            }
            if (campaign.qualificationTo <= now) {
              throw new ConflictException({ code: 'CAMPAIGN_WINDOW_ENDED', message: 'A campaign with an elapsed qualification window cannot be approved' });
            }
            nextStatus = campaign.qualificationFrom > now
              ? GamificationCampaignStatus.SCHEDULED
              : GamificationCampaignStatus.LIVE;
            break;
          case 'PAUSE':
            if (
              campaign.status !== GamificationCampaignStatus.LIVE
              && campaign.status !== GamificationCampaignStatus.SCHEDULED
            ) {
              throw new ConflictException({ code: 'INVALID_CAMPAIGN_TRANSITION', message: 'Only scheduled or live campaigns can be paused' });
            }
            nextStatus = GamificationCampaignStatus.PAUSED;
            break;
          case 'RESUME':
            if (campaign.status !== GamificationCampaignStatus.PAUSED) {
              throw new ConflictException({ code: 'INVALID_CAMPAIGN_TRANSITION', message: 'Only a paused campaign can be resumed' });
            }
            if (campaign.qualificationTo <= now) {
              nextStatus = GamificationCampaignStatus.ENDED;
            } else {
              nextStatus = campaign.qualificationFrom > now
                ? GamificationCampaignStatus.SCHEDULED
                : GamificationCampaignStatus.LIVE;
            }
            break;
          case 'CLOSE':
            nextStatus = GamificationCampaignStatus.CLOSED;
            break;
        }
        const updated = await tx.gamificationCampaign.update({
          where: { programId_id: { programId: principal.programId, id: campaignId } },
          data: {
            status: nextStatus,
            version: { increment: 1 },
            ...(input.action === 'APPROVE' ? { approvedBy: principal.sub, approvedAt: now } : {}),
          },
        });
        await this.audit(tx, principal, `gamification.campaign.${input.action.toLowerCase()}`, 'GamificationCampaign', campaignId);
        return {
          status: 200,
          body: {
            id: updated.id,
            status: effectiveStatus(updated.status, updated.qualificationFrom, updated.qualificationTo),
            version: updated.version,
          },
        };
      },
    );
  }

  async previewCampaign(
    programId: string,
    campaignId: string,
    input: GamificationPreviewDto,
  ): Promise<Record<string, unknown>> {
    const campaign = await this.prisma.gamificationCampaign.findFirst({
      where: { id: campaignId, programId },
      include: {
        segments: { include: { segment: true } },
        audienceSnapshot: { where: { memberId: input.memberId }, select: { memberId: true } },
      },
    });
    if (!campaign) throw new NotFoundException({ code: 'CAMPAIGN_NOT_FOUND', message: 'Campaign was not found' });
    const member = await this.prisma.member.findFirst({
      where: { id: input.memberId, programId },
      include: { segments: { include: { segment: true } } },
    });
    if (!member) throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member was not found' });
    const memberSegmentIds = new Set(member.segments.filter((item) => item.segment.isActive).map((item) => item.segmentId));
    const segmentMatch = campaign.segments.some(({ segment }) =>
      memberSegmentIds.has(segment.id)
      && segment.businessUnits.some((unit) => campaign.businessUnits.includes(unit)),
    );
    const cohortMatch = campaign.cohortMode === 'FIXED'
      ? campaign.audienceSnapshot.length > 0
      : segmentMatch;
    const eventFacts = {
      eventType: input.eventType,
      occurredAt: input.occurredAt,
      amount: input.amount,
      currency: input.currency,
      attributes: input.attributes ?? {},
    };
    const conditionsMatch = campaignMatches(campaign.conditionsJson, eventFacts);
    const inWindow = new Date(input.occurredAt) >= campaign.qualificationFrom
      && new Date(input.occurredAt) < campaign.qualificationTo;
    return {
      campaignId,
      campaignStatus: effectiveStatus(campaign.status, campaign.qualificationFrom, campaign.qualificationTo),
      memberId: member.id,
      segmentMatch: cohortMatch,
      eventTypeMatch: campaign.triggerEvent === input.eventType,
      conditionsMatch,
      inQualificationWindow: inWindow,
      eligibleForProgress: cohortMatch
        && campaign.triggerEvent === input.eventType
        && conditionsMatch
        && inWindow
        && campaign.status !== GamificationCampaignStatus.DRAFT
        && campaign.status !== GamificationCampaignStatus.PAUSED
        && campaign.status !== GamificationCampaignStatus.CLOSED,
      sideEffects: false,
    };
  }

  async memberActivities(principal: AuthenticatedPrincipal): Promise<Record<string, unknown>> {
    const member = await this.prisma.member.findFirst({
      where: { programId: principal.programId, authSubject: principal.sub },
      include: { segments: { include: { segment: true } } },
    });
    if (!member) throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member was not found' });
    const segmentIds = member.segments.filter((item) => item.segment.isActive).map((item) => item.segmentId);
    const [campaigns, entitlements] = await Promise.all([
      this.prisma.gamificationCampaign.findMany({
        where: {
          programId: principal.programId,
          status: { notIn: [GamificationCampaignStatus.DRAFT, GamificationCampaignStatus.PAUSED, GamificationCampaignStatus.CLOSED] },
          qualificationTo: { gt: new Date() },
          OR: [
            { cohortMode: 'DYNAMIC', segments: { some: { segmentId: { in: segmentIds } } } },
            { cohortMode: 'FIXED', audienceSnapshot: { some: { memberId: member.id } } },
          ],
        },
        include: {
          segments: { include: { segment: true } },
          audienceSnapshot: { where: { memberId: member.id }, select: { memberId: true } },
          prizes: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] },
        },
        orderBy: [{ priority: 'desc' }, { qualificationFrom: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.gamificationEntitlement.findMany({
        where: { programId: principal.programId, memberId: member.id },
        include: { campaign: true, prize: true },
        orderBy: [{ qualifiedAt: 'desc' }, { id: 'desc' }],
      }),
    ]);
    const campaignCards = await Promise.all(campaigns.map(async (campaign) => {
      const progress = await this.prisma.gamificationQualification.count({
        where: {
          programId: principal.programId,
          campaignId: campaign.id,
          memberId: member.id,
          occurredAt: { gte: campaign.qualificationFrom, lt: campaign.qualificationTo },
        },
      });
      const earned = entitlements.some((entitlement) =>
        entitlement.campaignId === campaign.id
        && entitlement.status === GamificationEntitlementStatus.PENDING
        && entitlement.playExpiresAt > new Date(),
      );
      const completed = !campaign.repeatable && entitlements.some((entitlement) =>
        entitlement.campaignId === campaign.id
        && entitlement.status === GamificationEntitlementStatus.COMPLETED,
      );
      const campaignSegments = campaign.cohortMode === 'FIXED'
        ? campaign.businessUnits
        : campaign.segments
          .filter(({ segment }) => segment.isActive && segmentIds.includes(segment.id))
          .flatMap(({ segment }) => segment.businessUnits)
          .filter((unit, index, units) => units.indexOf(unit) === index);
      const progressForCard = earned || completed
        ? campaign.qualificationThreshold
        : progress % campaign.qualificationThreshold;
      return {
        id: campaign.id,
        name: campaign.name,
        objective: campaign.objective,
        businessUnits: campaignSegments,
        mechanic: campaign.mechanic,
        triggerEvent: campaign.triggerEvent,
        status: effectiveStatus(campaign.status, campaign.qualificationFrom, campaign.qualificationTo),
        progress: progressForCard,
        threshold: campaign.qualificationThreshold,
        remaining: earned || completed ? 0 : Math.max(0, campaign.qualificationThreshold - progressForCard),
        qualificationFrom: campaign.qualificationFrom.toISOString(),
        qualificationTo: campaign.qualificationTo.toISOString(),
        timezone: campaign.timezone,
        playWindowDays: campaign.playWindowDays,
        possibleOutcomes: campaign.prizes.map((prize) => ({
          label: prize.label,
          outcomeType: prize.outcomeType,
          pointsAmount: prize.pointsAmount,
        })),
        state: earned ? 'UNLOCKED' : completed ? 'COMPLETED' : 'LOCKED',
      };
    }));
    return {
      campaigns: campaignCards,
      activities: entitlements.map((entitlement) => this.entitlementResponse(entitlement)),
    };
  }

  async memberHistory(principal: AuthenticatedPrincipal): Promise<Array<Record<string, unknown>>> {
    const member = await this.prisma.member.findFirst({
      where: { programId: principal.programId, authSubject: principal.sub },
      select: { id: true },
    });
    if (!member) throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member was not found' });
    const entitlements = await this.prisma.gamificationEntitlement.findMany({
      where: { programId: principal.programId, memberId: member.id },
      include: { campaign: true, prize: true },
      orderBy: [{ qualifiedAt: 'desc' }, { id: 'desc' }],
    });
    return entitlements.map((entitlement) => this.entitlementResponse(entitlement));
  }

  async play(
    principal: AuthenticatedPrincipal,
    entitlementId: string,
    key: string | undefined,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    return this.idempotency.execute(
      {
        programId: principal.programId,
        principalId: principal.sub,
        operation: `gamification.entitlement.play:${entitlementId}`,
      },
      key,
      { entitlementId },
      async (tx) => {
        const member = await tx.member.findFirst({
          where: { programId: principal.programId, authSubject: principal.sub, status: MemberStatus.ACTIVE },
          include: { wallet: true },
        });
        if (!member?.wallet) throw new NotFoundException({ code: 'MEMBER_NOT_FOUND', message: 'Member was not found' });
        await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "GamificationEntitlement"
          WHERE "id" = ${entitlementId}
            AND "programId" = ${principal.programId}
            AND "memberId" = ${member.id}
          FOR UPDATE
        `;
        const entitlement = await tx.gamificationEntitlement.findFirst({
          where: { id: entitlementId, programId: principal.programId, memberId: member.id },
          include: { campaign: true, prize: true },
        });
        if (!entitlement) throw new NotFoundException({ code: 'ENTITLEMENT_NOT_FOUND', message: 'Activity was not found' });
        if (entitlement.status === GamificationEntitlementStatus.COMPLETED) {
          throw new ConflictException({ code: 'ENTITLEMENT_ALREADY_PLAYED', message: 'This activity has already been played' });
        }
        if (entitlement.status === GamificationEntitlementStatus.EXPIRED || entitlement.playExpiresAt <= new Date()) {
          throw new ConflictException({ code: 'ENTITLEMENT_EXPIRED', message: 'The play deadline for this activity has passed' });
        }
        const program = await tx.program.findFirst({
          where: { id: principal.programId, status: ProgramStatus.ACTIVE },
          select: { id: true, defaultExpirationDays: true, currencyName: true },
        });
        if (!program) throw new ConflictException({ code: 'PROGRAM_SUSPENDED', message: 'Program is suspended' });
        const prizes = await tx.gamificationPrize.findMany({
          where: { programId: principal.programId, campaignId: entitlement.campaignId },
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        });
        validatePrizeDistribution(prizes);
        const drawBucket = secureDrawBucket();
        const prize = selectPrize(prizes, drawBucket);
        const now = new Date();
        const outcomeSnapshot = {
          prizeId: prize.id,
          label: prize.label,
          outcomeType: prize.outcomeType,
          pointsAmount: prize.pointsAmount,
          campaignVersion: entitlement.campaignVersion,
          weightBasisPoints: prize.weightBasisPoints,
        } satisfies Prisma.InputJsonObject;
        let newBalance: number | null = null;
        let fulfillmentStatus: GamificationFulfillmentStatus = GamificationFulfillmentStatus.NOT_REQUIRED;
        let redemptionExpiresAt: Date | null = null;
        if (prize.outcomeType === GamificationOutcomeType.POINTS) {
          if (!prize.pointsAmount) {
            throw new ServiceUnavailableException({ code: 'OUTCOME_CONFIGURATION_INVALID', message: 'Point outcome has no configured value' });
          }
          await tx.$queryRaw<Array<{ id: string }>>`
            SELECT "id" FROM "Wallet"
            WHERE "id" = ${member.wallet.id} AND "programId" = ${principal.programId}
            FOR UPDATE
          `;
          const wallet = await tx.wallet.findUniqueOrThrow({ where: { id: member.wallet.id } });
          const expiresAt = new Date(now.getTime() + program.defaultExpirationDays * 86_400_000);
          await tx.ledgerEntry.create({
            data: {
              programId: principal.programId,
              walletId: wallet.id,
              type: LedgerEntryType.EARN,
              direction: LedgerDirection.CREDIT,
              amount: prize.pointsAmount,
              remainingAmount: expiresAt > now ? prize.pointsAmount : 0,
              expiresAt,
              sourceOperation: `gamification:${entitlement.id}`,
              gamificationEntitlementId: entitlement.id,
              metadata: {
                campaignId: entitlement.campaignId,
                campaignVersion: entitlement.campaign.version,
                prizeId: prize.id,
                mechanic: entitlement.campaign.mechanic,
              },
            },
          });
          const updatedWallet = await tx.wallet.update({
            where: { id: wallet.id },
            data: {
              availableBalance: { increment: expiresAt > now ? prize.pointsAmount : 0 },
              lifetimeEarned: { increment: prize.pointsAmount },
            },
          });
          newBalance = updatedWallet.availableBalance;
          fulfillmentStatus = GamificationFulfillmentStatus.COMPLETED;
          if (prize.redemptionWindowDays !== null) {
            redemptionExpiresAt = new Date(now.getTime() + prize.redemptionWindowDays * 86_400_000);
          }
        } else if (prize.redemptionWindowDays !== null) {
          redemptionExpiresAt = new Date(now.getTime() + prize.redemptionWindowDays * 86_400_000);
        }
        const updated = await tx.gamificationEntitlement.update({
          where: { programId_id: { programId: principal.programId, id: entitlement.id } },
          data: {
            status: GamificationEntitlementStatus.COMPLETED,
            fulfillmentStatus,
            playedAt: now,
            prizeId: prize.id,
            drawBucket,
            outcomeSnapshot,
            redemptionExpiresAt,
          },
        });
        await this.audit(tx, principal, 'gamification.entitlement.played', 'GamificationEntitlement', updated.id);
        await tx.outboxMessage.create({
          data: {
            programId: principal.programId,
            topic: 'gamification.outcome.recorded',
            payload: { entitlementId: updated.id },
          },
        });
        return {
          status: 200,
          body: {
            entitlementId: updated.id,
            campaignId: entitlement.campaignId,
            campaignName: entitlement.campaign.name,
            mechanic: entitlement.campaign.mechanic,
            status: updated.status,
            outcome: {
              type: prize.outcomeType,
              label: prize.label,
              pointsAwarded: prize.pointsAmount ?? 0,
            },
            fulfillmentStatus,
            playedAt: now.toISOString(),
            redemptionExpiresAt: redemptionExpiresAt?.toISOString() ?? null,
            newBalance,
            pointName: program.currencyName,
          },
        };
      },
    );
  }

  async qualifyEvent(
    tx: Tx,
    event: QualifyingEvent,
  ): Promise<Array<Record<string, unknown>>> {
    const membership = await tx.memberSegment.findMany({
      where: { programId: event.programId, memberId: event.memberId, segment: { isActive: true } },
      include: { segment: true },
    });
    const memberSegments = new Map(membership.map((item) => [item.segmentId, item.segment]));
    const campaigns = await tx.gamificationCampaign.findMany({
      where: {
        programId: event.programId,
        triggerEvent: event.eventType,
        status: {
          in: [
            GamificationCampaignStatus.APPROVED,
            GamificationCampaignStatus.SCHEDULED,
            GamificationCampaignStatus.LIVE,
          ],
        },
        qualificationFrom: { lte: event.occurredAt },
        qualificationTo: { gt: event.occurredAt },
        OR: [
          {
            cohortMode: 'DYNAMIC',
            segments: { some: { segmentId: { in: [...memberSegments.keys()] } } },
          },
          {
            cohortMode: 'FIXED',
            audienceSnapshot: { some: { memberId: event.memberId } },
          },
        ],
      },
      include: {
        segments: { include: { segment: true } },
        audienceSnapshot: { where: { memberId: event.memberId }, select: { memberId: true } },
      },
      orderBy: [{ priority: 'desc' }, { id: 'asc' }],
    });
    const facts = this.eventFacts(event);
    const exclusiveGroups = new Map<string, boolean>();
    const issued: Array<Record<string, unknown>> = [];
    for (const campaign of campaigns) {
      const applicableSegments = campaign.segments.filter(({ segment }) =>
        memberSegments.has(segment.id)
        && segment.businessUnits.some((unit) => campaign.businessUnits.includes(unit)),
      );
      const cohortMatches = campaign.cohortMode === 'FIXED'
        ? campaign.audienceSnapshot.length > 0
        : applicableSegments.length > 0;
      if (!cohortMatches || !campaignMatches(campaign.conditionsJson, facts)) continue;
      if (!campaign.includePriorEvents && campaign.approvedAt && event.occurredAt < campaign.approvedAt) continue;
      if (campaign.exclusiveGroup) {
        const existingPermission = exclusiveGroups.get(campaign.exclusiveGroup);
        if (existingPermission === false || (existingPermission === true && !campaign.allowEventReuse)) continue;
      }

      const candidates = campaign.includePriorEvents
        ? await tx.eventReceipt.findMany({
          where: {
            programId: event.programId,
            memberId: event.memberId,
            eventType: campaign.triggerEvent,
            occurredAt: {
              gte: campaign.qualificationFrom,
              lt: campaign.qualificationTo,
              lte: event.occurredAt,
            },
          },
          orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
          take: 10_001,
          select: {
            id: true,
            programId: true,
            memberId: true,
            eventType: true,
            occurredAt: true,
            amount: true,
            currency: true,
            attributes: true,
          },
        })
        : [event];
      if (candidates.length > 10_000) {
        throw new ServiceUnavailableException({
          code: 'CAMPAIGN_HISTORY_LIMIT',
          message: 'Campaign history exceeds the safe evaluation limit',
        });
      }
      let qualifyingEvidence = candidates.filter((candidate) =>
        campaignMatches(campaign.conditionsJson, this.eventFacts({
          ...candidate,
          amount: candidate.amount.toString(),
        })),
      );
      if (campaign.exclusiveGroup && qualifyingEvidence.length > 0) {
        const otherCampaigns = await tx.gamificationCampaign.findMany({
          where: {
            programId: event.programId,
            exclusiveGroup: campaign.exclusiveGroup,
            id: { not: campaign.id },
          },
          select: { id: true, allowEventReuse: true },
        });
        if (otherCampaigns.length > 0) {
          const reusableByCampaign = new Map(otherCampaigns.map((item) => [item.id, item.allowEventReuse]));
          const previousClaims = await tx.gamificationQualification.findMany({
            where: {
              programId: event.programId,
              campaignId: { in: otherCampaigns.map((item) => item.id) },
              eventId: { in: qualifyingEvidence.map((item) => item.id) },
            },
            select: { eventId: true, campaignId: true },
          });
          const claimsByEvent = new Map<string, string[]>();
          for (const claim of previousClaims) {
            claimsByEvent.set(claim.eventId, [...(claimsByEvent.get(claim.eventId) ?? []), claim.campaignId]);
          }
          qualifyingEvidence = qualifyingEvidence.filter((item) => {
            const claims = claimsByEvent.get(item.id) ?? [];
            return claims.length === 0 || (
              campaign.allowEventReuse && claims.every((campaignId) => reusableByCampaign.get(campaignId) === true)
            );
          });
        }
      }
      if (qualifyingEvidence.length > 0) {
        await tx.gamificationQualification.createMany({
          data: qualifyingEvidence.map((evidence) => ({
            programId: event.programId,
            campaignId: campaign.id,
            memberId: event.memberId,
            eventId: evidence.id,
            occurredAt: evidence.occurredAt,
            ruleVersion: campaign.version,
          })),
          skipDuplicates: true,
        });
        if (campaign.exclusiveGroup) {
          const priorPermission = exclusiveGroups.get(campaign.exclusiveGroup);
          exclusiveGroups.set(
            campaign.exclusiveGroup,
            priorPermission === undefined ? campaign.allowEventReuse : priorPermission && campaign.allowEventReuse,
          );
        }
      }

      const count = await tx.gamificationQualification.count({
        where: {
          programId: event.programId,
          campaignId: campaign.id,
          memberId: event.memberId,
          occurredAt: { gte: campaign.qualificationFrom, lt: campaign.qualificationTo },
        },
      });
      const cycleLimit = campaign.repeatable ? campaign.participationLimit : Math.min(1, campaign.participationLimit);
      const completedCycles = Math.min(Math.floor(count / campaign.qualificationThreshold), cycleLimit);
      for (let cycle = 0; cycle < completedCycles; cycle += 1) {
        const exists = await tx.gamificationEntitlement.findUnique({
          where: {
            programId_campaignId_memberId_cycle: {
              programId: event.programId,
              campaignId: campaign.id,
              memberId: event.memberId,
              cycle,
            },
          },
          select: { id: true },
        });
        if (exists) continue;
        const entitlement = await tx.gamificationEntitlement.create({
          data: {
            programId: event.programId,
            campaignId: campaign.id,
            memberId: event.memberId,
            qualifyingEventId: event.id,
            cycle,
            campaignVersion: campaign.version,
            status: new Date(event.occurredAt.getTime() + campaign.playWindowDays * 86_400_000) <= new Date()
              ? GamificationEntitlementStatus.EXPIRED
              : GamificationEntitlementStatus.PENDING,
            qualifiedAt: event.occurredAt,
            playExpiresAt: new Date(event.occurredAt.getTime() + campaign.playWindowDays * 86_400_000),
          },
        });
        issued.push({
          id: entitlement.id,
          campaignId: campaign.id,
          campaignName: campaign.name,
          mechanic: campaign.mechanic,
          status: entitlement.status,
          playExpiresAt: entitlement.playExpiresAt.toISOString(),
        });
        await tx.outboxMessage.create({
          data: {
            programId: event.programId,
            topic: 'gamification.entitlement.created',
            payload: { entitlementId: entitlement.id },
          },
        });
      }
    }
    return issued;
  }

  private validateCampaignInput(input: CreateGamificationCampaignDto): void {
    validateCampaignConditions(input.conditionsJson);
    validatePrizeDistribution(input.prizes);
    const from = new Date(input.qualificationFrom);
    const to = new Date(input.qualificationTo);
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || to <= from) {
      throw new BadRequestException({
        code: 'INVALID_CAMPAIGN_INTERVAL',
        message: 'qualificationTo must be later than qualificationFrom',
      });
    }
    try {
      new Intl.DateTimeFormat('en', { timeZone: input.timezone }).format();
    } catch {
      throw new BadRequestException({
        code: 'INVALID_CAMPAIGN_TIMEZONE',
        message: 'Campaign timezone is invalid',
      });
    }
    if (input.allowEventReuse && !input.exclusiveGroup?.trim()) {
      throw new BadRequestException({
        code: 'EXCLUSIVE_GROUP_REQUIRED',
        message: 'Event reuse can only be enabled for an explicitly named exclusive group',
      });
    }
    if (!input.repeatable && input.participationLimit > 1) {
      throw new BadRequestException({
        code: 'INVALID_PARTICIPATION_LIMIT',
        message: 'A non-repeatable campaign must have a participation limit of one',
      });
    }
  }

  private async validateSegmentSelection(
    tx: Tx,
    programId: string,
    segmentIds: string[],
    businessUnits: string[],
  ): Promise<void> {
    const segments = await tx.programSegment.findMany({
      where: { programId, id: { in: segmentIds }, isActive: true },
    });
    if (segments.length !== segmentIds.length) {
      throw new BadRequestException({
        code: 'INVALID_CAMPAIGN_SEGMENT',
        message: 'Every selected segment must be active in the same program',
      });
    }
    if (segments.some((segment) => !segment.businessUnits.some((unit) => businessUnits.includes(unit)))) {
      throw new BadRequestException({
        code: 'SEGMENT_BUSINESS_UNIT_MISMATCH',
        message: 'Each campaign segment must share at least one configured business unit',
      });
    }
  }

  private async replaceCampaignConfiguration(
    tx: Tx,
    programId: string,
    campaignId: string,
    input: CreateGamificationCampaignDto,
  ): Promise<void> {
    await tx.gamificationCampaignSegment.deleteMany({ where: { programId, campaignId } });
    await tx.gamificationPrize.deleteMany({ where: { programId, campaignId } });
    await tx.gamificationCampaignSegment.createMany({
      data: input.segmentIds.map((segmentId) => ({ programId, campaignId, segmentId })),
    });
    await tx.gamificationPrize.createMany({
      data: input.prizes.map((prize, sortOrder) => ({
        programId,
        campaignId,
        label: prize.label,
        outcomeType: prize.outcomeType as GamificationOutcomeType,
        pointsAmount: prize.pointsAmount ?? null,
        weightBasisPoints: prize.weightBasisPoints,
        redemptionWindowDays: prize.redemptionWindowDays ?? null,
        sortOrder,
      })),
    });
  }

  private campaignResponse(campaign: {
    id: string;
    name: string;
    objective: string;
    conversionEvent: string;
    businessUnits: string[];
    mechanic: GamificationMechanic;
    triggerEvent: string;
    conditionsJson: Prisma.JsonValue;
    qualificationThreshold: number;
    qualificationFrom: Date;
    qualificationTo: Date;
    timezone: string;
    includePriorEvents: boolean;
    cohortMode: string;
    playWindowDays: number;
    priority: number;
    exclusiveGroup: string | null;
    allowEventReuse: boolean;
    repeatable: boolean;
    participationLimit: number;
    status: GamificationCampaignStatus;
    version: number;
    segments: Array<{ segment: { id: string; code: string; name: string; businessUnits: string[] } }>;
    prizes: Array<{
      id: string;
      label: string;
      outcomeType: GamificationOutcomeType;
      pointsAmount: number | null;
      weightBasisPoints: number;
      redemptionWindowDays: number | null;
      sortOrder: number;
    }>;
  }): Record<string, unknown> {
    return {
      id: campaign.id,
      name: campaign.name,
      objective: campaign.objective,
      conversionEvent: campaign.conversionEvent,
      businessUnits: campaign.businessUnits,
      mechanic: campaign.mechanic,
      triggerEvent: campaign.triggerEvent,
      conditionsJson: campaign.conditionsJson,
      qualificationThreshold: campaign.qualificationThreshold,
      qualificationFrom: campaign.qualificationFrom.toISOString(),
      qualificationTo: campaign.qualificationTo.toISOString(),
      timezone: campaign.timezone,
      includePriorEvents: campaign.includePriorEvents,
      cohortMode: campaign.cohortMode,
      playWindowDays: campaign.playWindowDays,
      priority: campaign.priority,
      exclusiveGroup: campaign.exclusiveGroup,
      allowEventReuse: campaign.allowEventReuse,
      repeatable: campaign.repeatable,
      participationLimit: campaign.participationLimit,
      status: effectiveStatus(campaign.status, campaign.qualificationFrom, campaign.qualificationTo),
      version: campaign.version,
      segments: campaign.segments.map(({ segment }) => ({
        id: segment.id,
        code: segment.code,
        name: segment.name,
        businessUnits: segment.businessUnits,
      })),
      prizes: campaign.prizes.map((prize) => ({
        id: prize.id,
        label: prize.label,
        outcomeType: prize.outcomeType,
        pointsAmount: prize.pointsAmount,
        weightBasisPoints: prize.weightBasisPoints,
        redemptionWindowDays: prize.redemptionWindowDays,
        sortOrder: prize.sortOrder,
      })),
    };
  }

  private entitlementResponse(entitlement: {
    id: string;
    campaignId: string;
    status: GamificationEntitlementStatus;
    fulfillmentStatus: GamificationFulfillmentStatus;
    qualifiedAt: Date;
    playExpiresAt: Date;
    playedAt: Date | null;
    outcomeSnapshot: Prisma.JsonValue | null;
    redemptionExpiresAt: Date | null;
    campaign: { name: string; mechanic: GamificationMechanic; businessUnits: string[] };
    prize: { label: string; outcomeType: GamificationOutcomeType; pointsAmount: number | null } | null;
  }): Record<string, unknown> {
    const currentStatus = entitlement.status === GamificationEntitlementStatus.PENDING
      && entitlement.playExpiresAt <= new Date()
      ? GamificationEntitlementStatus.EXPIRED
      : entitlement.status;
    const outcome = entitlement.outcomeSnapshot === null
      ? null
      : isRecord(entitlement.outcomeSnapshot);
    return {
      id: entitlement.id,
      campaignId: entitlement.campaignId,
      campaignName: entitlement.campaign.name,
      mechanic: entitlement.campaign.mechanic,
      businessUnits: entitlement.campaign.businessUnits,
      status: currentStatus,
      fulfillmentStatus: entitlement.fulfillmentStatus,
      qualifiedAt: entitlement.qualifiedAt.toISOString(),
      playExpiresAt: entitlement.playExpiresAt.toISOString(),
      playedAt: entitlement.playedAt?.toISOString() ?? null,
      redemptionExpiresAt: entitlement.redemptionExpiresAt?.toISOString() ?? null,
      outcome,
      prize: entitlement.prize ? {
        label: entitlement.prize.label,
        outcomeType: entitlement.prize.outcomeType,
        pointsAmount: entitlement.prize.pointsAmount,
      } : null,
    };
  }

  private eventFacts(event: QualifyingEvent): Record<string, unknown> {
    return {
      eventType: event.eventType,
      occurredAt: event.occurredAt.toISOString(),
      amount: event.amount,
      currency: event.currency,
      attributes: isRecord(event.attributes),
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
}
