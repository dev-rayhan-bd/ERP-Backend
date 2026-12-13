import { Router } from 'express';
import httpStatus from 'http-status';
import { z } from 'zod';
import { auth } from '@/app/middlewares/auth';
import { validateRequest } from '@/app/middlewares/validateRequest';
import { idempotencyGuard } from '@/app/middlewares/idempotency';
import { catchAsync } from '@/app/utils/catchAsync';
import { sendResponse } from '@/app/utils/sendResponse';
import { prisma } from '@/app/lib/prisma';
import { QueryBuilder } from '@/app/builder/QueryBuilder';
import { enqueueAuditLog } from '@/app/lib/queue';
import { ProductionController } from '@/app/modules/production/production.controller';
import { createRejectionSchema } from '@/app/modules/production/production.validation';

const router = Router();
const qcWrite = auth('PRODUCTION', 'PLANNER');
const qcRead = auth();

const createInspectionSchema = z.object({
  body: z.object({
    qcStage: z.enum(['Cutting', 'Sewing Inline', 'Sewing Endline', 'Finishing']),
    lineNo: z.string().trim().min(1),
    buyerName: z.string().trim().min(1),
    styleNo: z.string().trim().min(1),
    poNo: z.string().trim().min(1),
    checkedQty: z.coerce.number().int().positive(),
    passedQty: z.coerce.number().int().min(0),
    alterQty: z.coerce.number().int().min(0).default(0),
    rejectQty: z.coerce.number().int().min(0).default(0),
    defectsCount: z.coerce.number().int().min(0).default(0),
    topDefect: z.string().trim().optional(),
    inspectorName: z.string().trim().min(2),
  }),
});

router.get(
  '/inspections',
  qcRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['inspectionNo', 'lineNo', 'buyerName', 'styleNo', 'poNo', 'inspectorName'])
      .filter(['qcStage', 'aqlResult', 'lineNo'])
      .sort(['inspectedAt', 'dhuPct'], 'inspectedAt')
      .paginate(100);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.qcInspection.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
      }),
      prisma.qcInspection.count({ where: opts.where }),
    ]);
    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'QC inspections retrieved',
      meta: qb.buildMeta(total),
      data: rows,
    });
  })
);

router.post(
  '/inspections',
  qcWrite,
  idempotencyGuard(),
  validateRequest(createInspectionSchema),
  catchAsync(async (req, res) => {
    const { checkedQty, defectsCount } = req.body;
    const dhuPct = Number(((defectsCount / checkedQty) * 100).toFixed(2));
    const aqlResult = dhuPct <= 4.0 ? 'PASS' : 'FAIL';
    const inspectionNo = `QC-${Date.now().toString().slice(-6)}`;

    const data = await prisma.qcInspection.create({
      data: {
        ...req.body,
        inspectionNo,
        dhuPct,
        aqlResult,
      },
    });

    await enqueueAuditLog({
      userId: req.user?.userId,
      action: 'CREATE',
      entity: 'QcInspection',
      entityId: data.id,
      metadata: { dhuPct, aqlResult },
    });

    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'QC inspection recorded', data });
  })
);

router.get('/rejections', qcRead, ProductionController.listRejections);
router.post(
  '/rejections',
  qcWrite,
  idempotencyGuard(),
  validateRequest(createRejectionSchema),
  ProductionController.createRejection
);

export const QualityRoutes = router;
