import { Module } from '@nestjs/common';
import {
  CodeSimilarityController,
  CodeSimilarityService,
} from '../domain/code-similarity.domain';

@Module({
  controllers: [CodeSimilarityController],
  providers: [CodeSimilarityService],
  exports: [CodeSimilarityService],
})
export class CodeSimilarityModule {}
