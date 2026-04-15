import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { DatabaseModule } from './database.module';
import { InfraModule } from './infra/infra.module';
import { JudgeModule } from './judge/judge.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    DatabaseModule,
    InfraModule,
    JudgeModule,
  ],
  controllers: [AppController],
  providers: [],
})
export class AppModule {}
