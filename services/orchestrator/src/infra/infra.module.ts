import { Global, Module } from '@nestjs/common';
import { Judge0Client } from '../common/judge0.client';
import { OrchestratorRedisService } from '../common/redis.service';
import { StorageService } from '../common/storage.service';

@Global()
@Module({
  providers: [Judge0Client, OrchestratorRedisService, StorageService],
  exports: [Judge0Client, OrchestratorRedisService, StorageService],
})
export class InfraModule {}
