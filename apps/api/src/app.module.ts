import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { RolesGuard } from './auth/roles.guard';
import { HealthController } from './common/health.controller';
import { IdempotencyService } from './common/idempotency.service';
import { PrismaService } from './common/prisma.service';
import { LoyaltyController } from './loyalty/loyalty.controller';
import { LoyaltyService } from './loyalty/loyalty.service';
import { RewardsController } from './loyalty/rewards.controller';
import { RewardsService } from './loyalty/rewards.service';
import { AdminController } from './admin/admin.controller';
import { AdminService } from './admin/admin.service';
import { AdminGamificationController, MemberGamificationController } from './gamification/gamification.controller';
import { GamificationService } from './gamification/gamification.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
    }),
  ],
  controllers: [
    HealthController,
    LoyaltyController,
    RewardsController,
    AdminController,
    MemberGamificationController,
    AdminGamificationController,
  ],
  providers: [
    PrismaService,
    IdempotencyService,
    JwtAuthGuard,
    RolesGuard,
    LoyaltyService,
    RewardsService,
    AdminService,
    GamificationService,
  ],
  exports: [PrismaService, IdempotencyService, JwtAuthGuard, RolesGuard],
})
export class AppModule {}
