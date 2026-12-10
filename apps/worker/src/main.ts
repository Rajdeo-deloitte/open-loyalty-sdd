import 'dotenv/config';
import { Prisma, PrismaClient } from '@prisma/client';
import { Job, Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { isSupportedOutboxTopic } from './outbox-topics';

const databaseUrl = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');
if (!redisUrl) throw new Error('REDIS_URL is required');

const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
const queue = new Queue('open-loyalty-outbox', { connection });

interface OutboxJob {
  programId: string;
  topic: string;
  payload: Prisma.JsonValue;
}

async function dispatchOutbox(): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const pending = await tx.$queryRaw<Array<{ id: string; programId: string; topic: string; payload: Prisma.JsonValue }>>`
      SELECT id, "programId", topic, payload
      FROM "OutboxMessage"
      WHERE status = 'PENDING' AND "availableAt" <= NOW()
      ORDER BY "createdAt", id
      LIMIT 25
      FOR UPDATE SKIP LOCKED
    `;

    for (const message of pending) {
      try {
        await queue.add(
          message.topic,
          { programId: message.programId, topic: message.topic, payload: message.payload } satisfies OutboxJob,
          {
            jobId: message.id,
            attempts: 8,
            backoff: { type: 'exponential', delay: 1_000 },
            removeOnComplete: 1_000,
            removeOnFail: false,
          },
        );
        await tx.outboxMessage.update({
          where: { id: message.id },
          data: { status: 'PUBLISHED', publishedAt: new Date(), attempts: { increment: 1 }, lastError: null },
        });
      } catch (error) {
        const attempts = await tx.outboxMessage.update({
          where: { id: message.id },
          data: { attempts: { increment: 1 }, lastError: error instanceof Error ? error.message.slice(0, 1000) : 'Unknown dispatch error' },
          select: { attempts: true },
        });
        if (attempts.attempts >= 8) {
          await tx.outboxMessage.update({ where: { id: message.id }, data: { status: 'DEAD_LETTER' } });
        } else {
          await tx.outboxMessage.update({
            where: { id: message.id },
            data: { availableAt: new Date(Date.now() + Math.min(60_000, 1_000 * 2 ** attempts.attempts)) },
          });
        }
      }
    }
  });
}

async function processMessage(job: Job<OutboxJob>): Promise<void> {
  if (!isSupportedOutboxTopic(job.data.topic)) {
    throw new Error(`Unsupported outbox topic: ${job.data.topic}`);
  }

  try {
    await prisma.inboxMessage.create({
      data: {
        programId: job.data.programId,
        messageId: String(job.id),
        topic: job.data.topic,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return;
    throw error;
  }
}

async function expirePoints(): Promise<void> {
  const dueEntries = await prisma.ledgerEntry.findMany({
    where: {
      type: 'EARN',
      direction: 'CREDIT',
      remainingAmount: { gt: 0 },
      expiresAt: { lte: new Date() },
    },
    orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
    take: 100,
    select: { id: true, programId: true, walletId: true },
  });

  for (const entry of dueEntries) {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "Wallet"
        WHERE id = ${entry.walletId} AND "programId" = ${entry.programId}
        FOR UPDATE
      `;
      const earning = await tx.ledgerEntry.findFirst({
        where: { id: entry.id, programId: entry.programId, walletId: entry.walletId, remainingAmount: { gt: 0 } },
      });
      if (!earning || earning.remainingAmount <= 0) return;

      const wallet = await tx.wallet.findFirst({
        where: { id: entry.walletId, programId: entry.programId },
      });
      if (!wallet || wallet.availableBalance < earning.remainingAmount) {
        throw new Error(`Wallet/earning balance invariant failed for earning entry ${entry.id}`);
      }

      const debit = await tx.ledgerEntry.create({
        data: {
          programId: entry.programId,
          walletId: entry.walletId,
          type: 'EXPIRE',
          direction: 'DEBIT',
          amount: earning.remainingAmount,
          sourceOperation: `expire:${earning.id}`,
          reason: 'Points expired',
        },
      });
      await tx.burnAllocation.create({
        data: {
          programId: entry.programId,
          debitEntryId: debit.id,
          earningEntryId: earning.id,
          amount: earning.remainingAmount,
        },
      });
      await tx.ledgerEntry.update({
        where: { id: earning.id },
        data: { remainingAmount: 0 },
      });
      await tx.wallet.update({
        where: { id: wallet.id },
        data: { availableBalance: { decrement: earning.remainingAmount } },
      });
    });
  }
}

const worker = new Worker<OutboxJob>('open-loyalty-outbox', processMessage, {
  connection,
  concurrency: 8,
});
worker.on('failed', (job, error) => {
  console.error('Outbox job failed', { jobId: job?.id, error: error.message });
});

const dispatchTimer = setInterval(() => {
  void dispatchOutbox().catch((error: unknown) => {
    console.error('Outbox dispatch failed', { error: error instanceof Error ? error.message : 'Unknown error' });
  });
}, 1_000);
const expiryTimer = setInterval(() => {
  void expirePoints().catch((error: unknown) => {
    console.error('Points expiry failed', { error: error instanceof Error ? error.message : 'Unknown error' });
  });
}, 60_000);

void dispatchOutbox().catch((error: unknown) => {
  console.error('Initial outbox dispatch failed', { error: error instanceof Error ? error.message : 'Unknown error' });
});

async function shutdown(): Promise<void> {
  clearInterval(dispatchTimer);
  clearInterval(expiryTimer);
  await worker.close();
  await queue.close();
  await connection.quit();
  await prisma.$disconnect();
}

process.once('SIGINT', () => void shutdown().then(() => process.exit(0)));
process.once('SIGTERM', () => void shutdown().then(() => process.exit(0)));
