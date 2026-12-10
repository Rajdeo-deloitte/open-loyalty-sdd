import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Put,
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
  AssignMemberSegmentDto,
  CampaignActionDto,
  CreateGamificationCampaignDto,
  CreateProgramSegmentDto,
  GamificationPreviewDto,
  UpdateGamificationCampaignDto,
} from './gamification.dto';
import { GamificationService } from './gamification.service';

@ApiTags('Gamification')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('gamification/me')
export class MemberGamificationController {
  constructor(private readonly gamification: GamificationService) {}

  @Get('activities')
  @Roles('member')
  activities(@Req() request: Request): Promise<Record<string, unknown>> {
    return this.gamification.memberActivities(currentPrincipal(request));
  }

  @Get('history')
  @Roles('member')
  history(@Req() request: Request): Promise<Array<Record<string, unknown>>> {
    return this.gamification.memberHistory(currentPrincipal(request));
  }

  @Post('entitlements/:entitlementId/play')
  @Roles('member')
  async play(
    @Req() request: Request,
    @Param('entitlementId') entitlementId: string,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Record<string, unknown>> {
    const result = await this.gamification.play(currentPrincipal(request), entitlementId, key);
    response.status(result.status);
    return result.body;
  }
}

@ApiTags('Gamification administration')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('program-admin')
@Controller('admin/gamification')
export class AdminGamificationController {
  constructor(private readonly gamification: GamificationService) {}

  @Get('segments')
  segments(@Req() request: Request): Promise<Array<Record<string, unknown>>> {
    return this.gamification.listSegments(currentPrincipal(request).programId);
  }

  @Post('segments')
  async createSegment(
    @Req() request: Request,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: CreateProgramSegmentDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Record<string, unknown>> {
    const result = await this.gamification.createSegment(currentPrincipal(request), key, input);
    response.status(result.status);
    return result.body;
  }

  @Post('members/:memberId/segments')
  async assignMemberSegment(
    @Req() request: Request,
    @Param('memberId') memberId: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: AssignMemberSegmentDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Record<string, unknown>> {
    const result = await this.gamification.assignMemberSegment(currentPrincipal(request), memberId, key, input);
    response.status(result.status);
    return result.body;
  }

  @Get('campaigns')
  campaigns(@Req() request: Request): Promise<Array<Record<string, unknown>>> {
    return this.gamification.listAdminCampaigns(currentPrincipal(request).programId);
  }

  @Post('campaigns')
  async createCampaign(
    @Req() request: Request,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: CreateGamificationCampaignDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Record<string, unknown>> {
    const result = await this.gamification.createCampaign(currentPrincipal(request), key, input);
    response.status(result.status);
    return result.body;
  }

  @Put('campaigns/:campaignId')
  async updateCampaign(
    @Req() request: Request,
    @Param('campaignId') campaignId: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: UpdateGamificationCampaignDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Record<string, unknown>> {
    const result = await this.gamification.updateCampaign(currentPrincipal(request), campaignId, key, input);
    response.status(result.status);
    return result.body;
  }

  @Post('campaigns/:campaignId/action')
  async changeCampaignAction(
    @Req() request: Request,
    @Param('campaignId') campaignId: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: CampaignActionDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Record<string, unknown>> {
    const result = await this.gamification.changeCampaignAction(currentPrincipal(request), campaignId, key, input);
    response.status(result.status);
    return result.body;
  }

  @Post('campaigns/:campaignId/preview')
  preview(
    @Req() request: Request,
    @Param('campaignId') campaignId: string,
    @Body() input: GamificationPreviewDto,
  ): Promise<Record<string, unknown>> {
    return this.gamification.previewCampaign(currentPrincipal(request).programId, campaignId, input);
  }
}
