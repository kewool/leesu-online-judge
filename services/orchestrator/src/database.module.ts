import { Global, Module } from '@nestjs/common';
import { JudgePrismaService } from './common/judge-prisma.service';
import { MainPrismaService } from './common/main-prisma.service';

@Global()
@Module({
  providers: [MainPrismaService, JudgePrismaService],
  exports: [MainPrismaService, JudgePrismaService],
})
export class DatabaseModule {}
