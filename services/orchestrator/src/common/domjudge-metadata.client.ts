import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';
import { orchestratorConfig } from './config';

export type DomjudgeRunResourceUsage = {
  runId: string;
  memoryKb: number | null;
  metadata: Record<string, string>;
};

type JudgingRunMetadataRow = RowDataPacket & {
  run_id: number | string;
  metadata: Buffer | string | null;
};

@Injectable()
export class DomjudgeMetadataClient implements OnModuleDestroy {
  private readonly logger = new Logger(DomjudgeMetadataClient.name);
  private pool: Pool | null = null;

  async onModuleDestroy() {
    await this.pool?.end();
  }

  async listRunResourceUsage(
    runIds: Array<number | string>,
  ): Promise<Map<string, DomjudgeRunResourceUsage>> {
    const pool = this.getPool();
    if (!pool) {
      return new Map();
    }

    const normalizedRunIds = [
      ...new Set(
        runIds
          .map((runId) => Number(runId))
          .filter((runId) => Number.isInteger(runId) && runId > 0),
      ),
    ];
    if (normalizedRunIds.length === 0) {
      return new Map();
    }

    const placeholders = normalizedRunIds.map(() => '?').join(', ');
    try {
      const [rows] = await pool.query<JudgingRunMetadataRow[]>(
        `SELECT r.runid AS run_id, CAST(o.metadata AS CHAR) AS metadata
           FROM judging_run r
           LEFT JOIN judging_run_output o ON o.runid = r.runid
          WHERE r.runid IN (${placeholders})`,
        normalizedRunIds,
      );

      const usages = new Map<string, DomjudgeRunResourceUsage>();
      for (const row of rows) {
        const runId = String(row.run_id);
        const metadata = parseDomjudgeMetadata(row.metadata);
        usages.set(runId, {
          runId,
          metadata,
          memoryKb: domjudgeMemoryKb(metadata),
        });
      }
      return usages;
    } catch (error) {
      this.logger.warn(
        `Failed to read DOMjudge run metadata: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return new Map();
    }
  }

  private getPool() {
    const databaseUrl = orchestratorConfig.domjudge.databaseUrl;
    if (!databaseUrl) {
      return null;
    }

    this.pool ??= createPool({
      uri: databaseUrl,
      waitForConnections: true,
      connectionLimit: 2,
    });
    return this.pool;
  }
}

function parseDomjudgeMetadata(
  value: Buffer | string | null,
): Record<string, string> {
  if (!value) {
    return {};
  }

  const raw = Buffer.isBuffer(value) ? value.toString('utf-8') : value;
  const metadata: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const separatorIndex = line.indexOf(':');
    if (separatorIndex <= 0) {
      continue;
    }
    const key = line.slice(0, separatorIndex).trim();
    const parsedValue = line.slice(separatorIndex + 1).trim();
    if (key) {
      metadata[key] = parsedValue;
    }
  }

  return metadata;
}

function domjudgeMemoryKb(metadata: Record<string, string>) {
  const bytes = Number(metadata['memory-bytes']);
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return null;
  }
  return Math.ceil(bytes / 1024);
}
