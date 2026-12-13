import { Router } from 'express';
import httpStatus from 'http-status';
import { z } from 'zod';
import { auth } from '@/app/middlewares/auth';
import { validateRequest } from '@/app/middlewares/validateRequest';
import { catchAsync } from '@/app/utils/catchAsync';
import { sendResponse } from '@/app/utils/sendResponse';
import { prisma } from '@/app/lib/prisma';
import { AppError } from '@/app/errors/AppError';
import { QueryBuilder } from '@/app/builder/QueryBuilder';
import { invalidateCachePrefix } from '@/app/lib/redis';
import { enqueueAuditLog } from '@/app/lib/queue';

const router = Router();
const adminOnly = auth('SUPERADMIN');

const permissionSchema = z.object({
  moduleGroup: z.string().trim().min(1),
  moduleName: z.string().trim().min(1),
  routePath: z.string().trim().min(1),
  canRead: z.boolean().default(true),
  canCreate: z.boolean().default(false),
  canUpdate: z.boolean().default(false),
  canDelete: z.boolean().default(false),
  canApprove: z.boolean().default(false),
});

const createRoleSchema = z.object({
  body: z.object({
    code: z.string().trim().min(2).max(40),
    name: z.string().trim().min(2).max(100),
    description: z.string().trim().optional(),
    color: z.string().trim().optional(),
    permissions: z.array(permissionSchema).default([]),
  }),
});

const updateRoleSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(100).optional(),
    description: z.string().trim().optional(),
    color: z.string().trim().optional(),
    isActive: z.boolean().optional(),
    permissions: z.array(permissionSchema).optional(),
  }),
});

router.get(
  '/',
  auth(),
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['code', 'name', 'description'])
      .filter(['isActive', 'isSystem'])
      .sort(['createdAt', 'code', 'name'], 'createdAt')
      .paginate(50);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.role.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
        include: { permissions: true },
      }),
      prisma.role.count({ where: opts.where }),
    ]);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Dynamic roles retrieved',
      meta: qb.buildMeta(total),
      data: rows,
    });
  })
);

router.post(
  '/',
  adminOnly,
  validateRequest(createRoleSchema),
  catchAsync(async (req, res) => {
    const { code, name, description, color, permissions } = req.body;
    const role = await prisma.role.create({
      data: {
        code: String(code).toUpperCase(),
        name,
        description,
        color,
        permissions: { create: permissions },
      },
      include: { permissions: true },
    });

    await Promise.all([
      invalidateCachePrefix('erp:v1:rbac:'),
      enqueueAuditLog({ userId: req.user?.userId, action: 'CREATE', entity: 'Role', entityId: role.id }),
    ]);

    sendResponse(res, {
      statusCode: httpStatus.CREATED,
      message: 'Role created successfully',
      data: role,
    });
  })
);

router.patch(
  '/:id',
  adminOnly,
  validateRequest(updateRoleSchema),
  catchAsync(async (req, res) => {
    const id = String(req.params.id);
    const { name, description, color, isActive, permissions } = req.body;

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.role.findUnique({ where: { id } });
      if (!existing) throw new AppError(httpStatus.NOT_FOUND, 'Role not found');

      if (Array.isArray(permissions)) {
        await tx.rolePermission.deleteMany({ where: { roleId: id } });
        if (permissions.length > 0) {
          await tx.rolePermission.createMany({
            data: permissions.map((p: z.infer<typeof permissionSchema>) => ({ ...p, roleId: id })),
          });
        }
      }

      return tx.role.update({
        where: { id },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(description !== undefined ? { description } : {}),
          ...(color !== undefined ? { color } : {}),
          ...(isActive !== undefined ? { isActive } : {}),
        },
        include: { permissions: true },
      });
    });

    await Promise.all([
      invalidateCachePrefix('erp:v1:rbac:'),
      enqueueAuditLog({ userId: req.user?.userId, action: 'UPDATE', entity: 'Role', entityId: id }),
    ]);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Role permissions updated',
      data: updated,
    });
  })
);

router.delete(
  '/:id',
  adminOnly,
  catchAsync(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.role.findUnique({ where: { id } });
    if (!existing) throw new AppError(httpStatus.NOT_FOUND, 'Role not found');
    if (existing.isSystem) {
      throw new AppError(httpStatus.FORBIDDEN, 'System Super Admin role cannot be deleted');
    }

    await prisma.role.delete({ where: { id } });
    await Promise.all([
      invalidateCachePrefix('erp:v1:rbac:'),
      enqueueAuditLog({ userId: req.user?.userId, action: 'DELETE', entity: 'Role', entityId: id }),
    ]);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Role deleted',
      data: { id },
    });
  })
);

export const RolesRoutes = router;
