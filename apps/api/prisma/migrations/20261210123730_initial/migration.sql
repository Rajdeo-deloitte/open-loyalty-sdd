-- CreateEnum
CREATE TYPE "ProgramStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "MemberStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "LedgerEntryType" AS ENUM ('EARN', 'BURN', 'EXPIRE', 'ADJUST');

-- CreateEnum
CREATE TYPE "LedgerDirection" AS ENUM ('CREDIT', 'DEBIT');

-- CreateEnum
CREATE TYPE "CampaignRewardType" AS ENUM ('FIXED', 'MULTIPLIER', 'PERCENTAGE');

-- CreateEnum
CREATE TYPE "VoucherStatus" AS ENUM ('ISSUED', 'REDEEMED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "IdempotencyState" AS ENUM ('PROCESSING', 'COMPLETED');

-- CreateEnum
CREATE TYPE "OutboxStatus" AS ENUM ('PENDING', 'PUBLISHED', 'DEAD_LETTER');

-- CreateTable
CREATE TABLE "Program" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "currencyName" TEXT NOT NULL DEFAULT 'Points',
    "defaultExpirationDays" INTEGER NOT NULL DEFAULT 365,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "status" "ProgramStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Program_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CurrencyRate" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "pointsPerUnit" DECIMAL(14,6) NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CurrencyRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tier" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "minPointsThreshold" INTEGER NOT NULL DEFAULT 0,
    "evaluationWindowDays" INTEGER NOT NULL DEFAULT 365,
    "earnMultiplier" DECIMAL(8,4) NOT NULL DEFAULT 1.00,
    "benefitsJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Tier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Member" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "externalId" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "loyaltyCardCode" TEXT NOT NULL,
    "authSubject" TEXT,
    "tierId" TEXT,
    "status" "MemberStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Wallet" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "availableBalance" INTEGER NOT NULL DEFAULT 0,
    "pendingBalance" INTEGER NOT NULL DEFAULT 0,
    "lifetimeEarned" INTEGER NOT NULL DEFAULT 0,
    "lifetimeSpent" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Wallet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventReceipt" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "sourceClient" TEXT NOT NULL,
    "referenceId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "attributes" JSONB,
    "canonicalHash" TEXT NOT NULL,
    "rateSnapshot" DECIMAL(14,6) NOT NULL,
    "pointsAwarded" INTEGER NOT NULL DEFAULT 0,
    "result" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "eventId" TEXT,
    "type" "LedgerEntryType" NOT NULL,
    "direction" "LedgerDirection" NOT NULL,
    "amount" INTEGER NOT NULL,
    "remainingAmount" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3),
    "sourceOperation" TEXT,
    "actorSubject" TEXT,
    "reason" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BurnAllocation" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "debitEntryId" TEXT NOT NULL,
    "earningEntryId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BurnAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Campaign" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "triggerEvent" TEXT NOT NULL,
    "conditionsJson" JSONB NOT NULL,
    "rewardType" "CampaignRewardType" NOT NULL,
    "rewardValue" DECIMAL(14,4) NOT NULL,
    "maxAwardPoints" INTEGER,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "stackable" BOOLEAN NOT NULL DEFAULT true,
    "activeFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activeTo" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reward" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "pointsCost" INTEGER NOT NULL,
    "stockCount" INTEGER,
    "voucherCodePrefix" TEXT NOT NULL DEFAULT 'RWD',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "activeFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activeTo" TIMESTAMP(3),
    "voucherExpiryDays" INTEGER,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Reward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberVoucher" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "rewardId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "status" "VoucherStatus" NOT NULL DEFAULT 'ISSUED',
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "redeemedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "MemberVoucher_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdempotencyRecord" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "principalId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "state" "IdempotencyState" NOT NULL DEFAULT 'PROCESSING',
    "responseStatus" INTEGER,
    "responseBody" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboxMessage" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "OutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutboxMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditRecord" (
    "id" TEXT NOT NULL,
    "programId" TEXT NOT NULL,
    "actorSubject" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "reason" TEXT,
    "requestId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CurrencyRate_programId_currency_effectiveFrom_effectiveTo_idx" ON "CurrencyRate"("programId", "currency", "effectiveFrom", "effectiveTo");

-- CreateIndex
CREATE UNIQUE INDEX "CurrencyRate_programId_currency_effectiveFrom_key" ON "CurrencyRate"("programId", "currency", "effectiveFrom");

-- CreateIndex
CREATE INDEX "Tier_programId_minPointsThreshold_idx" ON "Tier"("programId", "minPointsThreshold");

-- CreateIndex
CREATE UNIQUE INDEX "Tier_programId_id_key" ON "Tier"("programId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Tier_programId_name_key" ON "Tier"("programId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Member_loyaltyCardCode_key" ON "Member"("loyaltyCardCode");

-- CreateIndex
CREATE UNIQUE INDEX "Member_authSubject_key" ON "Member"("authSubject");

-- CreateIndex
CREATE INDEX "Member_programId_status_createdAt_idx" ON "Member"("programId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Member_programId_id_key" ON "Member"("programId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Member_programId_email_key" ON "Member"("programId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "Member_programId_externalId_key" ON "Member"("programId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "Wallet_memberId_key" ON "Wallet"("memberId");

-- CreateIndex
CREATE INDEX "Wallet_programId_updatedAt_idx" ON "Wallet"("programId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Wallet_programId_memberId_key" ON "Wallet"("programId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "Wallet_programId_id_key" ON "Wallet"("programId", "id");

-- CreateIndex
CREATE INDEX "EventReceipt_programId_memberId_occurredAt_idx" ON "EventReceipt"("programId", "memberId", "occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "EventReceipt_programId_sourceClient_referenceId_key" ON "EventReceipt"("programId", "sourceClient", "referenceId");

-- CreateIndex
CREATE UNIQUE INDEX "EventReceipt_programId_id_key" ON "EventReceipt"("programId", "id");

-- CreateIndex
CREATE INDEX "LedgerEntry_programId_walletId_createdAt_id_idx" ON "LedgerEntry"("programId", "walletId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "LedgerEntry_programId_walletId_type_expiresAt_idx" ON "LedgerEntry"("programId", "walletId", "type", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerEntry_programId_id_key" ON "LedgerEntry"("programId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerEntry_programId_sourceOperation_key" ON "LedgerEntry"("programId", "sourceOperation");

-- CreateIndex
CREATE INDEX "BurnAllocation_programId_earningEntryId_idx" ON "BurnAllocation"("programId", "earningEntryId");

-- CreateIndex
CREATE INDEX "BurnAllocation_programId_debitEntryId_idx" ON "BurnAllocation"("programId", "debitEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "BurnAllocation_programId_id_key" ON "BurnAllocation"("programId", "id");

-- CreateIndex
CREATE INDEX "Campaign_programId_triggerEvent_isActive_activeFrom_activeT_idx" ON "Campaign"("programId", "triggerEvent", "isActive", "activeFrom", "activeTo");

-- CreateIndex
CREATE UNIQUE INDEX "Campaign_programId_id_key" ON "Campaign"("programId", "id");

-- CreateIndex
CREATE INDEX "Reward_programId_isActive_activeFrom_activeTo_idx" ON "Reward"("programId", "isActive", "activeFrom", "activeTo");

-- CreateIndex
CREATE UNIQUE INDEX "Reward_programId_id_key" ON "Reward"("programId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MemberVoucher_code_key" ON "MemberVoucher"("code");

-- CreateIndex
CREATE INDEX "MemberVoucher_programId_memberId_status_idx" ON "MemberVoucher"("programId", "memberId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "MemberVoucher_programId_id_key" ON "MemberVoucher"("programId", "id");

-- CreateIndex
CREATE INDEX "IdempotencyRecord_expiresAt_idx" ON "IdempotencyRecord"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyRecord_programId_principalId_operation_key_key" ON "IdempotencyRecord"("programId", "principalId", "operation", "key");

-- CreateIndex
CREATE INDEX "OutboxMessage_status_availableAt_idx" ON "OutboxMessage"("status", "availableAt");

-- CreateIndex
CREATE INDEX "AuditRecord_programId_createdAt_idx" ON "AuditRecord"("programId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditRecord_programId_targetType_targetId_idx" ON "AuditRecord"("programId", "targetType", "targetId");

-- AddForeignKey
ALTER TABLE "CurrencyRate" ADD CONSTRAINT "CurrencyRate_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tier" ADD CONSTRAINT "Tier_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_tierId_fkey" FOREIGN KEY ("tierId") REFERENCES "Tier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Wallet" ADD CONSTRAINT "Wallet_programId_memberId_fkey" FOREIGN KEY ("programId", "memberId") REFERENCES "Member"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventReceipt" ADD CONSTRAINT "EventReceipt_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventReceipt" ADD CONSTRAINT "EventReceipt_programId_memberId_fkey" FOREIGN KEY ("programId", "memberId") REFERENCES "Member"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_programId_walletId_fkey" FOREIGN KEY ("programId", "walletId") REFERENCES "Wallet"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_programId_eventId_fkey" FOREIGN KEY ("programId", "eventId") REFERENCES "EventReceipt"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BurnAllocation" ADD CONSTRAINT "BurnAllocation_programId_debitEntryId_fkey" FOREIGN KEY ("programId", "debitEntryId") REFERENCES "LedgerEntry"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BurnAllocation" ADD CONSTRAINT "BurnAllocation_programId_earningEntryId_fkey" FOREIGN KEY ("programId", "earningEntryId") REFERENCES "LedgerEntry"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reward" ADD CONSTRAINT "Reward_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberVoucher" ADD CONSTRAINT "MemberVoucher_programId_memberId_fkey" FOREIGN KEY ("programId", "memberId") REFERENCES "Member"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberVoucher" ADD CONSTRAINT "MemberVoucher_programId_rewardId_fkey" FOREIGN KEY ("programId", "rewardId") REFERENCES "Reward"("programId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdempotencyRecord" ADD CONSTRAINT "IdempotencyRecord_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboxMessage" ADD CONSTRAINT "OutboxMessage_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditRecord" ADD CONSTRAINT "AuditRecord_programId_fkey" FOREIGN KEY ("programId") REFERENCES "Program"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
