import { Module } from '@nestjs/common';
import { MailService } from '../common/mail.service';
import { AuthController, AuthService } from '../domain/auth.domain';

@Module({
  controllers: [AuthController],
  providers: [AuthService, MailService],
  exports: [AuthService],
})
export class AuthModule {}
