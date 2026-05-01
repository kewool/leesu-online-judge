# Group Feature Design

This document defines the product and implementation plan for groups.

The target model is closer to BOJ groups plus GitHub organizations than a simple tag. A group owns membership, permissions, private problem collections, group boards, and later group contests.

## Goals

- Let users create or join groups.
- Let groups maintain private or public problem collections.
- Let groups have their own announcements and discussions.
- Let group managers control membership and content visibility.
- Keep the model extensible for group contests, assignments, and group rankings.

## Non-Goals For The First Release

- Billing or paid group seats.
- Organization SSO.
- Separate per-group judge infrastructure.
- Full classroom LMS features.
- Cross-group federation or external organization sync.

## Product Scope

### Phase 1: Core Groups

Required behavior:

- A user can create a group.
- A group has a name, slug, description, visibility, and join policy.
- Users can join public groups immediately when the join policy allows it.
- Users can request to join approval-based groups.
- Group owners and managers can approve or reject join requests.
- Group owners and managers can invite users.
- Group owners can transfer ownership or delete the group.
- Group managers can manage members and group content, but cannot delete the group or remove the last owner.

### Phase 2: Group Problem Sets

Required behavior:

- A group can create problem sets.
- A problem set can be public, group-only, or manager-only draft.
- A problem set can contain normal public problems.
- A problem set can contain private problems if the problem owner or admin grants group access.
- Group members can view and solve group-visible problems.
- Problem visibility and group visibility must remain separate concepts.

Important rule:

- `problem.visibility` controls global problem visibility.
- `group_problem_set_items` controls whether a group can access a problem through a group problem set.
- A private problem is not globally visible just because it appears in a group problem set.

### Phase 3: Group Boards

Required behavior:

- Each group can have boards.
- Default boards should include announcements and general discussion.
- Managers can pin posts and mark announcements.
- Visibility follows the group and board policy.
- Group posts should support comments using the same moderation model as normal posts if possible.

### Phase 4: Group Rankings And Progress

Required behavior:

- Show solved count, score, and activity among group members only.
- Show progress for each group problem set.
- Managers can see member progress tables.
- Normal members can see public group rankings unless disabled by group settings.
- Users excluded from rankings by admin settings should also be excluded from group rankings unless the group explicitly shows them only to managers.

### Phase 5: Group Practices

Group practices are structured training sets for a group. They are lighter than contests and do not need a separate scoreboard or contest freeze policy.

Required behavior:

- A group can create a practice.
- A practice has a title, slug, description, visibility, start time, and optional end time.
- A practice contains ordered problems.
- Each practice item can be required or optional.
- Members can solve practice problems using the normal submission flow.
- Practice progress is computed from normal submissions.
- Managers can view member progress tables.
- Members can view their own progress and public group progress according to settings.

Important rule:

- A practice does not create a separate submission type.
- A practice is a group context over existing problems and submissions.
- If a problem is private, group access must be granted before the practice can expose it to members.

Progress calculation:

- A problem is solved for a practice when the user has an accepted submission for that problem.
- If the practice has `startsAt`, only submissions at or after `startsAt` may count when the practice policy requires fresh solves.
- If the practice has `endsAt`, only submissions at or before `endsAt` count for deadline progress.
- The default policy should count previous accepted submissions unless the manager enables fresh-solve mode.

### Phase 6: Group Contests And Assignments

Required behavior:

- A group can host private contests.
- A group can create assignments from problem sets.
- Assignments can have due dates.
- Contest and assignment access can be restricted to group members.
- Submissions remain normal submissions, but contest or assignment metadata links them to the group context.

Current baseline:

- The data model already has `Contest.groupId`.
- Contest UI is not implemented yet.
- Group contest work should therefore start with product/API/UI design, not judge changes.

Recommended contest model:

- Keep `Contest` as the first-class contest table.
- Use `Contest.groupId` to scope a contest to a group.
- Use `Contest.visibility = GROUP_ONLY` for group-only contests.
- Use `ContestParticipant` for registration and participation state.
- Do not create a separate `GroupContest` table unless group contests need behavior that normal contests cannot express.

Group contest access rules:

- Public contests without `groupId` remain globally visible.
- Group contests with `visibility = GROUP_ONLY` are visible only to active group members, managers, staff, and contest hosts.
- Group managers can create and manage contests for their group.
- Group owners and managers can view all group contest participants and submissions.
- Normal members can participate only while they are active group members.
- If a member leaves a group, past submissions remain stored, but future participation is blocked unless they rejoin.

Contest UI pages:

```text
/groups/:slug/contests
/groups/:slug/contests/new
/groups/:slug/contests/:contestSlug
/groups/:slug/contests/:contestSlug/edit
/groups/:slug/contests/:contestSlug/problems
/groups/:slug/contests/:contestSlug/standings
/groups/:slug/contests/:contestSlug/submissions
```

Global contest pages can be added later:

```text
/contests
/contests/:contestSlug
/contests/:contestSlug/problems
/contests/:contestSlug/standings
/contests/:contestSlug/submissions
```

Group contest create/edit form:

- title
- slug
- description
- start time
- end time
- freeze time
- visibility
- registration policy
- leaderboard size
- problem list
- per-problem score
- contest rules markdown

Contest API surface:

```text
GET    /groups/:slug/contests
POST   /groups/:slug/contests
GET    /groups/:slug/contests/:contestSlug
PATCH  /groups/:slug/contests/:contestSlug
DELETE /groups/:slug/contests/:contestSlug

POST   /groups/:slug/contests/:contestSlug/register
DELETE /groups/:slug/contests/:contestSlug/register

GET    /groups/:slug/contests/:contestSlug/problems
PUT    /groups/:slug/contests/:contestSlug/problems

GET    /groups/:slug/contests/:contestSlug/standings
GET    /groups/:slug/contests/:contestSlug/submissions
```

Contest submission behavior:

- Contest submissions should still write to `Submission`.
- `Submission.contestId` must be set when submitted inside a contest.
- Contest scoring should read only submissions with the matching `contestId`.
- Contest problem access should allow contest participants to view contest problems during the contest window.
- Private problems can be used in group contests only when the group has an active problem access grant or the viewer is staff/author.

Assignment model:

- Assignments are a first-class group content type, separate from practices.
- Assignments are lighter than contests and use normal submissions.
- Assignments have status, visibility, optional start time, optional due time, late-submission policy, and fresh-solve policy.
- Assignment progress is computed from accepted normal submissions for active group members.
- Private problems can be used only when the group has an active problem access grant or the viewer is staff/author.

Assignment status:

- `DRAFT`: managers only.
- `OPEN`: visible according to content visibility and active for members.
- `CLOSED`: visible according to content visibility, but treated as closed by UI.
- `ARCHIVED`: retained for history and audit, hidden only when deleted.

Assignment API surface:

```text
GET    /groups/:slug/assignments
POST   /groups/:slug/assignments
GET    /groups/:slug/assignments/:assignmentSlug
PATCH  /groups/:slug/assignments/:assignmentSlug
DELETE /groups/:slug/assignments/:assignmentSlug
POST   /groups/:slug/assignments/:assignmentSlug/items
DELETE /groups/:slug/assignments/:assignmentSlug/items/:itemId
GET    /groups/:slug/assignments/:assignmentSlug/progress
```

Assignment progress rules:

- A required problem counts as solved when the user has an accepted normal submission for that problem.
- If `freshSolveRequired` is true and `startsAt` exists, accepted submissions before `startsAt` do not count.
- If `dueAt` exists and `allowLateSubmissions` is false, accepted submissions after `dueAt` do not count.
- Managers can view all active members when `showMemberProgress` is false; normal members see only their own progress.
- Optional problems can contribute score when an item score is set, but required-progress percentage is based on required items.

## Join Policy

Supported policies:

- `OPEN`: any logged-in user can join.
- `APPROVAL`: logged-in users can request to join; managers approve.
- `INVITE_ONLY`: users can only join through an invite.
- `CLOSED`: no new members can join; owners can still add users manually.

## Visibility Policy

Supported group visibility:

- `PUBLIC`: group page and public content are visible to everyone.
- `PRIVATE`: only members can see the group page.

Supported content visibility:

- `PUBLIC`: visible to everyone if the group itself is visible.
- `GROUP`: visible only to group members.
- `MANAGER`: visible only to owners and managers.

Content visibility cannot exceed group visibility. For example, a `PUBLIC` board inside a `PRIVATE` group is still member-only in practice.

## Roles

Roles should be scoped per group.

- `OWNER`: can delete group, transfer ownership, manage all settings, manage all members, and manage all group content.
- `MANAGER`: can approve members, invite members, remove normal members, and manage group content.
- `MEMBER`: can view member-visible content and participate according to board/problem-set policy.

Rules:

- A group must always have at least one owner.
- A manager cannot remove or demote an owner.
- A member cannot access private group content after leaving the group.
- Banned users cannot rejoin or request to join until unbanned.

## Data Model

Suggested main database tables:

```text
groups
group_members
group_join_requests
group_invites
group_audit_logs
group_boards
group_posts
group_post_comments
group_problem_sets
group_problem_set_items
group_problem_access_grants
group_practices
group_practice_items
group_assignments
group_assignment_items
group_contests
group_contest_members
```

### groups

Core fields:

- `id`
- `slug`
- `name`
- `description`
- `visibility`
- `joinPolicy`
- `avatarUrl`
- `createdByUserId`
- `createdAt`
- `updatedAt`
- `deletedAt`

Constraints:

- `slug` is unique.
- `slug` should be immutable after creation unless admin tooling handles redirects.

### group_members

Core fields:

- `id`
- `groupId`
- `userId`
- `role`
- `status`
- `joinedAt`
- `createdAt`
- `updatedAt`

Supported member status:

- `ACTIVE`
- `BANNED`
- `LEFT`

Constraints:

- Unique active membership by `(groupId, userId)`.
- Keep past rows or audit logs for admin debugging.

### group_join_requests

Core fields:

- `id`
- `groupId`
- `userId`
- `message`
- `status`
- `reviewedByUserId`
- `reviewedAt`
- `createdAt`

Supported status:

- `PENDING`
- `APPROVED`
- `REJECTED`
- `CANCELLED`

Constraints:

- Only one pending request per `(groupId, userId)`.

### group_invites

Core fields:

- `id`
- `groupId`
- `email`
- `userId`
- `tokenHash`
- `role`
- `status`
- `expiresAt`
- `createdByUserId`
- `acceptedByUserId`
- `createdAt`
- `acceptedAt`

Invites can target either a known user id or an email address.

### group_problem_sets

Core fields:

- `id`
- `groupId`
- `slug`
- `title`
- `description`
- `visibility`
- `createdByUserId`
- `createdAt`
- `updatedAt`

Constraints:

- Unique `(groupId, slug)`.

### group_problem_set_items

Core fields:

- `id`
- `groupProblemSetId`
- `problemId`
- `order`
- `note`
- `createdAt`

Constraints:

- Unique `(groupProblemSetId, problemId)`.

### group_problem_access_grants

This table is needed for private problems.

Core fields:

- `id`
- `groupId`
- `problemId`
- `grantedByUserId`
- `createdAt`
- `revokedAt`

Rule:

- A private problem is accessible to group members only if there is an active grant or the viewer has global admin permission.

### group_practices

Core fields:

- `id`
- `groupId`
- `slug`
- `title`
- `description`
- `visibility`
- `startsAt`
- `endsAt`
- `freshSolveRequired`
- `showMemberProgress`
- `createdByUserId`
- `createdAt`
- `updatedAt`
- `deletedAt`

Constraints:

- Unique `(groupId, slug)`.
- `endsAt` must be null or later than `startsAt`.

### group_practice_items

Core fields:

- `id`
- `practiceId`
- `problemId`
- `order`
- `required`
- `score`
- `note`
- `createdAt`

Constraints:

- Unique `(practiceId, problemId)`.
- `score` is optional for simple practice progress. It can be used later for weighted progress.

### group_assignments

Core fields:

- `id`
- `groupId`
- `slug`
- `title`
- `description`
- `visibility`
- `status`
- `startsAt`
- `dueAt`
- `allowLateSubmissions`
- `freshSolveRequired`
- `showMemberProgress`
- `createdByUserId`
- `createdAt`
- `updatedAt`
- `deletedAt`

Constraints:

- Unique `(groupId, slug)`.
- `dueAt` must be null or later than `startsAt`.
- Draft assignments are visible only to managers.

### group_assignment_items

Core fields:

- `id`
- `assignmentId`
- `problemId`
- `order`
- `required`
- `score`
- `note`
- `createdAt`

Constraints:

- Unique `(assignmentId, problemId)`.
- Private problem access must be granted before adding the problem unless the actor is staff or the problem author.

## API Surface

Initial endpoints:

```text
GET    /groups
POST   /groups
GET    /groups/:slug
PATCH  /groups/:slug
DELETE /groups/:slug

GET    /groups/:slug/members
POST   /groups/:slug/join
POST   /groups/:slug/leave
GET    /groups/:slug/join-requests
POST   /groups/:slug/join-requests/:requestId/approve
POST   /groups/:slug/join-requests/:requestId/reject

POST   /groups/:slug/invites
POST   /groups/invites/:token/accept

GET    /groups/:slug/problem-sets
POST   /groups/:slug/problem-sets
GET    /groups/:slug/problem-sets/:setSlug
PATCH  /groups/:slug/problem-sets/:setSlug
DELETE /groups/:slug/problem-sets/:setSlug
POST   /groups/:slug/problem-sets/:setSlug/items
DELETE /groups/:slug/problem-sets/:setSlug/items/:itemId

GET    /groups/:slug/practices
POST   /groups/:slug/practices
GET    /groups/:slug/practices/:practiceSlug
PATCH  /groups/:slug/practices/:practiceSlug
DELETE /groups/:slug/practices/:practiceSlug
POST   /groups/:slug/practices/:practiceSlug/items
DELETE /groups/:slug/practices/:practiceSlug/items/:itemId
GET    /groups/:slug/practices/:practiceSlug/progress

GET    /groups/:slug/assignments
POST   /groups/:slug/assignments
GET    /groups/:slug/assignments/:assignmentSlug
PATCH  /groups/:slug/assignments/:assignmentSlug
DELETE /groups/:slug/assignments/:assignmentSlug
POST   /groups/:slug/assignments/:assignmentSlug/items
DELETE /groups/:slug/assignments/:assignmentSlug/items/:itemId
GET    /groups/:slug/assignments/:assignmentSlug/progress

GET    /groups/:slug/boards
POST   /groups/:slug/boards
GET    /groups/:slug/boards/:boardSlug/posts
POST   /groups/:slug/boards/:boardSlug/posts
```

Admin endpoints:

```text
GET    /admin/groups
GET    /admin/groups/:id
PATCH  /admin/groups/:id
POST   /admin/groups/:id/restore
POST   /admin/groups/:id/members/:userId/ban
POST   /admin/groups/:id/members/:userId/unban
```

## Permission Checks

Centralize group permission checks in the API domain layer. Do not duplicate checks in controllers.

Required checks:

- `canViewGroup`
- `canUpdateGroup`
- `canDeleteGroup`
- `canManageMembers`
- `canInviteMembers`
- `canViewGroupContent`
- `canManageGroupContent`
- `canViewGroupProblem`
- `canManageGroupProblemSet`

Problem access must check both normal problem access and group grants.

Suggested access decision:

```text
canViewProblem(user, problem):
  if problem is public: allow
  if user is admin: allow
  if user is problem author/editor: allow
  if active group grant exists and user is active member of that group: allow
  otherwise deny
```

## Web UI

Initial pages:

```text
/groups
/groups/create
/groups/:slug
/groups/:slug/members
/groups/:slug/settings
/groups/:slug/problem-sets
/groups/:slug/problem-sets/:setSlug
/groups/:slug/practices
/groups/:slug/practices/:practiceSlug
/groups/:slug/assignments
/groups/:slug/assignments/:assignmentSlug
/groups/:slug/boards
/groups/:slug/boards/:boardSlug
```

UI behavior:

- Header should expose group navigation after the feature is active.
- Group cards should show name, visibility, member count, and short description.
- Group home should show intro, member count, recent announcements, problem sets, and contests later.
- Managers should see a compact management panel.
- Permission-denied states should explain whether login, membership, or manager role is required.

Practice page behavior:

- Show the practice title, description, start time, deadline, and progress policy.
- Show the problem list with tier, title, accepted count, acceptance rate, status, and required marker.
- Show the current user's solved count and progress percentage.
- Let managers open a member progress table.
- Let managers add, remove, and reorder practice problems.
- Do not navigate immediately when random-like selection is used; show selected problems first when applicable.

## Submission And Ranking Behavior

Submissions remain global submissions.

Group context should be derived from where the user submitted or viewed the problem, not by creating a separate submission type.

Recommended model:

- Add optional `groupId`, `groupProblemSetId`, or `assignmentId` metadata when submitting from group context.
- Solved status remains per user/problem globally.
- Group progress queries filter global submissions by active group members.
- Group assignments can additionally require submissions after `assignment.createdAt` if needed.

## Audit Logs

Group administration needs audit logs because membership and private problem access are security-sensitive.

Events to log:

- group created
- group settings changed
- member joined
- member left
- join request approved or rejected
- user invited
- member role changed
- member banned or unbanned
- problem set created, updated, deleted
- private problem access granted or revoked

## Abuse And Safety

Required protections:

- Rate limit group creation.
- Rate limit join requests and invites.
- Slug reservation for platform routes.
- Prevent invite token leakage by storing only token hashes.
- Do not expose private group membership lists to non-members.
- Do not leak private problem titles through global search, OG images, random problem, or category pages.

## Implementation Order

1. Add Prisma models for groups, members, join requests, invites, and audit logs.
2. Implement group domain service and permission helpers.
3. Add basic group API endpoints.
4. Add group list, create, detail, members, and settings pages.
5. Add group problem-set models and API.
6. Integrate group problem access into problem detail, submission, random problem, search, and category queries.
7. Add group problem-set UI.
8. Add group practice models, API, and progress queries.
9. Add group practice UI.
10. Add group boards.
11. Add group rankings and progress.
12. Add global contest API and UI if not already present.
13. Add group contest list/detail/create/edit UI.
14. Add group contest registration, problems, standings, and submissions pages.
15. Add group assignments only after practice deadlines are insufficient.

## Acceptance Criteria For Phase 1

- A logged-in user can create a group.
- Public, unlisted, and private groups behave differently in list/detail views.
- Open, approval, invite-only, and closed join policies work.
- Owners and managers can approve requests and manage members.
- Last owner cannot be removed or demoted.
- Non-members cannot view private group content.
- Group membership changes are audit-logged.

## Acceptance Criteria For Phase 2

- A manager can create a group problem set.
- A manager can add and remove problems from the set.
- Members can view group-visible problem sets.
- Private problems in a group set are visible only to authorized group members.
- Global problem search and category pages do not leak private group problems.
- Submissions to group-visible private problems are allowed for active group members.

## Acceptance Criteria For Phase 5

- A manager can create a group practice.
- A manager can add, remove, and reorder practice problems.
- Members can view group-visible practices.
- Members can solve practice problems through the normal submission flow.
- Practice progress is computed from existing submissions without creating duplicate submission records.
- Deadline filtering works when `endsAt` is set.
- Fresh-solve mode ignores accepted submissions before `startsAt`.
- Private problems in a practice are visible only to authorized group members.
- Managers can view per-member progress.

## Acceptance Criteria For Phase 6

- A group manager can create a group contest from the group page.
- A group contest can be listed under `/groups/:slug/contests`.
- Only active group members can view and register for `GROUP_ONLY` group contests.
- Group contest problems are visible to registered or eligible members according to contest timing.
- Submissions made from a group contest carry `contestId`.
- Contest standings use only submissions with the matching `contestId`.
- Managers can edit contest metadata and problem list before the contest starts.
- Private contest problems do not leak through global problem list, random problem, search, OG image, or category pages.
- Leaving a group blocks future contest participation but does not delete historical contest submissions.

Assignment acceptance criteria:

- A manager can create, update, close, archive, and delete a group assignment.
- A manager can add, replace, remove, and reorder assignment problems.
- Draft assignments are hidden from normal members and guests.
- Public assignments are visible only when group visibility also allows the viewer to see the group.
- Group-only assignments are visible only to active group members and staff.
- Members can solve assignment problems through the normal submission flow.
- Assignment progress honors `startsAt`, `dueAt`, `freshSolveRequired`, and `allowLateSubmissions`.
- Private assignment problems are visible and submittable only through active group grants.
- Assignment changes are audit-logged.

## Open Decisions

- Whether group owners can create private problems directly under a group, or only attach existing private problems.
- Whether group board comments should reuse the global post comment model or use separate group comment tables.
- Whether group contests should be a first-class contest type or a normal contest with group access rules.
- Whether group slugs can be changed after creation.
- Whether group rankings should include users hidden from public submission status when viewed by managers.
