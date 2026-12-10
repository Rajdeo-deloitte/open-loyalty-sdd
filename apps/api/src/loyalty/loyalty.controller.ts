import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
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
import { EnrollMemberDto, EventIngestionDto } from '../common/dto';
import { LoyaltyService } from './loyalty.service';

@ApiTags('Members and events')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class LoyaltyController {
  constructor(private readonly loyalty: LoyaltyService) {}

  @Post('members')
  @Roles('program-admin', 'integration')
  async enroll(
    @Req() request: Request,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: EnrollMemberDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Record<string, unknown>> {
    const result = await this.loyalty.enrollMember(currentPrincipal(request), key, input);
    response.status(result.status);
    return result.body;
  }

  @Get('members/me')
  @Roles('member')
  self(@Req() request: Request): Promise<Record<string, unknown>> {
    return this.loyalty.memberSelf(currentPrincipal(request));
  }

  @Get('members/me/ledger')
  @Roles('member')
  memberLedger(
    @Req() request: Request,
    @Query('cursor') cursor?: string,
  ): Promise<Record<string, unknown>> {
    return this.loyalty.memberLedger(currentPrincipal(request), cursor);
  }

  @Get('admin/members')
  @Roles('program-admin')
  listMembers(
    @Req() request: Request,
    @Query('cursor') cursor?: string,
  ): Promise<Record<string, unknown>> {
    return this.loyalty.listMembers(currentPrincipal(request), cursor);
  }

  @Get('admin/members/:memberId')
  @Roles('program-admin')
  getMember(
    @Req() request: Request,
    @Param('memberId') memberId: string,
  ): Promise<Record<string, unknown>> {
    return this.loyalty.getMember(currentPrincipal(request), memberId);
  }

  @Get('admin/members/:memberId/ledger')
  @Roles('program-admin')
  adminLedger(
    @Req() request: Request,
    @Param('memberId') memberId: string,
    @Query('cursor') cursor?: string,
  ): Promise<Record<string, unknown>> {
    const principal = currentPrincipal(request);
    return this.loyalty.ledger(principal.programId, memberId, cursor);
  }

  @Post('events')
  @Roles('integration')
  async ingestEvent(
    @Req() request: Request,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: EventIngestionDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<object> {
    const result = await this.loyalty.ingestEvent(currentPrincipal(request), key, input);
    response.status(result.status);
    return result.body;
  }
}
