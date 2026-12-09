import { PrismaClient } from '@prisma/client';
import { config } from '@/app/config';

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: config.isProd ? ['error'] : ['error', 'warn'],
  });

if (!config.isProd) {
  globalForPrisma.prisma = prisma;
}
