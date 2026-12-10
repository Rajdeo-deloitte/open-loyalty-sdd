import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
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
import {
  CampaignTestDto,
  CreateCampaignDto,
  CreateTierDto,
  ProgramPatchDto,
  UpdateCampaignDto,
  UpdateTierDto,
  WalletAdjustmentDto,
} from '../common/dto';
import { AdminService } from './admin.service';

@ApiTags('Program administration')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('program-admin')
@Controller('admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('program')
  getProgram(@Req() request: Request): Promise<Record<string, unknown>> {
    return this.admin.getProgram(currentPrincipal(request).programId);
  }

  @Patch('program')
  async patchProgram(
    @Req() request: Request,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: ProgramPatchDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Record<string, unknown>> {
    const result = await this.admin.patchProgram(currentPrincipal(request), key, input);
    response.status(result.status);
    return result.body;
  }

  @Get('campaigns')
  listCampaigns(@Req() request: Request): Promise<Array<Record<string, unknown>>> {
    return this.admin.listCampaigns(currentPrincipal(request).programId);
  }

  @Post('campaigns')
  async createCampaign(
    @Req() request: Request,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: CreateCampaignDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Record<string, unknown>> {
    const result = await this.admin.createCampaign(currentPrincipal(request), key, input);
    response.status(result.status);
    return result.body;
  }

  @Patch('campaigns/:campaignId')
  async updateCampaign(
    @Req() request: Request,
    @Param('campaignId') campaignId: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: UpdateCampaignDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Record<string, unknown>> {
    const result = await this.admin.updateCampaign(currentPrincipal(request), campaignId, key, input);
    response.status(result.status);
    return result.body;
  }

  @Post('campaigns/:campaignId/test')
  testCampaign(
    @Req() request: Request,
    @Param('campaignId') campaignId: string,
    @Body() input: CampaignTestDto,
  ): Promise<Record<string, unknown>> {
    return this.admin.testCampaign(currentPrincipal(request).programId, campaignId, input);
  }

  @Get('tiers')
  listTiers(@Req() request: Request): Promise<Array<Record<string, unknown>>> {
    return this.admin.listTiers(currentPrincipal(request).programId);
  }

  @Post('tiers')
  async createTier(
    @Req() request: Request,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: CreateTierDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Record<string, unknown>> {
    const result = await this.admin.createTier(currentPrincipal(request), key, input);
    response.status(result.status);
    return result.body;
  }

  @Patch('tiers/:tierId')
  async updateTier(
    @Req() request: Request,
    @Param('tierId') tierId: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: UpdateTierDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Record<string, unknown>> {
    const result = await this.admin.updateTier(currentPrincipal(request), tierId, key, input);
    response.status(result.status);
    return result.body;
  }

  @Post('members/:memberId/wallet-adjustments')
  async adjustWallet(
    @Req() request: Request,
    @Param('memberId') memberId: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: WalletAdjustmentDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Record<string, unknown>> {
    const result = await this.admin.adjustWallet(currentPrincipal(request), memberId, key, input);
    response.status(result.status);
    return result.body;
  }

  @Get('audit')
  audit(
    @Req() request: Request,
    @Query('cursor') cursor?: string,
  ): Promise<Record<string, unknown>> {
    return this.admin.listAudit(currentPrincipal(request).programId, cursor);
  }
}
