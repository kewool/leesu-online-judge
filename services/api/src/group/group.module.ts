import { Module } from '@nestjs/common';
import {
  AdminGroupsController,
  GroupsController,
  GroupsService,
} from '../domain/groups.domain';

@Module({
  controllers: [GroupsController, AdminGroupsController],
  providers: [GroupsService],
  exports: [GroupsService],
})
export class GroupModule {}
