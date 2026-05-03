import { Module } from '@nestjs/common';
import {
  OAuthController,
  SolvedAcAdminController,
  SolvedAcIntegrationController,
  SolvedAcIntegrationService,
} from '../domain/solved-ac-integration.domain';

@Module({
  controllers: [
    OAuthController,
    SolvedAcIntegrationController,
    SolvedAcAdminController,
  ],
  providers: [SolvedAcIntegrationService],
  exports: [SolvedAcIntegrationService],
})
export class SolvedAcIntegrationModule {}
