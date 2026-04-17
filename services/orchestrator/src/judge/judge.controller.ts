import { Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { InternalGuard } from '../common/internal.guard';
import { JudgeService } from './judge.service';

@Controller('internal')
@UseGuards(InternalGuard)
export class JudgeController {
  constructor(private readonly judgeService: JudgeService) {}

  @Post('submissions/:submissionId/dispatch')
  async dispatch(@Param('submissionId') submissionId: string) {
    return this.judgeService.enqueueSubmission(submissionId);
  }

  @Post('rejudge/:taskId')
  async rejudge(@Param('taskId') taskId: string) {
    return this.judgeService.enqueueRejudge(taskId);
  }

  @Get('submissions/:submissionId/progress')
  async progress(@Param('submissionId') submissionId: string) {
    return this.judgeService.getSubmissionProgress(submissionId);
  }
}
