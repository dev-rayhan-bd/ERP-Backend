import http from 'node:http';
import app from './app';
import { config } from '@/app/config';
import { prisma } from '@/app/lib/prisma';
import { ensureSuperAdmin } from '@/app/lib/bootstrap';
import { closeRedis, getRedisClient } from '@/app/lib/redis';
import { closeQueues, initQueues } from '@/app/lib/queue';

let server: http.Server;

async function bootstrap() {
  try {
    await prisma.$connect();
    await ensureSuperAdmin();

    // Initialize Redis & BullMQ gracefully (never blocks startup if REDIS_URL is empty)
    getRedisClient();
    await initQueues();

    server = app.listen(config.port, () => {
      console.log(
        `[server] RegardsGarmentsERP Backend running on http://localhost:${config.port} (${config.env})`
      );
    });
  } catch (err) {
    console.error('[server] Fatal startup error:', err);
    process.exit(1);
  }
}

async function shutdown(signal: string) {
  console.log(`[server] ${signal} received. Shutting down gracefully...`);
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  await closeQueues();
  await closeRedis();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  console.error('[server] Unhandled Rejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[server] Uncaught Exception:', err);
  shutdown('uncaughtException');
});

bootstrap();
