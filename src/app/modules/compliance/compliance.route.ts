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
import { QueryBuilder } from '@/app/builder/QueryBuilder';
import { enqueueAuditLog } from '@/app/lib/queue';

const router = Router();
const compWrite = auth('PRODUCTION', 'HR_ADMIN');
const compRead = auth();

const createMachineSchema = z.object({
  body: z.object({
    assetTag: z.string().trim().min(2),
    machineType: z.string().trim().min(2),
    machineName: z.string().trim().min(2),
    brandModel: z.string().trim().min(2),
    floorName: z.string().trim().min(1),
    lineNo: z.string().trim().min(1),
    lastServiceDate: z.coerce.date().optional(),
    nextServiceDate: z.coerce.date(),
    status: z.enum(['Operational', 'Under Maintenance', 'Breakdown']).default('Operational'),
  }),
});

const updateMachineSchema = z.object({
  body: createMachineSchema.shape.body.partial(),
});

const createAuditSchema = z.object({
  body: z.object({
    auditCode: z.string().trim().min(2),
    standardName: z.string().trim().min(2),
    auditBody: z.string().trim().min(2),
    auditDate: z.coerce.date(),
    expiryDate: z.coerce.date(),
    gradeScore: z.string().trim().min(1),
    openCaps: z.coerce.number().int().min(0).default(0),
    remarks: z.string().trim().optional(),
    status: z.enum(['Valid', 'Expiring Soon', 'Expired']).default('Valid'),
  }),
});

const updateAuditSchema = z.object({
  body: createAuditSchema.shape.body.partial(),
});

// Machines
router.get(
  '/machines',
  compRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['assetTag', 'machineType', 'machineName', 'brandModel', 'floorName', 'lineNo'])
      .filter(['floorName', 'lineNo', 'machineType', 'status'])
      .sort(['nextServiceDate', 'assetTag', 'createdAt'], 'createdAt')
      .paginate(100);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.machineMaintenance.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
      }),
      prisma.machineMaintenance.count({ where: opts.where }),
    ]);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Machine registry retrieved',
      meta: qb.buildMeta(total),
      data: rows,
    });
  })
);

router.post(
  '/machines',
  compWrite,
  idempotencyGuard(),
  validateRequest(createMachineSchema),
  catchAsync(async (req, res) => {
    const data = await prisma.machineMaintenance.create({ data: req.body });
    await enqueueAuditLog({
      userId: req.user?.userId,
      action: 'CREATE',
      entity: 'MachineMaintenance',
      entityId: data.id,
    });
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Machine registered', data });
  })
);

router.patch(
  '/machines/:id',
  compWrite,
  validateRequest(updateMachineSchema),
  catchAsync(async (req, res) => {
    const id = String(req.params.id);
    const data = await prisma.machineMaintenance.update({ where: { id }, data: req.body });
    await enqueueAuditLog({
      userId: req.user?.userId,
      action: 'UPDATE',
      entity: 'MachineMaintenance',
      entityId: id,
    });
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Machine record updated', data });
  })
);

// Compliance Audits (supports optional multipart `image` + `data` certificate upload -> S3/Cloudinary)
router.get(
  '/audits',
  compRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['auditCode', 'standardName', 'auditBody', 'gradeScore'])
      .filter(['status'])
      .sort(['expiryDate', 'auditDate', 'createdAt'], 'expiryDate')
      .paginate(100);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.complianceAudit.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
      }),
      prisma.complianceAudit.count({ where: opts.where }),
    ]);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Compliance audits retrieved',
      meta: qb.buildMeta(total),
      data: rows,
    });
  })
);

router.post(
  '/audits',
  compWrite,
  idempotencyGuard(),
  uploadImageMiddleware,
  parseFormDataJson,
  validateRequest(createAuditSchema),
  catchAsync(async (req, res) => {
    let certificateUrl: string | undefined;
    if (req.file) {
      const uploaded = await uploadImageToStorage(req.file, 'regards-erp/compliance');
      certificateUrl = uploaded.url;
    }

    const data = await prisma.complianceAudit.create({
      data: {
        ...req.body,
        ...(certificateUrl ? { certificateUrl } : {}),
      },
    });
    await enqueueAuditLog({
      userId: req.user?.userId,
      action: 'CREATE',
      entity: 'ComplianceAudit',
      entityId: data.id,
    });
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Compliance audit saved', data });
  })
);

router.patch(
  '/audits/:id',
  compWrite,
  validateRequest(updateAuditSchema),
  catchAsync(async (req, res) => {
    const id = String(req.params.id);
    const data = await prisma.complianceAudit.update({ where: { id }, data: req.body });
    await enqueueAuditLog({
      userId: req.user?.userId,
      action: 'UPDATE',
      entity: 'ComplianceAudit',
      entityId: id,
    });
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Compliance audit updated', data });
  })
);

export const ComplianceRoutes = router;
