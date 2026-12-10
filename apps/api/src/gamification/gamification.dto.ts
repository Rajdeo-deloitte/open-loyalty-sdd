import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

const businessUnitPattern = /^[A-Z][A-Z0-9_-]{1,39}$/;

export class GamificationPrizeDto {
  @IsString()
  @Length(1, 120)
  label!: string;

  @IsIn(['POINTS', 'NO_PRIZE'])
  outcomeType!: 'POINTS' | 'NO_PRIZE';

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2_000_000_000)
  pointsAmount?: number;

  @IsInt()
  @Min(1)
  @Max(10_000)
  weightBasisPoints!: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3650)
  redemptionWindowDays?: number;
}

export class CreateGamificationCampaignDto {
  @IsString()
  @Length(1, 120)
  name!: string;

  @IsString()
  @Length(1, 500)
  objective!: string;

  @IsString()
  @Length(1, 100)
  conversionEvent!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(businessUnitPattern, { each: true })
  businessUnits!: string[];

  @IsIn(['SPIN_WHEEL', 'SCRATCH_CARD'])
  mechanic!: 'SPIN_WHEEL' | 'SCRATCH_CARD';

  @IsString()
  @Length(1, 100)
  triggerEvent!: string;

  @IsObject()
  conditionsJson!: Record<string, unknown>;

  @IsInt()
  @Min(1)
  @Max(100_000)
  qualificationThreshold!: number;

  @IsDateString()
  qualificationFrom!: string;

  @IsDateString()
  qualificationTo!: string;

  @IsString()
  @Length(1, 80)
  timezone!: string;

  @IsBoolean()
  includePriorEvents!: boolean;

  @IsIn(['DYNAMIC', 'FIXED'])
  cohortMode!: 'DYNAMIC' | 'FIXED';

  @IsInt()
  @Min(1)
  @Max(3650)
  playWindowDays!: number;

  @IsInt()
  @Min(-1_000_000)
  @Max(1_000_000)
  priority!: number;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  exclusiveGroup?: string;

  @IsBoolean()
  allowEventReuse!: boolean;

  @IsBoolean()
  repeatable!: boolean;

  @IsInt()
  @Min(1)
  @Max(100_000)
  participationLimit!: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  segmentIds!: string[];

  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => GamificationPrizeDto)
  prizes!: GamificationPrizeDto[];
}

export class UpdateGamificationCampaignDto extends CreateGamificationCampaignDto {
  @IsInt()
  @Min(1)
  version!: number;
}

export class CampaignActionDto {
  @IsIn(['APPROVE', 'PAUSE', 'RESUME', 'CLOSE'])
  action!: 'APPROVE' | 'PAUSE' | 'RESUME' | 'CLOSE';

  @IsInt()
  @Min(1)
  version!: number;
}

export class CreateProgramSegmentDto {
  @IsString()
  @Matches(businessUnitPattern)
  code!: string;

  @IsString()
  @Length(1, 120)
  name!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(businessUnitPattern, { each: true })
  businessUnits!: string[];
}

export class AssignMemberSegmentDto {
  @IsUUID('4')
  segmentId!: string;

  @IsIn(['ASSIGN', 'REMOVE'])
  action!: 'ASSIGN' | 'REMOVE';
}

export class GamificationPreviewDto {
  @IsUUID('4')
  memberId!: string;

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
  @IsObject()
  attributes?: Record<string, unknown>;
}
