import { Module } from '@nestjs/common';
import { UsersController, UsersService } from '../domain/users.domain';

@Module({
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UserModule {}
