import { Router } from 'express';
import httpStatus from 'http-status';
import { z } from 'zod';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { auth } from '@/app/middlewares/auth';
import { validateRequest } from '@/app/middlewares/validateRequest';
import { idempotencyGuard } from '@/app/middlewares/idempotency';
import { catchAsync } from '@/app/utils/catchAsync';
import { sendResponse } from '@/app/utils/sendResponse';
import {
  parseFormDataJson,
  uploadMediaOrDocMiddleware,
} from '@/app/utils/fileUpload';
import { prisma } from '@/app/lib/prisma';
import { AppError } from '@/app/errors/AppError';
import { QueryBuilder } from '@/app/builder/QueryBuilder';
import { getOrSetCache, invalidateCachePrefix } from '@/app/lib/redis';
import { enqueueAuditLog, enqueueMediaUpload, getMediaQueueCounts } from '@/app/lib/queue';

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

const bulkEmployeesSchema = z.object({
  body: z.object({
    employees: z
      .array(
        z.object({
          empCode: z.string().trim().min(2),
          empName: z.string().trim().min(2),
          designation: z.string().trim().min(1).default('Worker'),
          department: z.string().trim().min(1).default('Sewing'),
          section: z.string().trim().min(1).default('General'),
          category: z.string().trim().default('Worker'),
          unit: z.string().trim().default('Regards Fashion Ltd.'),
          grossSalary: z.coerce.number().min(0).default(15000),
          proximityCard: z.string().trim().optional(),
          payMode: z.string().trim().default('Bank'),
          phone: z.string().trim().optional(),
          status: z.string().trim().default('Active'),
        })
      )
      .min(1)
      .max(1000),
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

// List Uploaded Employee Media + BullMQ Queue Status (QueryBuilder Search, Filter, Sort, Pagination)
router.get(
  '/employees/media',
  hrRead,
  catchAsync(async (req, res) => {
    const qb = new QueryBuilder(req.query)
      .search(['empCode', 'fileName'])
      .filter(['mediaType'])
      .sort(['createdAt', 'empCode', 'fileName'], 'createdAt')
      .paginate(10);
    const opts = qb.build();

    const [items, total, queueStats] = await Promise.all([
      prisma.employeeMedia.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
      }),
      prisma.employeeMedia.count({ where: opts.where }),
      getMediaQueueCounts(),
    ]);

    sendResponse(res, {
      statusCode: httpStatus.OK,
      message: 'Employee media vault retrieved',
      meta: qb.buildMeta(total),
      data: { items, queueStats },
    });
  })
);

// Bulk Biometric & Employee Media/Document Upload (BullMQ Queued, multipart: `image` + `data`)
router.post(
  '/employees/media',
  hrWrite,
  uploadMediaOrDocMiddleware,
  parseFormDataJson,
  validateRequest(mediaUploadSchema),
  catchAsync(async (req, res) => {
    if (!req.file) {
      throw new AppError(httpStatus.BAD_REQUEST, 'File is required');
    }
    const { empCode, mediaType } = req.body;
    const safeName = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    const tempFilePath = path.join(os.tmpdir(), `regards-media-${crypto.randomUUID()}-${safeName}`);
    await fs.writeFile(tempFilePath, req.file.buffer);

    const result = await enqueueMediaUpload({
      tempFilePath,
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      empCode: empCode.toUpperCase(),
      mediaType,
      userId: req.user?.userId,
    });

    if (result.queued) {
      sendResponse(res, {
        statusCode: httpStatus.ACCEPTED,
        message: 'Employee media queued for BullMQ processing',
        data: {
          id: `job-${result.jobId}`,
          empCode: empCode.toUpperCase(),
          mediaType,
          fileName: req.file.originalname,
          url: '',
          queued: true,
          jobId: result.jobId,
        },
      });
      return;
    }

    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Employee media uploaded', data: result.record });
  })
);

// Bulk Employee Master CSV/Excel Import (ACID Transaction)
router.post(
  '/employees/bulk',
  hrWrite,
  idempotencyGuard(),
  validateRequest(bulkEmployeesSchema),
  catchAsync(async (req, res) => {
    const rows = req.body.employees as z.infer<typeof bulkEmployeesSchema>['body']['employees'];
    const upserted = await prisma.$transaction(
      rows.map((e) => {
        const code = e.empCode.toUpperCase();
        return prisma.employeePayroll.upsert({
          where: { empCode: code },
          update: {
            empName: e.empName,
            designation: e.designation,
            department: e.department,
            section: e.section,
            category: e.category,
            unit: e.unit,
            grossSalary: e.grossSalary,
            ...(e.proximityCard ? { proximityCard: e.proximityCard } : {}),
            payMode: e.payMode,
            ...(e.phone ? { phone: e.phone } : {}),
            status: e.status,
          },
          create: {
            empCode: code,
            empName: e.empName,
            designation: e.designation,
            department: e.department,
            section: e.section,
            category: e.category,
            unit: e.unit,
            grossSalary: e.grossSalary,
            proximityCard: e.proximityCard,
            payMode: e.payMode,
            phone: e.phone,
            status: e.status,
          },
        });
      })
    );

    await Promise.all([
      invalidateCachePrefix('erp:v1:payroll:'),
      enqueueAuditLog({
        userId: req.user?.userId,
        action: 'BULK_EMPLOYEE_IMPORT',
        entity: 'EmployeePayroll',
        metadata: { count: upserted.length },
      }),
    ]);

    sendResponse(res, {
      statusCode: httpStatus.CREATED,
      message: `Imported ${upserted.length} employees`,
      data: { importedCount: upserted.length, employees: upserted },
    });
  })
);

// HR & Payroll Reference Masters
router.get(
  '/master-config',
  hrRead,
  catchAsync(async (_req, res) => {
    const data = await getOrSetCache('erp:v1:payroll:master-config', 300, async () => ({
      shifts: [
        { name: 'General 8H', inTime: '08:00 AM', outTime: '05:00 PM', grace: '15m', lunch: '01:00 PM - 02:00 PM', workHours: 8.0 },
        { name: 'Overtime 10H', inTime: '08:00 AM', outTime: '07:00 PM', grace: '15m', lunch: '01:00 PM - 02:00 PM', workHours: 10.0 },
        { name: 'Night 12H', inTime: '08:00 PM', outTime: '08:00 AM', grace: '10m', lunch: '12:00 AM - 01:00 AM', workHours: 12.0 },
      ],
      earnLeaveRules: [
        { title: 'Working Day Formula', formula: 'P (Total Present Days)', detail: 'Only actual present punches count towards annual earned leave accrual.' },
        { title: 'Earn Leave Days Calculation', formula: 'P / 18', detail: 'Workers gain 1 day of paid earned leave for every 18 days of factory presence.' },
        { title: 'Earn Leave Daily Rate', formula: 'Gross Salary / 30', detail: 'Encashment daily wage calculated against full gross salary.' },
        { title: 'Payable Cash Formula', formula: '(Previous + New - Observed) * 0.5', detail: 'Max statutory accumulation: 40 Days. 50% paid as cash at year end.' },
      ],
      bonusRules: {
        workerBonusBdt: 800,
        staffBonusBdt: 0,
        maxLateDaysAllowed: 0,
        maxLeaveDaysAllowed: 0,
      },
      unitBankMappings: [
        { unit: 'Regards Fashion Ltd. (Unit 1)', bankName: 'Dutch-Bangla Bank PLC (DBBL)', branch: 'Gulshan Corporate', routingNo: '090261724', accountNo: '105-110-0048219' },
        { unit: 'Regards Knit Composite (Unit 2)', bankName: 'BRAC Bank PLC', branch: 'Gazipur SME', routingNo: '060331458', accountNo: '1501-2044-9182-001' },
      ],
    }));

    sendResponse(res, { statusCode: httpStatus.OK, message: 'HR master configurations retrieved', data });
  })
);

// HR & Recruitment Compliance Reports
router.get(
  '/reports',
  hrRead,
  catchAsync(async (_req, res) => {
    const data = await getOrSetCache('erp:v1:payroll:reports', 30, async () => {
      const [employees, attendances, leaves] = await Promise.all([
        prisma.employeePayroll.findMany({ orderBy: { empCode: 'asc' } }),
        prisma.attendanceRecord.findMany({ take: 500, orderBy: { attendDate: 'desc' }, include: { employee: true } }),
        prisma.leaveApplication.findMany({ take: 100, orderBy: { createdAt: 'desc' } }),
      ]);

      const deptBreakdown = new Map<string, { department: string; headcount: number; present: number; late: number; absent: number }>();
      for (const e of employees) {
        const cur = deptBreakdown.get(e.department) || { department: e.department, headcount: 0, present: 0, late: 0, absent: 0 };
        cur.headcount += 1;
        deptBreakdown.set(e.department, cur);
      }
      for (const a of attendances) {
        const dept = a.employee?.department || 'Sewing';
        const cur = deptBreakdown.get(dept) || { department: dept, headcount: 0, present: 0, late: 0, absent: 0 };
        if (a.status === 'P') cur.present += 1;
        else if (a.status === 'L') cur.late += 1;
        else if (a.status === 'A') cur.absent += 1;
        deptBreakdown.set(dept, cur);
      }

      return {
        totalEmployees: employees.length,
        totalAttendanceLogs: attendances.length,
        pendingLeaves: leaves.filter((l) => l.status === 'Pending').length,
        absentCount: attendances.filter((a) => a.status === 'A').length,
        lateCount: attendances.filter((a) => a.status === 'L').length,
        departmentSummary: Array.from(deptBreakdown.values()),
      };
    });

    sendResponse(res, { statusCode: httpStatus.OK, message: 'HR reports summary retrieved', data });
  })
);

export const PayrollExtRoutes = router;
