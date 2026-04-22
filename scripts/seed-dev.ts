import 'dotenv/config';

import {
  BoardKind,
  BoardScope,
  ContestStatus,
  ContestVisibility,
  GroupRole,
  GroupVisibility,
  JudgeStrategy,
  ProblemJudgeDataStatus,
  PrismaClient,
  ProblemTrack,
  ProblemVerificationStatus,
  ProblemVisibility,
  WorkbookVisibility,
} from '@prisma/client';
import { hash } from 'bcrypt';

const prisma = new PrismaClient();

type ProblemSeed = {
  number: number;
  track: ProblemTrack;
  trackNumber: number;
  title: string;
  difficulty: number | null;
  visibility: ProblemVisibility;
  judgeDataStatus: ProblemJudgeDataStatus;
  verificationStatus: ProblemVerificationStatus;
  judgeStrategy: JudgeStrategy;
  summary: string;
  statementMd: string;
  inputSpecMd: string;
  outputSpecMd: string;
  constraints: string[];
  examples: Array<{
    input: string;
    output: string;
    explanation?: string;
  }>;
  timeLimitMs: number;
  memoryLimitKb: number;
  outputLimitKb: number;
  bundleManifestKey: string;
  testcaseBundleKey: string;
  tags: string[];
};

const tagSeeds = [
  { key: 'implementation', name: 'implementation' },
  { key: 'output', name: 'output' },
];

const problemSeeds: ProblemSeed[] = [
  {
    number: 1,
    track: ProblemTrack.ALGORITHM,
    trackNumber: 1,
    title: 'Hello, world!',
    difficulty: null,
    visibility: ProblemVisibility.PUBLIC,
    judgeDataStatus: ProblemJudgeDataStatus.READY,
    verificationStatus: ProblemVerificationStatus.VERIFIED,
    judgeStrategy: JudgeStrategy.STANDARD,
    summary: '문자열 Hello, world!를 그대로 출력한다.',
    statementMd:
      '아무 입력도 주어지지 않는다. `Hello, world!`를 그대로 한 줄에 출력하는 프로그램을 작성하시오.',
    inputSpecMd: '입력은 없다.',
    outputSpecMd: '`Hello, world!`를 출력한다.',
    constraints: [],
    examples: [
      {
        input: '',
        output: 'Hello, world!',
      },
    ],
    timeLimitMs: 1000,
    memoryLimitKb: 131072,
    outputLimitKb: 256,
    bundleManifestKey: 'problems/1/manifest.json',
    testcaseBundleKey: 'problems/1/bundle.zip',
    tags: ['implementation', 'output'],
  },
];

async function main() {
  const adminPasswordHash = await hash('Admin1234!', 12);
  const demoPasswordHash = await hash('Demo1234!', 12);

  const admin = await prisma.user.upsert({
    where: { email: 'admin@judgeplane.local' },
    update: {
      handle: 'admin',
      displayName: 'Platform Admin',
      role: 'ADMIN',
      passwordHash: adminPasswordHash,
    },
    create: {
      handle: 'admin',
      email: 'admin@judgeplane.local',
      displayName: 'Platform Admin',
      role: 'ADMIN',
      passwordHash: adminPasswordHash,
      rating: 2100,
      solvedCount: 1,
      acceptedCount: 1,
      submissionCount: 1,
    },
  });

  const demo = await prisma.user.upsert({
    where: { email: 'demo@judgeplane.local' },
    update: {
      handle: 'demo',
      displayName: 'Demo User',
      passwordHash: demoPasswordHash,
      bio: '시드 데이터로 생성된 데모 사용자입니다.',
      school: 'Judge Plane Academy',
      countryCode: 'KR',
    },
    create: {
      handle: 'demo',
      email: 'demo@judgeplane.local',
      displayName: 'Demo User',
      passwordHash: demoPasswordHash,
      bio: '시드 데이터로 생성된 데모 사용자입니다.',
      school: 'Judge Plane Academy',
      countryCode: 'KR',
      rating: 1320,
    },
  });

  const tagMap = new Map<string, number>();
  for (const tagSeed of tagSeeds) {
    const tag = await prisma.problemTag.upsert({
      where: { name: tagSeed.name },
      update: { name: tagSeed.name },
      create: { name: tagSeed.name },
    });
    tagMap.set(tagSeed.key, tag.id);
  }

  const problems = new Map<number, string>();
  for (const problemSeed of problemSeeds) {
    const problemData = {
      number: problemSeed.number,
      track: problemSeed.track,
      trackNumber: problemSeed.trackNumber,
      title: problemSeed.title,
      difficulty: problemSeed.difficulty,
      visibility: problemSeed.visibility,
      judgeDataStatus: problemSeed.judgeDataStatus,
      verificationStatus: problemSeed.verificationStatus,
      judgeStrategy: problemSeed.judgeStrategy,
      summary: problemSeed.summary,
      statementMd: problemSeed.statementMd,
      inputSpecMd: problemSeed.inputSpecMd,
      outputSpecMd: problemSeed.outputSpecMd,
      constraints: problemSeed.constraints,
      examplesJson: problemSeed.examples,
      timeLimitMs: problemSeed.timeLimitMs,
      memoryLimitKb: problemSeed.memoryLimitKb,
      outputLimitKb: problemSeed.outputLimitKb,
      bundleManifestKey: problemSeed.bundleManifestKey,
      testcaseBundleKey: problemSeed.testcaseBundleKey,
      verifiedAt:
        problemSeed.verificationStatus === ProblemVerificationStatus.VERIFIED
          ? new Date()
          : null,
      createdById: admin.id,
    };

    const problem = await prisma.problem.upsert({
      where: { number: problemSeed.number },
      update: problemData,
      create: problemData,
    });

    await prisma.problemTagOnProblem.deleteMany({
      where: { problemId: problem.id },
    });
    await prisma.problemTagOnProblem.createMany({
      data: problemSeed.tags.map((tagSlug) => ({
        problemId: problem.id,
        tagId: requireTagId(tagMap, tagSlug),
      })),
    });

    problems.set(problem.number, problem.id);
  }

  await prisma.problem.deleteMany({
    where: {
      title: 'A+B',
    },
  });

  const group = await prisma.group.upsert({
    where: { slug: 'starter-club' },
    update: {
      name: 'Starter Club',
      description: '샘플 그룹입니다.',
      visibility: GroupVisibility.PUBLIC,
      ownerId: admin.id,
    },
    create: {
      slug: 'starter-club',
      name: 'Starter Club',
      description: '샘플 그룹입니다.',
      visibility: GroupVisibility.PUBLIC,
      ownerId: admin.id,
    },
  });

  await prisma.groupMember.upsert({
    where: {
      groupId_userId: {
        groupId: group.id,
        userId: admin.id,
      },
    },
    update: { role: GroupRole.OWNER },
    create: {
      groupId: group.id,
      userId: admin.id,
      role: GroupRole.OWNER,
    },
  });

  await prisma.groupMember.upsert({
    where: {
      groupId_userId: {
        groupId: group.id,
        userId: demo.id,
      },
    },
    update: { role: GroupRole.MEMBER },
    create: {
      groupId: group.id,
      userId: demo.id,
      role: GroupRole.MEMBER,
    },
  });

  const existingWorkbook = await prisma.workbook.findFirst({
    where: {
      title: 'Starter Track',
      ownerId: admin.id,
    },
    select: {
      id: true,
    },
  });

  const workbook = existingWorkbook
    ? await prisma.workbook.update({
        where: { id: existingWorkbook.id },
        data: {
          title: 'Starter Track',
          description: '출력과 기초 구현 문제를 모아 둔 입문 문제집입니다.',
          visibility: WorkbookVisibility.PUBLIC,
          ownerId: admin.id,
          groupId: group.id,
        },
      })
    : await prisma.workbook.create({
        data: {
          title: 'Starter Track',
          description: '출력과 기초 구현 문제를 모아 둔 입문 문제집입니다.',
          visibility: WorkbookVisibility.PUBLIC,
          ownerId: admin.id,
          groupId: group.id,
        },
      });

  await prisma.workbookProblem.deleteMany({ where: { workbookId: workbook.id } });
  await prisma.workbookProblem.createMany({
    data: [
      {
        workbookId: workbook.id,
        problemId: requireProblemId(problems, 1),
        order: 1,
      },
    ],
  });

  await prisma.board.upsert({
    where: { slug: 'general' },
    update: {
      title: '자유게시판',
      description: '자유롭게 이야기를 나눌 수 있는 게시판입니다.',
      kind: BoardKind.GENERAL,
      scope: BoardScope.GLOBAL,
    },
    create: {
      slug: 'general',
      title: '자유게시판',
      description: '자유롭게 이야기를 나눌 수 있는 게시판입니다.',
      kind: BoardKind.GENERAL,
      scope: BoardScope.GLOBAL,
    },
  });

  await prisma.board.upsert({
    where: { slug: 'qna' },
    update: {
      title: '질문게시판',
      description: '문제 풀이와 사용법 질문을 남길 수 있습니다.',
      kind: BoardKind.QNA,
      scope: BoardScope.GLOBAL,
    },
    create: {
      slug: 'qna',
      title: '질문게시판',
      description: '문제 풀이와 사용법 질문을 남길 수 있습니다.',
      kind: BoardKind.QNA,
      scope: BoardScope.GLOBAL,
    },
  });

  await prisma.board.upsert({
    where: { slug: 'tips' },
    update: {
      title: '팁',
      description: '학습 팁과 풀이 아이디어를 공유하는 게시판입니다.',
      kind: BoardKind.TIPS,
      scope: BoardScope.GLOBAL,
    },
    create: {
      slug: 'tips',
      title: '팁',
      description: '학습 팁과 풀이 아이디어를 공유하는 게시판입니다.',
      kind: BoardKind.TIPS,
      scope: BoardScope.GLOBAL,
    },
  });

  const board = await prisma.board.upsert({
    where: { slug: 'announcements' },
    update: {
      title: '공지사항',
      description: '서비스 공지와 운영 소식을 올립니다.',
      kind: BoardKind.NOTICE,
      scope: BoardScope.GLOBAL,
    },
    create: {
      slug: 'announcements',
      title: '공지사항',
      description: '서비스 공지와 운영 소식을 올립니다.',
      kind: BoardKind.NOTICE,
      scope: BoardScope.GLOBAL,
    },
  });

  const welcomePost = await prisma.post.findFirst({
    where: {
      boardId: board.id,
      title: 'Judge Plane에 오신 것을 환영합니다',
    },
  });
  if (!welcomePost) {
    await prisma.post.create({
      data: {
        boardId: board.id,
        authorId: admin.id,
        title: 'Judge Plane에 오신 것을 환영합니다',
        contentMd:
          '이 게시판에서 서비스 공지와 업데이트 소식을 확인할 수 있습니다.',
        isPinned: true,
      },
    });
  }

  const contest = await prisma.contest.upsert({
    where: { slug: 'starter-open-2026' },
    update: {
      title: 'Starter Open 2026',
      descriptionMd: '데모용 공개 대회입니다.',
      visibility: ContestVisibility.PUBLIC,
      status: ContestStatus.SCHEDULED,
      startAt: new Date('2026-05-01T09:00:00.000Z'),
      endAt: new Date('2026-05-01T12:00:00.000Z'),
      hostId: admin.id,
      groupId: group.id,
    },
    create: {
      slug: 'starter-open-2026',
      title: 'Starter Open 2026',
      descriptionMd: '데모용 공개 대회입니다.',
      visibility: ContestVisibility.PUBLIC,
      status: ContestStatus.SCHEDULED,
      startAt: new Date('2026-05-01T09:00:00.000Z'),
      endAt: new Date('2026-05-01T12:00:00.000Z'),
      hostId: admin.id,
      groupId: group.id,
    },
  });

  await prisma.contestProblem.deleteMany({ where: { contestId: contest.id } });
  await prisma.contestProblem.createMany({
    data: [
      {
        contestId: contest.id,
        problemId: requireProblemId(problems, 1),
        order: 1,
        score: 100,
        code: 'A',
      },
    ],
  });

  await prisma.contestParticipant.upsert({
    where: {
      contestId_userId: {
        contestId: contest.id,
        userId: demo.id,
      },
    },
    update: {},
    create: {
      contestId: contest.id,
      userId: demo.id,
    },
  });

  console.log('Database seed completed.');
  console.log('Admin login: admin / Admin1234!');
  console.log('Demo login: demo / Demo1234!');
  console.log('Seeded problems: #1 Hello, world!');
}

function requireTagId(tagMap: Map<string, number>, slug: string) {
  const tagId = tagMap.get(slug);
  if (!tagId) {
    throw new Error(`Missing problem tag seed: ${slug}`);
  }
  return tagId;
}

function requireProblemId(problemMap: Map<number, string>, number: number) {
  const problemId = problemMap.get(number);
  if (!problemId) {
    throw new Error(`Missing problem seed: ${number}`);
  }
  return problemId;
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
