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
import { getOrSetCache, invalidateCachePrefix } from '@/app/lib/redis';
import { enqueueAuditLog } from '@/app/lib/queue';

const router = Router();
const hrWrite = auth('HR_ADMIN');
const hrRead = auth();

const bulkAttendanceSchema = z.object({
  body: z.object({
    records: z
      .array(
        z.object({
          empCode: z.string().trim().min(2),
          attendDate: z.coerce.date(),
          inTime: z.string().trim().optional(),
          outTime: z.string().trim().optional(),
          lateMinutes: z.coerce.number().int().min(0).default(0),
          workingHours: z.coerce.number().min(0).max(24).default(8),
          overtimeHours: z.coerce.number().min(0).max(16).default(0),
          earlyOut: z.boolean().default(false),
          status: z.enum(['P', 'A', 'L', 'W', 'H']).default('P'),
          shiftName: z.string().trim().default('General 8H'),
          remarks: z.string().trim().optional(),
        })
      )
      .min(1)
      .max(1000),
  }),
});

const monthKeySchema = z.object({
  body: z.object({
    monthKey: z.string().regex(/^\d{4}-\d{2}$/, 'monthKey must be YYYY-MM'),
  }),
});

const createTourSchema = z.object({
  body: z.object({
    empCode: z.string().trim().min(2),
    empName: z.string().trim().optional(),
    type: z.string().trim().min(2),
    date: z.string().trim().min(4),
    timeSlot: z.string().trim().min(2),
    destination: z.string().trim().min(2),
    reason: z.string().trim().min(2),
  }),
});

const mediaUploadSchema = z.object({
  body: z.object({
    empCode: z.string().trim().min(2),
    mediaType: z.enum(['photo', 'nominee', 'signature', 'thumb']).default('photo'),
  }),
});

// HR Overview
router.get(
  '/overview',
  hrRead,
  catchAsync(async (_req, res) => {
    const data = await getOrSetCache('erp:v1:payroll:overview', 30, async () => {
      const [employees, attendances, pendingLeaves, budgets, pendingReqs, latestRun] =
        await Promise.all([
          prisma.employeePayroll.findMany(),
          prisma.attendanceRecord.findMany({ take: 200, orderBy: { attendDate: 'desc' } }),
          prisma.leaveApplication.count({ where: { status: 'Pending' } }),
          prisma.manpowerBudget.findMany(),
          prisma.manpowerRequisition.count({ where: { status: 'Pending' } }),
          prisma.salaryRun.findFirst({ orderBy: { monthKey: 'desc' }, select: { monthKey: true } }),
        ]);

      const activeEmps = employees.filter((e) => e.status === 'Active');
      const deptMap = new Map<string, { department: string; count: number; salary: number }>();
      for (const e of activeEmps) {
        const cur = deptMap.get(e.department) || { department: e.department, count: 0, salary: 0 };
        cur.count += 1;
        cur.salary += e.grossSalary;
        deptMap.set(e.department, cur);
      }

      return {
        totalEmployees: employees.length,
        activeEmployees: activeEmps.length,
        staffCount: activeEmps.filter((e) => e.category === 'Staff').length,
        workerCount: activeEmps.filter((e) => e.category !== 'Staff').length,
        monthlyGross: activeEmps.reduce((s, e) => s + e.grossSalary, 0),
        presentCount: attendances.filter((a) => a.status === 'P' || a.status === 'L').length,
        lateCount: attendances.filter((a) => a.status === 'L').length,
        absentCount: attendances.filter((a) => a.status === 'A').length,
        totalOtHours: attendances.reduce((s, a) => s + a.overtimeHours, 0),
        pendingLeaves,
        totalBudget: budgets.reduce((s, b) => s + b.budgetManpower, 0),
        totalExisting: budgets.reduce((s, b) => s + b.existingManpower, 0),
        pendingReqs,
        latestPayrollMonth: latestRun?.monthKey || '2026-11',
        deptSummary: Array.from(deptMap.values()),
      };
    });

    sendResponse(res, { statusCode: httpStatus.OK, message: 'HR overview retrieved', data });
  })
);

// Attendance Excel / CSV Bulk Import (ACID Transaction)
router.post(
  '/attendance/bulk',
  hrWrite,
  idempotencyGuard(),
  validateRequest(bulkAttendanceSchema),
  catchAsync(async (req, res) => {
    const records = req.body.records as z.infer<typeof bulkAttendanceSchema>['body']['records'];
    const empCodes = [...new Set(records.map((r) => r.empCode.toUpperCase()))];

    const employees = await prisma.employeePayroll.findMany({
      where: { empCode: { in: empCodes } },
      select: { id: true, empCode: true },
    });
    const empMap = new Map(employees.map((e) => [e.empCode, e.id]));

    const missing = empCodes.filter((c) => !empMap.has(c));
    if (missing.length > 0) {
      throw new AppError(httpStatus.BAD_REQUEST, `Unknown employee codes in Excel/CSV: ${missing.join(', ')}`);
    }

    const upserted = await prisma.$transaction(
      records.map((r) => {
        const code = r.empCode.toUpperCase();
        const empId = empMap.get(code)!;
        return prisma.attendanceRecord.upsert({
          where: { empCode_attendDate: { empCode: code, attendDate: r.attendDate } },
          update: {
            inTime: r.inTime,
            outTime: r.outTime,
            lateMinutes: r.lateMinutes,
            workingHours: r.workingHours,
            overtimeHours: r.overtimeHours,
            earlyOut: r.earlyOut,
            status: r.status,
            shiftName: r.shiftName,
            remarks: r.remarks,
          },
          create: {
            empId,
            empCode: code,
            attendDate: r.attendDate,
            inTime: r.inTime,
            outTime: r.outTime,
            lateMinutes: r.lateMinutes,
            workingHours: r.workingHours,
            overtimeHours: r.overtimeHours,
            earlyOut: r.earlyOut,
            status: r.status,
            shiftName: r.shiftName,
            remarks: r.remarks,
          },
        });
      })
    );

    await Promise.all([
      invalidateCachePrefix('erp:v1:payroll:'),
      enqueueAuditLog({
        userId: req.user?.userId,
        action: 'BULK_ATTENDANCE_IMPORT',
        entity: 'AttendanceRecord',
        metadata: { count: upserted.length },
      }),
    ]);

    sendResponse(res, {
      statusCode: httpStatus.CREATED,
      message: `Imported ${upserted.length} attendance records`,
      data: { importedCount: upserted.length, records: upserted },
    });
  })
);

// Salary Sheet & Payslips (Bangladesh Labor Law Breakdown)
router.get(
  '/salary-sheet',
  hrRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['empCode', 'empName', 'department'])
      .filter(['monthKey', 'status', 'department'])
      .sort(['empCode', 'netPayable'], 'empCode')
      .paginate(500);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.salaryRun.findMany({ where: opts.where, orderBy: opts.orderBy, skip: opts.skip, take: opts.take }),
      prisma.salaryRun.count({ where: opts.where }),
    ]);
    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Salary sheet retrieved',
      meta: qb.buildMeta(total),
      data: rows,
    });
  })
);

router.post(
  '/salary-sheet/generate',
  hrWrite,
  idempotencyGuard(),
  validateRequest(monthKeySchema),
  catchAsync(async (req, res) => {
    const monthKey = String(req.body.monthKey);
    const activeEmployees = await prisma.employeePayroll.findMany({
      where: { status: 'Active' },
    });

    const runs = await prisma.$transaction(
      activeEmployees.map((emp) => {
        const gross = emp.grossSalary;
        const medicalAllow = 750;
        const conveyanceAllow = 450;
        const foodAllow = 1250;
        const basicSalary = Math.round((gross - (medicalAllow + conveyanceAllow + foodAllow)) / 1.5);
        const houseRent = Math.round(basicSalary * 0.5);
        const otRate = (basicSalary / 208) * 2;
        const otHours = 0;
        const otAmount = Math.round(otHours * otRate);
        const attendanceBonus = emp.category === 'Staff' ? 0 : 800;
        const netPayable = Math.round(gross + otAmount + attendanceBonus);

        return prisma.salaryRun.upsert({
          where: { monthKey_empCode: { monthKey, empCode: emp.empCode } },
          update: {
            empName: emp.empName,
            department: emp.department,
            designation: emp.designation,
            grossSalary: gross,
            basicSalary,
            houseRent,
            medicalAllow,
            conveyanceAllow,
            foodAllow,
            attendanceBonus,
            netPayable,
            payMode: emp.payMode,
          },
          create: {
            monthKey,
            empCode: emp.empCode,
            empName: emp.empName,
            department: emp.department,
            designation: emp.designation,
            grossSalary: gross,
            basicSalary,
            houseRent,
            medicalAllow,
            conveyanceAllow,
            foodAllow,
            attendanceBonus,
            netPayable,
            payMode: emp.payMode,
            status: 'Generated',
          },
        });
      })
    );

    await invalidateCachePrefix('erp:v1:payroll:');
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Salary sheet generated', data: runs });
  })
);

router.post(
  '/salary-sheet/pay',
  hrWrite,
  idempotencyGuard(),
  validateRequest(monthKeySchema),
  catchAsync(async (req, res) => {
    const monthKey = String(req.body.monthKey);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.salaryRun.updateMany({
        where: { monthKey, status: { not: 'Paid' } },
        data: { status: 'Paid' },
      });
      const rows = await tx.salaryRun.findMany({ where: { monthKey } });
      const totalNet = rows.reduce((s, r) => s + r.netPayable, 0);

      const salaryAcc = await tx.chartOfAccount.findFirst({ where: { accountType: 'Expense' } });
      if (salaryAcc && totalNet > 0) {
        await tx.accountingVoucher.create({
          data: {
            voucherNo: `PV-PAY-${monthKey.replace('-', '')}`,
            voucherType: 'Payment',
            accountId: salaryAcc.id,
            contraAccount: 'DBBL Corporate Bank A/C',
            partyType: 'Employee',
            partyName: `Factory Payroll (${monthKey})`,
            referenceNo: monthKey,
            amount: totalNet,
            drCr: 'Dr',
            narration: `Monthly salary disbursement for ${monthKey} (${rows.length} employees)`,
          },
        });
      }
      return rows;
    });

    await Promise.all([
      invalidateCachePrefix('erp:v1:payroll:'),
      invalidateCachePrefix('erp:v1:accounting:'),
      enqueueAuditLog({ userId: req.user?.userId, action: 'PAYROLL_DISBURSE', entity: 'SalaryRun', metadata: { monthKey } }),
    ]);

    sendResponse(res, { statusCode: httpStatus.OK, message: 'Payroll disbursed & posted to Accounting', data: updated });
  })
);

// Tour & Manual Attendance Entries
router.get(
  '/tour-entries',
  hrRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['empCode', 'empName', 'destination', 'reason'])
      .filter(['type', 'status'])
      .sort(['createdAt'], 'createdAt')
      .paginate(100);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.tourEntry.findMany({ where: opts.where, orderBy: opts.orderBy, skip: opts.skip, take: opts.take }),
      prisma.tourEntry.count({ where: opts.where }),
    ]);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Tour entries retrieved', meta: qb.buildMeta(total), data: rows });
  })
);

router.post(
  '/tour-entries',
  hrRead,
  validateRequest(createTourSchema),
  catchAsync(async (req, res) => {
    const code = String(req.body.empCode).toUpperCase();
    const emp = await prisma.employeePayroll.findUnique({ where: { empCode: code }, select: { empName: true } });
    const data = await prisma.tourEntry.create({
      data: {
        ...req.body,
        empCode: code,
        empName: req.body.empName || emp?.empName || code,
      },
    });
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Tour entry submitted', data });
  })
);

// Bulk Biometric & Employee Media Upload (multipart: `image` + `data`)
router.post(
  '/employees/media',
  hrWrite,
  uploadImageMiddleware,
  parseFormDataJson,
  validateRequest(mediaUploadSchema),
  catchAsync(async (req, res) => {
    if (!req.file) {
      throw new AppError(httpStatus.BAD_REQUEST, 'Image file is required');
    }
    const { empCode, mediaType } = req.body;
    const uploaded = await uploadImageToStorage(req.file, `regards-erp/employees/${mediaType}`);

    const data = await prisma.employeeMedia.upsert({
      where: { empCode_mediaType: { empCode: empCode.toUpperCase(), mediaType } },
      update: { fileName: req.file.originalname, url: uploaded.url },
      create: {
        empCode: empCode.toUpperCase(),
        mediaType,
        fileName: req.file.originalname,
        url: uploaded.url,
      },
    });

    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Employee media uploaded', data });
  })
);

export const PayrollExtRoutes = router;
