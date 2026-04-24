import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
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

  async getProblemObject(key: string): Promise<{
    body: Buffer;
    contentType: string;
  }> {
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: orchestratorConfig.s3.problemsBucket,
        Key: key,
      }),
    );

    if (!response.Body) {
      throw new NotFoundException(`Object does not exist: ${key}`);
    }

    const bytes = await response.Body.transformToByteArray();
    return {
      body: Buffer.from(bytes),
      contentType: response.ContentType ?? 'application/octet-stream',
    };
  }

  async getProblemJson<T>(key: string): Promise<T> {
    return JSON.parse(await this.getProblemText(key)) as T;
  }

  async getProblemDownloadUrl(
    key: string,
    expiresInSeconds = 3600,
  ): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: orchestratorConfig.s3.problemsBucket,
        Key: key,
      }),
      { expiresIn: expiresInSeconds },
    );
  }

  async putProblemText(
    key: string,
    body: string,
    contentType = 'text/plain; charset=utf-8',
  ): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: orchestratorConfig.s3.problemsBucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async putProblemBuffer(
    key: string,
    body: Buffer,
    contentType = 'application/octet-stream',
  ): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: orchestratorConfig.s3.problemsBucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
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

  async getSubmissionArtifactUploadUrl(
    key: string,
    expiresInSeconds = 3600,
  ): Promise<string> {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({
        Bucket: orchestratorConfig.s3.submissionsBucket,
        Key: key,
      }),
      { expiresIn: expiresInSeconds },
    );
  }

  async getSubmissionArtifactDownloadUrl(
    key: string,
    expiresInSeconds = 3600,
  ): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: orchestratorConfig.s3.submissionsBucket,
        Key: key,
      }),
      { expiresIn: expiresInSeconds },
    );
  }

  async deleteSubmissionArtifact(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: orchestratorConfig.s3.submissionsBucket,
        Key: key,
      }),
    );
  }
}
