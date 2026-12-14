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
import { getOrSetCache, invalidateCachePrefix } from '@/app/lib/redis';
import { enqueueAuditLog } from '@/app/lib/queue';

const router = Router();
const accWrite = auth('SUPERADMIN', 'HR_ADMIN');
const accRead = auth();

const createAccountSchema = z.object({
  body: z.object({
    code: z.string().trim().min(2).max(20),
    name: z.string().trim().min(2).max(120),
    accountType: z.enum(['Asset', 'Liability', 'Income', 'Expense']),
    subGroup: z.string().trim().min(2),
    openingBalance: z.coerce.number().default(0),
  }),
});

const createVoucherSchema = z.object({
  body: z.object({
    voucherType: z.enum(['Payment', 'Receipt', 'Journal', 'Contra']),
    accountId: z.string().uuid(),
    contraAccount: z.string().trim().min(2),
    partyType: z.string().trim().optional(),
    partyName: z.string().trim().optional(),
    referenceNo: z.string().trim().optional(),
    amount: z.coerce.number().positive(),
    narration: z.string().trim().min(2),
  }),
});

const createExportLcSchema = z.object({
  body: z.object({
    lcNo: z.string().trim().min(2),
    invoiceNo: z.string().trim().min(2),
    buyerName: z.string().trim().min(1),
    poNo: z.string().trim().min(1),
    lcValue: z.coerce.number().positive(),
    maturityDate: z.coerce.date(),
    bankName: z.string().trim().min(2),
  }),
});

const realizeLcSchema = z.object({
  body: z.object({
    amountUsd: z.coerce.number().positive(),
  }),
});

router.get(
  '/overview',
  accRead,
  catchAsync(async (_req, res) => {
    const overview = await getOrSetCache('erp:v1:accounting:overview', 30, async () => {
      const [accounts, recentVouchers, pos, lcs, wos, salaryRuns] = await Promise.all([
        prisma.chartOfAccount.findMany({
          orderBy: { code: 'asc' },
          include: { vouchers: { select: { amount: true, drCr: true } } },
        }),
        prisma.accountingVoucher.findMany({
          take: 10,
          orderBy: { voucherDate: 'desc' },
          include: { account: { select: { id: true, code: true, name: true, accountType: true } } },
        }),
        prisma.purchaseOrder.findMany({ select: { orderQty: true, unitPrice: true } }),
        prisma.exportLc.findMany({ select: { lcValue: true, realizedAmount: true } }),
        prisma.workOrder.findMany({ select: { totalAmount: true } }),
        prisma.salaryRun.findMany({ select: { netPayable: true, status: true } }),
      ]);

      const totalOrderFobUsd = pos.reduce((s, p) => s + p.orderQty * p.unitPrice, 0);
      const totalLcValueUsd = lcs.reduce((s, l) => s + l.lcValue, 0);
      const totalLcRealizedUsd = lcs.reduce((s, l) => s + l.realizedAmount, 0);
      const totalWoPayableUsd = wos.reduce((s, w) => s + w.totalAmount, 0);
      const monthlySalaryLiabilityBdt = salaryRuns.reduce((s, r) => s + r.netPayable, 0);
      const paidPayrollTotalBdt = salaryRuns
        .filter((r) => r.status === 'Paid')
        .reduce((s, r) => s + r.netPayable, 0);

      return {
        accounts,
        recentVouchers,
        totalOrderFobUsd,
        totalLcValueUsd,
        totalLcRealizedUsd,
        totalWoPayableUsd,
        monthlySalaryLiabilityBdt,
        paidPayrollTotalBdt,
      };
    });

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Accounting overview retrieved',
      data: overview,
    });
  })
);

router.get(
  '/accounts',
  accRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['code', 'name', 'subGroup'])
      .filter(['accountType'])
      .sort(['code', 'name'], 'code')
      .paginate(200);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.chartOfAccount.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
        include: { vouchers: { select: { amount: true, drCr: true } } },
      }),
      prisma.chartOfAccount.count({ where: opts.where }),
    ]);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Chart of accounts retrieved',
      meta: qb.buildMeta(total),
      data: rows,
    });
  })
);

router.post(
  '/accounts',
  accWrite,
  idempotencyGuard(),
  validateRequest(createAccountSchema),
  catchAsync(async (req, res) => {
    const data = await prisma.chartOfAccount.create({
      data: req.body,
      include: { vouchers: { select: { amount: true, drCr: true } } },
    });
    await Promise.all([
      invalidateCachePrefix('erp:v1:accounting:'),
      enqueueAuditLog({ userId: req.user?.userId, action: 'CREATE', entity: 'ChartOfAccount', entityId: data.id }),
    ]);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Ledger head created', data });
  })
);

router.get(
  '/vouchers',
  accRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['voucherNo', 'partyName', 'referenceNo', 'narration', 'contraAccount'])
      .filter(['voucherType', 'status', 'accountId'])
      .sort(['voucherDate', 'createdAt', 'amount'], 'voucherDate')
      .paginate(100);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.accountingVoucher.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
        include: { account: { select: { id: true, code: true, name: true, accountType: true } } },
      }),
      prisma.accountingVoucher.count({ where: opts.where }),
    ]);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Vouchers retrieved',
      meta: qb.buildMeta(total),
      data: rows,
    });
  })
);

router.post(
  '/vouchers',
  accWrite,
  idempotencyGuard(),
  validateRequest(createVoucherSchema),
  catchAsync(async (req, res) => {
    const b = req.body;
    const prefix = b.voucherType === 'Receipt' ? 'RV' : b.voucherType === 'Payment' ? 'PV' : b.voucherType === 'Journal' ? 'JV' : 'CV';
    const voucherNo = `${prefix}-${Date.now().toString().slice(-6)}`;
    const drCr = b.voucherType === 'Receipt' ? 'Cr' : 'Dr';

    const data = await prisma.accountingVoucher.create({
      data: {
        ...b,
        voucherNo,
        drCr,
      },
      include: { account: { select: { id: true, code: true, name: true, accountType: true } } },
    });

    await Promise.all([
      invalidateCachePrefix('erp:v1:accounting:'),
      enqueueAuditLog({ userId: req.user?.userId, action: 'CREATE', entity: 'AccountingVoucher', entityId: data.id }),
    ]);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Voucher posted', data });
  })
);

router.get(
  '/export-lcs',
  accRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['lcNo', 'invoiceNo', 'buyerName', 'poNo', 'bankName'])
      .filter(['status', 'buyerName'])
      .sort(['maturityDate', 'createdAt'], 'createdAt')
      .paginate(100);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.exportLc.findMany({ where: opts.where, orderBy: opts.orderBy, skip: opts.skip, take: opts.take }),
      prisma.exportLc.count({ where: opts.where }),
    ]);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Export L/Cs retrieved',
      meta: qb.buildMeta(total),
      data: rows,
    });
  })
);

router.post(
  '/export-lcs',
  accWrite,
  idempotencyGuard(),
  validateRequest(createExportLcSchema),
  catchAsync(async (req, res) => {
    const data = await prisma.exportLc.create({ data: req.body });
    await Promise.all([
      invalidateCachePrefix('erp:v1:accounting:'),
      enqueueAuditLog({ userId: req.user?.userId, action: 'CREATE', entity: 'ExportLc', entityId: data.id }),
    ]);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Export L/C registered', data });
  })
);

router.post(
  '/export-lcs/:id/realize',
  accWrite,
  idempotencyGuard(),
  validateRequest(realizeLcSchema),
  catchAsync(async (req, res) => {
    const id = String(req.params.id);
    const amountUsd = Number(req.body.amountUsd);

    const updated = await prisma.$transaction(async (tx) => {
      const lc = await tx.exportLc.findUnique({ where: { id } });
      if (!lc) throw new AppError(httpStatus.NOT_FOUND, 'Export L/C not found');

      const nextRealized = lc.realizedAmount + amountUsd;
      if (nextRealized > lc.lcValue) {
        throw new AppError(httpStatus.BAD_REQUEST, `Realization exceeds L/C value ($${lc.lcValue})`);
      }

      const nextStatus = nextRealized >= lc.lcValue ? 'Realized' : 'Partial';
      const updatedLc = await tx.exportLc.update({
        where: { id },
        data: { realizedAmount: nextRealized, status: nextStatus },
      });

      const incomeAcc = await tx.chartOfAccount.findFirst({ where: { accountType: 'Income' } });
      if (incomeAcc) {
        await tx.accountingVoucher.create({
          data: {
            voucherNo: `RV-${Date.now().toString().slice(-6)}`,
            voucherType: 'Receipt',
            accountId: incomeAcc.id,
            contraAccount: lc.bankName,
            partyType: 'Buyer',
            partyName: lc.buyerName,
            referenceNo: lc.lcNo,
            amount: Math.round(amountUsd * 120),
            drCr: 'Cr',
            narration: `Export L/C realization against ${lc.lcNo} ($${amountUsd})`,
          },
        });
      }

      return updatedLc;
    });

    await Promise.all([
      invalidateCachePrefix('erp:v1:accounting:'),
      enqueueAuditLog({
        userId: req.user?.userId,
        action: 'REALIZE_LC',
        entity: 'ExportLc',
        entityId: id,
        metadata: { amountUsd },
      }),
    ]);

    sendResponse(res, { statusCode: httpStatus.OK, message: 'Export L/C payment realized', data: updated });
  })
);

export const AccountingRoutes = router;
