import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { apiConfig } from '../common/config';
import { AppRedisService } from '../common/redis.service';
import { RealtimeGateway } from '../common/realtime.gateway';
import { StorageService } from '../common/storage.service';

@Global()
@Module({
  imports: [
    JwtModule.register({
      secret: apiConfig.jwt.accessSecret,
    }),
  ],
  providers: [AppRedisService, RealtimeGateway, StorageService],
  exports: [AppRedisService, JwtModule, RealtimeGateway, StorageService],
})
export class InfraModule {}
