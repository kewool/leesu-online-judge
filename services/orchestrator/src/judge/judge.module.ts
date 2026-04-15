import { Module } from '@nestjs/common';
import { InternalGuard } from '../common/internal.guard';
import { JudgeController } from './judge.controller';
import { JudgeService } from './judge.service';

@Module({
  controllers: [JudgeController],
  providers: [JudgeService, InternalGuard],
  exports: [JudgeService],
})
export class JudgeModule {}
