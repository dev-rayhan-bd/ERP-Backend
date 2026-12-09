import rateLimit from 'express-rate-limit';
import RedisStore from 'rate-limit-redis';
import httpStatus from 'http-status';
import { config } from '@/app/config';
import { getRedisClient, isRedisReady } from '@/app/lib/redis';

function createStore(prefix: string) {
  const client = getRedisClient();
  if (client && isRedisReady()) {
    return new RedisStore({
      prefix,
      sendCommand: (...args: string[]) =>
        client.call(args[0], ...args.slice(1)) as Promise<never>,
    });
  }
  return undefined; // Safe in-memory fallback
}

/**
 * Global DDoS / flood protection across all API endpoints.
 */
export const globalRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: config.isTest ? 10000 : 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  store: createStore('rl:global:'),
  handler: (_req, res) => {
    res.status(httpStatus.TOO_MANY_REQUESTS).json({
      success: false,
      statusCode: httpStatus.TOO_MANY_REQUESTS,
      message: 'Too many requests from this IP. Please try again later.',
      errorSources: [{ path: 'rateLimit', message: 'Global rate limit exceeded' }],
    });
  },
});

/**
 * Strict brute-force protection for login, OTP verify, and password reset.
 */
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: config.isTest ? 1000 : 15,
  skipSuccessfulRequests: false,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  store: createStore('rl:auth:'),
  handler: (_req, res) => {
    res.status(httpStatus.TOO_MANY_REQUESTS).json({
      success: false,
      statusCode: httpStatus.TOO_MANY_REQUESTS,
      message: 'Too many authentication attempts. Please wait 15 minutes.',
      errorSources: [{ path: 'auth', message: 'Authentication rate limit exceeded' }],
    });
  },
});
