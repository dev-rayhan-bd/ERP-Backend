import { NextFunction, Request, Response } from 'express';
import { prisma } from '@/app/lib/prisma';
import { getRedisClient, isRedisReady } from '@/app/lib/redis';

const IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60; // 24 hours

/**
 * Idempotency middleware for critical POST/PATCH operations.
 * Clients pass `Idempotency-Key: <uuid>` to guarantee at-most-once execution.
 */
export function idempotencyGuard() {
  return async (req: Request, res: Response, next: NextFunction) => {
    const rawKey = req.get('Idempotency-Key')?.trim();
    if (!rawKey) {
      next();
      return;
    }

    const compositeKey = `${req.method}:${req.baseUrl}${req.path}:${rawKey}`;
    const redis = getRedisClient();

    if (redis && isRedisReady()) {
      try {
        const cached = await redis.get(`idem:${compositeKey}`);
        if (cached) {
          const parsed = JSON.parse(cached) as { statusCode: number; body: unknown };
          res.status(parsed.statusCode).json(parsed.body);
          return;
        }
      } catch {
        // Fall through to DB check
      }
    }

    const existing = await prisma.idempotencyRecord.findUnique({
      where: { key: compositeKey },
    });

    if (existing && existing.expiresAt > new Date()) {
      res.status(existing.statusCode).json(JSON.parse(existing.responseBody));
      return;
    }

    const originalJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      const statusCode = res.statusCode || 200;
      if (statusCode >= 200 && statusCode < 300) {
        const serialized = JSON.stringify(body);
        if (redis && isRedisReady()) {
          redis
            .set(
              `idem:${compositeKey}`,
              JSON.stringify({ statusCode, body }),
              'EX',
              IDEMPOTENCY_TTL_SECONDS
            )
            .catch(() => undefined);
        }

        prisma.idempotencyRecord
          .upsert({
            where: { key: compositeKey },
            update: {
              statusCode,
              responseBody: serialized,
              expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_SECONDS * 1000),
            },
            create: {
              key: compositeKey,
              method: req.method,
              path: `${req.baseUrl}${req.path}`,
              statusCode,
              responseBody: serialized,
              expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_SECONDS * 1000),
            },
          })
          .catch(() => undefined);
      }
      return originalJson(body);
    }) as Response['json'];

    next();
  };
}
