import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { currentPrincipal } from '../auth/current-principal';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CreateRewardDto, ValidateVoucherDto } from '../common/dto';
import { RewardsService } from './rewards.service';

@ApiTags('Rewards and vouchers')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class RewardsController {
  constructor(private readonly rewards: RewardsService) {}

  @Get('rewards')
  @Roles('member')
  list(@Req() request: Request): Promise<Array<Record<string, unknown>>> {
    return this.rewards.listRewards(currentPrincipal(request).programId);
  }

  @Get('members/me/vouchers')
  @Roles('member')
  memberVouchers(@Req() request: Request): Promise<Array<Record<string, unknown>>> {
    return this.rewards.memberVouchers(currentPrincipal(request));
  }

  @Post('rewards/:rewardId/redeem')
  @Roles('member')
  async redeem(
    @Req() request: Request,
    @Param('rewardId') rewardId: string,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Record<string, unknown>> {
    const result = await this.rewards.redeem(currentPrincipal(request), rewardId, key);
    response.status(result.status);
    return result.body;
  }

  @Post('vouchers/validate')
  @Roles('merchant')
  async validateVoucher(
    @Req() request: Request,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: ValidateVoucherDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Record<string, unknown>> {
    const result = await this.rewards.validateVoucher(currentPrincipal(request), key, input);
    response.status(result.status);
    return result.body;
  }

  @Get('admin/rewards')
  @Roles('program-admin')
  listAdmin(@Req() request: Request): Promise<Array<Record<string, unknown>>> {
    return this.rewards.listAdminRewards(currentPrincipal(request).programId);
  }

  @Post('admin/rewards')
  @Roles('program-admin')
  async create(
    @Req() request: Request,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: CreateRewardDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Record<string, unknown>> {
    const result = await this.rewards.createReward(currentPrincipal(request), key, input);
    response.status(result.status);
    return result.body;
  }
}
