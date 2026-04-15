import { Module } from '@nestjs/common';
import { AuthController, AuthService } from '../domain/auth.domain';

@Module({
  controllers: [AuthController],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}
