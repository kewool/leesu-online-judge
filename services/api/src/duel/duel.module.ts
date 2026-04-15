import { Module } from '@nestjs/common';
import { DuelsController, DuelsService } from '../domain/duels.domain';

@Module({
  controllers: [DuelsController],
  providers: [DuelsService],
  exports: [DuelsService],
})
export class DuelModule {}
