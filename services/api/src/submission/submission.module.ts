import { Module } from '@nestjs/common';
import {
  SubmissionsController,
  SubmissionsService,
} from '../domain/submissions.domain';

@Module({
  controllers: [SubmissionsController],
  providers: [SubmissionsService],
  exports: [SubmissionsService],
})
export class SubmissionModule {}
