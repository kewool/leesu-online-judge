import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import {
  BoardKind,
  BoardScope,
  GroupAssignmentStatus,
  GroupContentVisibility,
  GroupInviteStatus,
  GroupJoinPolicy,
  GroupJoinRequestStatus,
  GroupMemberStatus,
  GroupRole,
  GroupVisibility,
  Prisma,
  ProblemTrack,
  ProblemVisibility,
  SubmissionKind,
  SubmissionVerdict,
  UserRole,
} from '@prisma/client';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { CurrentUser, Public, Roles, type AuthenticatedUser } from '../common/auth';
import { apiConfig } from '../common/config';
import { MailService } from '../common/mail.service';
import { MainPrismaService } from '../common/prisma.service';
import { StorageService } from '../common/storage.service';
import {
  serializeSubmissionMemoryKb,
  serializeSubmissionRuntimeMs,
} from './submission-metrics';
import { getProblemScoring } from './scoring';

const RESERVED_GROUP_SLUGS = new Set([
  'admin',
  'api',
  'create',
  'new',
  'settings',
  'me',
  'invites',
]);
const GROUP_INVITE_TTL_DAYS = 3;

class CreateGroupDto {
  @IsString()
  @MaxLength(80)
  name!: string;

  @IsString()
  @Matches(/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/)
  slug!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsEnum(GroupVisibility)
  visibility?: GroupVisibility;

  @IsOptional()
  @IsEnum(GroupJoinPolicy)
  joinPolicy?: GroupJoinPolicy;
}

class UpdateGroupDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsEnum(GroupVisibility)
  visibility?: GroupVisibility;

  @IsOptional()
  @IsEnum(GroupJoinPolicy)
  joinPolicy?: GroupJoinPolicy;

  @IsOptional()
  @IsString()
  avatarUrl?: string;
}

class JoinGroupDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  message?: string;
}

class UpdateMemberDto {
  @IsEnum(GroupRole)
  role!: GroupRole;
}

class CreateInviteDto {
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  userHandle?: string;

  @IsOptional()
  @IsEnum(GroupRole)
  role?: GroupRole;

  @IsOptional()
  @IsDateString()
  expiresAt?: string;
}

class CreateInvitesDto {
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(254, { each: true })
  targets!: string[];
}

class CreateGroupProblemSetDto {
  @IsString()
  @MaxLength(160)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsEnum(GroupContentVisibility)
  visibility?: GroupContentVisibility;

  @IsOptional()
  @IsArray()
  items?: Array<{
    problemNumber: number;
    order?: number;
    note?: string;
  }>;
}

class UpdateGroupProblemSetDto {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsEnum(GroupContentVisibility)
  visibility?: GroupContentVisibility;

  @IsOptional()
  @IsArray()
  items?: Array<{
    problemNumber: number;
    order?: number;
    note?: string;
  }>;
}

class AddGroupProblemItemDto {
  @IsInt()
  @Min(1)
  problemNumber!: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  order?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

class GrantGroupProblemAccessDto {
  @IsInt()
  @Min(1)
  problemNumber!: number;
}

class CreatePracticeDto {
  @IsString()
  @MaxLength(160)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsOptional()
  @IsBoolean()
  freshSolveRequired?: boolean;

  @IsOptional()
  @IsBoolean()
  showMemberProgress?: boolean;

  @IsOptional()
  @IsArray()
  items?: Array<{
    problemNumber: number;
    order?: number;
    required?: boolean;
    score?: number;
    note?: string;
  }>;
}

class UpdatePracticeDto {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @IsOptional()
  @IsBoolean()
  freshSolveRequired?: boolean;

  @IsOptional()
  @IsBoolean()
  showMemberProgress?: boolean;

  @IsOptional()
  @IsArray()
  items?: Array<{
    problemNumber: number;
    order?: number;
    required?: boolean;
    score?: number;
    note?: string;
  }>;
}

class AddPracticeItemDto {
  @IsInt()
  @Min(1)
  problemNumber!: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  order?: number;

  @IsOptional()
  @IsBoolean()
  required?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  score?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

class CreateAssignmentDto {
  @IsString()
  @MaxLength(160)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsEnum(GroupAssignmentStatus)
  status?: GroupAssignmentStatus;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  dueAt?: string;

  @IsOptional()
  @IsBoolean()
  allowLateSubmissions?: boolean;

  @IsOptional()
  @IsDateString()
  lateUntil?: string;

  @IsOptional()
  @IsBoolean()
  freshSolveRequired?: boolean;

  @IsOptional()
  @IsBoolean()
  showMemberProgress?: boolean;

  @IsOptional()
  @IsArray()
  items?: Array<{
    problemNumber: number;
    order?: number;
    required?: boolean;
    score?: number;
    note?: string;
  }>;
}

class UpdateAssignmentDto {
  @IsOptional()
  @IsString()
  @MaxLength(160)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsEnum(GroupAssignmentStatus)
  status?: GroupAssignmentStatus;

  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @IsOptional()
  @IsDateString()
  dueAt?: string;

  @IsOptional()
  @IsBoolean()
  allowLateSubmissions?: boolean;

  @IsOptional()
  @IsDateString()
  lateUntil?: string;

  @IsOptional()
  @IsBoolean()
  freshSolveRequired?: boolean;

  @IsOptional()
  @IsBoolean()
  showMemberProgress?: boolean;

  @IsOptional()
  @IsArray()
  items?: Array<{
    problemNumber: number;
    order?: number;
    required?: boolean;
    score?: number;
    note?: string;
  }>;
}

class AddAssignmentItemDto extends AddPracticeItemDto {}

class CreateGroupBoardDto {
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9-]{1,64}[a-z0-9]$/)
  slug!: string;

  @IsString()
  @MaxLength(120)
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(BoardKind)
  kind?: BoardKind;
}

class CreateGroupPostDto {
  @IsString()
  @MaxLength(200)
  title!: string;

  @IsString()
  contentMd!: string;
}

@Injectable()
export class GroupsService {
  constructor(
    private readonly prisma: MainPrismaService,
    private readonly mailService: MailService,
    private readonly storage: StorageService,
  ) {}

  async list(query: Record<string, string | undefined>, user?: AuthenticatedUser) {
    const page = parsePositiveInteger(query.page, 1);
    const pageSize = Math.min(50, parsePositiveInteger(query.pageSize, 20));
    const search = query.search?.trim();
    const mine = query.mine === '1' || query.mine === 'true';

    if (mine && !user) {
      throw new UnauthorizedException('Authentication is required.');
    }

    const where: Prisma.GroupWhereInput = {
      deletedAt: null,
      ...(mine
        ? {
            members: {
              some: {
                userId: user!.sub,
                status: GroupMemberStatus.ACTIVE,
              },
            },
          }
        : canModerate(user)
          ? {}
          : {
              visibility: GroupVisibility.PUBLIC,
            }),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { slug: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.group.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: groupListInclude(user),
      }),
      this.prisma.group.count({ where }),
    ]);

    return {
      items: items.map((group) => serializeGroup(group, user)),
      pagination: { page, pageSize, total },
    };
  }

  async create(actor: AuthenticatedUser | undefined, dto: CreateGroupDto) {
    assertAuthenticated(actor);
    const slug = normalizeSlug(dto.slug);
    assertGroupSlug(slug);

    const group = await this.prisma.$transaction(async (tx) => {
      const created = await tx.group.create({
        data: {
          name: dto.name.trim(),
          slug,
          description: cleanOptionalText(dto.description),
          visibility: dto.visibility ?? GroupVisibility.PUBLIC,
          joinPolicy: dto.joinPolicy ?? GroupJoinPolicy.OPEN,
          ownerId: actor.sub,
          createdByUserId: actor.sub,
          members: {
            create: {
              userId: actor.sub,
              role: GroupRole.OWNER,
              status: GroupMemberStatus.ACTIVE,
            },
          },
        },
        include: groupDetailInclude(actor),
      });
      await createGroupAuditLog(tx, created.id, actor.sub, 'group.created', {
        slug,
      });
      await seedDefaultGroupBoards(tx, created.id, slug);
      return created;
    });

    return { group: serializeGroup(group, actor) };
  }

  async detail(slug: string, user?: AuthenticatedUser) {
    const group = await this.loadGroupBySlug(slug, user, groupDetailInclude(user));
    await this.assertCanViewGroup(group, user);
    return { group: serializeGroup(group, user) };
  }

  async update(slug: string, actor: AuthenticatedUser | undefined, dto: UpdateGroupDto) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, {
      id: true,
      ownerId: true,
      members: activeMemberSelect(actor.sub),
    });
    assertCanManageGroup(group, actor);

    const updated = await this.prisma.$transaction(async (tx) => {
      const next = await tx.group.update({
        where: { id: group.id },
        data: {
          name: dto.name?.trim(),
          description: dto.description === undefined ? undefined : cleanOptionalText(dto.description),
          visibility: dto.visibility,
          joinPolicy: dto.joinPolicy,
          avatarUrl: dto.avatarUrl === undefined ? undefined : cleanOptionalText(dto.avatarUrl),
        },
        include: groupDetailInclude(actor),
      });
      await createGroupAuditLog(tx, group.id, actor.sub, 'group.updated', { ...dto });
      return next;
    });

    return { group: serializeGroup(updated, actor) };
  }

  async delete(slug: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, {
      id: true,
      ownerId: true,
      members: activeMemberSelect(actor.sub),
    });
    assertCanOwnGroup(group, actor);

    await this.prisma.$transaction(async (tx) => {
      await tx.group.update({
        where: { id: group.id },
        data: { deletedAt: new Date() },
      });
      await createGroupAuditLog(tx, group.id, actor.sub, 'group.deleted', {});
    });

    return { deleted: true };
  }

  async join(slug: string, actor: AuthenticatedUser | undefined, dto: JoinGroupDto) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, {
      id: true,
      slug: true,
      visibility: true,
      joinPolicy: true,
      ownerId: true,
      deletedAt: true,
      members: activeMemberSelect(actor.sub),
    });
    await this.assertCanViewGroup(group, actor);

    const existingMembership = await this.prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId: group.id, userId: actor.sub } },
    });

    if (existingMembership?.status === GroupMemberStatus.ACTIVE) {
      return { membership: existingMembership, joined: true };
    }
    if (existingMembership?.status === GroupMemberStatus.BANNED) {
      throw new ForbiddenException('You are banned from this group.');
    }
    if (group.joinPolicy === GroupJoinPolicy.CLOSED || group.joinPolicy === GroupJoinPolicy.INVITE_ONLY) {
      throw new ForbiddenException('This group is not open for direct join requests.');
    }

    if (group.joinPolicy === GroupJoinPolicy.OPEN) {
      const membership = await this.prisma.$transaction(async (tx) => {
        const member = await tx.groupMember.upsert({
          where: { groupId_userId: { groupId: group.id, userId: actor.sub } },
          create: {
            groupId: group.id,
            userId: actor.sub,
            role: GroupRole.MEMBER,
            status: GroupMemberStatus.ACTIVE,
          },
          update: {
            status: GroupMemberStatus.ACTIVE,
            role: GroupRole.MEMBER,
            joinedAt: new Date(),
            leftAt: null,
          },
        });
        await createGroupAuditLog(tx, group.id, actor.sub, 'member.joined', {});
        return member;
      });
      return { membership, joined: true };
    }

    const request = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`group-join-request:${group.id}:${actor.sub}`}))`;
      const message = cleanOptionalText(dto.message);
      const existing = await tx.groupJoinRequest.findFirst({
        where: {
          groupId: group.id,
          userId: actor.sub,
          status: GroupJoinRequestStatus.PENDING,
        },
      });
      if (existing) {
        return tx.groupJoinRequest.update({
          where: { id: existing.id },
          data: { message },
        });
      }
      return tx.groupJoinRequest.create({
        data: {
          groupId: group.id,
          userId: actor.sub,
          message,
        },
      });
    });

    return { request, joined: false };
  }

  async leave(slug: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, {
      id: true,
      ownerId: true,
    });
    const membership = await this.prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId: group.id, userId: actor.sub } },
    });
    if (!membership || membership.status !== GroupMemberStatus.ACTIVE) {
      throw new NotFoundException('Membership does not exist.');
    }
    if (membership.role === GroupRole.OWNER) {
      const ownerCount = await this.prisma.groupMember.count({
        where: {
          groupId: group.id,
          role: GroupRole.OWNER,
          status: GroupMemberStatus.ACTIVE,
        },
      });
      if (ownerCount <= 1) {
        throw new ForbiddenException('The last owner cannot leave the group.');
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.groupMember.update({
        where: { groupId_userId: { groupId: group.id, userId: actor.sub } },
        data: {
          status: GroupMemberStatus.LEFT,
          leftAt: new Date(),
        },
      });
      await createGroupAuditLog(tx, group.id, actor.sub, 'member.left', {});
    });

    return { left: true };
  }

  async members(slug: string, user?: AuthenticatedUser) {
    const group = await this.loadGroupBySlug(slug, user, {
      id: true,
      visibility: true,
      ownerId: true,
      deletedAt: true,
      members: user ? activeMemberSelect(user.sub) : false,
    });
    await this.assertCanViewGroup(group, user);

    const members = await this.prisma.groupMember.findMany({
      where: {
        groupId: group.id,
        status: GroupMemberStatus.ACTIVE,
      },
      orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
      include: {
        user: {
          select: {
            id: true,
            handle: true,
            displayName: true,
            avatarKey: true,
            solvedCount: true,
            rating: true,
          },
        },
      },
    });

    return { members: members.map(serializeMember) };
  }

  async updateMember(
    slug: string,
    userId: string,
    actor: AuthenticatedUser | undefined,
    dto: UpdateMemberDto,
  ) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, {
      id: true,
      ownerId: true,
      members: activeMemberSelect(actor.sub),
    });
    assertCanManageMembers(group, actor);
    if (userId === actor.sub) {
      throw new ForbiddenException('Use the leave group action to change your own membership.');
    }

    const target = await this.prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId: group.id, userId } },
    });
    if (!target || target.status !== GroupMemberStatus.ACTIVE) {
      throw new NotFoundException('Member does not exist.');
    }
    if (target.role === GroupRole.OWNER && dto.role !== GroupRole.OWNER) {
      const ownerCount = await this.prisma.groupMember.count({
        where: { groupId: group.id, role: GroupRole.OWNER, status: GroupMemberStatus.ACTIVE },
      });
      if (ownerCount <= 1) {
        throw new ForbiddenException('The last owner cannot be demoted.');
      }
    }
    if (dto.role === GroupRole.OWNER && !canOwnGroup(group, actor)) {
      throw new ForbiddenException('Only owners can promote another owner.');
    }

    const member = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.groupMember.update({
        where: { groupId_userId: { groupId: group.id, userId } },
        data: { role: dto.role },
      });
      await createGroupAuditLog(tx, group.id, actor.sub, 'member.role_updated', {
        userId,
        role: dto.role,
      });
      return updated;
    });

    return { member };
  }

  async removeMember(slug: string, userId: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, {
      id: true,
      ownerId: true,
      members: activeMemberSelect(actor.sub),
    });
    assertCanManageMembers(group, actor);
    if (userId === actor.sub) {
      throw new ForbiddenException('Use the leave group action to leave the group.');
    }
    const target = await this.prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId: group.id, userId } },
    });
    if (!target || target.status !== GroupMemberStatus.ACTIVE) {
      throw new NotFoundException('Member does not exist.');
    }
    if (target.role === GroupRole.OWNER) {
      const ownerCount = await this.prisma.groupMember.count({
        where: { groupId: group.id, role: GroupRole.OWNER, status: GroupMemberStatus.ACTIVE },
      });
      if (ownerCount <= 1 || !canOwnGroup(group, actor)) {
        throw new ForbiddenException('This owner cannot be removed.');
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.groupMember.update({
        where: { groupId_userId: { groupId: group.id, userId } },
        data: { status: GroupMemberStatus.LEFT, leftAt: new Date() },
      });
      await createGroupAuditLog(tx, group.id, actor.sub, 'member.removed', { userId });
    });
    return { removed: true };
  }

  async joinRequests(slug: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, {
      id: true,
      ownerId: true,
      members: activeMemberSelect(actor.sub),
    });
    assertCanManageMembers(group, actor);

    const requests = await this.prisma.groupJoinRequest.findMany({
      where: { groupId: group.id, status: GroupJoinRequestStatus.PENDING },
      orderBy: { createdAt: 'asc' },
      include: {
        user: { select: { id: true, handle: true, displayName: true, avatarKey: true } },
      },
    });
    return { requests };
  }

  async reviewJoinRequest(
    slug: string,
    requestId: string,
    actor: AuthenticatedUser | undefined,
    approve: boolean,
  ) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, {
      id: true,
      ownerId: true,
      members: activeMemberSelect(actor.sub),
    });
    assertCanManageMembers(group, actor);

    const request = await this.prisma.groupJoinRequest.findFirst({
      where: { id: requestId, groupId: group.id, status: GroupJoinRequestStatus.PENDING },
    });
    if (!request) {
      throw new NotFoundException('Join request does not exist.');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.groupJoinRequest.update({
        where: { id: request.id },
        data: {
          status: approve ? GroupJoinRequestStatus.APPROVED : GroupJoinRequestStatus.REJECTED,
          reviewedByUserId: actor.sub,
          reviewedAt: new Date(),
        },
      });
      if (approve) {
        await tx.groupMember.upsert({
          where: { groupId_userId: { groupId: group.id, userId: request.userId } },
          create: {
            groupId: group.id,
            userId: request.userId,
            role: GroupRole.MEMBER,
            status: GroupMemberStatus.ACTIVE,
          },
          update: {
            role: GroupRole.MEMBER,
            status: GroupMemberStatus.ACTIVE,
            joinedAt: new Date(),
            leftAt: null,
          },
        });
      }
      await createGroupAuditLog(tx, group.id, actor.sub, approve ? 'join_request.approved' : 'join_request.rejected', {
        requestId,
        userId: request.userId,
      });
      return updated;
    });

    return { request: result };
  }

  async createInvite(slug: string, actor: AuthenticatedUser | undefined, dto: CreateInviteDto) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, {
      id: true,
      name: true,
      slug: true,
      ownerId: true,
      members: activeMemberSelect(actor.sub),
    });
    assertCanManageMembers(group, actor);
    const target = normalizeInviteTarget(dto.userHandle?.trim() ? dto.userHandle : (dto.email ?? ''));
    if (!target) {
      throw new BadRequestException('Invite must target an email or user handle.');
    }
    const invite = await this.createGroupInviteForTarget(group, actor, target);
    return { invite };
  }

  async createInvites(slug: string, actor: AuthenticatedUser | undefined, dto: CreateInvitesDto) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, {
      id: true,
      name: true,
      slug: true,
      ownerId: true,
      members: activeMemberSelect(actor.sub),
    });
    assertCanManageMembers(group, actor);

    const seen = new Set<string>();
    const queuedTargets: Array<{ raw: string; target: InviteTarget }> = [];
    const results: Array<Record<string, unknown>> = [];

    for (const rawTarget of dto.targets) {
      try {
        const target = normalizeInviteTarget(rawTarget);
        if (!target) continue;
        const key = target.email ? `email:${target.email}` : `handle:${target.userHandle}`;
        if (seen.has(key)) continue;
        seen.add(key);
        queuedTargets.push({ raw: rawTarget.trim(), target });
      } catch (error: any) {
        results.push({
          target: rawTarget,
          ok: false,
          error: error?.message ?? 'Invalid invite target.',
        });
      }
    }

    if (queuedTargets.length === 0 && results.length === 0) {
      throw new BadRequestException('Invite targets are required.');
    }

    for (const { raw, target } of queuedTargets) {
      try {
        const invite = await this.createGroupInviteForTarget(group, actor, target);
        results.push({
          target: raw,
          ok: true,
          invite,
        });
      } catch (error: any) {
        results.push({
          target: raw,
          ok: false,
          error: error?.message ?? 'Failed to create invite.',
        });
      }
    }

    return {
      results,
      createdCount: results.filter((result) => result.ok).length,
      failedCount: results.filter((result) => !result.ok).length,
    };
  }

  private async createGroupInviteForTarget(
    group: { id: string; name: string; slug: string },
    actor: AuthenticatedUser,
    target: InviteTarget,
  ) {
    const targetUser = target.userHandle
      ? await this.prisma.user.findUnique({
          where: { handle: target.userHandle },
          select: {
            id: true,
            handle: true,
            displayName: true,
            email: true,
            emailNotificationsEnabled: true,
          },
        })
      : null;
    if (target.userHandle && !targetUser) {
      throw new NotFoundException('User does not exist.');
    }

    const targetEmail = target.email ?? null;
    if (!targetEmail && !targetUser) {
      throw new BadRequestException('Invite must target an email or user handle.');
    }

    if (targetUser) {
      const existingMembership = await this.prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId: group.id, userId: targetUser.id } },
        select: { status: true },
      });
      if (existingMembership?.status === GroupMemberStatus.ACTIVE) {
        throw new BadRequestException('User is already a member of this group.');
      }
    }

    const token = randomBytes(24).toString('base64url');
    const tokenHash = hashToken(token);
    const invite = await this.prisma.$transaction(async (tx) => {
      const created = await tx.groupInvite.create({
        data: {
          groupId: group.id,
          email: targetEmail,
          userId: targetUser?.id,
          tokenHash,
          role: GroupRole.MEMBER,
          expiresAt: buildGroupInviteExpiresAt(),
          createdByUserId: actor.sub,
        },
      });
      await createGroupAuditLog(tx, group.id, actor.sub, 'invite.created', {
        inviteId: created.id,
        userId: targetUser?.id,
        email: targetEmail,
      });
      return created;
    });

    const inviteUrl = `${apiConfig.urls.app.replace(/\/$/, '')}/groups/invites/${token}`;
    const mailTo = targetEmail ?? (targetUser?.emailNotificationsEnabled ? targetUser.email : null);
    let mailDelivered = false;
    if (mailTo) {
      try {
        mailDelivered = await this.mailService.sendGroupInvite({
          email: mailTo,
          groupName: group.name,
          invitedBy: actor.handle,
          inviteUrl,
          expiresInDays: GROUP_INVITE_TTL_DAYS,
        });
      } catch {
        mailDelivered = false;
      }
    }

    return {
      ...invite,
      tokenHash: undefined,
      token,
      inviteUrl,
      mailDelivered,
    };
  }

  async myInvites(actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const currentUser = await this.prisma.user.findUnique({
      where: { id: actor.sub },
      select: { id: true, email: true },
    });
    if (!currentUser) {
      throw new UnauthorizedException('User does not exist.');
    }
    const now = new Date();
    const invites = await this.prisma.groupInvite.findMany({
      where: {
        status: GroupInviteStatus.PENDING,
        OR: [
          { userId: actor.sub },
          { email: currentUser.email.toLowerCase() },
        ],
        AND: [
          {
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
        ],
      },
      orderBy: { createdAt: 'desc' },
      include: {
        group: { select: { id: true, slug: true, name: true, description: true, visibility: true } },
        createdBy: { select: { id: true, handle: true, displayName: true } },
      },
    });

    return { invites: invites.map(serializeInvite) };
  }

  async acceptInvite(token: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const tokenHash = hashToken(token);
    const invite = await this.prisma.groupInvite.findUnique({
      where: { tokenHash },
      include: { group: true },
    });
    return this.acceptInviteRecord(invite, actor);
  }

  async acceptMyInvite(inviteId: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const invite = await this.prisma.groupInvite.findUnique({
      where: { id: inviteId },
      include: { group: true },
    });
    return this.acceptInviteRecord(invite, actor);
  }

  async rejectMyInvite(inviteId: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const invite = await this.prisma.groupInvite.findUnique({
      where: { id: inviteId },
      include: { group: true },
    });
    if (!invite || invite.status !== GroupInviteStatus.PENDING) {
      throw new NotFoundException('Invite does not exist.');
    }
    await this.assertInviteTargetsActor(invite, actor);
    if (invite.expiresAt && invite.expiresAt.getTime() < Date.now()) {
      await this.prisma.groupInvite.update({
        where: { id: invite.id },
        data: { status: GroupInviteStatus.EXPIRED },
      });
      throw new ForbiddenException('Invite has expired.');
    }
    await this.prisma.groupInvite.update({
      where: { id: invite.id },
      data: { status: GroupInviteStatus.REVOKED },
    });
    return { rejected: true };
  }

  private async acceptInviteRecord(
    invite: (Prisma.GroupInviteGetPayload<{ include: { group: true } }> | null),
    actor: AuthenticatedUser,
  ) {
    if (!invite || invite.status !== GroupInviteStatus.PENDING) {
      throw new NotFoundException('Invite does not exist.');
    }
    await this.assertInviteTargetsActor(invite, actor);
    if (invite.expiresAt && invite.expiresAt.getTime() < Date.now()) {
      await this.prisma.groupInvite.update({
        where: { id: invite.id },
        data: { status: GroupInviteStatus.EXPIRED },
      });
      throw new ForbiddenException('Invite has expired.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.groupMember.upsert({
        where: { groupId_userId: { groupId: invite.groupId, userId: actor.sub } },
        create: {
          groupId: invite.groupId,
          userId: actor.sub,
          role: GroupRole.MEMBER,
          status: GroupMemberStatus.ACTIVE,
        },
        update: {
          role: GroupRole.MEMBER,
          status: GroupMemberStatus.ACTIVE,
          joinedAt: new Date(),
          leftAt: null,
        },
      });
      await tx.groupInvite.update({
        where: { id: invite.id },
        data: {
          status: GroupInviteStatus.ACCEPTED,
          acceptedByUserId: actor.sub,
          acceptedAt: new Date(),
        },
      });
      await createGroupAuditLog(tx, invite.groupId, actor.sub, 'invite.accepted', {
        inviteId: invite.id,
      });
    });
    return { accepted: true, group: { slug: invite.group.slug, name: invite.group.name } };
  }

  private async assertInviteTargetsActor(
    invite: { userId: string | null; email: string | null },
    actor: AuthenticatedUser,
  ) {
    if (invite.userId && invite.userId !== actor.sub) {
      throw new ForbiddenException('Invite target does not match current user.');
    }
    if (!invite.email) {
      return;
    }
    const currentUser = await this.prisma.user.findUnique({
      where: { id: actor.sub },
      select: { email: true },
    });
    if (!currentUser || currentUser.email.toLowerCase() !== invite.email.toLowerCase()) {
      throw new ForbiddenException('Invite target does not match current user.');
    }
  }

  async listProblemSets(slug: string, user?: AuthenticatedUser) {
    const group = await this.loadGroupBySlug(slug, user, groupContentInclude(user));
    await this.assertCanViewGroup(group, user);
    const where = problemSetContentWhere(group, user);
    const sets = await this.prisma.groupProblemSet.findMany({
      where: { groupId: group.id, deletedAt: null, ...where },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { items: true } },
      },
    });
    return { items: sets };
  }

  async createProblemSet(slug: string, actor: AuthenticatedUser | undefined, dto: CreateGroupProblemSetDto) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const problemIds = dto.items ? await this.resolveProblemItems(group.id, actor, dto.items) : [];
    const set = await this.prisma.$transaction(async (tx) => {
      const number = await nextGroupResourceNumber(tx, group.id, 'problem-set');
      const created = await tx.groupProblemSet.create({
        data: {
          groupId: group.id,
          number,
          title: dto.title.trim(),
          description: cleanOptionalText(dto.description),
          visibility: dto.visibility ?? GroupContentVisibility.GROUP,
          createdByUserId: actor.sub,
          items: {
            create: problemIds.map((item, index) => ({
              problemId: item.problemId,
              order: item.order ?? index + 1,
              note: item.note,
            })),
          },
        },
        include: problemSetDetailInclude(actor),
      });
      await createGroupAuditLog(tx, group.id, actor.sub, 'problem_set.created', {
        problemSetId: created.id,
        problemSetNumber: created.number,
      });
      return created;
    });
    return { problemSet: serializeProblemSet(set, actor) };
  }

  async detailProblemSet(slug: string, setId: string, user?: AuthenticatedUser) {
    const group = await this.loadGroupBySlug(slug, user, groupContentInclude(user));
    await this.assertCanViewGroup(group, user);
    const setNumber = parseGroupResourceNumber(setId, 'Problem set');
    const set = await this.prisma.groupProblemSet.findFirst({
      where: {
        groupId: group.id,
        number: setNumber,
        deletedAt: null,
        ...problemSetContentWhere(group, user),
      },
      include: problemSetDetailInclude(user),
    });
    if (!set) {
      throw new NotFoundException('Problem set does not exist.');
    }
    return { problemSet: serializeProblemSet(set, user) };
  }

  async updateProblemSet(
    slug: string,
    setId: string,
    actor: AuthenticatedUser | undefined,
    dto: UpdateGroupProblemSetDto,
  ) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const setNumber = parseGroupResourceNumber(setId, 'Problem set');
    const set = await this.prisma.groupProblemSet.findFirst({
      where: { groupId: group.id, number: setNumber, deletedAt: null },
      select: { id: true, number: true },
    });
    if (!set) throw new NotFoundException('Problem set does not exist.');
    const problemIds = dto.items ? await this.resolveProblemItems(group.id, actor, dto.items) : null;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (problemIds) {
        await tx.groupProblemSetItem.deleteMany({ where: { groupProblemSetId: set.id } });
      }
      const result = await tx.groupProblemSet.update({
        where: { id: set.id },
        data: {
          title: dto.title?.trim(),
          description: dto.description === undefined ? undefined : cleanOptionalText(dto.description),
          visibility: dto.visibility,
          items: problemIds
            ? {
                create: problemIds.map((item, index) => ({
                  problemId: item.problemId,
                  order: item.order ?? index + 1,
                  note: item.note,
                })),
              }
            : undefined,
        },
        include: problemSetDetailInclude(actor),
      });
      await createGroupAuditLog(tx, group.id, actor.sub, 'problem_set.updated', {
        problemSetId: set.id,
        problemSetNumber: set.number,
      });
      return result;
    });
    return { problemSet: serializeProblemSet(updated, actor) };
  }

  async deleteProblemSet(slug: string, setId: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const setNumber = parseGroupResourceNumber(setId, 'Problem set');
    const set = await this.prisma.groupProblemSet.findFirst({
      where: { groupId: group.id, number: setNumber, deletedAt: null },
    });
    if (!set) throw new NotFoundException('Problem set does not exist.');
    await this.prisma.groupProblemSet.update({ where: { id: set.id }, data: { deletedAt: new Date() } });
    return { deleted: true };
  }

  async addProblemSetItem(slug: string, setId: string, actor: AuthenticatedUser | undefined, dto: AddGroupProblemItemDto) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const setNumber = parseGroupResourceNumber(setId, 'Problem set');
    const set = await this.prisma.groupProblemSet.findFirst({
      where: { groupId: group.id, number: setNumber, deletedAt: null },
    });
    if (!set) throw new NotFoundException('Problem set does not exist.');
    const [item] = await this.resolveProblemItems(group.id, actor, [dto]);
    const created = await this.prisma.groupProblemSetItem.upsert({
      where: { groupProblemSetId_problemId: { groupProblemSetId: set.id, problemId: item.problemId } },
      create: { groupProblemSetId: set.id, problemId: item.problemId, order: item.order ?? dto.order ?? 1, note: item.note },
      update: { order: item.order ?? dto.order, note: item.note },
    });
    return { item: created };
  }

  async removeProblemSetItem(slug: string, setId: string, itemId: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const setNumber = parseGroupResourceNumber(setId, 'Problem set');
    const set = await this.prisma.groupProblemSet.findFirst({
      where: { groupId: group.id, number: setNumber, deletedAt: null },
    });
    if (!set) throw new NotFoundException('Problem set does not exist.');
    await this.prisma.groupProblemSetItem.deleteMany({ where: { id: itemId, groupProblemSetId: set.id } });
    return { deleted: true };
  }

  async grantProblemAccess(
    slug: string,
    actor: AuthenticatedUser | undefined,
    dto: GrantGroupProblemAccessDto,
  ) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const problem = await this.prisma.problem.findFirst({
      where: { number: dto.problemNumber, deletedAt: null },
      select: { id: true, number: true, title: true, createdById: true, visibility: true },
    });
    if (!problem) throw new NotFoundException('Problem does not exist.');
    if (problem.createdById !== actor.sub && !canModerate(actor)) {
      throw new ForbiddenException('Only the problem author or staff can grant group access.');
    }
    const grant = await this.prisma.$transaction(async (tx) => {
      const result = await tx.groupProblemAccessGrant.upsert({
        where: { groupId_problemId: { groupId: group.id, problemId: problem.id } },
        create: {
          groupId: group.id,
          problemId: problem.id,
          grantedByUserId: actor.sub,
        },
        update: {
          revokedAt: null,
          grantedByUserId: actor.sub,
          createdAt: new Date(),
        },
      });
      await createGroupAuditLog(tx, group.id, actor.sub, 'problem_access.granted', {
        problemNumber: problem.number,
      });
      return result;
    });
    return { grant, problem };
  }

  async revokeProblemAccess(
    slug: string,
    problemNumber: string,
    actor: AuthenticatedUser | undefined,
  ) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const parsedProblemNumber = Number(problemNumber);
    if (!Number.isInteger(parsedProblemNumber) || parsedProblemNumber <= 0) {
      throw new NotFoundException('Problem does not exist.');
    }
    const problem = await this.prisma.problem.findFirst({
      where: { number: parsedProblemNumber, deletedAt: null },
      select: { id: true, number: true, createdById: true },
    });
    if (!problem) throw new NotFoundException('Problem does not exist.');
    if (problem.createdById !== actor.sub && !canModerate(actor)) {
      throw new ForbiddenException('Only the problem author or staff can revoke group access.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.groupProblemAccessGrant.updateMany({
        where: { groupId: group.id, problemId: problem.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await createGroupAuditLog(tx, group.id, actor.sub, 'problem_access.revoked', {
        problemNumber: problem.number,
      });
    });
    return { revoked: true };
  }

  async listPractices(slug: string, user?: AuthenticatedUser) {
    const group = await this.loadGroupBySlug(slug, user, groupContentInclude(user));
    this.assertCanUseGroupWorkspace(group, user);
    const practices = await this.prisma.groupPractice.findMany({
      where: { groupId: group.id, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { items: true } },
        items: {
          select: {
            problemId: true,
            required: true,
            problem: { select: { createdById: true } },
          },
        },
      },
    });
    return {
      items: await Promise.all(
        practices.map(async ({ items, ...practice }) => ({
          ...practice,
          myProgress: user ? await this.computeMyPracticeProgress({ ...practice, items }, user) : null,
        })),
      ),
    };
  }

  async createPractice(slug: string, actor: AuthenticatedUser | undefined, dto: CreatePracticeDto) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    assertPracticeDates(dto.startsAt, dto.endsAt);
    const problemIds = dto.items ? await this.resolveProblemItems(group.id, actor, dto.items) : [];
    const practice = await this.prisma.$transaction(async (tx) => {
      const number = await nextGroupResourceNumber(tx, group.id, 'practice');
      const created = await tx.groupPractice.create({
        data: {
          groupId: group.id,
          number,
          title: dto.title.trim(),
          description: cleanOptionalText(dto.description),
          startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
          endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
          freshSolveRequired: dto.freshSolveRequired ?? true,
          showMemberProgress: dto.showMemberProgress ?? true,
          createdByUserId: actor.sub,
          items: {
            create: problemIds.map((item, index) => ({
              problemId: item.problemId,
              order: item.order ?? index + 1,
              required: item.required ?? true,
              score: item.score,
              note: item.note,
            })),
          },
        },
        include: practiceDetailInclude(actor),
      });
      await createGroupAuditLog(tx, group.id, actor.sub, 'practice.created', {
        practiceId: created.id,
        practiceNumber: created.number,
      });
      return created;
    });
    return { practice: serializePractice(practice, actor) };
  }

  async detailPractice(slug: string, practiceId: string, user?: AuthenticatedUser) {
    const group = await this.loadGroupBySlug(slug, user, groupContentInclude(user));
    this.assertCanUseGroupWorkspace(group, user);
    const practiceNumber = parseGroupResourceNumber(practiceId, 'Practice');
    const practice = await this.prisma.groupPractice.findFirst({
      where: { groupId: group.id, number: practiceNumber, deletedAt: null },
      include: practiceDetailInclude(user),
    });
    if (!practice) throw new NotFoundException('Practice does not exist.');
    const progress = user ? await this.computePracticeProgress(practice, group, user) : null;
    return { practice: serializePractice(practice, user), progress };
  }

  async updatePractice(slug: string, practiceId: string, actor: AuthenticatedUser | undefined, dto: UpdatePracticeDto) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    assertPracticeDates(dto.startsAt, dto.endsAt);
    const practiceNumber = parseGroupResourceNumber(practiceId, 'Practice');
    const practice = await this.prisma.groupPractice.findFirst({
      where: { groupId: group.id, number: practiceNumber, deletedAt: null },
      select: { id: true, number: true },
    });
    if (!practice) throw new NotFoundException('Practice does not exist.');
    const problemIds = dto.items ? await this.resolveProblemItems(group.id, actor, dto.items) : null;
    const updated = await this.prisma.$transaction(async (tx) => {
      if (problemIds) {
        await tx.groupPracticeItem.deleteMany({ where: { practiceId: practice.id } });
      }
      const result = await tx.groupPractice.update({
        where: { id: practice.id },
        data: {
          title: dto.title?.trim(),
          description: dto.description === undefined ? undefined : cleanOptionalText(dto.description),
          startsAt: dto.startsAt === undefined ? undefined : dto.startsAt ? new Date(dto.startsAt) : null,
          endsAt: dto.endsAt === undefined ? undefined : dto.endsAt ? new Date(dto.endsAt) : null,
          freshSolveRequired: dto.freshSolveRequired,
          showMemberProgress: dto.showMemberProgress,
          items: problemIds
            ? {
                create: problemIds.map((item, index) => ({
                  problemId: item.problemId,
                  order: item.order ?? index + 1,
                  required: item.required ?? true,
                  score: item.score,
                  note: item.note,
                })),
              }
            : undefined,
        },
        include: practiceDetailInclude(actor),
      });
      await createGroupAuditLog(tx, group.id, actor.sub, 'practice.updated', {
        practiceId: practice.id,
        practiceNumber: practice.number,
      });
      return result;
    });
    return { practice: serializePractice(updated, actor) };
  }

  async deletePractice(slug: string, practiceId: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const practiceNumber = parseGroupResourceNumber(practiceId, 'Practice');
    const practice = await this.prisma.groupPractice.findFirst({
      where: { groupId: group.id, number: practiceNumber, deletedAt: null },
    });
    if (!practice) throw new NotFoundException('Practice does not exist.');
    await this.prisma.groupPractice.update({ where: { id: practice.id }, data: { deletedAt: new Date() } });
    return { deleted: true };
  }

  async addPracticeItem(slug: string, practiceId: string, actor: AuthenticatedUser | undefined, dto: AddPracticeItemDto) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const practiceNumber = parseGroupResourceNumber(practiceId, 'Practice');
    const practice = await this.prisma.groupPractice.findFirst({
      where: { groupId: group.id, number: practiceNumber, deletedAt: null },
    });
    if (!practice) throw new NotFoundException('Practice does not exist.');
    const [item] = await this.resolveProblemItems(group.id, actor, [dto]);
    const created = await this.prisma.groupPracticeItem.upsert({
      where: { practiceId_problemId: { practiceId: practice.id, problemId: item.problemId } },
      create: {
        practiceId: practice.id,
        problemId: item.problemId,
        order: item.order ?? dto.order ?? 1,
        required: item.required ?? true,
        score: item.score,
        note: item.note,
      },
      update: {
        order: item.order ?? dto.order,
        required: item.required,
        score: item.score,
        note: item.note,
      },
    });
    return { item: created };
  }

  async removePracticeItem(slug: string, practiceId: string, itemId: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const practiceNumber = parseGroupResourceNumber(practiceId, 'Practice');
    const practice = await this.prisma.groupPractice.findFirst({
      where: { groupId: group.id, number: practiceNumber, deletedAt: null },
    });
    if (!practice) throw new NotFoundException('Practice does not exist.');
    await this.prisma.groupPracticeItem.deleteMany({ where: { id: itemId, practiceId: practice.id } });
    return { deleted: true };
  }

  async practiceProgress(slug: string, practiceId: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    this.assertCanUseGroupWorkspace(group, actor);
    const practiceNumber = parseGroupResourceNumber(practiceId, 'Practice');
    const practice = await this.prisma.groupPractice.findFirst({
      where: { groupId: group.id, number: practiceNumber, deletedAt: null },
      include: practiceDetailInclude(actor),
    });
    if (!practice) throw new NotFoundException('Practice does not exist.');
    return { progress: await this.computePracticeProgress(practice, group, actor) };
  }

  async listAssignments(slug: string, user?: AuthenticatedUser) {
    const group = await this.loadGroupBySlug(slug, user, groupContentInclude(user));
    this.assertCanUseGroupWorkspace(group, user);
    const assignments = await this.prisma.groupAssignment.findMany({
      where: { groupId: group.id, deletedAt: null, ...assignmentContentWhere(group, user) },
      orderBy: [{ dueAt: 'asc' }, { createdAt: 'desc' }],
      include: {
        _count: { select: { items: true } },
        items: {
          select: {
            problemId: true,
            required: true,
            score: true,
            problem: { select: { createdById: true } },
          },
        },
      },
    });
    return {
      items: await Promise.all(
        assignments.map(async ({ items, ...assignment }) => ({
          ...assignment,
          myProgress: user ? await this.computeMyAssignmentProgress({ ...assignment, items }, user) : null,
        })),
      ),
    };
  }

  async createAssignment(slug: string, actor: AuthenticatedUser | undefined, dto: CreateAssignmentDto) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    assertAssignmentDates(dto.startsAt, dto.dueAt, dto.allowLateSubmissions, dto.lateUntil);
    const problemIds = dto.items ? await this.resolveProblemItems(group.id, actor, dto.items) : [];
    const assignment = await this.prisma.$transaction(async (tx) => {
      const number = await nextGroupResourceNumber(tx, group.id, 'assignment');
      const created = await tx.groupAssignment.create({
        data: {
          groupId: group.id,
          number,
          title: dto.title.trim(),
          description: cleanOptionalText(dto.description),
          status: dto.status ?? GroupAssignmentStatus.DRAFT,
          startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
          dueAt: dto.dueAt ? new Date(dto.dueAt) : null,
          allowLateSubmissions: dto.allowLateSubmissions ?? false,
          lateUntil: dto.allowLateSubmissions && dto.lateUntil ? new Date(dto.lateUntil) : null,
          freshSolveRequired: dto.freshSolveRequired ?? true,
          showMemberProgress: dto.showMemberProgress ?? true,
          createdByUserId: actor.sub,
          items: {
            create: problemIds.map((item, index) => ({
              problemId: item.problemId,
              order: item.order ?? index + 1,
              required: item.required ?? true,
              score: item.score,
              note: item.note,
            })),
          },
        },
        include: assignmentDetailInclude(actor),
      });
      await createGroupAuditLog(tx, group.id, actor.sub, 'assignment.created', {
        assignmentId: created.id,
        assignmentNumber: created.number,
      });
      return created;
    });
    return { assignment: serializeAssignment(assignment, actor) };
  }

  async detailAssignment(slug: string, assignmentId: string, user?: AuthenticatedUser) {
    const group = await this.loadGroupBySlug(slug, user, groupContentInclude(user));
    this.assertCanUseGroupWorkspace(group, user);
    const assignmentNumber = parseGroupResourceNumber(assignmentId, 'Assignment');
    const assignment = await this.prisma.groupAssignment.findFirst({
      where: { groupId: group.id, number: assignmentNumber, deletedAt: null, ...assignmentContentWhere(group, user) },
      include: assignmentDetailInclude(user),
    });
    if (!assignment) throw new NotFoundException('Assignment does not exist.');
    const progress = user ? await this.computeAssignmentProgress(assignment, group, user) : null;
    return { assignment: serializeAssignment(assignment, user), progress };
  }

  async updateAssignment(
    slug: string,
    assignmentId: string,
    actor: AuthenticatedUser | undefined,
    dto: UpdateAssignmentDto,
  ) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const assignmentNumber = parseGroupResourceNumber(assignmentId, 'Assignment');
    const assignment = await this.prisma.groupAssignment.findFirst({
      where: { groupId: group.id, number: assignmentNumber, deletedAt: null },
      select: { id: true, number: true, startsAt: true, dueAt: true, allowLateSubmissions: true, lateUntil: true },
    });
    if (!assignment) throw new NotFoundException('Assignment does not exist.');
    assertAssignmentDates(
      dto.startsAt === undefined ? assignment.startsAt?.toISOString() : dto.startsAt,
      dto.dueAt === undefined ? assignment.dueAt?.toISOString() : dto.dueAt,
      dto.allowLateSubmissions ?? assignment.allowLateSubmissions,
      dto.lateUntil === undefined ? assignment.lateUntil?.toISOString() : dto.lateUntil,
    );
    const problemIds = dto.items ? await this.resolveProblemItems(group.id, actor, dto.items) : null;
    const updated = await this.prisma.$transaction(async (tx) => {
      if (problemIds) {
        await tx.groupAssignmentItem.deleteMany({ where: { assignmentId: assignment.id } });
      }
      const result = await tx.groupAssignment.update({
        where: { id: assignment.id },
        data: {
          title: dto.title?.trim(),
          description: dto.description === undefined ? undefined : cleanOptionalText(dto.description),
          status: dto.status,
          startsAt: dto.startsAt === undefined ? undefined : dto.startsAt ? new Date(dto.startsAt) : null,
          dueAt: dto.dueAt === undefined ? undefined : dto.dueAt ? new Date(dto.dueAt) : null,
          allowLateSubmissions: dto.allowLateSubmissions,
          lateUntil:
            dto.allowLateSubmissions === false
              ? null
              : dto.lateUntil === undefined
                ? undefined
                : dto.lateUntil
                  ? new Date(dto.lateUntil)
                  : null,
          freshSolveRequired: dto.freshSolveRequired,
          showMemberProgress: dto.showMemberProgress,
          ...(dto.status === GroupAssignmentStatus.CLOSED ? { closedAt: new Date(), closedByUserId: actor.sub } : {}),
          items: problemIds
            ? {
                create: problemIds.map((item, index) => ({
                  problemId: item.problemId,
                  order: item.order ?? index + 1,
                  required: item.required ?? true,
                  score: item.score,
                  note: item.note,
                })),
              }
            : undefined,
        },
        include: assignmentDetailInclude(actor),
      });
      await createGroupAuditLog(tx, group.id, actor.sub, 'assignment.updated', {
        assignmentId: assignment.id,
        assignmentNumber: assignment.number,
      });
      return result;
    });
    return { assignment: serializeAssignment(updated, actor) };
  }

  async deleteAssignment(slug: string, assignmentId: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const assignmentNumber = parseGroupResourceNumber(assignmentId, 'Assignment');
    const assignment = await this.prisma.groupAssignment.findFirst({
      where: { groupId: group.id, number: assignmentNumber, deletedAt: null },
    });
    if (!assignment) throw new NotFoundException('Assignment does not exist.');
    await this.prisma.$transaction(async (tx) => {
      await tx.groupAssignment.update({ where: { id: assignment.id }, data: { deletedAt: new Date(), status: GroupAssignmentStatus.ARCHIVED } });
      await createGroupAuditLog(tx, group.id, actor.sub, 'assignment.deleted', {
        assignmentId: assignment.id,
        assignmentNumber: assignment.number,
      });
    });
    return { deleted: true };
  }

  async addAssignmentItem(slug: string, assignmentId: string, actor: AuthenticatedUser | undefined, dto: AddAssignmentItemDto) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const assignmentNumber = parseGroupResourceNumber(assignmentId, 'Assignment');
    const assignment = await this.prisma.groupAssignment.findFirst({
      where: { groupId: group.id, number: assignmentNumber, deletedAt: null },
    });
    if (!assignment) throw new NotFoundException('Assignment does not exist.');
    const [item] = await this.resolveProblemItems(group.id, actor, [dto]);
    const created = await this.prisma.$transaction(async (tx) => {
      const result = await tx.groupAssignmentItem.upsert({
        where: { assignmentId_problemId: { assignmentId: assignment.id, problemId: item.problemId } },
        create: {
          assignmentId: assignment.id,
          problemId: item.problemId,
          order: item.order ?? dto.order ?? 1,
          required: item.required ?? true,
          score: item.score,
          note: item.note,
        },
        update: {
          order: item.order ?? dto.order,
          required: item.required,
          score: item.score,
          note: item.note,
        },
      });
      await createGroupAuditLog(tx, group.id, actor.sub, 'assignment.item_upserted', {
        assignmentId: assignment.id,
        assignmentNumber: assignment.number,
        itemId: result.id,
      });
      return result;
    });
    return { item: created };
  }

  async removeAssignmentItem(slug: string, assignmentId: string, itemId: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const assignmentNumber = parseGroupResourceNumber(assignmentId, 'Assignment');
    const assignment = await this.prisma.groupAssignment.findFirst({
      where: { groupId: group.id, number: assignmentNumber, deletedAt: null },
    });
    if (!assignment) throw new NotFoundException('Assignment does not exist.');
    await this.prisma.$transaction(async (tx) => {
      await tx.groupAssignmentItem.deleteMany({ where: { id: itemId, assignmentId: assignment.id } });
      await createGroupAuditLog(tx, group.id, actor.sub, 'assignment.item_removed', {
        assignmentId: assignment.id,
        assignmentNumber: assignment.number,
        itemId,
      });
    });
    return { deleted: true };
  }

  async assignmentProgress(slug: string, assignmentId: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    this.assertCanUseGroupWorkspace(group, actor);
    const assignmentNumber = parseGroupResourceNumber(assignmentId, 'Assignment');
    const assignment = await this.prisma.groupAssignment.findFirst({
      where: { groupId: group.id, number: assignmentNumber, deletedAt: null, ...assignmentContentWhere(group, actor) },
      include: assignmentDetailInclude(actor),
    });
    if (!assignment) throw new NotFoundException('Assignment does not exist.');
    return { progress: await this.computeAssignmentProgress(assignment, group, actor) };
  }

  async closePractice(slug: string, practiceId: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const practiceNumber = parseGroupResourceNumber(practiceId, 'Practice');
    const practice = await this.prisma.groupPractice.findFirst({
      where: { groupId: group.id, number: practiceNumber, deletedAt: null },
      select: { id: true, number: true, closedAt: true },
    });
    if (!practice) throw new NotFoundException('Practice does not exist.');
    const closedAt = practice.closedAt ?? new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.groupPractice.update({
        where: { id: practice.id },
        data: { closedAt, closedByUserId: actor.sub },
        include: practiceDetailInclude(actor),
      });
      await createGroupAuditLog(tx, group.id, actor.sub, 'practice.closed', {
        practiceId: practice.id,
        practiceNumber: practice.number,
      });
      return result;
    });
    return { practice: serializePractice(updated, actor) };
  }

  async closeAssignment(slug: string, assignmentId: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const assignmentNumber = parseGroupResourceNumber(assignmentId, 'Assignment');
    const assignment = await this.prisma.groupAssignment.findFirst({
      where: { groupId: group.id, number: assignmentNumber, deletedAt: null },
      select: { id: true, number: true, closedAt: true },
    });
    if (!assignment) throw new NotFoundException('Assignment does not exist.');
    const closedAt = assignment.closedAt ?? new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.groupAssignment.update({
        where: { id: assignment.id },
        data: { status: GroupAssignmentStatus.CLOSED, closedAt, closedByUserId: actor.sub },
        include: assignmentDetailInclude(actor),
      });
      await createGroupAuditLog(tx, group.id, actor.sub, 'assignment.closed', {
        assignmentId: assignment.id,
        assignmentNumber: assignment.number,
      });
      return result;
    });
    return { assignment: serializeAssignment(updated, actor) };
  }

  async listPracticeSubmissions(slug: string, practiceId: string, query: Record<string, string | undefined>, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const practiceNumber = parseGroupResourceNumber(practiceId, 'Practice');
    const practice = await this.prisma.groupPractice.findFirst({
      where: { groupId: group.id, number: practiceNumber, deletedAt: null },
      include: practiceDetailInclude(actor),
    });
    if (!practice) throw new NotFoundException('Practice does not exist.');
    return this.listResourceSubmissions(group.id, practice, 'practice', query);
  }

  async detailPracticeSubmission(slug: string, practiceId: string, submissionId: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const practiceNumber = parseGroupResourceNumber(practiceId, 'Practice');
    const practice = await this.prisma.groupPractice.findFirst({
      where: { groupId: group.id, number: practiceNumber, deletedAt: null },
      include: practiceDetailInclude(actor),
    });
    if (!practice) throw new NotFoundException('Practice does not exist.');
    return this.detailResourceSubmission(group.id, practice, 'practice', submissionId, actor);
  }

  async listAssignmentSubmissions(slug: string, assignmentId: string, query: Record<string, string | undefined>, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const assignmentNumber = parseGroupResourceNumber(assignmentId, 'Assignment');
    const assignment = await this.prisma.groupAssignment.findFirst({
      where: { groupId: group.id, number: assignmentNumber, deletedAt: null },
      include: assignmentDetailInclude(actor),
    });
    if (!assignment) throw new NotFoundException('Assignment does not exist.');
    return this.listResourceSubmissions(group.id, assignment, 'assignment', query);
  }

  async detailAssignmentSubmission(slug: string, assignmentId: string, submissionId: string, actor: AuthenticatedUser | undefined) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const assignmentNumber = parseGroupResourceNumber(assignmentId, 'Assignment');
    const assignment = await this.prisma.groupAssignment.findFirst({
      where: { groupId: group.id, number: assignmentNumber, deletedAt: null },
      include: assignmentDetailInclude(actor),
    });
    if (!assignment) throw new NotFoundException('Assignment does not exist.');
    return this.detailResourceSubmission(group.id, assignment, 'assignment', submissionId, actor);
  }

  async listBoards(slug: string, user?: AuthenticatedUser) {
    const group = await this.loadGroupBySlug(slug, user, groupContentInclude(user));
    await this.assertCanViewGroup(group, user);
    const boards = await this.prisma.board.findMany({
      where: { groupId: group.id, scope: BoardScope.GROUP },
      orderBy: [{ kind: 'asc' }, { id: 'asc' }],
      include: { _count: { select: { posts: true } } },
    });
    return { items: boards };
  }

  async createBoard(slug: string, actor: AuthenticatedUser | undefined, dto: CreateGroupBoardDto) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    assertCanManageGroupContent(group, actor);
    const boardSlug = `${group.slug}-${normalizeSlug(dto.slug)}`;
    const board = await this.prisma.board.create({
      data: {
        groupId: group.id,
        slug: boardSlug,
        title: dto.title.trim(),
        description: cleanOptionalText(dto.description),
        kind: dto.kind ?? BoardKind.GENERAL,
        scope: BoardScope.GROUP,
      },
    });
    return { board };
  }

  async listBoardPosts(slug: string, boardSlug: string, user?: AuthenticatedUser) {
    const group = await this.loadGroupBySlug(slug, user, groupContentInclude(user));
    await this.assertCanViewGroup(group, user);
    const board = await this.prisma.board.findFirst({
      where: { groupId: group.id, slug: `${group.slug}-${boardSlug}`, scope: BoardScope.GROUP },
    });
    if (!board) throw new NotFoundException('Board does not exist.');
    const posts = await this.prisma.post.findMany({
      where: { boardId: board.id },
      orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
      include: {
        author: { select: { id: true, handle: true, displayName: true } },
        _count: { select: { comments: true } },
      },
    });
    return { board, posts };
  }

  async createBoardPost(slug: string, boardSlug: string, actor: AuthenticatedUser | undefined, dto: CreateGroupPostDto) {
    assertAuthenticated(actor);
    const group = await this.loadGroupBySlug(slug, actor, groupContentInclude(actor));
    await this.assertCanViewGroup(group, actor);
    if (!isActiveMember(group, actor) && !canModerate(actor)) {
      throw new ForbiddenException('Group membership is required.');
    }
    const board = await this.prisma.board.findFirst({
      where: { groupId: group.id, slug: `${group.slug}-${boardSlug}`, scope: BoardScope.GROUP },
    });
    if (!board) throw new NotFoundException('Board does not exist.');
    const post = await this.prisma.post.create({
      data: {
        boardId: board.id,
        authorId: actor.sub,
        title: dto.title.trim(),
        contentMd: dto.contentMd,
      },
    });
    return { post };
  }

  private async loadGroupBySlug<T extends Prisma.GroupSelect | Prisma.GroupInclude>(
    rawSlug: string,
    user: AuthenticatedUser | undefined,
    includeOrSelect: T,
  ) {
    const slug = normalizeSlug(rawSlug);
    const group = await this.prisma.group.findFirst({
      where: { slug, deletedAt: null },
      ...(isSelect(includeOrSelect) ? { select: includeOrSelect } : { include: includeOrSelect }),
    } as Prisma.GroupFindFirstArgs);
    if (!group) {
      throw new NotFoundException('Group does not exist.');
    }
    return group as any;
  }

  private async assertCanViewGroup(group: GroupLike, user?: AuthenticatedUser) {
    if (canModerate(user) || group.visibility !== GroupVisibility.PRIVATE || isActiveMember(group, user)) {
      return;
    }
    throw new NotFoundException('Group does not exist.');
  }

  private assertCanUseGroupWorkspace(group: GroupLike, user?: AuthenticatedUser) {
    if (canModerate(user) || isActiveMember(group, user)) {
      return;
    }
    throw new NotFoundException('Group content does not exist.');
  }

  private async resolveProblemItems(
    groupId: string,
    actor: AuthenticatedUser,
    items: Array<{ problemNumber: number; order?: number; required?: boolean; score?: number; note?: string }>,
  ) {
    const numbers = Array.from(new Set(items.map((item) => Number(item.problemNumber)).filter((number) => Number.isInteger(number) && number > 0)));
    const problems = await this.prisma.problem.findMany({
      where: { number: { in: numbers }, deletedAt: null },
      select: {
        id: true,
        number: true,
        visibility: true,
        createdById: true,
        groupProblemAccessGrants: {
          where: { groupId, revokedAt: null },
          select: { id: true },
          take: 1,
        },
      },
    });
    const byNumber = new Map(problems.map((problem) => [problem.number, problem]));

    return items.map((item, index) => {
      const problem = byNumber.get(Number(item.problemNumber));
      if (!problem) throw new NotFoundException(`Problem does not exist: ${item.problemNumber}`);
      const canUse =
        problem.visibility === ProblemVisibility.PUBLIC ||
        problem.createdById === actor.sub ||
        canModerate(actor) ||
        problem.groupProblemAccessGrants.length > 0;
      if (!canUse) {
        throw new ForbiddenException(`Problem is not accessible to this group: ${item.problemNumber}`);
      }
      return {
        problemId: problem.id,
        order: item.order ?? index + 1,
        required: item.required,
        score: item.score,
        note: cleanOptionalText(item.note),
      };
    });
  }

  private async listResourceSubmissions(
    groupId: string,
    resource: PracticeWithItems | AssignmentWithItems,
    kind: 'practice' | 'assignment',
    query: Record<string, string | undefined>,
  ) {
    const page = Math.max(1, Number(query.page ?? '1'));
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize ?? '30')));
    const memberUserIds = await this.loadActiveGroupMemberUserIds(groupId);
    const problemIds = resource.items.map((item) => item.problemId);
    const requestedUserId = query.userId && memberUserIds.includes(query.userId) ? query.userId : null;
    const requestedProblemId = query.problemId && problemIds.includes(query.problemId) ? query.problemId : null;
    const window = kind === 'assignment'
      ? assignmentSubmissionWindow(resource as AssignmentWithItems)
      : practiceSubmissionWindow(resource as PracticeWithItems);
    const where: Prisma.SubmissionWhereInput = {
      userId: requestedUserId ?? { in: memberUserIds },
      problemId: requestedProblemId ?? { in: problemIds },
      kind: SubmissionKind.NORMAL,
      submittedAt: {
        gte: window.from,
        ...(window.to ? { lte: window.to } : {}),
      },
      ...(query.verdict && isSubmissionVerdict(query.verdict) ? { verdict: query.verdict } : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.submission.findMany({
        where,
        include: groupSubmissionInclude,
        orderBy: { submittedAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.submission.count({ where }),
    ]);

    return {
      items: items.map((submission) => serializeGroupSubmission(submission, kind === 'assignment' ? resource as AssignmentWithItems : null)),
      pagination: { page, pageSize, total },
      window: { from: window.from, to: window.to },
    };
  }

  private async detailResourceSubmission(
    groupId: string,
    resource: PracticeWithItems | AssignmentWithItems,
    kind: 'practice' | 'assignment',
    submissionId: string,
    actor: AuthenticatedUser,
  ) {
    const memberUserIds = await this.loadActiveGroupMemberUserIds(groupId);
    const problemIds = resource.items.map((item) => item.problemId);
    const window = kind === 'assignment'
      ? assignmentSubmissionWindow(resource as AssignmentWithItems)
      : practiceSubmissionWindow(resource as PracticeWithItems);
    const submission = await this.prisma.submission.findFirst({
      where: {
        id: submissionId,
        userId: { in: memberUserIds },
        problemId: { in: problemIds },
        kind: SubmissionKind.NORMAL,
        submittedAt: {
          gte: window.from,
          ...(window.to ? { lte: window.to } : {}),
        },
      },
      include: {
        ...groupSubmissionInclude,
        testcaseResults: { orderBy: { caseIndex: 'asc' } },
        subtaskResults: { orderBy: { subtaskIndex: 'asc' } },
      },
    });
    if (!submission) throw new NotFoundException('Submission does not exist in this group resource.');

    await createGroupAuditLog(this.prisma, groupId, actor.sub, `${kind}.submission_source.viewed`, {
      submissionId: submission.id,
      targetUserId: submission.userId,
      problemId: submission.problemId,
    });

    return {
      submission: serializeGroupSubmission(submission, kind === 'assignment' ? resource as AssignmentWithItems : null),
      sourceCode: await this.storage.getSubmissionText(submission.sourceStorageKey),
      testcaseResults: submission.testcaseResults?.map((item) => ({
        ...item,
        runtimeMs: serializeSubmissionRuntimeMs(item.runtimeMs, item.verdict),
        memoryKb: serializeSubmissionMemoryKb(item.memoryKb, item.verdict),
      })) ?? [],
      subtaskResults: submission.subtaskResults ?? [],
    };
  }

  private async loadActiveGroupMemberUserIds(groupId: string) {
    const members = await this.prisma.groupMember.findMany({
      where: { groupId, status: GroupMemberStatus.ACTIVE },
      select: { userId: true },
    });
    return members.map((member) => member.userId);
  }

  private async computePracticeProgress(practice: PracticeWithItems, group: GroupLike, actor: AuthenticatedUser) {
    const canManage = canManageGroupContent(group, actor);
    const memberRows = await this.prisma.groupMember.findMany({
      where: {
        groupId: group.id,
        status: GroupMemberStatus.ACTIVE,
        ...(practice.showMemberProgress || canManage ? {} : { userId: actor.sub }),
      },
      include: {
        user: { select: { id: true, handle: true, displayName: true } },
      },
    });
    const problemIds = practice.items.map((item) => item.problemId);
    const userIds = memberRows.map((member) => member.userId);
    const window = practiceSubmissionWindow(practice);
    const submittedAt: Prisma.DateTimeFilter = {};
    if (practice.freshSolveRequired) submittedAt.gte = window.from;
    if (window.to) submittedAt.lte = window.to;
    const accepted = await this.prisma.submission.findMany({
      where: {
        userId: { in: userIds },
        problemId: { in: problemIds },
        kind: SubmissionKind.NORMAL,
        verdict: SubmissionVerdict.ACCEPTED,
        ...(Object.keys(submittedAt).length > 0 ? { submittedAt } : {}),
      },
      select: { userId: true, problemId: true },
      distinct: ['userId', 'problemId'],
    });
    const solved = new Set(accepted.map((row) => `${row.userId}:${row.problemId}`));
    if (!practice.freshSolveRequired) {
      const memberUserIds = new Set(userIds);
      for (const item of practice.items) {
        const creatorId = item.problem?.createdById;
        if (creatorId && memberUserIds.has(creatorId)) solved.add(`${creatorId}:${item.problemId}`);
      }
    }
    const requiredProblemIds = practice.items.filter((item) => item.required).map((item) => item.problemId);
    const denominator = requiredProblemIds.length || problemIds.length;

    return {
      totalProblems: practice.items.length,
      requiredProblems: requiredProblemIds.length,
      freshSolveRequired: practice.freshSolveRequired,
      startsAt: practice.startsAt,
      endsAt: practice.endsAt,
      closedAt: practice.closedAt ?? null,
      members: memberRows.map((member) => {
        const solvedProblemIds = problemIds.filter((problemId) => solved.has(`${member.userId}:${problemId}`));
        const requiredSolved = requiredProblemIds.filter((problemId) => solved.has(`${member.userId}:${problemId}`));
        return {
          user: member.user,
          solvedCount: solvedProblemIds.length,
          requiredSolvedCount: requiredSolved.length,
          progressPercent: denominator > 0 ? Math.round((requiredSolved.length / denominator) * 100) : 0,
          solvedProblemIds,
        };
      }),
    };
  }

  private async computeMyPracticeProgress(practice: PracticeWithItems, actor: AuthenticatedUser) {
    const problemIds = practice.items.map((item) => item.problemId);
    const window = practiceSubmissionWindow(practice);
    const submittedAt: Prisma.DateTimeFilter = {};
    if (practice.freshSolveRequired) submittedAt.gte = window.from;
    if (window.to) submittedAt.lte = window.to;
    const accepted = await this.prisma.submission.findMany({
      where: {
        userId: actor.sub,
        problemId: { in: problemIds },
        kind: SubmissionKind.NORMAL,
        verdict: SubmissionVerdict.ACCEPTED,
        ...(Object.keys(submittedAt).length > 0 ? { submittedAt } : {}),
      },
      select: { problemId: true },
      distinct: ['problemId'],
    });
    const solved = new Set(accepted.map((row) => row.problemId));
    if (!practice.freshSolveRequired) {
      for (const item of practice.items) {
        if (item.problem?.createdById === actor.sub) solved.add(item.problemId);
      }
    }
    const requiredProblemIds = practice.items.filter((item) => item.required).map((item) => item.problemId);
    const denominator = requiredProblemIds.length || problemIds.length;
    const requiredSolvedCount = requiredProblemIds.filter((problemId) => solved.has(problemId)).length;
    return {
      solvedCount: problemIds.filter((problemId) => solved.has(problemId)).length,
      requiredSolvedCount,
      totalProblems: practice.items.length,
      requiredProblems: requiredProblemIds.length,
      progressPercent: denominator > 0 ? Math.round((requiredSolvedCount / denominator) * 100) : 0,
    };
  }

  private async computeAssignmentProgress(assignment: AssignmentWithItems, group: GroupLike, actor: AuthenticatedUser) {
    const canManage = canManageGroupContent(group, actor);
    const memberRows = await this.prisma.groupMember.findMany({
      where: {
        groupId: group.id,
        status: GroupMemberStatus.ACTIVE,
        ...(assignment.showMemberProgress || canManage ? {} : { userId: actor.sub }),
      },
      include: {
        user: { select: { id: true, handle: true, displayName: true } },
      },
    });
    const problemIds = assignment.items.map((item) => item.problemId);
    const userIds = memberRows.map((member) => member.userId);
    const window = assignmentSubmissionWindow(assignment);
    const regularTo = assignmentRegularSubmissionTo(assignment);
    const submittedAt: Prisma.DateTimeFilter = {};
    if (assignment.freshSolveRequired) submittedAt.gte = window.from;
    if (regularTo) submittedAt.lte = regularTo;
    const accepted = await this.prisma.submission.findMany({
      where: {
        userId: { in: userIds },
        problemId: { in: problemIds },
        kind: SubmissionKind.NORMAL,
        verdict: SubmissionVerdict.ACCEPTED,
        ...(Object.keys(submittedAt).length > 0 ? { submittedAt } : {}),
      },
      select: { userId: true, problemId: true, submittedAt: true },
      orderBy: { submittedAt: 'asc' },
    });
    const solved = new Map<string, Date>();
    for (const row of accepted) {
      const key = `${row.userId}:${row.problemId}`;
      if (!solved.has(key)) solved.set(key, row.submittedAt);
    }
    if (!assignment.freshSolveRequired) {
      const memberUserIds = new Set(userIds);
      for (const item of assignment.items) {
        const creatorId = item.problem?.createdById;
        if (creatorId && memberUserIds.has(creatorId)) solved.set(`${creatorId}:${item.problemId}`, new Date(0));
      }
    }
    const requiredProblemIds = assignment.items.filter((item) => item.required).map((item) => item.problemId);
    const denominator = requiredProblemIds.length || problemIds.length;
    const totalScore = assignment.items.reduce((sum, item) => sum + (item.score ?? (item.required ? 1 : 0)), 0);
    const now = Date.now();
    const deadlinePassed = !!assignment.dueAt && assignment.dueAt.getTime() < now;

    return {
      totalProblems: assignment.items.length,
      requiredProblems: requiredProblemIds.length,
      totalScore,
      freshSolveRequired: assignment.freshSolveRequired,
      startsAt: assignment.startsAt,
      dueAt: assignment.dueAt,
      allowLateSubmissions: assignment.allowLateSubmissions,
      lateUntil: assignment.lateUntil ?? null,
      closedAt: assignment.closedAt ?? null,
      deadlinePassed,
      members: memberRows.map((member) => {
        const solvedProblemIds = problemIds.filter((problemId) => solved.has(`${member.userId}:${problemId}`));
        const requiredSolved = requiredProblemIds.filter((problemId) => solved.has(`${member.userId}:${problemId}`));
        const earnedScore = assignment.items.reduce((sum, item) => {
          return solved.has(`${member.userId}:${item.problemId}`) ? sum + (item.score ?? (item.required ? 1 : 0)) : sum;
        }, 0);
        return {
          user: member.user,
          solvedCount: solvedProblemIds.length,
          requiredSolvedCount: requiredSolved.length,
          progressPercent: denominator > 0 ? Math.round((requiredSolved.length / denominator) * 100) : 0,
          earnedScore,
          totalScore,
          solvedProblemIds,
        };
      }),
    };
  }

  private async computeMyAssignmentProgress(assignment: AssignmentWithItems, actor: AuthenticatedUser) {
    const problemIds = assignment.items.map((item) => item.problemId);
    const window = assignmentSubmissionWindow(assignment);
    const regularTo = assignmentRegularSubmissionTo(assignment);
    const submittedAt: Prisma.DateTimeFilter = {};
    if (assignment.freshSolveRequired) submittedAt.gte = window.from;
    if (regularTo) submittedAt.lte = regularTo;
    const accepted = await this.prisma.submission.findMany({
      where: {
        userId: actor.sub,
        problemId: { in: problemIds },
        kind: SubmissionKind.NORMAL,
        verdict: SubmissionVerdict.ACCEPTED,
        ...(Object.keys(submittedAt).length > 0 ? { submittedAt } : {}),
      },
      select: { problemId: true },
      distinct: ['problemId'],
    });
    const solved = new Set(accepted.map((row) => row.problemId));
    if (!assignment.freshSolveRequired) {
      for (const item of assignment.items) {
        if (item.problem?.createdById === actor.sub) solved.add(item.problemId);
      }
    }
    const requiredProblemIds = assignment.items.filter((item) => item.required).map((item) => item.problemId);
    const denominator = requiredProblemIds.length || problemIds.length;
    const requiredSolvedCount = requiredProblemIds.filter((problemId) => solved.has(problemId)).length;
    const totalScore = assignment.items.reduce((sum, item) => sum + (item.score ?? (item.required ? 1 : 0)), 0);
    const earnedScore = assignment.items.reduce((sum, item) => {
      return solved.has(item.problemId) ? sum + (item.score ?? (item.required ? 1 : 0)) : sum;
    }, 0);
    return {
      solvedCount: problemIds.filter((problemId) => solved.has(problemId)).length,
      requiredSolvedCount,
      totalProblems: assignment.items.length,
      requiredProblems: requiredProblemIds.length,
      progressPercent: denominator > 0 ? Math.round((requiredSolvedCount / denominator) * 100) : 0,
      earnedScore,
      totalScore,
    };
  }
}

@Controller('groups')
export class GroupsController {
  constructor(private readonly groupsService: GroupsService) {}

  @Public()
  @Get()
  list(@Query() query: Record<string, string | undefined>, @CurrentUser() user?: AuthenticatedUser) {
    return this.groupsService.list(query, user);
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: CreateGroupDto) {
    return this.groupsService.create(user, dto);
  }

  @Post('invites/:token/accept')
  acceptInvite(@Param('token') token: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.acceptInvite(token, user);
  }

  @Get('me/invites')
  myInvites(@CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.myInvites(user);
  }

  @Post('me/invites/:inviteId/accept')
  acceptMyInvite(@Param('inviteId') inviteId: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.acceptMyInvite(inviteId, user);
  }

  @Post('me/invites/:inviteId/reject')
  rejectMyInvite(@Param('inviteId') inviteId: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.rejectMyInvite(inviteId, user);
  }

  @Public()
  @Get(':slug')
  detail(@Param('slug') slug: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.groupsService.detail(slug, user);
  }

  @Patch(':slug')
  update(@Param('slug') slug: string, @CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: UpdateGroupDto) {
    return this.groupsService.update(slug, user, dto);
  }

  @Delete(':slug')
  delete(@Param('slug') slug: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.delete(slug, user);
  }

  @Post(':slug/join')
  join(@Param('slug') slug: string, @CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: JoinGroupDto) {
    return this.groupsService.join(slug, user, dto);
  }

  @Post(':slug/leave')
  leave(@Param('slug') slug: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.leave(slug, user);
  }

  @Public()
  @Get(':slug/members')
  members(@Param('slug') slug: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.groupsService.members(slug, user);
  }

  @Patch(':slug/members/:userId')
  updateMember(@Param('slug') slug: string, @Param('userId') userId: string, @CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: UpdateMemberDto) {
    return this.groupsService.updateMember(slug, userId, user, dto);
  }

  @Delete(':slug/members/:userId')
  removeMember(@Param('slug') slug: string, @Param('userId') userId: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.removeMember(slug, userId, user);
  }

  @Get(':slug/join-requests')
  joinRequests(@Param('slug') slug: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.joinRequests(slug, user);
  }

  @Post(':slug/join-requests/:requestId/approve')
  approveJoinRequest(@Param('slug') slug: string, @Param('requestId') requestId: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.reviewJoinRequest(slug, requestId, user, true);
  }

  @Post(':slug/join-requests/:requestId/reject')
  rejectJoinRequest(@Param('slug') slug: string, @Param('requestId') requestId: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.reviewJoinRequest(slug, requestId, user, false);
  }

  @Post(':slug/invites')
  createInvite(@Param('slug') slug: string, @CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: CreateInviteDto) {
    return this.groupsService.createInvite(slug, user, dto);
  }

  @Post(':slug/invites/batch')
  createInvites(@Param('slug') slug: string, @CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: CreateInvitesDto) {
    return this.groupsService.createInvites(slug, user, dto);
  }

  @Public()
  @Get(':slug/problem-sets')
  listProblemSets(@Param('slug') slug: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.groupsService.listProblemSets(slug, user);
  }

  @Post(':slug/problem-sets')
  createProblemSet(@Param('slug') slug: string, @CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: CreateGroupProblemSetDto) {
    return this.groupsService.createProblemSet(slug, user, dto);
  }

  @Public()
  @Get(':slug/problem-sets/:setId')
  detailProblemSet(@Param('slug') slug: string, @Param('setId') setId: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.groupsService.detailProblemSet(slug, setId, user);
  }

  @Patch(':slug/problem-sets/:setId')
  updateProblemSet(@Param('slug') slug: string, @Param('setId') setId: string, @CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: UpdateGroupProblemSetDto) {
    return this.groupsService.updateProblemSet(slug, setId, user, dto);
  }

  @Delete(':slug/problem-sets/:setId')
  deleteProblemSet(@Param('slug') slug: string, @Param('setId') setId: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.deleteProblemSet(slug, setId, user);
  }

  @Post(':slug/problem-sets/:setId/items')
  addProblemSetItem(@Param('slug') slug: string, @Param('setId') setId: string, @CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: AddGroupProblemItemDto) {
    return this.groupsService.addProblemSetItem(slug, setId, user, dto);
  }

  @Delete(':slug/problem-sets/:setId/items/:itemId')
  removeProblemSetItem(@Param('slug') slug: string, @Param('setId') setId: string, @Param('itemId') itemId: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.removeProblemSetItem(slug, setId, itemId, user);
  }

  @Post(':slug/problem-grants')
  grantProblemAccess(@Param('slug') slug: string, @CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: GrantGroupProblemAccessDto) {
    return this.groupsService.grantProblemAccess(slug, user, dto);
  }

  @Delete(':slug/problem-grants/:problemNumber')
  revokeProblemAccess(@Param('slug') slug: string, @Param('problemNumber') problemNumber: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.revokeProblemAccess(slug, problemNumber, user);
  }

  @Public()
  @Get(':slug/practices')
  listPractices(@Param('slug') slug: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.groupsService.listPractices(slug, user);
  }

  @Post(':slug/practices')
  createPractice(@Param('slug') slug: string, @CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: CreatePracticeDto) {
    return this.groupsService.createPractice(slug, user, dto);
  }

  @Public()
  @Get(':slug/practices/:practiceId')
  detailPractice(@Param('slug') slug: string, @Param('practiceId') practiceId: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.groupsService.detailPractice(slug, practiceId, user);
  }

  @Patch(':slug/practices/:practiceId')
  updatePractice(@Param('slug') slug: string, @Param('practiceId') practiceId: string, @CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: UpdatePracticeDto) {
    return this.groupsService.updatePractice(slug, practiceId, user, dto);
  }

  @Delete(':slug/practices/:practiceId')
  deletePractice(@Param('slug') slug: string, @Param('practiceId') practiceId: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.deletePractice(slug, practiceId, user);
  }

  @Post(':slug/practices/:practiceId/items')
  addPracticeItem(@Param('slug') slug: string, @Param('practiceId') practiceId: string, @CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: AddPracticeItemDto) {
    return this.groupsService.addPracticeItem(slug, practiceId, user, dto);
  }

  @Delete(':slug/practices/:practiceId/items/:itemId')
  removePracticeItem(@Param('slug') slug: string, @Param('practiceId') practiceId: string, @Param('itemId') itemId: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.removePracticeItem(slug, practiceId, itemId, user);
  }

  @Get(':slug/practices/:practiceId/progress')
  practiceProgress(@Param('slug') slug: string, @Param('practiceId') practiceId: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.practiceProgress(slug, practiceId, user);
  }

  @Post(':slug/practices/:practiceId/close')
  closePractice(@Param('slug') slug: string, @Param('practiceId') practiceId: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.closePractice(slug, practiceId, user);
  }

  @Get(':slug/practices/:practiceId/submissions')
  listPracticeSubmissions(@Param('slug') slug: string, @Param('practiceId') practiceId: string, @Query() query: Record<string, string | undefined>, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.listPracticeSubmissions(slug, practiceId, query, user);
  }

  @Get(':slug/practices/:practiceId/submissions/:submissionId')
  detailPracticeSubmission(@Param('slug') slug: string, @Param('practiceId') practiceId: string, @Param('submissionId') submissionId: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.detailPracticeSubmission(slug, practiceId, submissionId, user);
  }

  @Public()
  @Get(':slug/assignments')
  listAssignments(@Param('slug') slug: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.groupsService.listAssignments(slug, user);
  }

  @Post(':slug/assignments')
  createAssignment(@Param('slug') slug: string, @CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: CreateAssignmentDto) {
    return this.groupsService.createAssignment(slug, user, dto);
  }

  @Public()
  @Get(':slug/assignments/:assignmentId')
  detailAssignment(@Param('slug') slug: string, @Param('assignmentId') assignmentId: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.groupsService.detailAssignment(slug, assignmentId, user);
  }

  @Patch(':slug/assignments/:assignmentId')
  updateAssignment(@Param('slug') slug: string, @Param('assignmentId') assignmentId: string, @CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: UpdateAssignmentDto) {
    return this.groupsService.updateAssignment(slug, assignmentId, user, dto);
  }

  @Delete(':slug/assignments/:assignmentId')
  deleteAssignment(@Param('slug') slug: string, @Param('assignmentId') assignmentId: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.deleteAssignment(slug, assignmentId, user);
  }

  @Post(':slug/assignments/:assignmentId/items')
  addAssignmentItem(@Param('slug') slug: string, @Param('assignmentId') assignmentId: string, @CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: AddAssignmentItemDto) {
    return this.groupsService.addAssignmentItem(slug, assignmentId, user, dto);
  }

  @Delete(':slug/assignments/:assignmentId/items/:itemId')
  removeAssignmentItem(@Param('slug') slug: string, @Param('assignmentId') assignmentId: string, @Param('itemId') itemId: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.removeAssignmentItem(slug, assignmentId, itemId, user);
  }

  @Get(':slug/assignments/:assignmentId/progress')
  assignmentProgress(@Param('slug') slug: string, @Param('assignmentId') assignmentId: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.assignmentProgress(slug, assignmentId, user);
  }

  @Post(':slug/assignments/:assignmentId/close')
  closeAssignment(@Param('slug') slug: string, @Param('assignmentId') assignmentId: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.closeAssignment(slug, assignmentId, user);
  }

  @Get(':slug/assignments/:assignmentId/submissions')
  listAssignmentSubmissions(@Param('slug') slug: string, @Param('assignmentId') assignmentId: string, @Query() query: Record<string, string | undefined>, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.listAssignmentSubmissions(slug, assignmentId, query, user);
  }

  @Get(':slug/assignments/:assignmentId/submissions/:submissionId')
  detailAssignmentSubmission(@Param('slug') slug: string, @Param('assignmentId') assignmentId: string, @Param('submissionId') submissionId: string, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.detailAssignmentSubmission(slug, assignmentId, submissionId, user);
  }

  @Public()
  @Get(':slug/boards')
  listBoards(@Param('slug') slug: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.groupsService.listBoards(slug, user);
  }

  @Post(':slug/boards')
  createBoard(@Param('slug') slug: string, @CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: CreateGroupBoardDto) {
    return this.groupsService.createBoard(slug, user, dto);
  }

  @Public()
  @Get(':slug/boards/:boardSlug/posts')
  listBoardPosts(@Param('slug') slug: string, @Param('boardSlug') boardSlug: string, @CurrentUser() user?: AuthenticatedUser) {
    return this.groupsService.listBoardPosts(slug, boardSlug, user);
  }

  @Post(':slug/boards/:boardSlug/posts')
  createBoardPost(@Param('slug') slug: string, @Param('boardSlug') boardSlug: string, @CurrentUser() user: AuthenticatedUser | undefined, @Body() dto: CreateGroupPostDto) {
    return this.groupsService.createBoardPost(slug, boardSlug, user, dto);
  }

}

@Controller('admin/groups')
@Roles('ADMIN')
export class AdminGroupsController {
  constructor(private readonly groupsService: GroupsService) {}

  @Get()
  list(@Query() query: Record<string, string | undefined>, @CurrentUser() user: AuthenticatedUser | undefined) {
    return this.groupsService.list({ ...query, admin: '1' }, user);
  }
}

type GroupLike = {
  id: string;
  slug?: string;
  visibility?: GroupVisibility;
  ownerId?: string;
  members?: Array<{ userId: string; role: GroupRole; status: GroupMemberStatus }>;
};

type PracticeWithItems = {
  id: string;
  createdAt: Date;
  startsAt: Date | null;
  endsAt: Date | null;
  closedAt?: Date | null;
  freshSolveRequired: boolean;
  showMemberProgress: boolean;
  items: Array<{ problemId: string; required: boolean; problem?: { createdById: string } }>;
};

type AssignmentWithItems = {
  id: string;
  createdAt: Date;
  startsAt: Date | null;
  dueAt: Date | null;
  allowLateSubmissions: boolean;
  lateUntil?: Date | null;
  closedAt?: Date | null;
  freshSolveRequired: boolean;
  showMemberProgress: boolean;
  items: Array<{ problemId: string; required: boolean; score: number | null; problem?: { createdById: string } }>;
};

function groupListInclude(user?: AuthenticatedUser) {
  return {
    owner: { select: { id: true, handle: true, displayName: true } },
    members: user
      ? {
          where: { userId: user.sub },
          select: { userId: true, role: true, status: true },
          take: 1,
        }
      : false,
    joinRequests: user
      ? {
          where: { userId: user.sub, status: GroupJoinRequestStatus.PENDING },
          select: { id: true, status: true, createdAt: true },
          take: 1,
        }
      : false,
    _count: {
      select: {
        members: { where: { status: GroupMemberStatus.ACTIVE } },
        problemSets: { where: { deletedAt: null } },
        practices: { where: { deletedAt: null } },
        assignments: { where: { deletedAt: null } },
        boards: true,
      },
    },
  } satisfies Prisma.GroupInclude;
}

function groupDetailInclude(user?: AuthenticatedUser) {
  return {
    owner: { select: { id: true, handle: true, displayName: true } },
    createdBy: { select: { id: true, handle: true, displayName: true } },
    members: user
      ? {
          where: { userId: user.sub },
          select: { userId: true, role: true, status: true },
          take: 1,
        }
      : false,
    joinRequests: user
      ? {
          where: { userId: user.sub, status: GroupJoinRequestStatus.PENDING },
          select: { id: true, status: true, createdAt: true },
          take: 1,
        }
      : false,
    _count: {
      select: {
        members: { where: { status: GroupMemberStatus.ACTIVE } },
        problemSets: { where: { deletedAt: null } },
        practices: { where: { deletedAt: null } },
        assignments: { where: { deletedAt: null } },
        boards: true,
      },
    },
  } satisfies Prisma.GroupInclude;
}

function groupContentInclude(user?: AuthenticatedUser) {
  return {
    members: user
      ? {
          where: { userId: user.sub },
          select: { userId: true, role: true, status: true },
          take: 1,
        }
      : false,
  } satisfies Prisma.GroupInclude;
}

function activeMemberSelect(userId: string) {
  return {
    where: { userId, status: GroupMemberStatus.ACTIVE },
    select: { userId: true, role: true, status: true },
    take: 1,
  } satisfies Prisma.Group$membersArgs;
}

function problemSetDetailInclude(user?: AuthenticatedUser) {
  return {
    createdBy: { select: { id: true, handle: true, displayName: true } },
    items: {
      orderBy: { order: 'asc' as const },
      include: { problem: problemSummarySelect(user) },
    },
  } satisfies Prisma.GroupProblemSetInclude;
}

function practiceDetailInclude(user?: AuthenticatedUser) {
  return {
    createdBy: { select: { id: true, handle: true, displayName: true } },
    items: {
      orderBy: { order: 'asc' as const },
      include: { problem: problemSummarySelect(user) },
    },
  } satisfies Prisma.GroupPracticeInclude;
}

function assignmentDetailInclude(user?: AuthenticatedUser) {
  return {
    createdBy: { select: { id: true, handle: true, displayName: true } },
    items: {
      orderBy: { order: 'asc' as const },
      include: { problem: problemSummarySelect(user) },
    },
  } satisfies Prisma.GroupAssignmentInclude;
}

const groupSubmissionInclude = {
  problem: {
    select: {
      id: true,
      number: true,
      track: true,
      trackNumber: true,
      title: true,
      visibility: true,
      deletedAt: true,
    },
  },
  user: {
    select: {
      id: true,
      handle: true,
      displayName: true,
      excludeFromSubmissionStatus: true,
    },
  },
} satisfies Prisma.SubmissionInclude;

function problemSummarySelect(user?: AuthenticatedUser) {
  return {
    select: {
      id: true,
      number: true,
      track: true,
      trackNumber: true,
      title: true,
      difficulty: true,
      visibility: true,
      acceptedCount: true,
      submissionCount: true,
      createdById: true,
      ...(user
        ? {
            submissions: {
              where: {
                userId: user.sub,
                kind: SubmissionKind.NORMAL,
                verdict: SubmissionVerdict.ACCEPTED,
              },
              select: { id: true },
              take: 1,
            },
          }
        : {}),
    },
  } satisfies Prisma.ProblemDefaultArgs;
}

function problemSetContentWhere(group: GroupLike, user?: AuthenticatedUser): Prisma.GroupProblemSetWhereInput {
  if (canManageGroupContent(group, user)) return {};
  if (isActiveMember(group, user)) {
    return { visibility: { in: [GroupContentVisibility.PUBLIC, GroupContentVisibility.GROUP] } };
  }
  return { visibility: GroupContentVisibility.PUBLIC };
}

function assignmentContentWhere(group: GroupLike, user?: AuthenticatedUser): Prisma.GroupAssignmentWhereInput {
  if (canManageGroupContent(group, user)) return {};
  const published = { not: GroupAssignmentStatus.DRAFT };
  if (isActiveMember(group, user)) {
    return { status: published };
  }
  return { id: '__never__' };
}

function serializeGroup(group: any, user?: AuthenticatedUser) {
  const membership = group.members?.[0] ?? null;
  const pendingJoinRequest = group.joinRequests?.[0] ?? null;
  return {
    id: group.id,
    slug: group.slug,
    name: group.name,
    description: group.description,
    visibility: group.visibility,
    joinPolicy: group.joinPolicy,
    avatarUrl: group.avatarUrl,
    owner: group.owner ?? null,
    createdBy: group.createdBy ?? null,
    memberCount: group._count?.members ?? 0,
    problemSetCount: group._count?.problemSets ?? 0,
    practiceCount: group._count?.practices ?? 0,
    assignmentCount: group._count?.assignments ?? 0,
    boardCount: group._count?.boards ?? 0,
    membership,
    pendingJoinRequest,
    viewerRole: membership?.status === GroupMemberStatus.ACTIVE ? membership.role : null,
    canManage: canManageGroupContent(group, user),
    createdAt: group.createdAt,
    updatedAt: group.updatedAt,
  };
}

function serializeMember(member: any) {
  return {
    user: member.user,
    role: member.role,
    status: member.status,
    joinedAt: member.joinedAt,
  };
}

function serializeInvite(invite: any) {
  return {
    id: invite.id,
    role: invite.role,
    status: invite.status,
    email: invite.email,
    userId: invite.userId,
    expiresAt: invite.expiresAt,
    createdAt: invite.createdAt,
    group: invite.group,
    createdBy: invite.createdBy,
  };
}

function parseGroupResourceNumber(value: string, label: string) {
  if (!/^[1-9]\d*$/.test(value)) {
    throw new BadRequestException(`${label} number must be a positive integer.`);
  }

  const number = Number(value);
  if (!Number.isSafeInteger(number)) {
    throw new BadRequestException(`${label} number is too large.`);
  }

  return number;
}

async function nextGroupResourceNumber(
  tx: Prisma.TransactionClient,
  groupId: string,
  kind: 'problem-set' | 'practice' | 'assignment',
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`group-resource:${kind}:${groupId}`}))`;

  const aggregate =
    kind === 'problem-set'
      ? await tx.groupProblemSet.aggregate({
          where: { groupId },
          _max: { number: true },
        })
      : kind === 'practice'
        ? await tx.groupPractice.aggregate({
            where: { groupId },
            _max: { number: true },
          })
        : await tx.groupAssignment.aggregate({
            where: { groupId },
            _max: { number: true },
          });

  return (aggregate._max.number ?? 0) + 1;
}

function serializeProblemSet(set: any, user?: AuthenticatedUser) {
  return {
    id: set.id,
    number: set.number,
    title: set.title,
    description: set.description,
    visibility: set.visibility,
    createdBy: set.createdBy,
    createdAt: set.createdAt,
    updatedAt: set.updatedAt,
    items: set.items?.map((item: any) => serializeProblemItem(item, user)) ?? [],
  };
}

function serializePractice(practice: any, user?: AuthenticatedUser) {
  return {
    id: practice.id,
    number: practice.number,
    title: practice.title,
    description: practice.description,
    startsAt: practice.startsAt,
    endsAt: practice.endsAt,
    closedAt: practice.closedAt,
    closedByUserId: practice.closedByUserId,
    freshSolveRequired: practice.freshSolveRequired,
    showMemberProgress: practice.showMemberProgress,
    createdBy: practice.createdBy,
    createdAt: practice.createdAt,
    updatedAt: practice.updatedAt,
    items: practice.items?.map((item: any) => ({
      ...serializeProblemItem(item, user),
      required: item.required,
      score: item.score,
    })) ?? [],
  };
}

function serializeAssignment(assignment: any, user?: AuthenticatedUser) {
  return {
    id: assignment.id,
    number: assignment.number,
    title: assignment.title,
    description: assignment.description,
    status: assignment.status,
    startsAt: assignment.startsAt,
    dueAt: assignment.dueAt,
    allowLateSubmissions: assignment.allowLateSubmissions,
    lateUntil: assignment.lateUntil,
    closedAt: assignment.closedAt,
    closedByUserId: assignment.closedByUserId,
    freshSolveRequired: assignment.freshSolveRequired,
    showMemberProgress: assignment.showMemberProgress,
    createdBy: assignment.createdBy,
    createdAt: assignment.createdAt,
    updatedAt: assignment.updatedAt,
    items: assignment.items?.map((item: any) => ({
      ...serializeProblemItem(item, user),
      required: item.required,
      score: item.score,
    })) ?? [],
    _count: assignment._count,
  };
}

function serializeGroupSubmission(submission: any, assignment: AssignmentWithItems | null) {
  const verdict = submission.verdict as SubmissionVerdict;
  const timing = assignment ? classifyAssignmentSubmission(submission.submittedAt, assignment) : 'REGULAR';
  return {
    id: submission.id,
    userId: submission.userId,
    problemId: submission.problemId,
    languageKey: submission.languageKey,
    sourceLength: submission.sourceLength,
    status: submission.status,
    verdict,
    score: submission.score,
    runtimeMs: serializeSubmissionRuntimeMs(submission.runtimeMs, verdict),
    memoryKb: serializeSubmissionMemoryKb(submission.memoryKb, verdict),
    compilerOutput: submission.compilerOutput,
    submittedAt: submission.submittedAt,
    startedAt: submission.startedAt,
    finishedAt: submission.finishedAt,
    timing,
    countsForProgress: timing === 'REGULAR' && verdict === SubmissionVerdict.ACCEPTED,
    problem: {
      id: submission.problem.id,
      number: submission.problemNumberSnapshot ?? submission.problem.number,
      track: submission.problem.track,
      trackNumber: submission.problem.trackNumber,
      title: submission.problemTitleSnapshot ?? submission.problem.title,
      visibility: submission.problem.visibility,
      isDeleted: submission.problem.deletedAt != null,
    },
    user: submission.user,
  };
}

function serializeProblemItem(item: any, user?: AuthenticatedUser) {
  const problem = item.problem;
  return {
    id: item.id,
    order: item.order,
    note: item.note,
    problem: {
      id: problem.id,
      number: problem.number,
      track: problem.track as ProblemTrack,
      trackNumber: problem.trackNumber,
      title: problem.title,
      difficulty: problem.difficulty,
      visibility: problem.visibility,
      acceptedCount: problem.acceptedCount,
      submissionCount: problem.submissionCount,
      ...getProblemScoring(problem.difficulty),
      isSolvedByMe: !!user && (problem.createdById === user.sub || !!problem.submissions?.length),
    },
  };
}

function isSubmissionVerdict(value: string): value is SubmissionVerdict {
  return Object.values(SubmissionVerdict).includes(value as SubmissionVerdict);
}

function normalizeSlug(slug: string) {
  return slug.trim().toLowerCase();
}

function assertGroupSlug(slug: string) {
  if (!/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(slug) || RESERVED_GROUP_SLUGS.has(slug)) {
    throw new BadRequestException('Invalid group slug.');
  }
}

function assertContentSlug(slug: string) {
  if (!/^[a-z0-9][a-z0-9-]{1,64}[a-z0-9]$/.test(slug)) {
    throw new BadRequestException('Invalid slug.');
  }
}

function cleanOptionalText(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function parsePositiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return fallback;
  }
  return parsed;
}

function assertAuthenticated(user: AuthenticatedUser | undefined): asserts user is AuthenticatedUser {
  if (!user) throw new UnauthorizedException('Authentication is required.');
}

function canModerate(user?: AuthenticatedUser) {
  return user?.role === UserRole.ADMIN || user?.role === UserRole.MODERATOR;
}

function isActiveMember(group: GroupLike, user?: AuthenticatedUser) {
  return !!user && !!group.members?.some((member) => member.userId === user.sub && member.status === GroupMemberStatus.ACTIVE);
}

function canOwnGroup(group: GroupLike, user?: AuthenticatedUser) {
  if (!user) return false;
  if (canModerate(user)) return true;
  return !!group.members?.some((member) => member.userId === user.sub && member.status === GroupMemberStatus.ACTIVE && member.role === GroupRole.OWNER);
}

function assertCanOwnGroup(group: GroupLike, user?: AuthenticatedUser) {
  if (!canOwnGroup(group, user)) {
    throw new ForbiddenException('Owner permission is required.');
  }
}

function canManageGroupContent(group: GroupLike, user?: AuthenticatedUser) {
  if (!user) return false;
  if (canModerate(user)) return true;
  return !!group.members?.some(
    (member) =>
      member.userId === user.sub &&
      member.status === GroupMemberStatus.ACTIVE &&
      (member.role === GroupRole.OWNER || member.role === GroupRole.MANAGER),
  );
}

function assertCanManageGroup(group: GroupLike, user?: AuthenticatedUser) {
  if (!canManageGroupContent(group, user)) {
    throw new ForbiddenException('Manager permission is required.');
  }
}

function assertCanManageGroupContent(group: GroupLike, user?: AuthenticatedUser) {
  assertCanManageGroup(group, user);
}

function assertCanManageMembers(group: GroupLike, user?: AuthenticatedUser) {
  assertCanManageGroup(group, user);
}

type InviteTarget = {
  email?: string;
  userHandle?: string;
};

function normalizeInviteTarget(value: string): InviteTarget | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const withoutAt = trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
  if (withoutAt.includes('@')) {
    const email = withoutAt.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('Invalid invite email.');
    }
    return { email };
  }

  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_-]{1,31}$/.test(withoutAt)) {
    throw new BadRequestException('Invalid user handle.');
  }
  return { userHandle: withoutAt };
}

function buildGroupInviteExpiresAt() {
  return new Date(Date.now() + GROUP_INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
}

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

async function createGroupAuditLog(
  tx: Prisma.TransactionClient,
  groupId: string,
  actorId: string,
  action: string,
  payload: Prisma.InputJsonValue,
) {
  await tx.groupAuditLog.create({
    data: { groupId, actorId, action, payload },
  });
}

async function seedDefaultGroupBoards(tx: Prisma.TransactionClient, groupId: string, groupSlug: string) {
  await tx.board.createMany({
    data: [
      {
        groupId,
        slug: `${groupSlug}-announcements`,
        title: '공지',
        description: '그룹 공지 게시판입니다.',
        kind: BoardKind.NOTICE,
        scope: BoardScope.GROUP,
      },
      {
        groupId,
        slug: `${groupSlug}-general`,
        title: '자유게시판',
        description: '그룹 멤버들이 자유롭게 이야기하는 게시판입니다.',
        kind: BoardKind.GENERAL,
        scope: BoardScope.GROUP,
      },
    ],
    skipDuplicates: true,
  });
}

function assertPracticeDates(startsAt?: string, endsAt?: string) {
  if (!startsAt || !endsAt) return;
  if (new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
    throw new BadRequestException('Practice end time must be later than start time.');
  }
}

function assertAssignmentDates(startsAt?: string, dueAt?: string, allowLateSubmissions?: boolean, lateUntil?: string) {
  if (startsAt && dueAt && new Date(dueAt).getTime() <= new Date(startsAt).getTime()) {
    throw new BadRequestException('Assignment due time must be later than start time.');
  }
  if (!allowLateSubmissions) return;
  if (!dueAt) {
    throw new BadRequestException('Due time is required when late submissions are allowed.');
  }
  if (!lateUntil) {
    throw new BadRequestException('Late submission end time is required when late submissions are allowed.');
  }
  if (new Date(lateUntil).getTime() <= new Date(dueAt).getTime()) {
    throw new BadRequestException('Late submission end time must be later than due time.');
  }
}

function practiceSubmissionWindow(practice: Pick<PracticeWithItems, 'createdAt' | 'startsAt' | 'endsAt' | 'closedAt'>) {
  return {
    from: practice.startsAt ?? practice.createdAt,
    to: earliestDate(practice.closedAt ?? null, practice.endsAt ?? null),
  };
}

function assignmentSubmissionWindow(
  assignment: Pick<AssignmentWithItems, 'createdAt' | 'startsAt' | 'dueAt' | 'lateUntil' | 'closedAt'>,
) {
  return {
    from: assignment.startsAt ?? assignment.createdAt,
    to: earliestDate(assignment.closedAt ?? null, assignment.lateUntil ?? null, assignment.dueAt ?? null),
  };
}

function assignmentRegularSubmissionTo(
  assignment: Pick<AssignmentWithItems, 'dueAt' | 'closedAt'>,
) {
  return earliestDate(assignment.closedAt ?? null, assignment.dueAt ?? null);
}

function earliestDate(...dates: Array<Date | null | undefined>) {
  const values = dates.filter((date): date is Date => date instanceof Date);
  if (values.length === 0) return null;
  return values.reduce((earliest, date) => (date.getTime() < earliest.getTime() ? date : earliest));
}

function classifyAssignmentSubmission(submittedAt: Date, assignment: Pick<AssignmentWithItems, 'dueAt'>) {
  if (!assignment.dueAt) return 'REGULAR';
  return submittedAt.getTime() <= assignment.dueAt.getTime() ? 'REGULAR' : 'LATE';
}

function isSelect(value: Prisma.GroupSelect | Prisma.GroupInclude) {
  return Object.values(value).some((entry) => entry === true);
}
