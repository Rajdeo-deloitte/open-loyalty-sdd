import {
  IsBoolean,
  IsDateString,
  IsEmail,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PartialType } from '@nestjs/swagger';

export class EnrollMemberDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  externalId?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(320)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;
}

export class EventIngestionDto {
  @IsOptional()
  @IsString()
  memberId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  memberExternalId?: string;

  @IsString()
  @Length(1, 100)
  eventType!: string;

  @IsDateString()
  occurredAt!: string;

  @IsString()
  @Matches(/^(0|[1-9]\d*)(\.\d{1,4})?$/)
  amount!: string;

  @IsString()
  @Length(3, 3)
  @Matches(/^[A-Z]{3}$/)
  currency!: string;

  @IsString()
  @Length(1, 200)
  referenceId!: string;

  @IsOptional()
  @IsObject()
  attributes?: Record<string, unknown>;
}

export class CreateRewardDto {
  @IsString()
  @Length(1, 120)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsInt()
  @Min(1)
  @Max(2_000_000_000)
  pointsCost!: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2_000_000_000)
  stockCount?: number;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Z0-9]{2,8}$/)
  voucherCodePrefix?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3650)
  voucherExpiryDays?: number;
}

export class CreateCampaignDto {
  @IsString()
  @Length(1, 120)
  name!: string;

  @IsString()
  @Length(1, 100)
  triggerEvent!: string;

  @IsObject()
  conditionsJson!: Record<string, unknown>;

  @IsString()
  @Matches(/^(FIXED|MULTIPLIER|PERCENTAGE)$/)
  rewardType!: string;

  @IsString()
  @Matches(/^\d+(\.\d{1,4})?$/)
  rewardValue!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  maxAwardPoints?: number;

  @IsOptional()
  @IsInt()
  priority?: number;

  @IsOptional()
  @IsBoolean()
  stackable?: boolean;

  @IsOptional()
  @IsDateString()
  activeFrom?: string;

  @IsOptional()
  @IsDateString()
  activeTo?: string;
}

export class UpdateCampaignDto extends PartialType(CreateCampaignDto) {
  @IsInt()
  @Min(1)
  version!: number;
}

export class CampaignTestDto {
  @IsString()
  @Length(1, 100)
  eventType!: string;

  @IsDateString()
  occurredAt!: string;

  @IsString()
  @Matches(/^(0|[1-9]\d*)(\.\d{1,4})?$/)
  amount!: string;

  @IsString()
  @Length(3, 3)
  @Matches(/^[A-Z]{3}$/)
  currency!: string;

  @IsOptional()
  @IsString()
  memberId?: string;

  @IsOptional()
  @IsObject()
  attributes?: Record<string, unknown>;
}

export class CreateTierDto {
  @IsString()
  @Length(1, 80)
  name!: string;

  @IsInt()
  @Min(0)
  minPointsThreshold!: number;

  @IsInt()
  @Min(1)
  @Max(3650)
  evaluationWindowDays!: number;

  @IsString()
  @Matches(/^\d+(\.\d{1,4})?$/)
  earnMultiplier!: string;
}

export class UpdateTierDto extends PartialType(CreateTierDto) {
  @IsInt()
  @Min(1)
  version!: number;
}

export class UpdateRewardDto extends PartialType(CreateRewardDto) {
  @IsInt()
  @Min(1)
  version!: number;
}

export class WalletAdjustmentDto {
  @IsInt()
  @Min(1)
  @Max(2_000_000_000)
  amount!: number;

  @IsString()
  @Matches(/^(CREDIT|DEBIT)$/)
  direction!: 'CREDIT' | 'DEBIT';

  @IsString()
  @Length(1, 500)
  reason!: string;
}

export class ValidateVoucherDto {
  @IsString()
  @Length(8, 100)
  code!: string;
}

export class ProgramPatchDto {
  @IsOptional()
  @IsString()
  @Length(1, 120)
  name?: string;

  @IsOptional()
  @IsString()
  @Length(1, 40)
  currencyName?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3650)
  defaultExpirationDays?: number;

  @IsOptional()
  @IsString()
  @Length(1, 80)
  timezone?: string;
}
