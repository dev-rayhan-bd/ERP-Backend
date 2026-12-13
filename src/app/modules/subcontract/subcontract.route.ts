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
const subWrite = auth('PRODUCTION', 'MERCHANDISER');
const subRead = auth();

const createChallanSchema = z.object({
  body: z.object({
    processType: z.enum(['Garment Wash', 'Screen Print', 'AOP', 'Embroidery']),
    vendorName: z.string().trim().min(2),
    buyerName: z.string().trim().min(1),
    styleNo: z.string().trim().min(1),
    poNo: z.string().trim().min(1),
    colorName: z.string().trim().min(1),
    sentPcs: z.coerce.number().int().positive(),
    ratePerPc: z.coerce.number().min(0).default(0),
    returnDate: z.coerce.date(),
  }),
});

const receiveChallanSchema = z.object({
  body: z.object({
    receivedPcs: z.coerce.number().int().positive(),
  }),
});

router.get(
  '/challans',
  subRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['challanNo', 'vendorName', 'buyerName', 'styleNo', 'poNo'])
      .filter(['processType', 'status'])
      .sort(['createdAt', 'returnDate'], 'createdAt')
      .paginate(100);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.subcontractChallan.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
      }),
      prisma.subcontractChallan.count({ where: opts.where }),
    ]);
    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Subcontract challans retrieved',
      meta: qb.buildMeta(total),
      data: rows,
    });
  })
);

router.post(
  '/challans',
  subWrite,
  idempotencyGuard(),
  validateRequest(createChallanSchema),
  catchAsync(async (req, res) => {
    const challanNo = `CH-${Date.now().toString().slice(-6)}`;
    const data = await prisma.subcontractChallan.create({
      data: { ...req.body, challanNo },
    });
    await enqueueAuditLog({
      userId: req.user?.userId,
      action: 'CREATE',
      entity: 'SubcontractChallan',
      entityId: data.id,
    });
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Subcontract challan issued', data });
  })
);

router.post(
  '/challans/:id/receive',
  subWrite,
  idempotencyGuard(),
  validateRequest(receiveChallanSchema),
  catchAsync(async (req, res) => {
    const id = String(req.params.id);
    const qty = Number(req.body.receivedPcs);

    const updated = await prisma.$transaction(async (tx) => {
      const ch = await tx.subcontractChallan.findUnique({ where: { id } });
      if (!ch) throw new AppError(httpStatus.NOT_FOUND, 'Challan not found');
      const nextReceived = ch.receivedPcs + qty;
      if (nextReceived > ch.sentPcs) {
        throw new AppError(
          httpStatus.BAD_REQUEST,
          `Received quantity (${nextReceived}) cannot exceed sent quantity (${ch.sentPcs})`
        );
      }
      const nextStatus = nextReceived === ch.sentPcs ? 'Closed' : 'Partial';
      return tx.subcontractChallan.update({
        where: { id },
        data: { receivedPcs: nextReceived, status: nextStatus },
      });
    });

    sendResponse(res, { statusCode: httpStatus.OK, message: 'Subcontract return recorded', data: updated });
  })
);

export const SubcontractRoutes = router;
