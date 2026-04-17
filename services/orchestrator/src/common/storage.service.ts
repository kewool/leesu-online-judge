import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Injectable, NotFoundException } from '@nestjs/common';
import { orchestratorConfig } from './config';

@Injectable()
export class StorageService {
  readonly client: S3Client;

  constructor() {
    const useStaticCredentials =
      !!orchestratorConfig.s3.accessKey && !!orchestratorConfig.s3.secretKey;

    this.client = new S3Client({
      region: orchestratorConfig.s3.region,
      endpoint: orchestratorConfig.s3.endpoint ?? undefined,
      forcePathStyle: orchestratorConfig.s3.forcePathStyle,
      ...(useStaticCredentials
        ? {
            credentials: {
              accessKeyId: orchestratorConfig.s3.accessKey!,
              secretAccessKey: orchestratorConfig.s3.secretKey!,
            },
          }
        : {}),
    });
  }

  async getProblemText(key: string): Promise<string> {
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: orchestratorConfig.s3.problemsBucket,
        Key: key,
      }),
    );

    if (!response.Body) {
      throw new NotFoundException(`Object does not exist: ${key}`);
    }

    return response.Body.transformToString();
  }

  async getProblemJson<T>(key: string): Promise<T> {
    return JSON.parse(await this.getProblemText(key)) as T;
  }

  async getSubmissionText(key: string): Promise<string> {
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: orchestratorConfig.s3.submissionsBucket,
        Key: key,
      }),
    );

    if (!response.Body) {
      throw new NotFoundException(`Object does not exist: ${key}`);
    }

    return response.Body.transformToString();
  }

  async putSubmissionArtifact(
    key: string,
    body: string,
    contentType = 'text/plain; charset=utf-8',
  ): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: orchestratorConfig.s3.submissionsBucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }
}
