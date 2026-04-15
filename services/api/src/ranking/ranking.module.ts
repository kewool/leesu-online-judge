import { Module } from '@nestjs/common';
import { RankingsController, RankingsService } from '../domain/rankings.domain';

@Module({
  controllers: [RankingsController],
  providers: [RankingsService],
  exports: [RankingsService],
})
export class RankingModule {}
