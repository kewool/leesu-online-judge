import { Controller, Get } from '@nestjs/common';
import { Public } from './common/auth';

@Controller()
export class AppController {
  @Public()
  @Get('health')
  health() {
    return {
      status: 'ok',
      service: 'online-judge-api',
      timestamp: new Date().toISOString(),
    };
  }
}
