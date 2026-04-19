import { Global, Module } from '@nestjs/common';
import { DomjudgeClient } from '../common/domjudge.client';
import { DomjudgeMetadataClient } from '../common/domjudge-metadata.client';
import { FastRunnerClient } from '../common/fast-runner.client';
import { Judge0Client } from '../common/judge0.client';
import { OrchestratorRedisService } from '../common/redis.service';
import { StorageService } from '../common/storage.service';

@Global()
@Module({
  providers: [
    DomjudgeClient,
    DomjudgeMetadataClient,
    FastRunnerClient,
    Judge0Client,
    OrchestratorRedisService,
    StorageService,
  ],
  exports: [
    DomjudgeClient,
    DomjudgeMetadataClient,
    FastRunnerClient,
    Judge0Client,
    OrchestratorRedisService,
    StorageService,
  ],
})
export class InfraModule {}
