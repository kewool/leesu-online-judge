import { Module } from '@nestjs/common';
import { ProblemsController, ProblemsService } from '../domain/problems.domain';

@Module({
  controllers: [ProblemsController],
  providers: [ProblemsService],
  exports: [ProblemsService],
})
export class ProblemModule {}
