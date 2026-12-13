import { Router } from 'express';
import httpStatus from 'http-status';
import { z } from 'zod';
import { auth } from '@/app/middlewares/auth';
import { validateRequest } from '@/app/middlewares/validateRequest';
import { idempotencyGuard } from '@/app/middlewares/idempotency';
import { catchAsync } from '@/app/utils/catchAsync';
import { sendResponse } from '@/app/utils/sendResponse';
import { prisma } from '@/app/lib/prisma';
import { AppError } from '@/app/errors/AppError';
import { QueryBuilder } from '@/app/builder/QueryBuilder';
import { enqueueAuditLog } from '@/app/lib/queue';

const router = Router();
const prodWrite = auth('PRODUCTION', 'PLANNER');
const prodRead = auth();

const createCuttingTargetSchema = z.object({
  body: z.object({
    tableNo: z.string().trim().min(1),
    buyerName: z.string().trim().min(1),
    styleNo: z.string().trim().min(1),
    poNo: z.string().trim().min(1),
    orderQty: z.coerce.number().int().positive(),
    cutBalance: z.coerce.number().int().min(0).default(0),
    dayTarget: z.coerce.number().int().positive(),
    actualCut: z.coerce.number().int().min(0).default(0),
    status: z.string().trim().default('Running'),
  }),
});

const createGmtHrmSchema = z.object({
  body: z.object({
    empCode: z.string().trim().min(2),
    empName: z.string().trim().min(2),
    designation: z.string().trim().min(1),
    floorName: z.string().trim().min(1),
    lineNo: z.string().trim().min(1),
    operationSkill: z.string().trim().min(1),
    employmentType: z.enum(['Permanent', 'Contractual']).default('Permanent'),
    grossSalary: z.coerce.number().min(0).default(15000),
    status: z.string().trim().default('Active on Line'),
  }),
});

// Daily Cutting Targets (with Cutting Limit Hard-Lock check)
router.get(
  '/cutting-targets',
  prodRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['tableNo', 'buyerName', 'styleNo', 'poNo'])
      .filter(['status', 'buyerName', 'tableNo'])
      .sort(['targetDate', 'dayTarget'], 'targetDate')
      .paginate(100);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.dailyCuttingTarget.findMany({ where: opts.where, orderBy: opts.orderBy, skip: opts.skip, take: opts.take }),
      prisma.dailyCuttingTarget.count({ where: opts.where }),
    ]);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Cutting targets retrieved', meta: qb.buildMeta(total), data: rows });
  })
);

router.post(
  '/cutting-targets',
  prodWrite,
  idempotencyGuard(),
  validateRequest(createCuttingTargetSchema),
  catchAsync(async (req, res) => {
    const { buyerName, orderQty, actualCut } = req.body;
    const limitRule = await prisma.cuttingLimitSet.findFirst({
      where: {
        buyerName: { equals: buyerName, mode: 'insensitive' },
        orderQtyFrom: { lte: orderQty },
        orderQtyTo: { gte: orderQty },
      },
    });

    if (limitRule && req.user?.role !== 'SUPERADMIN') {
      const maxAllowed = Math.floor(orderQty * (1 + limitRule.excessCutAllowed / 100));
      if (actualCut > maxAllowed) {
        throw new AppError(
          httpStatus.FORBIDDEN,
          `Cutting Hard-Lock: Actual cut (${actualCut}) exceeds ${limitRule.excessCutAllowed}% tolerance (${maxAllowed} pcs). MD/SuperAdmin override required.`
        );
      }
    }

    const data = await prisma.dailyCuttingTarget.create({ data: req.body });
    await enqueueAuditLog({ userId: req.user?.userId, action: 'CREATE', entity: 'DailyCuttingTarget', entityId: data.id });
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Cutting target saved', data });
  })
);

// GMT Employee Roster Bridge
router.get(
  '/gmt-hrm',
  prodRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['empCode', 'empName', 'designation', 'lineNo', 'operationSkill'])
      .filter(['floorName', 'lineNo', 'employmentType', 'status'])
      .sort(['createdAt', 'empCode'], 'createdAt')
      .paginate(100);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.lineEmployeeAssignment.findMany({ where: opts.where, orderBy: opts.orderBy, skip: opts.skip, take: opts.take }),
      prisma.lineEmployeeAssignment.count({ where: opts.where }),
    ]);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'GMT roster bridge retrieved', meta: qb.buildMeta(total), data: rows });
  })
);

router.post(
  '/gmt-hrm',
  prodWrite,
  validateRequest(createGmtHrmSchema),
  catchAsync(async (req, res) => {
    const data = await prisma.lineEmployeeAssignment.create({ data: req.body });
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Employee assigned to line', data });
  })
);

// Sewing Efficiency Report
router.get(
  '/efficiency',
  prodRead,
  catchAsync(async (_req, res) => {
    const targets = await prisma.dailySewingTarget.findMany({
      include: {
        line: true,
        purchaseOrder: { include: { style: { select: { smv: true, targetCm: true } } } },
        hourlyOutputs: true,
      },
      orderBy: { targetDate: 'desc' },
      take: 50,
    });

    const report = targets.map((t) => {
      const actualOutput = t.hourlyOutputs.reduce((s, h) => s + h.actualOutput, 0);
      const smv = t.purchaseOrder.style.smv || 5.0;
      const manpower = t.operatorsCount + t.helpersCount;
      const availMin = Math.round(manpower * t.targetHours * 60);
      const earnMin = Math.round(actualOutput * smv);
      const lostMin = Math.max(0, availMin - earnMin);
      const achievedEffi = availMin > 0 ? Number(((earnMin / availMin) * 100).toFixed(1)) : 0;
      const cmEarned = Number(((actualOutput / 12) * (t.purchaseOrder.style.targetCm || 10)).toFixed(2));

      return {
        id: t.id,
        line: t.line.lineNumber,
        avgSmv: smv,
        manpower: `${manpower} (${t.operatorsCount}+${t.helpersCount})`,
        targetQty: t.totalDailyTarget,
        actualOutput,
        availMin,
        earnMin,
        lostMin,
        targetEffiPct: t.targetEfficiencyPct,
        achievedEffiPct: achievedEffi,
        cmEarned,
      };
    });

    sendResponse(res, { statusCode: httpStatus.OK, message: 'Sewing efficiency report computed', data: report });
  })
);

export const ProductionExtRoutes = router;
