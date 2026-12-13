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
const storeWrite = auth('MERCHANDISER', 'PRODUCTION', 'PLANNER');
const storeRead = auth();

const createFabricLotSchema = z.object({
  body: z.object({
    itemCode: z.string().trim().min(2),
    dyeLotNo: z.string().trim().min(2),
    buyerName: z.string().trim().min(1),
    styleNo: z.string().trim().min(1),
    fabricType: z.string().trim().min(1),
    yarnCount: z.string().trim().min(1),
    color: z.string().trim().min(1),
    gsm: z.coerce.number().positive(),
    receivedKg: z.coerce.number().min(0),
    reorderKg: z.coerce.number().min(0).default(100),
    rackLocation: z.string().trim().optional(),
  }),
});

const issueStockSchema = z.object({
  body: z.object({
    quantity: z.coerce.number().positive(),
  }),
});

const createTrimsSkuSchema = z.object({
  body: z.object({
    skuCode: z.string().trim().min(2),
    category: z.string().trim().min(1),
    description: z.string().trim().min(1),
    buyerName: z.string().trim().min(1),
    poNo: z.string().trim().min(1),
    uom: z.string().trim().default('Pcs'),
    receivedQty: z.coerce.number().min(0),
    reorderLevel: z.coerce.number().min(0).default(100),
    binLocation: z.string().trim().optional(),
  }),
});

// Fabric Lots
router.get(
  '/fabric-lots',
  storeRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['itemCode', 'dyeLotNo', 'buyerName', 'styleNo', 'fabricType', 'color'])
      .filter(['status', 'buyerName', 'styleNo'])
      .sort(['createdAt', 'itemCode', 'receivedKg'], 'createdAt')
      .paginate(100);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.fabricInventoryLot.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
      }),
      prisma.fabricInventoryLot.count({ where: opts.where }),
    ]);
    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Fabric lots retrieved',
      meta: qb.buildMeta(total),
      data: rows,
    });
  })
);

router.post(
  '/fabric-lots',
  storeWrite,
  idempotencyGuard(),
  validateRequest(createFabricLotSchema),
  catchAsync(async (req, res) => {
    const status = req.body.receivedKg <= req.body.reorderKg ? 'Low Stock' : 'In Stock';
    const data = await prisma.fabricInventoryLot.create({
      data: { ...req.body, status },
    });
    await enqueueAuditLog({
      userId: req.user?.userId,
      action: 'CREATE',
      entity: 'FabricInventoryLot',
      entityId: data.id,
    });
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Fabric lot received', data });
  })
);

router.post(
  '/fabric-lots/:id/issue',
  storeWrite,
  idempotencyGuard(),
  validateRequest(issueStockSchema),
  catchAsync(async (req, res) => {
    const id = String(req.params.id);
    const qty = Number(req.body.quantity);

    const updated = await prisma.$transaction(async (tx) => {
      const lot = await tx.fabricInventoryLot.findUnique({ where: { id } });
      if (!lot) throw new AppError(httpStatus.NOT_FOUND, 'Fabric lot not found');
      const balance = lot.receivedKg - lot.issuedKg;
      if (qty > balance) {
        throw new AppError(httpStatus.BAD_REQUEST, `Insufficient stock. Available balance: ${balance} kg`);
      }
      const nextIssued = lot.issuedKg + qty;
      const nextBalance = lot.receivedKg - nextIssued;
      const nextStatus = nextBalance <= lot.reorderKg ? 'Low Stock' : 'In Stock';

      return tx.fabricInventoryLot.update({
        where: { id },
        data: { issuedKg: nextIssued, status: nextStatus },
      });
    });

    await enqueueAuditLog({
      userId: req.user?.userId,
      action: 'ISSUE_STOCK',
      entity: 'FabricInventoryLot',
      entityId: id,
      metadata: { qty },
    });
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Fabric issued to cutting floor', data: updated });
  })
);

// Trims SKUs
router.get(
  '/trims-skus',
  storeRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['skuCode', 'category', 'description', 'buyerName', 'poNo'])
      .filter(['category', 'status', 'buyerName'])
      .sort(['createdAt', 'skuCode'], 'createdAt')
      .paginate(100);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.trimsInventorySku.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
      }),
      prisma.trimsInventorySku.count({ where: opts.where }),
    ]);
    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Trims SKUs retrieved',
      meta: qb.buildMeta(total),
      data: rows,
    });
  })
);

router.post(
  '/trims-skus',
  storeWrite,
  idempotencyGuard(),
  validateRequest(createTrimsSkuSchema),
  catchAsync(async (req, res) => {
    const status = req.body.receivedQty <= req.body.reorderLevel ? 'Low Stock' : 'In Stock';
    const data = await prisma.trimsInventorySku.create({
      data: { ...req.body, status },
    });
    await enqueueAuditLog({
      userId: req.user?.userId,
      action: 'CREATE',
      entity: 'TrimsInventorySku',
      entityId: data.id,
    });
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Trims SKU saved', data });
  })
);

router.post(
  '/trims-skus/:id/issue',
  storeWrite,
  idempotencyGuard(),
  validateRequest(issueStockSchema),
  catchAsync(async (req, res) => {
    const id = String(req.params.id);
    const qty = Number(req.body.quantity);

    const updated = await prisma.$transaction(async (tx) => {
      const sku = await tx.trimsInventorySku.findUnique({ where: { id } });
      if (!sku) throw new AppError(httpStatus.NOT_FOUND, 'Trims SKU not found');
      const balance = sku.receivedQty - sku.issuedQty;
      if (qty > balance) {
        throw new AppError(httpStatus.BAD_REQUEST, `Insufficient trims stock. Available: ${balance}`);
      }
      const nextIssued = sku.issuedQty + qty;
      const nextBalance = sku.receivedQty - nextIssued;
      const nextStatus = nextBalance <= sku.reorderLevel ? 'Low Stock' : 'In Stock';

      return tx.trimsInventorySku.update({
        where: { id },
        data: { issuedQty: nextIssued, status: nextStatus },
      });
    });

    sendResponse(res, { statusCode: httpStatus.OK, message: 'Trims issued', data: updated });
  })
);

export const InventoryRoutes = router;
