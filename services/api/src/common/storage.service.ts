import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Injectable, NotFoundException } from '@nestjs/common';
import { apiConfig } from './config';

@Injectable()
export class StorageService {
  readonly client: S3Client;

  constructor() {
    this.client = new S3Client({
      region: apiConfig.s3.region,
      endpoint: apiConfig.s3.endpoint,
      forcePathStyle: apiConfig.s3.forcePathStyle,
      credentials: {
        accessKeyId: apiConfig.s3.accessKey,
        secretAccessKey: apiConfig.s3.secretKey,
      },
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
}
