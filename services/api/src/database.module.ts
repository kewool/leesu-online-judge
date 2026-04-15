import { Global, Module } from '@nestjs/common';
import { MainPrismaService } from './common/prisma.service';

@Global()
@Module({
  providers: [MainPrismaService],
  exports: [MainPrismaService],
})
export class DatabaseModule {}
