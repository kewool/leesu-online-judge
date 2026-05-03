import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { AccessTokenGuard, RolesGuard } from './common/auth';
import { AppController } from './app.controller';
import { AuthModule } from './auth/auth.module';
import { BoardModule } from './board/board.module';
import { CodeSimilarityModule } from './code-similarity/code-similarity.module';
import { DatabaseModule } from './database.module';
import { DuelModule } from './duel/duel.module';
import { GroupModule } from './group/group.module';
import { InfraModule } from './infra/infra.module';
import { ProblemModule } from './problem/problem.module';
import { RankingModule } from './ranking/ranking.module';
import { SolvedAcIntegrationModule } from './solved-ac/solved-ac.module';
import { SubmissionModule } from './submission/submission.module';
import { SubmissionAutomationModule } from './submission-automation/submission-automation.module';
import { UserModule } from './user/user.module';
import { WorkbookModule } from './workbook/workbook.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    DatabaseModule,
    InfraModule,
    AuthModule,
    UserModule,
    CodeSimilarityModule,
    ProblemModule,
    SubmissionModule,
    SubmissionAutomationModule,
    WorkbookModule,
    GroupModule,
    BoardModule,
    DuelModule,
    RankingModule,
    SolvedAcIntegrationModule,
  ],
  controllers: [AppController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: AccessTokenGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
})
export class AppModule {}
