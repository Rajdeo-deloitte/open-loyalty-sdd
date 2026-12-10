import { ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IdempotencyState, Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from './prisma.service';

export interface IdempotentResponse<T> {
  status: number;
  body: T;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

@Injectable()
export class IdempotencyService {
  private readonly ttlMs: number;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    this.ttlMs = Number(config.get('IDEMPOTENCY_TTL_HOURS', '24')) * 60 * 60 * 1000;
  }

  async execute<T>(
    scope: { programId: string; principalId: string; operation: string },
    key: string | undefined,
    request: unknown,
    handler: (tx: Prisma.TransactionClient) => Promise<IdempotentResponse<T>>,
  ): Promise<IdempotentResponse<T>> {
    if (!key || !/^[\x21-\x7e]{1,128}$/.test(key)) {
      throw new ConflictException({ code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'A valid Idempotency-Key header is required' });
    }

    const requestHash = createHash('sha256').update(stableJson(request)).digest('hex');
    const where = {
      programId_principalId_operation_key: {
        ...scope,
        key,
      },
    };

    await this.prisma.idempotencyRecord.deleteMany({
      where: { ...scope, key, expiresAt: { lte: new Date() } },
    });

    try {
      return await this.prisma.$transaction(async (tx) => {
        const record = await tx.idempotencyRecord.create({
          data: {
            ...scope,
            key,
            requestHash,
            expiresAt: new Date(Date.now() + this.ttlMs),
          },
        });
        const result = await handler(tx);
        await tx.idempotencyRecord.update({
          where: { id: record.id },
          data: {
            state: IdempotencyState.COMPLETED,
            responseStatus: result.status,
            responseBody: result.body as Prisma.InputJsonValue,
            completedAt: new Date(),
          },
        });
        return result;
      }, {
        maxWait: 5_000,
        timeout: 15_000,
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
        throw error;
      }

      const existing = await this.prisma.idempotencyRecord.findUnique({ where });
      if (!existing) throw error;
      if (existing.requestHash !== requestHash) {
        throw new ConflictException({ code: 'IDEMPOTENCY_KEY_REUSED', message: 'This key was already used with a different request' });
      }
      if (existing.expiresAt <= new Date()) {
        await this.prisma.idempotencyRecord.delete({ where: { id: existing.id } });
        return this.execute(scope, key, request, handler);
      }
      if (existing.state !== IdempotencyState.COMPLETED || existing.responseStatus === null || existing.responseBody === null) {
        throw new ServiceUnavailableException({ code: 'IDEMPOTENCY_IN_PROGRESS', message: 'The original request is still processing' });
      }
      return {
        status: existing.responseStatus,
        body: existing.responseBody as T,
      };
    }
  }
}
