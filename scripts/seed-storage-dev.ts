import 'dotenv/config';

import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import JSZip from 'jszip';

const problemsBucket = process.env.S3_BUCKET_PROBLEMS ?? 'oj-problems';
const submissionsBucket = process.env.S3_BUCKET_SUBMISSIONS ?? 'oj-submissions';

const client = new S3Client({
  region: process.env.S3_REGION ?? 'ap-northeast-2',
  endpoint: process.env.S3_ENDPOINT,
  forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== 'false',
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY ?? 'minioadmin',
    secretAccessKey: process.env.S3_SECRET_KEY ?? 'minioadmin',
  },
});

type ProblemStorageSeed = {
  number: number;
  strategy: 'STANDARD';
  cases: Array<{
    index: number;
    input: string;
    output: string;
    score: number;
  }>;
};

const problemSeeds: ProblemStorageSeed[] = [
  {
    number: 1,
    strategy: 'STANDARD',
    cases: [
      {
        index: 0,
        input: '',
        output: 'Hello, world!\n',
        score: 100,
      },
    ],
  },
];

async function ensureBucket(name: string) {
  try {
    await client.send(new HeadBucketCommand({ Bucket: name }));
  } catch {
    await client.send(new CreateBucketCommand({ Bucket: name }));
  }
}

async function putObject(
  bucket: string,
  key: string,
  body: string | Buffer,
  contentType: string,
) {
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  );
}

async function seedProblem(problem: ProblemStorageSeed) {
  const baseKey = `problems/${problem.number}`;
  const manifest = {
    version: 2,
    strategy: problem.strategy,
    cases: problem.cases.map((testcase) => ({
      index: testcase.index,
      inputKey: `${baseKey}/cases/${testcase.index}.in`,
      outputKey: `${baseKey}/cases/${testcase.index}.out`,
      score: testcase.score,
    })),
    subtasks: [
      {
        index: 1,
        title: '전체',
        score: 100,
        caseIndexes: problem.cases.map((testcase) => testcase.index),
      },
    ],
  };

  const bundle = new JSZip();
  bundle.file('manifest.json', JSON.stringify(manifest, null, 2));
  for (const testcase of problem.cases) {
    bundle.file(`cases/${testcase.index}.in`, testcase.input);
    bundle.file(`cases/${testcase.index}.out`, testcase.output);
  }

  const bundleBuffer = await bundle.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
  });

  await Promise.all([
    putObject(
      problemsBucket,
      `${baseKey}/manifest.json`,
      JSON.stringify(manifest, null, 2),
      'application/json; charset=utf-8',
    ),
    putObject(
      problemsBucket,
      `${baseKey}/bundle.zip`,
      bundleBuffer,
      'application/zip',
    ),
    ...problem.cases.flatMap((testcase) => [
      putObject(
        problemsBucket,
        `${baseKey}/cases/${testcase.index}.in`,
        testcase.input,
        'text/plain; charset=utf-8',
      ),
      putObject(
        problemsBucket,
        `${baseKey}/cases/${testcase.index}.out`,
        testcase.output,
        'text/plain; charset=utf-8',
      ),
    ]),
  ]);
}

async function main() {
  await retry(async () => {
    await ensureBucket(problemsBucket);
    await ensureBucket(submissionsBucket);
  });

  for (const problem of problemSeeds) {
    await retry(async () => {
      await seedProblem(problem);
    });
  }

  console.log('Storage seed completed.');
  console.log('Seeded storage objects: #1');
}

async function retry<T>(
  fn: () => Promise<T>,
  attempts = 20,
  delayMs = 1500,
): Promise<T> {
  let lastError: unknown;

  for (let index = 0; index < attempts; index += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (index === attempts - 1) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw lastError;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
