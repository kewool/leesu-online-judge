import {
  DeleteObjectsCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Injectable, NotFoundException } from '@nestjs/common';
import { apiConfig } from './config';

@Injectable()
export class StorageService {
  readonly client: S3Client;

  constructor() {
    const useStaticCredentials =
      !!apiConfig.s3.accessKey && !!apiConfig.s3.secretKey;

    this.client = new S3Client({
      region: apiConfig.s3.region,
      endpoint: apiConfig.s3.endpoint ?? undefined,
      forcePathStyle: apiConfig.s3.forcePathStyle,
      ...(useStaticCredentials
        ? {
            credentials: {
              accessKeyId: apiConfig.s3.accessKey!,
              secretAccessKey: apiConfig.s3.secretKey!,
            },
          }
        : {}),
    });
  }

  async getProblemText(key: string): Promise<string> {
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: apiConfig.s3.problemsBucket,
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
        Bucket: apiConfig.s3.submissionsBucket,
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
        Bucket: apiConfig.s3.problemsBucket,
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

  async putProblemText(
    key: string,
    body: string,
    contentType = 'text/plain; charset=utf-8',
  ) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: apiConfig.s3.problemsBucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async putSubmissionText(
    key: string,
    body: string,
    contentType = 'text/plain; charset=utf-8',
  ) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: apiConfig.s3.submissionsBucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async deleteSubmissionObject(key: string) {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: apiConfig.s3.submissionsBucket,
        Key: key,
      }),
    );
  }

  async putProblemBuffer(
    key: string,
    body: Buffer,
    contentType = 'application/octet-stream',
  ) {
    await this.client.send(
      new PutObjectCommand({
        Bucket: apiConfig.s3.problemsBucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async deleteProblemObject(key: string) {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: apiConfig.s3.problemsBucket,
        Key: key,
      }),
    );
  }

  async deleteProblemObjectsByPrefix(prefix: string) {
    let continuationToken: string | undefined;

    do {
      const response = await this.client.send(
        new ListObjectsV2Command({
          Bucket: apiConfig.s3.problemsBucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        }),
      );

      const objects =
        response.Contents?.flatMap((item) =>
          item.Key ? [{ Key: item.Key }] : [],
        ) ?? [];

      if (objects.length > 0) {
        await this.client.send(
          new DeleteObjectsCommand({
            Bucket: apiConfig.s3.problemsBucket,
            Delete: {
              Objects: objects,
              Quiet: true,
            },
          }),
        );
      }

      continuationToken = response.IsTruncated
        ? response.NextContinuationToken
        : undefined;
    } while (continuationToken);
  }
}
