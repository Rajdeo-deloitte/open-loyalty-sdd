import {
  CampaignCohortMode,
  CampaignRewardType,
  GamificationCampaignStatus,
  GamificationMechanic,
  GamificationOutcomeType,
  MemberStatus,
  PrismaClient,
  ProgramStatus,
} from '@prisma/client';

if (process.env.NODE_ENV === 'production') {
  throw new Error('Demo seed is disabled when NODE_ENV=production');
}

const prisma = new PrismaClient();
const programId = '00000000-0000-4000-8000-000000000001';
const memberSubject = '00000000-0000-4000-8000-000000000101';
const demoSegmentCode = 'DEMO_MULTI_BU';
const demoGamificationCampaignId = '00000000-0000-4000-8000-000000000201';
const tiers = [
  { name: 'Bronze', minPointsThreshold: 0, earnMultiplier: '1.0000' },
  { name: 'Silver', minPointsThreshold: 100, earnMultiplier: '1.2000' },
  { name: 'Gold', minPointsThreshold: 500, earnMultiplier: '1.5000' },
];

async function seed(): Promise<void> {
  await prisma.program.upsert({
    where: { id: programId },
    create: {
      id: programId,
      name: 'OpenLoyalty Demo',
      currencyName: 'Points',
      defaultExpirationDays: 365,
      timezone: 'UTC',
      status: ProgramStatus.ACTIVE,
    },
    update: { status: ProgramStatus.ACTIVE },
  });

  const tierRecords = new Map<string, string>();
  for (const tier of tiers) {
    const record = await prisma.tier.upsert({
      where: { programId_name: { programId, name: tier.name } },
      create: {
        programId,
        name: tier.name,
        minPointsThreshold: tier.minPointsThreshold,
        evaluationWindowDays: 365,
        earnMultiplier: tier.earnMultiplier,
      },
      update: {
        minPointsThreshold: tier.minPointsThreshold,
        evaluationWindowDays: 365,
        earnMultiplier: tier.earnMultiplier,
      },
    });
    tierRecords.set(tier.name, record.id);
  }

  const bronzeTierId = tierRecords.get('Bronze');
  if (!bronzeTierId) throw new Error('Demo Bronze tier was not created');
  const member = await prisma.member.upsert({
    where: { authSubject: memberSubject },
    create: {
      id: memberSubject,
      programId,
      externalId: 'demo-member-001',
      email: 'member@openloyalty.test',
      loyaltyCardCode: 'CARD-LOCAL-DEMO-0001',
      authSubject: memberSubject,
      status: MemberStatus.ACTIVE,
      tierId: bronzeTierId,
      wallet: { create: {} },
    },
    update: {
      externalId: 'demo-member-001',
      email: 'member@openloyalty.test',
      status: MemberStatus.ACTIVE,
    },
  });
  await prisma.wallet.upsert({
    where: { memberId: member.id },
    create: { programId, memberId: member.id },
    update: {},
  });

  await prisma.currencyRate.upsert({
    where: {
      programId_currency_effectiveFrom: {
        programId,
        currency: 'USD',
        effectiveFrom: new Date('2020-01-01T00:00:00.000Z'),
      },
    },
    create: {
      programId,
      currency: 'USD',
      pointsPerUnit: '1.000000',
      effectiveFrom: new Date('2020-01-01T00:00:00.000Z'),
    },
    update: { pointsPerUnit: '1.000000', effectiveTo: null },
  });

  const campaign = await prisma.campaign.findFirst({
    where: { programId, name: 'Demo order bonus' },
  });
  if (campaign) {
    await prisma.campaign.update({
      where: { id: campaign.id },
      data: { isActive: true, activeFrom: new Date('2020-01-01T00:00:00.000Z'), activeTo: null },
    });
  } else {
    await prisma.campaign.create({
      data: {
        programId,
        name: 'Demo order bonus',
        triggerEvent: 'order.completed',
        conditionsJson: { all: [{ path: 'eventType', op: 'eq', value: 'order.completed' }] },
        rewardType: CampaignRewardType.FIXED,
        rewardValue: '50.0000',
        priority: 10,
        stackable: true,
        activeFrom: new Date('2020-01-01T00:00:00.000Z'),
      },
    });
  }

  const reward = await prisma.reward.findFirst({
    where: { programId, title: 'Demo coffee voucher' },
  });
  if (reward) {
    await prisma.reward.update({
      where: { id: reward.id },
      data: { isActive: true, stockCount: 100 },
    });
  } else {
    await prisma.reward.create({
      data: {
        programId,
        title: 'Demo coffee voucher',
        description: 'Local demo reward',
        pointsCost: 25,
        stockCount: 100,
        voucherCodePrefix: 'DEMO',
        isActive: true,
        voucherExpiryDays: 30,
      },
    });
  }

  const demoSegment = await prisma.programSegment.upsert({
    where: { programId_code: { programId, code: demoSegmentCode } },
    create: {
      programId,
      code: demoSegmentCode,
      name: 'Local demo multi-BU audience',
      businessUnits: ['LPG', 'LUBES', 'RETAIL'],
    },
    update: { isActive: true, businessUnits: ['LPG', 'LUBES', 'RETAIL'] },
  });
  await prisma.memberSegment.upsert({
    where: {
      programId_memberId_segmentId: {
        programId,
        memberId: member.id,
        segmentId: demoSegment.id,
      },
    },
    create: { programId, memberId: member.id, segmentId: demoSegment.id, assignedBy: 'local-demo-seed' },
    update: {},
  });

  const gamificationCampaign = await prisma.gamificationCampaign.upsert({
    where: { programId_id: { programId, id: demoGamificationCampaignId } },
    create: {
      id: demoGamificationCampaignId,
      programId,
      name: 'Demo order Spin the Wheel',
      objective: 'Demonstrate campaign-qualified participation in the local demo',
      conversionEvent: 'order.completed',
      businessUnits: ['LPG', 'LUBES', 'RETAIL'],
      mechanic: GamificationMechanic.SPIN_WHEEL,
      triggerEvent: 'order.completed',
      conditionsJson: { all: [{ path: 'eventType', op: 'eq', value: 'order.completed' }] },
      qualificationThreshold: 1,
      qualificationFrom: new Date('2020-01-01T00:00:00.000Z'),
      qualificationTo: new Date('2035-01-01T00:00:00.000Z'),
      timezone: 'UTC',
      includePriorEvents: false,
      playWindowDays: 30,
      priority: 100,
      allowEventReuse: false,
      repeatable: true,
      participationLimit: 10_000,
      cohortMode: CampaignCohortMode.DYNAMIC,
      status: GamificationCampaignStatus.LIVE,
      approvedBy: 'local-demo-seed',
      approvedAt: new Date('2020-01-01T00:00:00.000Z'),
    },
    update: {
      repeatable: true,
      participationLimit: 10_000,
    },
  });
  await prisma.gamificationCampaignSegment.upsert({
    where: {
      programId_campaignId_segmentId: {
        programId,
        campaignId: gamificationCampaign.id,
        segmentId: demoSegment.id,
      },
    },
    create: { programId, campaignId: gamificationCampaign.id, segmentId: demoSegment.id },
    update: {},
  });
  if (await prisma.gamificationPrize.count({ where: { programId, campaignId: gamificationCampaign.id } }) === 0) {
    await prisma.gamificationPrize.createMany({
      data: [
        {
          programId,
          campaignId: gamificationCampaign.id,
          label: 'Better luck next time',
          outcomeType: GamificationOutcomeType.NO_PRIZE,
          weightBasisPoints: 5000,
          sortOrder: 0,
        },
        {
          programId,
          campaignId: gamificationCampaign.id,
          label: '25 demo points',
          outcomeType: GamificationOutcomeType.POINTS,
          pointsAmount: 25,
          weightBasisPoints: 5000,
          sortOrder: 1,
        },
      ],
    });
  }

  console.log(`Seeded local demo program ${programId}, member ${member.id}, and campaign ${gamificationCampaign.id}`);
}

seed()
  .catch((error: unknown) => {
    console.error('Demo seed failed', error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
