import { Module } from '@nestjs/common';
import {
  SubmissionAutomationReviewController,
  SubmissionAutomationReviewService,
} from '../domain/submission-automation.domain';

@Module({
  controllers: [SubmissionAutomationReviewController],
  providers: [SubmissionAutomationReviewService],
  exports: [SubmissionAutomationReviewService],
})
export class SubmissionAutomationModule {}
