import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { orchestratorConfig } from './common/config';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  await app.listen(orchestratorConfig.port, '0.0.0.0');
  Logger.log(
    `Orchestrator listening on http://localhost:${orchestratorConfig.port}`,
    'Bootstrap',
  );
}
bootstrap();
