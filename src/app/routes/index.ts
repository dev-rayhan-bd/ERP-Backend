import { Router } from 'express';
import httpStatus from 'http-status';
import { AuthRoutes } from '@/app/modules/auth/auth.route';
import { DashboardRoutes } from '@/app/modules/dashboard/dashboard.route';
import { MerchandisingRoutes } from '@/app/modules/merchandising/merchandising.route';
import { ProductionRoutes } from '@/app/modules/production/production.route';
import { PayrollRoutes } from '@/app/modules/payroll/payroll.route';
import { SettingsRoutes } from '@/app/modules/settings/settings.route';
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
router.use('/dashboard', DashboardRoutes);
router.use('/merchandising', MerchandisingRoutes);
router.use('/production', ProductionRoutes);
router.use('/payroll', PayrollRoutes);
router.use('/settings', SettingsRoutes);

export default router;
