import { Module } from '@nestjs/common';
import { WorkbooksController, WorkbooksService } from '../domain/workbooks.domain';

@Module({
  controllers: [WorkbooksController],
  providers: [WorkbooksService],
  exports: [WorkbooksService],
})
export class WorkbookModule {}
