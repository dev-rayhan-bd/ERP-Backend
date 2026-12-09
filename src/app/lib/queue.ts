import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { config } from '@/app/config';
import { sendEmail, SendEmailPayload } from '@/app/utils/email';
import { prisma } from '@/app/lib/prisma';

export interface AuditJobPayload {
  userId?: string;
  action: string;
  entity: string;
  entityId?: string;
  ipAddress?: string;
  userAgent?: string;
  metadata?: Record<string, unknown>;
}

let bullConnection: Redis | null = null;
let emailQueue: Queue<SendEmailPayload> | null = null;
let auditQueue: Queue<AuditJobPayload> | null = null;
let emailWorker: Worker<SendEmailPayload> | null = null;
let auditWorker: Worker<AuditJobPayload> | null = null;
let bullActive = false;

export async function initQueues(): Promise<void> {
  if (!config.redis.url || config.isTest) {
    return;
  }

  try {
    bullConnection = new Redis(config.redis.url, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
      connectTimeout: 5000,
    });

    await bullConnection.connect();

    const defaultJobOptions = {
      attempts: 3,
      backoff: { type: 'exponential' as const, delay: 2000 },
      removeOnComplete: 200,
      removeOnFail: 500,
    };

    emailQueue = new Queue<SendEmailPayload>('erp-email-queue', {
      connection: bullConnection,
      defaultJobOptions,
    });

    auditQueue = new Queue<AuditJobPayload>('erp-audit-queue', {
      connection: bullConnection,
      defaultJobOptions,
    });

    emailWorker = new Worker<SendEmailPayload>(
      'erp-email-queue',
      async (job) => {
        await sendEmail(job.data);
      },
      { connection: bullConnection, concurrency: 5 }
    );

    auditWorker = new Worker<AuditJobPayload>(
      'erp-audit-queue',
      async (job) => {
        const d = job.data;
        await prisma.auditLog.create({
          data: {
            userId: d.userId,
            action: d.action,
            entity: d.entity,
            entityId: d.entityId,
            ipAddress: d.ipAddress,
            userAgent: d.userAgent,
            metadata: d.metadata ? JSON.stringify(d.metadata) : undefined,
          },
        });
      },
      { connection: bullConnection, concurrency: 10 }
    );

    emailWorker.on('failed', (job, err) => {
      console.error(`[bullmq:email] Job ${job?.id} failed:`, err.message);
    });
    auditWorker.on('failed', (job, err) => {
      console.error(`[bullmq:audit] Job ${job?.id} failed:`, err.message);
    });

    bullActive = true;
    console.log('[bullmq] Queues and workers initialized');
  } catch (err) {
    bullActive = false;
    console.warn('[bullmq] Redis unavailable, using direct async fallback:', (err as Error).message);
  }
}

export async function enqueueEmail(payload: SendEmailPayload): Promise<void> {
  if (bullActive && emailQueue) {
    try {
      await emailQueue.add('send-email', payload);
      return;
    } catch {
      // Fallback to direct send so critical emails like OTP are never dropped
    }
  }
  await sendEmail(payload);
}

export async function enqueueAuditLog(payload: AuditJobPayload): Promise<void> {
  if (bullActive && auditQueue) {
    try {
      await auditQueue.add('write-audit', payload);
      return;
    } catch {
      // Fallback to direct DB insert
    }
  }

  try {
    await prisma.auditLog.create({
      data: {
        userId: payload.userId,
        action: payload.action,
        entity: payload.entity,
        entityId: payload.entityId,
        ipAddress: payload.ipAddress,
        userAgent: payload.userAgent,
        metadata: payload.metadata ? JSON.stringify(payload.metadata) : undefined,
      },
    });
  } catch (err) {
    console.warn('[audit] Failed to persist audit log:', (err as Error).message);
  }
}

export async function closeQueues(): Promise<void> {
  await Promise.allSettled([
    emailWorker?.close(),
    auditWorker?.close(),
    emailQueue?.close(),
    auditQueue?.close(),
  ]);
  if (bullConnection) {
    try {
      await bullConnection.quit();
    } catch {
      bullConnection.disconnect();
    }
  }
  bullActive = false;
}
