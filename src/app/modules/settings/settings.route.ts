import { Router } from 'express';
import httpStatus from 'http-status';
import { z } from 'zod';
import { auth } from '@/app/middlewares/auth';
import { validateRequest } from '@/app/middlewares/validateRequest';
import { catchAsync } from '@/app/utils/catchAsync';
import { sendResponse } from '@/app/utils/sendResponse';
import { prisma } from '@/app/lib/prisma';
import { QueryBuilder } from '@/app/builder/QueryBuilder';
import { enqueueAuditLog } from '@/app/lib/queue';

const router = Router();
const adminOnly = auth('SUPERADMIN');
const anyAuth = auth();

const garmentPartSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2),
    useArea: z.enum(['Body', 'Trims', 'Binding']).default('Body'),
    sortingOrder: z.coerce.number().int().default(0),
    knitBillOnPcs: z.boolean().default(false),
    knitProgSizeWise: z.boolean().default(false),
    considerAsRib: z.boolean().default(false),
    isActive: z.boolean().default(true),
  }),
});

const jobSerialSchema = z.object({
  body: z.object({
    company: z.string().trim().default('Regards Fashion Ltd.'),
    pattern1: z.string().trim().default('YY'),
    pattern2: z.string().trim().default('Buyer'),
    pattern3: z.string().trim().default('0001'),
    separator: z.string().trim().default('-'),
    sameForPo: z.boolean().default(true),
  }),
});

const cuttingLimitSchema = z.object({
  body: z.object({
    buyerId: z.string().uuid(),
    buyerName: z.string().trim().min(1),
    itemType: z.string().trim().min(1),
    orderQtyFrom: z.coerce.number().int().min(0),
    orderQtyTo: z.coerce.number().int().min(1),
    excessCutAllowed: z.coerce.number().min(0).default(3),
    shortShipAllowed: z.coerce.number().min(0).default(2),
    requiresMdApproval: z.boolean().default(true),
  }),
});

const approvalGroupSchema = z.object({
  body: z.object({
    groupName: z.string().trim().min(2),
    factoryName: z.string().trim().default('Regards Fashion Ltd.'),
    approvalType: z.string().trim().min(2),
    levelsCount: z.coerce.number().int().min(1).max(10).default(2),
    members: z
      .array(
        z.object({
          levelNumber: z.coerce.number().int().min(1),
          username: z.string().trim().min(1),
          userRole: z.string().trim().min(1),
        })
      )
      .min(1),
  }),
});

// Garment Parts
router.get(
  '/garment-parts',
  anyAuth,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['name', 'useArea'])
      .filter(['useArea', 'isActive'])
      .sort(['sortingOrder', 'name'], 'sortingOrder')
      .paginate(100);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.garmentPart.findMany({ where: opts.where, orderBy: opts.orderBy, skip: opts.skip, take: opts.take }),
      prisma.garmentPart.count({ where: opts.where }),
    ]);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Garment parts retrieved', meta: qb.buildMeta(total), data: rows });
  })
);

router.post(
  '/garment-parts',
  adminOnly,
  validateRequest(garmentPartSchema),
  catchAsync(async (req, res) => {
    const data = await prisma.garmentPart.create({ data: req.body });
    await enqueueAuditLog({ userId: req.user?.userId, action: 'CREATE', entity: 'GarmentPart', entityId: data.id });
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Garment part created', data });
  })
);

router.delete(
  '/garment-parts/:id',
  adminOnly,
  catchAsync(async (req, res) => {
    await prisma.garmentPart.delete({ where: { id: String(req.params.id) } });
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Garment part deleted', data: { id: req.params.id } });
  })
);

// Job Serial Formats
router.get(
  '/job-serial-formats',
  anyAuth,
  catchAsync(async (_req, res) => {
    const rows = await prisma.jobSerialFormat.findMany({ orderBy: { updatedAt: 'desc' } });
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Job serial formats retrieved', data: rows });
  })
);

router.post(
  '/job-serial-formats',
  adminOnly,
  validateRequest(jobSerialSchema),
  catchAsync(async (req, res) => {
    const data = await prisma.jobSerialFormat.create({ data: req.body });
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Job serial format saved', data });
  })
);

// Cutting Limit Sets
router.get(
  '/cutting-limits',
  anyAuth,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['buyerName', 'itemType'])
      .filter(['buyerId', 'requiresMdApproval'])
      .sort(['orderQtyFrom', 'buyerName'], 'orderQtyFrom')
      .paginate(100);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.cuttingLimitSet.findMany({ where: opts.where, orderBy: opts.orderBy, skip: opts.skip, take: opts.take }),
      prisma.cuttingLimitSet.count({ where: opts.where }),
    ]);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Cutting limits retrieved', meta: qb.buildMeta(total), data: rows });
  })
);

router.post(
  '/cutting-limits',
  adminOnly,
  validateRequest(cuttingLimitSchema),
  catchAsync(async (req, res) => {
    const data = await prisma.cuttingLimitSet.create({ data: req.body });
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Cutting limit saved', data });
  })
);

router.delete(
  '/cutting-limits/:id',
  adminOnly,
  catchAsync(async (req, res) => {
    await prisma.cuttingLimitSet.delete({ where: { id: String(req.params.id) } });
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Cutting limit deleted', data: { id: req.params.id } });
  })
);

// Approval Groups
router.get(
  '/approval-groups',
  anyAuth,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['groupName', 'approvalType', 'factoryName'])
      .filter(['approvalType', 'factoryName'])
      .sort(['createdAt', 'groupName'], 'createdAt')
      .paginate(100);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.approvalGroup.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
        include: { members: { orderBy: { levelNumber: 'desc' } } },
      }),
      prisma.approvalGroup.count({ where: opts.where }),
    ]);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Approval groups retrieved', meta: qb.buildMeta(total), data: rows });
  })
);

router.post(
  '/approval-groups',
  auth('SUPERADMIN', 'HR_ADMIN'),
  validateRequest(approvalGroupSchema),
  catchAsync(async (req, res) => {
    const { groupName, factoryName, approvalType, levelsCount, members } = req.body;
    const data = await prisma.approvalGroup.create({
      data: {
        groupName,
        factoryName,
        approvalType,
        levelsCount,
        members: { create: members },
      },
      include: { members: true },
    });
    await enqueueAuditLog({ userId: req.user?.userId, action: 'CREATE', entity: 'ApprovalGroup', entityId: data.id });
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Approval group created', data });
  })
);

router.delete(
  '/approval-groups/:id',
  auth('SUPERADMIN', 'HR_ADMIN'),
  catchAsync(async (req, res) => {
    await prisma.approvalGroup.delete({ where: { id: String(req.params.id) } });
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Approval group deleted', data: { id: req.params.id } });
  })
);

export const SettingsRoutes = router;
