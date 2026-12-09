import { Router } from 'express';
import httpStatus from 'http-status';
import { AuthRoutes } from '@/app/modules/auth/auth.route';
import { isRedisConfigured, isRedisReady } from '@/app/lib/redis';

const router = Router();

router.get('/health', (_req, res) => {
  res.status(httpStatus.OK).json({
    success: true,
    statusCode: httpStatus.OK,
    message: 'RegardsGarmentsERP API is healthy',
    data: {
      status: 'UP',
      redis: isRedisConfigured() ? (isRedisReady() ? 'CONNECTED' : 'FALLBACK') : 'DISABLED',
      timestamp: new Date().toISOString(),
    },
  });
});

router.use('/auth', AuthRoutes);

export default router;
