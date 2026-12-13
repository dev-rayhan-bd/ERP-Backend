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
const planWrite = auth('PLANNER', 'MERCHANDISER');
const planRead = auth();

const createTnaSchema = z.object({
  body: z.object({
    factoryName: z.string().trim().default('Regards Fashion Ltd.'),
    buyerName: z.string().trim().min(1),
    jobNumber: z.string().trim().min(1),
    poNo: z.string().trim().min(1),
    styleNo: z.string().trim().min(1),
    orderQty: z.coerce.number().int().positive(),
    delMonth: z.string().trim().min(1),
    shipmentDate: z.coerce.date(),
    taskName: z.string().trim().min(2),
    planDate: z.coerce.date(),
    actualDate: z.coerce.date().optional(),
    askingDate: z.coerce.date().optional(),
    d2g: z.coerce.number().int().default(0),
    cfCode: z.string().trim().optional(),
    comment: z.string().trim().optional(),
    notes: z.string().trim().optional(),
    status: z.enum(['Pending', 'In Progress', 'Completed']).default('Pending'),
  }),
});

const updateTnaSchema = z.object({
  body: z.object({
    actualDate: z.coerce.date().optional(),
    askingDate: z.coerce.date().optional(),
    notes: z.string().trim().optional(),
    comment: z.string().trim().optional(),
    status: z.enum(['Pending', 'In Progress', 'Completed']).optional(),
  }),
});

router.get(
  '/tna',
  planRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['buyerName', 'jobNumber', 'poNo', 'styleNo', 'taskName', 'comment'])
      .filter(['factoryName', 'buyerName', 'status', 'escalatedToMd'])
      .sort(['planDate', 'shipmentDate', 'createdAt'], 'planDate')
      .paginate(100);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.tnaSchedule.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
      }),
      prisma.tnaSchedule.count({ where: opts.where }),
    ]);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'TNA schedules retrieved',
      meta: qb.buildMeta(total),
      data: rows,
    });
  })
);

router.post(
  '/tna',
  planWrite,
  idempotencyGuard(),
  validateRequest(createTnaSchema),
  catchAsync(async (req, res) => {
    const data = await prisma.tnaSchedule.create({
      data: {
        ...req.body,
        changedBy: req.user?.username,
      },
    });
    await enqueueAuditLog({
      userId: req.user?.userId,
      action: 'CREATE',
      entity: 'TnaSchedule',
      entityId: data.id,
    });
    sendResponse(res, {
      statusCode: httpStatus.CREATED,
      message: 'TNA milestone created',
      data,
    });
  })
);

router.patch(
  '/tna/:id',
  planWrite,
  validateRequest(updateTnaSchema),
  catchAsync(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.tnaSchedule.findUnique({ where: { id } });
    if (!existing) throw new AppError(httpStatus.NOT_FOUND, 'TNA milestone not found');

    const data = await prisma.tnaSchedule.update({
      where: { id },
      data: {
        ...req.body,
        changedBy: req.user?.username,
      },
    });

    await enqueueAuditLog({
      userId: req.user?.userId,
      action: 'UPDATE',
      entity: 'TnaSchedule',
      entityId: id,
    });

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'TNA milestone updated',
      data,
    });
  })
);

router.get(
  '/missing-dates',
  planRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['buyerName', 'jobNumber', 'poNo', 'taskName'])
      .filter(['buyerName', 'escalatedToMd'])
      .sort(['planDate', 'shipmentDate'], 'planDate')
      .paginate(100);
    const opts = qb.build();
    const now = new Date();

    const where = {
      ...opts.where,
      actualDate: null,
      planDate: { lt: now },
      status: { not: 'Completed' },
    };

    const [rows, total] = await Promise.all([
      prisma.tnaSchedule.findMany({
        where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
      }),
      prisma.tnaSchedule.count({ where }),
    ]);

    const enriched = rows.map((r) => ({
      ...r,
      delayDays: Math.max(
        1,
        Math.ceil((now.getTime() - r.planDate.getTime()) / (1000 * 60 * 60 * 24))
      ),
    }));

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Missing actual date delays retrieved',
      meta: qb.buildMeta(total),
      data: enriched,
    });
  })
);

router.post(
  '/tna/:id/escalate',
  planWrite,
  idempotencyGuard(),
  catchAsync(async (req, res) => {
    const id = String(req.params.id);
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.tnaSchedule.findUnique({ where: { id } });
      if (!existing) throw new AppError(httpStatus.NOT_FOUND, 'TNA milestone not found');
      return tx.tnaSchedule.update({
        where: { id },
        data: { escalatedToMd: true, changedBy: req.user?.username },
      });
    });

    await enqueueAuditLog({
      userId: req.user?.userId,
      action: 'ESCALATE_TO_MD',
      entity: 'TnaSchedule',
      entityId: id,
    });

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Milestone escalated to Managing Director',
      data: updated,
    });
  })
);

export const PlanningRoutes = router;
