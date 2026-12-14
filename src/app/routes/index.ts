import { Router } from 'express';
import httpStatus from 'http-status';
import { AuthRoutes } from '@/app/modules/auth/auth.route';
import { DashboardRoutes } from '@/app/modules/dashboard/dashboard.route';
import { MerchandisingRoutes } from '@/app/modules/merchandising/merchandising.route';
import { MerchandisingExtRoutes } from '@/app/modules/merchandising/merchandising-ext.route';
import { ProductionRoutes } from '@/app/modules/production/production.route';
import { ProductionExtRoutes } from '@/app/modules/production/production-ext.route';
import { PayrollRoutes } from '@/app/modules/payroll/payroll.route';
import { PayrollExtRoutes } from '@/app/modules/payroll/payroll-ext.route';
import { AccountingRoutes } from '@/app/modules/accounting/accounting.route';
import { SettingsRoutes } from '@/app/modules/settings/settings.route';
import { RolesRoutes } from '@/app/modules/settings/roles.route';
import { InventoryRoutes } from '@/app/modules/inventory/inventory.route';
import { QualityRoutes } from '@/app/modules/quality/quality.route';
import { SubcontractRoutes } from '@/app/modules/subcontract/subcontract.route';
import { PlanningRoutes } from '@/app/modules/planning/planning.route';
import { CommercialRoutes } from '@/app/modules/commercial/commercial.route';
import { ComplianceRoutes } from '@/app/modules/compliance/compliance.route';
import { isRedisConfigured, isRedisReady } from '@/app/lib/redis';

const router = Router();

router.get('/health', (_req, res) => {
  res.status(httpStatus.OK).json({
    success: true,
    statusCode: httpStatus.OK,
    message: 'RegardsGarmentsERP API is healthy',
    data: {
      status: 'UP',
      version: 'v1',
      redis: isRedisConfigured() ? (isRedisReady() ? 'CONNECTED' : 'FALLBACK') : 'DISABLED',
      timestamp: new Date().toISOString(),
    },
  });
});

router.use('/auth', AuthRoutes);
router.use('/dashboard', DashboardRoutes);
router.use('/merchandising', MerchandisingRoutes);
router.use('/merchandising', MerchandisingExtRoutes);
router.use('/inventory', InventoryRoutes);
router.use('/production', ProductionRoutes);
router.use('/production', ProductionExtRoutes);
router.use('/quality', QualityRoutes);
router.use('/subcontract', SubcontractRoutes);
router.use('/planning', PlanningRoutes);
router.use('/commercial', CommercialRoutes);
router.use('/compliance', ComplianceRoutes);
router.use('/payroll', PayrollRoutes);
router.use('/payroll', PayrollExtRoutes);
router.use('/accounting', AccountingRoutes);
router.use('/settings/roles', RolesRoutes);
router.use('/settings', SettingsRoutes);

export default router;
