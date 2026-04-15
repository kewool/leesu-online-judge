import { Module } from '@nestjs/common';
import { DuelModule } from '../duel/duel.module';
import { RankingsController, RankingsService } from '../domain/rankings.domain';

@Module({
  imports: [DuelModule],
  controllers: [RankingsController],
  providers: [RankingsService],
  exports: [RankingsService],
})
export class RankingModule {}
