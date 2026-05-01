import { Module } from '@nestjs/common';
import {
  AdminGroupsController,
  GroupsController,
  GroupsService,
} from '../domain/groups.domain';
import { MailService } from '../common/mail.service';

@Module({
  controllers: [GroupsController, AdminGroupsController],
  providers: [GroupsService, MailService],
  exports: [GroupsService],
})
export class GroupModule {}
