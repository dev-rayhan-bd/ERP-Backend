import Redis from 'ioredis';
import { config } from '@/app/config';

let redisClient: Redis | null = null;
let redisReady = false;
let initAttempted = false;

// Bounded in-memory fallback for token blacklist when Redis is disabled/unreachable
const memoryBlacklist = new Map<string, number>();

// Single-flight deduplication map to prevent cache stampede on hot keys
const inFlightFetches = new Map<string, Promise<unknown>>();

export function isRedisConfigured(): boolean {
  return Boolean(config.redis.url);
}

export function isRedisReady(): boolean {
  return Boolean(redisClient && redisReady && redisClient.status === 'ready');
}

export function getRedisClient(): Redis | null {
  if (!isRedisConfigured()) return null;

  if (!redisClient && !initAttempted) {
    initAttempted = true;
    redisClient = new Redis(config.redis.url, {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      enableOfflineQueue: false,
      connectTimeout: 5000,
      retryStrategy(times) {
        if (times > 5) return null; // Stop hammering if Redis is down
        return Math.min(times * 500, 3000);
      },
    });

    redisClient.on('ready', () => {
      redisReady = true;
      console.log('[redis] Connected and ready');
    });

    redisClient.on('error', (err) => {
      redisReady = false;
      console.warn('[redis] Connection error (falling back gracefully):', err.message);
    });

    redisClient.on('close', () => {
      redisReady = false;
    });

    redisClient.on('end', () => {
      redisReady = false;
    });

    redisClient.connect().catch((err) => {
      redisReady = false;
      console.warn('[redis] Initial connect failed (using fallback):', err.message);
    });
  }

  return redisClient;
}

/**
 * Cache-aside helper with single-flight stampede protection and corrupted-entry recovery.
 */
export async function getOrSetCache<T>(
  key: string,
  ttlSeconds: number,
  fetcher: () => Promise<T>
): Promise<T> {
  const client = getRedisClient();

  if (client && isRedisReady()) {
    try {
      const cached = await client.get(key);
      if (cached !== null) {
        try {
          return JSON.parse(cached) as T;
        } catch {
          // Corrupted cache entry: evict and recompute
          await client.del(key).catch(() => undefined);
        }
      }
    } catch {
      // Fall through to DB fetcher
    }
  }

  const existingFlight = inFlightFetches.get(key);
  if (existingFlight) {
    return (await existingFlight) as T;
  }

  const flightPromise = fetcher()
    .then(async (data) => {
      if (client && isRedisReady()) {
        try {
          await client.set(key, JSON.stringify(data), 'EX', ttlSeconds);
        } catch {
          // Non-fatal: DB data is still returned
        }
      }
      return data;
    })
    .finally(() => {
      inFlightFetches.delete(key);
    });

  inFlightFetches.set(key, flightPromise);
  return flightPromise;
}

/**
 * Non-blocking SCAN-based cache invalidation to prevent stale reads after mutations.
 */
export async function invalidateCachePrefix(prefix: string): Promise<void> {
  const client = getRedisClient();
  if (!client || !isRedisReady()) return;

  try {
    let cursor = '0';
    do {
      const [nextCursor, keys] = await client.scan(
        cursor,
        'MATCH',
        `${prefix}*`,
        'COUNT',
        100
      );
      cursor = nextCursor;
      if (keys.length > 0) {
        await client.del(...keys);
      }
    } while (cursor !== '0');
  } catch (err) {
    console.warn('[redis] Cache invalidation failed:', (err as Error).message);
  }
}

export async function blacklistToken(tokenHash: string, ttlSeconds: number): Promise<void> {
  const client = getRedisClient();
  if (client && isRedisReady()) {
    try {
      await client.set(`blacklist:${tokenHash}`, '1', 'EX', Math.max(1, ttlSeconds));
      return;
    } catch {
      // Fallback to bounded memory map
    }
  }

  if (memoryBlacklist.size > 5000) {
    const now = Date.now();
    for (const [k, exp] of memoryBlacklist.entries()) {
      if (exp <= now) memoryBlacklist.delete(k);
    }
  }
  memoryBlacklist.set(tokenHash, Date.now() + ttlSeconds * 1000);
}

export async function isTokenBlacklisted(tokenHash: string): Promise<boolean> {
  const client = getRedisClient();
  if (client && isRedisReady()) {
    try {
      const exists = await client.exists(`blacklist:${tokenHash}`);
      if (exists === 1) return true;
    } catch {
      // Check memory fallback too
    }
  }

  const exp = memoryBlacklist.get(tokenHash);
  if (!exp) return false;
  if (exp <= Date.now()) {
    memoryBlacklist.delete(tokenHash);
    return false;
  }
  return true;
}

export async function closeRedis(): Promise<void> {
  if (redisClient) {
    try {
      await redisClient.quit();
    } catch {
      redisClient.disconnect();
    } finally {
      redisClient = null;
      redisReady = false;
      initAttempted = false;
    }
  }
}
