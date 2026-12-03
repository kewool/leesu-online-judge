import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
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

  // Older API slots still call this endpoint during a rolling upgrade.
  @Post('problems/:problemNumber/sync-domjudge')
  syncDomjudgeProblem(@Param('problemNumber') problemNumber: string) {
    parseProblemNumber(problemNumber);
    return {
      synced: false,
      skipped: true,
      reason: 'DOMjudge has been removed.',
      problemId: null,
    };
  }

  @Post('problem-judge-revisions/:revisionId/prepare')
  async prepareJudgeRevision(@Param('revisionId') revisionId: string) {
    return this.judgeService.prepareJudgeRevision(revisionId.trim());
  }

  @Get('submissions/:submissionId/progress')
  async progress(@Param('submissionId') submissionId: string) {
    return this.judgeService.getSubmissionProgress(submissionId);
  }

  @Post('submissions/progress')
  async progressMany(@Body('submissionIds') submissionIds: unknown) {
    return this.judgeService.getSubmissionsProgress(
      Array.isArray(submissionIds) ? submissionIds : [],
    );
  }
}

function parseProblemNumber(value: string) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new NotFoundException('Problem does not exist.');
  }
  return parsed;
}
