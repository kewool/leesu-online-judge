import { Global, Module } from '@nestjs/common';
import { FastRunnerClient } from '../common/fast-runner.client';
import { Judge0Client } from '../common/judge0.client';
import { OrchestratorRedisService } from '../common/redis.service';
import { StorageService } from '../common/storage.service';

@Global()
@Module({
  providers: [
    FastRunnerClient,
    Judge0Client,
    OrchestratorRedisService,
    StorageService,
  ],
  exports: [
    FastRunnerClient,
    Judge0Client,
    OrchestratorRedisService,
    StorageService,
  ],
})
export class InfraModule {}
