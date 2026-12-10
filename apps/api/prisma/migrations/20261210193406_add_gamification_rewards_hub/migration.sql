-- CreateEnum
CREATE TYPE "GamificationMechanic" AS ENUM ('SPIN_WHEEL', 'SCRATCH_CARD');

-- CreateEnum
CREATE TYPE "GamificationCampaignStatus" AS ENUM ('DRAFT', 'APPROVED', 'SCHEDULED', 'LIVE', 'PAUSED', 'ENDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "GamificationOutcomeType" AS ENUM ('POINTS', 'NO_PRIZE');

-- CreateEnum
CREATE TYPE "GamificationEntitlementStatus" AS ENUM ('PENDING', 'COMPLETED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "GamificationFulfillmentStatus" AS ENUM ('NOT_REQUIRED', 'PENDING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "CampaignCohortMode" AS ENUM ('DYNAMIC', 'FIXED');

-- AlterTable
ALTER TABLE "LedgerEntry" ADD COLUMN     "gamificationEntitlementId" TEXT;

-- CreateTable
CREATE TABLE "ProgramSegment" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "businessUnits" TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProgramSegment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberSegment" (
    "programId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "segmentId" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "assignedBy" TEXT,

    CONSTRAINT "MemberSegment_pkey" PRIMARY KEY ("programId","memberId","segmentId")
);

-- CreateTable
CREATE TABLE "GamificationCampaign" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "objective" TEXT NOT NULL,
    "conversionEvent" TEXT NOT NULL,
    "businessUnits" TEXT[],
    "mechanic" "GamificationMechanic" NOT NULL,
    "triggerEvent" TEXT NOT NULL,
    "conditionsJson" JSONB NOT NULL,
    "qualificationThreshold" INTEGER NOT NULL,
    "qualificationFrom" TIMESTAMP(3) NOT NULL,
    "qualificationTo" TIMESTAMP(3) NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "includePriorEvents" BOOLEAN NOT NULL DEFAULT false,
    "playWindowDays" INTEGER NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "exclusiveGroup" TEXT,
    "allowEventReuse" BOOLEAN NOT NULL DEFAULT false,
    "repeatable" BOOLEAN NOT NULL DEFAULT false,
    "participationLimit" INTEGER NOT NULL DEFAULT 1,
    "cohortMode" "CampaignCohortMode" NOT NULL DEFAULT 'DYNAMIC',
    "status" "GamificationCampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GamificationCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GamificationCampaignSegment" (
    "programId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "segmentId" TEXT NOT NULL,

    CONSTRAINT "GamificationCampaignSegment_pkey" PRIMARY KEY ("programId","campaignId","segmentId")
);

-- CreateTable
CREATE TABLE "GamificationCampaignAudience" (
    "programId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "snapshotAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GamificationCampaignAudience_pkey" PRIMARY KEY ("programId","campaignId","memberId")
);

-- CreateTable
CREATE TABLE "GamificationPrize" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "outcomeType" "GamificationOutcomeType" NOT NULL,
    "pointsAmount" INTEGER,
    "weightBasisPoints" INTEGER NOT NULL,
    "redemptionWindowDays" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GamificationPrize_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GamificationQualification" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "ruleVersion" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GamificationQualification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GamificationEntitlement" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "qualifyingEventId" TEXT NOT NULL,
    "cycle" INTEGER NOT NULL,
    "campaignVersion" INTEGER NOT NULL,
    "status" "GamificationEntitlementStatus" NOT NULL DEFAULT 'PENDING',
    "fulfillmentStatus" "GamificationFulfillmentStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
    "qualifiedAt" TIMESTAMP(3) NOT NULL,
    "playExpiresAt" TIMESTAMP(3) NOT NULL,
    "playedAt" TIMESTAMP(3),
    "prizeId" TEXT,
    "drawBucket" INTEGER,
    "outcomeSnapshot" JSONB,
    "redemptionExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GamificationEntitlement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProgramSegment_programId_isActive_idx" ON "ProgramSegment"("programId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "ProgramSegment_programId_id_key" ON "ProgramSegment"("programId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProgramSegment_programId_code_key" ON "ProgramSegment"("programId", "code");

-- CreateIndex
CREATE INDEX "MemberSegment_programId_segmentId_memberId_idx" ON "MemberSegment"("programId", "segmentId", "memberId");

-- CreateIndex
CREATE INDEX "GamificationCampaign_programId_status_qualificationFrom_qua_idx" ON "GamificationCampaign"("programId", "status", "qualificationFrom", "qualificationTo");

-- CreateIndex
CREATE INDEX "GamificationCampaign_programId_triggerEvent_status_idx" ON "GamificationCampaign"("programId", "triggerEvent", "status");

-- CreateIndex
CREATE UNIQUE INDEX "GamificationCampaign_programId_id_key" ON "GamificationCampaign"("programId", "id");

-- CreateIndex
CREATE INDEX "GamificationCampaignSegment_programId_segmentId_campaignId_idx" ON "GamificationCampaignSegment"("programId", "segmentId", "campaignId");

-- CreateIndex
CREATE INDEX "GamificationCampaignAudience_programId_memberId_campaignId_idx" ON "GamificationCampaignAudience"("programId", "memberId", "campaignId");

-- CreateIndex
CREATE INDEX "GamificationPrize_programId_campaignId_sortOrder_idx" ON "GamificationPrize"("programId", "campaignId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "GamificationPrize_programId_id_key" ON "GamificationPrize"("programId", "id");

-- CreateIndex
CREATE INDEX "GamificationQualification_programId_campaignId_memberId_occ_idx" ON "GamificationQualification"("programId", "campaignId", "memberId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "GamificationQualification_programId_campaignId_eventId_key" ON "GamificationQualification"("programId", "campaignId", "eventId");

-- CreateIndex
CREATE UNIQUE INDEX "GamificationQualification_programId_id_key" ON "GamificationQualification"("programId", "id");

-- CreateIndex
CREATE INDEX "GamificationEntitlement_programId_memberId_status_playExpir_idx" ON "GamificationEntitlement"("programId", "memberId", "status", "playExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "GamificationEntitlement_programId_id_key" ON "GamificationEntitlement"("programId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "GamificationEntitlement_programId_campaignId_memberId_cycle_key" ON "GamificationEntitlement"("programId", "campaignId", "memberId", "cycle");

-- CreateIndex
CREATE INDEX "LedgerEntry_programId_gamificationEntitlementId_idx" ON "LedgerEntry"("programId", "gamificationEntitlementId");

-- AddForeignKey
ALTER TABLE "ProgramSegment" ADD CONSTRAINT "ProgramSegment_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberSegment" ADD CONSTRAINT "MemberSegment_programId_memberId_fkey" FOREIGN KEY ("programId", "memberId") REFERENCES "Member"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberSegment" ADD CONSTRAINT "MemberSegment_programId_segmentId_fkey" FOREIGN KEY ("programId", "segmentId") REFERENCES "ProgramSegment"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GamificationCampaign" ADD CONSTRAINT "GamificationCampaign_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GamificationCampaignSegment" ADD CONSTRAINT "GamificationCampaignSegment_programId_campaignId_fkey" FOREIGN KEY ("programId", "campaignId") REFERENCES "GamificationCampaign"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GamificationCampaignSegment" ADD CONSTRAINT "GamificationCampaignSegment_programId_segmentId_fkey" FOREIGN KEY ("programId", "segmentId") REFERENCES "ProgramSegment"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GamificationCampaignAudience" ADD CONSTRAINT "GamificationCampaignAudience_programId_campaignId_fkey" FOREIGN KEY ("programId", "campaignId") REFERENCES "GamificationCampaign"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GamificationCampaignAudience" ADD CONSTRAINT "GamificationCampaignAudience_programId_memberId_fkey" FOREIGN KEY ("programId", "memberId") REFERENCES "Member"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GamificationPrize" ADD CONSTRAINT "GamificationPrize_programId_campaignId_fkey" FOREIGN KEY ("programId", "campaignId") REFERENCES "GamificationCampaign"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GamificationQualification" ADD CONSTRAINT "GamificationQualification_programId_campaignId_fkey" FOREIGN KEY ("programId", "campaignId") REFERENCES "GamificationCampaign"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GamificationQualification" ADD CONSTRAINT "GamificationQualification_programId_memberId_fkey" FOREIGN KEY ("programId", "memberId") REFERENCES "Member"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GamificationQualification" ADD CONSTRAINT "GamificationQualification_programId_eventId_fkey" FOREIGN KEY ("programId", "eventId") REFERENCES "EventReceipt"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GamificationEntitlement" ADD CONSTRAINT "GamificationEntitlement_programId_campaignId_fkey" FOREIGN KEY ("programId", "campaignId") REFERENCES "GamificationCampaign"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GamificationEntitlement" ADD CONSTRAINT "GamificationEntitlement_programId_memberId_fkey" FOREIGN KEY ("programId", "memberId") REFERENCES "Member"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GamificationEntitlement" ADD CONSTRAINT "GamificationEntitlement_programId_qualifyingEventId_fkey" FOREIGN KEY ("programId", "qualifyingEventId") REFERENCES "EventReceipt"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GamificationEntitlement" ADD CONSTRAINT "GamificationEntitlement_programId_prizeId_fkey" FOREIGN KEY ("programId", "prizeId") REFERENCES "GamificationPrize"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_programId_gamificationEntitlementId_fkey" FOREIGN KEY ("programId", "gamificationEntitlementId") REFERENCES "GamificationEntitlement"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
