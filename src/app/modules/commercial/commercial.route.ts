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

const router = Router();
const commWrite = auth('MERCHANDISER', 'PLANNER');
const commRead = auth();

const createBtbLcSchema = z.object({
  body: z.object({
    btbLcNo: z.string().trim().min(2),
    masterExportLc: z.string().trim().min(2),
    supplierName: z.string().trim().min(2),
    category: z.enum(['Fabric', 'Yarn', 'Accessories']).default('Fabric'),
    valueUsd: z.coerce.number().positive(),
    maturityDate: z.coerce.date(),
    issuingBank: z.string().trim().min(2),
    status: z.enum(['Open', 'Matured', 'Settled']).default('Open'),
  }),
});

const updateBtbLcSchema = z.object({
  body: createBtbLcSchema.shape.body.partial(),
});

const createShipmentSchema = z.object({
  body: z.object({
    poNo: z.string().trim().min(1),
    buyerName: z.string().trim().min(1),
    styleNo: z.string().trim().min(1),
    invoiceNo: z.string().trim().min(2),
    exFactoryDate: z.coerce.date(),
    mode: z.enum(['Sea', 'Air']).default('Sea'),
    cartons: z.coerce.number().int().positive(),
    shippedPcs: z.coerce.number().int().positive(),
    fobUsd: z.coerce.number().min(0),
    blAwbNo: z.string().trim().optional(),
    destinationPort: z.string().trim().min(2),
    status: z.enum(['Booked', 'On Board', 'Delivered']).default('Booked'),
  }),
});

const updateShipmentSchema = z.object({
  body: createShipmentSchema.shape.body.partial(),
});

// BTB L/C
router.get(
  '/btb-lcs',
  commRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['btbLcNo', 'masterExportLc', 'supplierName', 'issuingBank'])
      .filter(['category', 'status'])
      .sort(['maturityDate', 'valueUsd', 'createdAt'], 'createdAt')
      .paginate(100);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.btbLc.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
      }),
      prisma.btbLc.count({ where: opts.where }),
    ]);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'BTB L/Cs retrieved',
      meta: qb.buildMeta(total),
      data: rows,
    });
  })
);

router.post(
  '/btb-lcs',
  commWrite,
  idempotencyGuard(),
  validateRequest(createBtbLcSchema),
  catchAsync(async (req, res) => {
    const data = await prisma.btbLc.create({ data: req.body });
    await enqueueAuditLog({
      userId: req.user?.userId,
      action: 'CREATE',
      entity: 'BtbLc',
      entityId: data.id,
    });
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'BTB L/C opened', data });
  })
);

router.patch(
  '/btb-lcs/:id',
  commWrite,
  validateRequest(updateBtbLcSchema),
  catchAsync(async (req, res) => {
    const id = String(req.params.id);
    const data = await prisma.btbLc.update({ where: { id }, data: req.body });
    await enqueueAuditLog({
      userId: req.user?.userId,
      action: 'UPDATE',
      entity: 'BtbLc',
      entityId: id,
    });
    sendResponse(res, { statusCode: httpStatus.OK, message: 'BTB L/C updated', data });
  })
);

// Shipments
router.get(
  '/shipments',
  commRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['shipmentNo', 'poNo', 'buyerName', 'styleNo', 'invoiceNo', 'blAwbNo', 'destinationPort'])
      .filter(['mode', 'status', 'buyerName'])
      .sort(['exFactoryDate', 'fobUsd', 'createdAt'], 'exFactoryDate')
      .paginate(100);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.exportShipment.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
      }),
      prisma.exportShipment.count({ where: opts.where }),
    ]);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Export shipments retrieved',
      meta: qb.buildMeta(total),
      data: rows,
    });
  })
);

router.post(
  '/shipments',
  commWrite,
  idempotencyGuard(),
  validateRequest(createShipmentSchema),
  catchAsync(async (req, res) => {
    const shipmentNo = `SHP-${Date.now().toString().slice(-6)}`;
    const data = await prisma.exportShipment.create({
      data: { ...req.body, shipmentNo },
    });
    await enqueueAuditLog({
      userId: req.user?.userId,
      action: 'CREATE',
      entity: 'ExportShipment',
      entityId: data.id,
    });
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Shipment booked', data });
  })
);

router.patch(
  '/shipments/:id',
  commWrite,
  validateRequest(updateShipmentSchema),
  catchAsync(async (req, res) => {
    const id = String(req.params.id);
    const data = await prisma.exportShipment.update({ where: { id }, data: req.body });
    await enqueueAuditLog({
      userId: req.user?.userId,
      action: 'UPDATE',
      entity: 'ExportShipment',
      entityId: id,
    });
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Shipment updated', data });
  })
);

export const CommercialRoutes = router;
