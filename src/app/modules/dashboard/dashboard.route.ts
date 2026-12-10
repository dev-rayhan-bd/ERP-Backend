import { Router } from 'express';
import httpStatus from 'http-status';
import { auth } from '@/app/middlewares/auth';
import { catchAsync } from '@/app/utils/catchAsync';
import { sendResponse } from '@/app/utils/sendResponse';
import { prisma } from '@/app/lib/prisma';
import { getOrSetCache } from '@/app/lib/redis';
import { QueryBuilder } from '@/app/builder/QueryBuilder';

const router = Router();

router.get(
  '/summary',
  auth(),
  catchAsync(async (_req, res) => {
    const summary = await getOrSetCache('erp:v1:dashboard:summary', 30, async () => {
      const [
        buyersCount,
        stylesCount,
        poCount,
        employeesCount,
        pendingLeavesCount,
        finishingTargetsCount,
        recentPos,
      ] = await Promise.all([
        prisma.buyer.count({ where: { isActive: true } }),
        prisma.style.count({ where: { isActive: true } }),
        prisma.purchaseOrder.count(),
        prisma.employeePayroll.count({ where: { status: 'Active' } }),
        prisma.leaveApplication.count({ where: { status: 'Pending' } }),
        prisma.dailyFinishingTarget.count(),
        prisma.purchaseOrder.findMany({
          take: 5,
          orderBy: { createdAt: 'desc' },
          include: {
            buyer: { select: { name: true, code: true } },
            style: { select: { styleNo: true, productType: true } },
          },
        }),
      ]);

      const poTotals = await prisma.purchaseOrder.aggregate({
        _sum: { orderQty: true },
      });

      return {
        kpis: {
          buyersCount,
          stylesCount,
          poCount,
          totalOrderQty: poTotals._sum.orderQty ?? 0,
          employeesCount,
          pendingLeavesCount,
          finishingTargetsCount,
        },
        recentPos,
      };
    });

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Dashboard summary retrieved',
      data: summary,
    });
  })
);

router.get(
  '/audit-logs',
  auth('SUPERADMIN'),
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['action', 'entity', 'entityId', 'ipAddress'])
      .filter(['action', 'entity', 'userId'])
      .sort(['createdAt', 'action', 'entity'], 'createdAt')
      .paginate(100);

    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.auditLog.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
        include: {
          user: { select: { username: true, email: true, role: true } },
        },
      }),
      prisma.auditLog.count({ where: opts.where }),
    ]);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Audit logs retrieved',
      meta: qb.buildMeta(total),
      data: rows,
    });
  })
);

export const DashboardRoutes = router;
