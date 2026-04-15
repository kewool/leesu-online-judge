import { Module } from '@nestjs/common';
import { BoardsController, BoardsService } from '../domain/boards.domain';

@Module({
  controllers: [BoardsController],
  providers: [BoardsService],
  exports: [BoardsService],
})
export class BoardModule {}
