import { Router } from 'express';
import httpStatus from 'http-status';
import { z } from 'zod';
import { auth } from '@/app/middlewares/auth';
import { validateRequest } from '@/app/middlewares/validateRequest';
import { idempotencyGuard } from '@/app/middlewares/idempotency';
import { catchAsync } from '@/app/utils/catchAsync';
import { sendResponse } from '@/app/utils/sendResponse';
import {
  parseFormDataJson,
  uploadImageMiddleware,
  uploadImageToStorage,
} from '@/app/utils/fileUpload';
import { prisma } from '@/app/lib/prisma';
import { AppError } from '@/app/errors/AppError';
import { QueryBuilder } from '@/app/builder/QueryBuilder';
import { enqueueAuditLog } from '@/app/lib/queue';

const router = Router();
const merchWrite = auth('MERCHANDISER', 'PLANNER');
const merchRead = auth();

const createBuyingAgentSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2),
    agentType: z.enum(['Foreign', 'Local']).default('Foreign'),
    contactPerson: z.string().trim().optional(),
    phone: z.string().trim().optional(),
    email: z.string().trim().email().optional().or(z.literal('')),
    commissionPct: z.coerce.number().min(0).max(100).default(0),
    isActive: z.boolean().default(true),
  }),
});

const createSizeSchema = z.object({
  body: z.object({
    buyerName: z.string().trim().min(1),
    sortOrder: z.coerce.number().int().min(1).default(1),
    sizeCode: z.string().trim().min(1),
    displayLabel: z.string().trim().min(1),
    inseamOption: z.string().trim().default('Regular'),
    isActive: z.boolean().default(true),
  }),
});

const upsertCostingSchema = z.object({
  body: z.object({
    styleId: z.string().uuid(),
    fobPerDzn: z.coerce.number().min(0),
    fabricCostPerDzn: z.coerce.number().min(0).default(0),
    trimsCostPerDzn: z.coerce.number().min(0).default(0),
    printEmbCost: z.coerce.number().min(0).default(0),
    washCost: z.coerce.number().min(0).default(0),
    cmCostPerDzn: z.coerce.number().min(0).default(0),
    commercialTestCost: z.coerce.number().min(0).default(0),
    freightCost: z.coerce.number().min(0).default(0),
    commissionPct: z.coerce.number().min(0).max(100).default(0),
  }),
});

const uploadStyleSchema = z.object({
  body: z.object({
    buyerId: z.string().uuid(),
    styleNo: z.string().trim().min(2),
    description: z.string().trim().optional(),
    productType: z.string().trim().min(2),
    season: z.string().trim().min(2),
    department: z.string().trim().optional(),
    smv: z.coerce.number().min(0).default(0),
    fobPrice: z.coerce.number().min(0).default(0),
  }),
});

// Buying Agents
router.get(
  '/buying-agents',
  merchRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['name', 'contactPerson', 'email'])
      .filter(['agentType', 'isActive'])
      .sort(['createdAt', 'name', 'commissionPct'], 'createdAt')
      .paginate(100);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.buyingAgent.findMany({ where: opts.where, orderBy: opts.orderBy, skip: opts.skip, take: opts.take }),
      prisma.buyingAgent.count({ where: opts.where }),
    ]);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Buying agents retrieved', meta: qb.buildMeta(total), data: rows });
  })
);

router.post(
  '/buying-agents',
  merchWrite,
  idempotencyGuard(),
  validateRequest(createBuyingAgentSchema),
  catchAsync(async (req, res) => {
    const data = await prisma.buyingAgent.create({ data: req.body });
    await enqueueAuditLog({ userId: req.user?.userId, action: 'CREATE', entity: 'BuyingAgent', entityId: data.id });
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Buying agent created', data });
  })
);

// Size Library
router.get(
  '/sizes',
  merchRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['buyerName', 'sizeCode', 'displayLabel'])
      .filter(['buyerName', 'isActive'])
      .sort(['sortOrder', 'sizeCode'], 'sortOrder')
      .paginate(100);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.sizeLibrary.findMany({ where: opts.where, orderBy: opts.orderBy, skip: opts.skip, take: opts.take }),
      prisma.sizeLibrary.count({ where: opts.where }),
    ]);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Sizes retrieved', meta: qb.buildMeta(total), data: rows });
  })
);

router.post(
  '/sizes',
  merchWrite,
  validateRequest(createSizeSchema),
  catchAsync(async (req, res) => {
    const data = await prisma.sizeLibrary.create({ data: req.body });
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Size definition added', data });
  })
);

// 18-Column Pre-Costing
router.get(
  '/costings',
  merchRead,
  catchAsync(async (_req, res) => {
    const rows = await prisma.styleCosting.findMany({ orderBy: { updatedAt: 'desc' } });
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Costings retrieved', data: rows });
  })
);

router.post(
  '/costings',
  merchWrite,
  idempotencyGuard(),
  validateRequest(upsertCostingSchema),
  catchAsync(async (req, res) => {
    const b = req.body;
    const commissionAmt = (b.fobPerDzn * b.commissionPct) / 100;
    const totalCost = Number(
      (
        b.fabricCostPerDzn +
        b.trimsCostPerDzn +
        b.printEmbCost +
        b.washCost +
        b.cmCostPerDzn +
        b.commercialTestCost +
        b.freightCost +
        commissionAmt
      ).toFixed(2)
    );
    const netProfit = Number((b.fobPerDzn - totalCost).toFixed(2));
    const profitPct = b.fobPerDzn > 0 ? Number(((netProfit / b.fobPerDzn) * 100).toFixed(2)) : 0;

    const data = await prisma.styleCosting.upsert({
      where: { styleId: b.styleId },
      update: { ...b, totalCost, netProfit, profitPct },
      create: { ...b, totalCost, netProfit, profitPct },
    });

    sendResponse(res, { statusCode: httpStatus.OK, message: 'Pre-costing calculated & saved', data });
  })
);

// Multipart Form-Data Style Creation (field: `image` + `data`: JSON) -> AWS S3 or Cloudinary
router.post(
  '/styles/upload',
  merchWrite,
  uploadImageMiddleware,
  parseFormDataJson,
  validateRequest(uploadStyleSchema),
  catchAsync(async (req, res) => {
    let imageUrl: string | undefined;
    if (req.file) {
      const uploaded = await uploadImageToStorage(req.file, 'regards-erp/styles');
      imageUrl = uploaded.url;
    }

    const style = await prisma.style.create({
      data: {
        ...req.body,
        ...(imageUrl ? { imageUrl } : {}),
      },
      include: { buyer: true },
    });

    await enqueueAuditLog({ userId: req.user?.userId, action: 'CREATE_WITH_IMAGE', entity: 'Style', entityId: style.id });
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Style created with tech-pack image', data: style });
  })
);

// Multi-Piece Set Breakdown
router.get(
  '/set-breakdowns',
  merchRead,
  catchAsync(async (_req, res) => {
    const rows = await prisma.styleSetBreakdown.findMany({
      include: { parentStyle: { include: { buyer: true } } },
    });
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Set breakdowns retrieved', data: rows });
  })
);

const createSetBreakdownSchema = z.object({
  body: z.object({
    parentStyleNo: z.string().trim().min(2),
    componentStyleNo: z.string().trim().min(2),
    componentColor: z.string().trim().optional(),
    componentRatio: z.coerce.number().int().min(1).default(1),
  }),
});

router.post(
  '/set-breakdowns',
  merchWrite,
  validateRequest(createSetBreakdownSchema),
  catchAsync(async (req, res) => {
    const style = await prisma.style.findFirst({ where: { styleNo: req.body.parentStyleNo } });
    if (!style) {
      throw new AppError(httpStatus.NOT_FOUND, `Parent style '${req.body.parentStyleNo}' not found`);
    }
    const data = await prisma.styleSetBreakdown.create({
      data: {
        parentStyleId: style.id,
        componentStyleNo: req.body.componentStyleNo,
        componentColor: req.body.componentColor,
        componentRatio: req.body.componentRatio,
      },
      include: { parentStyle: { include: { buyer: true } } },
    });
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Set breakdown added', data });
  })
);

export const MerchandisingExtRoutes = router;
