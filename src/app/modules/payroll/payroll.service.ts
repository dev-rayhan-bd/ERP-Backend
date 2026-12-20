import httpStatus from 'http-status';
import { prisma } from '@/app/lib/prisma';
import { AppError } from '@/app/errors/AppError';
import { QueryBuilder, QueryParams } from '@/app/builder/QueryBuilder';
import { invalidateCachePrefix } from '@/app/lib/redis';
import { enqueueAuditLog } from '@/app/lib/queue';

export const PayrollService = {
  // --- Employees ---
  async listEmployees(query: QueryParams) {
    const qb = new QueryBuilder(query)
      .search(['empCode', 'empName', 'designation', 'department', 'section', 'phone'])
      .filter(['department', 'section', 'category', 'unit', 'status'])
      .sort(['createdAt', 'empCode', 'empName', 'grossSalary'], 'createdAt')
      .paginate(100);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.employeePayroll.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
      }),
      prisma.employeePayroll.count({ where: opts.where }),
    ]);

    const empCodes = rows.map((r) => r.empCode);
    const mediaRows = empCodes.length
      ? await prisma.employeeMedia.findMany({
          where: { empCode: { in: empCodes } },
          select: { empCode: true, mediaType: true, url: true },
        })
      : [];
    const mediaMap = new Map<string, { photo?: string; nominee?: string; signature?: string; thumb?: string }>();
    for (const m of mediaRows) {
      const cur = mediaMap.get(m.empCode) || {};
      if (m.mediaType === 'photo' || m.mediaType === 'nominee' || m.mediaType === 'signature' || m.mediaType === 'thumb') {
        cur[m.mediaType] = m.url;
      }
      mediaMap.set(m.empCode, cur);
    }
    const enriched = rows.map((r) => {
      const m = mediaMap.get(r.empCode) || {};
      return { ...r, photoUrl: m.photo || null, media: m };
    });

    return { meta: qb.buildMeta(total), data: enriched };
  },

  async createEmployee(payload: Record<string, unknown>, userId?: string) {
    const emp = await prisma.employeePayroll.create({
      data: {
        empCode: String(payload.empCode).toUpperCase(),
        empName: String(payload.empName),
        designation: String(payload.designation),
        department: String(payload.department),
        section: String(payload.section),
        category: String(payload.category ?? 'Staff'),
        unit: String(payload.unit ?? 'Regards Fashion Ltd.'),
        floorName: payload.floorName ? String(payload.floorName) : null,
        lineNumber: payload.lineNumber ? String(payload.lineNumber) : null,
        grossSalary: Number(payload.grossSalary ?? 15000),
        dateOfJoining: payload.dateOfJoining ? (payload.dateOfJoining as Date) : new Date(),
        proximityCard: payload.proximityCard ? String(payload.proximityCard) : null,
        status: String(payload.status ?? 'Active'),
        payMode: String(payload.payMode ?? 'Bank'),
        bankName: payload.bankName ? String(payload.bankName) : null,
        accountNo: payload.accountNo ? String(payload.accountNo) : null,
        phone: payload.phone ? String(payload.phone) : null,
        email: payload.email ? String(payload.email) : null,
        nidNumber: payload.nidNumber ? String(payload.nidNumber) : null,
        bloodGroup: payload.bloodGroup ? String(payload.bloodGroup) : null,
        gender: payload.gender ? String(payload.gender) : 'Male',
      },
    });
    await Promise.all([
      invalidateCachePrefix('erp:v1:dashboard:'),
      enqueueAuditLog({ userId, action: 'CREATE', entity: 'EmployeePayroll', entityId: emp.id }),
    ]);
    return emp;
  },

  async bulkCreateEmployees(employees: Array<Record<string, unknown>>, userId?: string) {
    const formatted = employees.map((e) => ({
      empCode: String(e.empCode).toUpperCase(),
      empName: String(e.empName),
      designation: String(e.designation),
      department: String(e.department),
      section: String(e.section),
      category: String(e.category ?? 'Staff'),
      unit: String(e.unit ?? 'Regards Fashion Ltd.'),
      grossSalary: Number(e.grossSalary ?? 15000),
      status: String(e.status ?? 'Active'),
      payMode: String(e.payMode ?? 'Bank'),
    }));

    const result = await prisma.employeePayroll.createMany({
      data: formatted,
      skipDuplicates: true,
    });

    await Promise.all([
      invalidateCachePrefix('erp:v1:dashboard:'),
      enqueueAuditLog({
        userId,
        action: 'BULK_CREATE',
        entity: 'EmployeePayroll',
        metadata: { count: result.count },
      }),
    ]);
    return result;
  },

  async updateEmployee(id: string, payload: Record<string, unknown>, userId?: string) {
    const updated = await prisma.employeePayroll.update({ where: { id }, data: payload });
    await Promise.all([
      invalidateCachePrefix('erp:v1:dashboard:'),
      enqueueAuditLog({ userId, action: 'UPDATE', entity: 'EmployeePayroll', entityId: id }),
    ]);
    return updated;
  },

  async deleteEmployee(id: string, userId?: string) {
    await prisma.employeePayroll.delete({ where: { id } });
    await Promise.all([
      invalidateCachePrefix('erp:v1:dashboard:'),
      enqueueAuditLog({ userId, action: 'DELETE', entity: 'EmployeePayroll', entityId: id }),
    ]);
    return { id };
  },

  // --- Attendance ---
  async listAttendance(query: QueryParams) {
    const qb = new QueryBuilder(query)
      .search(['empCode', 'shiftName', 'remarks'])
      .filter(['empCode', 'status', 'shiftName'])
      .sort(['attendDate', 'empCode'], 'attendDate')
      .paginate(100);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.attendanceRecord.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
        include: {
          employee: { select: { empName: true, department: true, designation: true } },
        },
      }),
      prisma.attendanceRecord.count({ where: opts.where }),
    ]);
    return { meta: qb.buildMeta(total), data: rows };
  },

  async upsertAttendance(payload: {
    empId?: string;
    empCode: string;
    attendDate: Date;
    inTime?: string;
    outTime?: string;
    lateMinutes: number;
    workingHours: number;
    overtimeHours: number;
    earlyOut: boolean;
    status: string;
    shiftName: string;
    remarks?: string;
  }) {
    let empId = payload.empId;
    const empCode = payload.empCode.toUpperCase();
    if (!empId) {
      const emp = await prisma.employeePayroll.findUnique({ where: { empCode }, select: { id: true } });
      if (!emp) throw new AppError(httpStatus.NOT_FOUND, `Employee ${empCode} not found`);
      empId = emp.id;
    }

    return prisma.attendanceRecord.upsert({
      where: { empCode_attendDate: { empCode, attendDate: payload.attendDate } },
      update: {
        inTime: payload.inTime,
        outTime: payload.outTime,
        lateMinutes: payload.lateMinutes,
        workingHours: payload.workingHours,
        overtimeHours: payload.overtimeHours,
        earlyOut: payload.earlyOut,
        status: payload.status,
        shiftName: payload.shiftName,
        remarks: payload.remarks,
      },
      create: {
        empId,
        empCode,
        attendDate: payload.attendDate,
        inTime: payload.inTime,
        outTime: payload.outTime,
        lateMinutes: payload.lateMinutes,
        workingHours: payload.workingHours,
        overtimeHours: payload.overtimeHours,
        earlyOut: payload.earlyOut,
        status: payload.status,
        shiftName: payload.shiftName,
        remarks: payload.remarks,
      },
    });
  },

  // --- Leave Applications ---
  async listLeaves(query: QueryParams) {
    const qb = new QueryBuilder(query)
      .search(['empCode', 'leaveType', 'reason'])
      .filter(['empCode', 'status', 'leaveType'])
      .sort(['createdAt', 'startDate', 'status'], 'createdAt')
      .paginate(100);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.leaveApplication.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
        include: {
          employee: { select: { empName: true, department: true, designation: true } },
        },
      }),
      prisma.leaveApplication.count({ where: opts.where }),
    ]);
    return { meta: qb.buildMeta(total), data: rows };
  },

  async createLeave(payload: {
    empId?: string;
    empCode: string;
    leaveType: string;
    startDate: Date;
    endDate: Date;
    totalDays: number;
    reason: string;
    appliedBy?: string;
  }, userId?: string) {
    let empId = payload.empId;
    const empCode = payload.empCode.toUpperCase();
    if (!empId) {
      const emp = await prisma.employeePayroll.findUnique({ where: { empCode }, select: { id: true } });
      if (!emp) throw new AppError(httpStatus.NOT_FOUND, `Employee ${empCode} not found`);
      empId = emp.id;
    }

    const leave = await prisma.leaveApplication.create({
      data: {
        empId,
        empCode,
        leaveType: payload.leaveType,
        startDate: payload.startDate,
        endDate: payload.endDate,
        totalDays: payload.totalDays,
        reason: payload.reason,
        appliedBy: payload.appliedBy,
      },
    });
    await Promise.all([
      invalidateCachePrefix('erp:v1:dashboard:'),
      enqueueAuditLog({ userId, action: 'CREATE', entity: 'LeaveApplication', entityId: leave.id }),
    ]);
    return leave;
  },

  async actionLeave(
    id: string,
    payload: { status: string; currentLevel?: number; finalApproved?: boolean },
    userId?: string
  ) {
    const updated = await prisma.leaveApplication.update({
      where: { id },
      data: {
        status: payload.status,
        currentLevel: payload.currentLevel ?? 1,
        finalApproved: payload.finalApproved ?? payload.status === 'Approved',
      },
    });
    await Promise.all([
      invalidateCachePrefix('erp:v1:dashboard:'),
      enqueueAuditLog({
        userId,
        action: `LEAVE_${payload.status.toUpperCase()}`,
        entity: 'LeaveApplication',
        entityId: id,
      }),
    ]);
    return updated;
  },

  // --- Manpower Budgets & Requisitions ---
  async listManpowerBudgets(query: QueryParams) {
    const qb = new QueryBuilder(query)
      .search(['unit', 'department', 'section', 'designationGroup'])
      .filter(['unit', 'department', 'empCategory'])
      .sort(['createdAt', 'department'], 'createdAt')
      .paginate(100);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.manpowerBudget.findMany({ where: opts.where, orderBy: opts.orderBy, skip: opts.skip, take: opts.take }),
      prisma.manpowerBudget.count({ where: opts.where }),
    ]);
    return { meta: qb.buildMeta(total), data: rows };
  },

  async createManpowerBudget(payload: {
    unit: string;
    empCategory: string;
    department: string;
    section: string;
    lineNumber?: string;
    designationGroup: string;
    existingManpower: number;
    budgetManpower: number;
  }) {
    return prisma.manpowerBudget.create({ data: payload });
  },

  async deleteManpowerBudget(id: string) {
    await prisma.manpowerBudget.delete({ where: { id } });
    return { id };
  },

  async listManpowerRequisitions(query: QueryParams) {
    const qb = new QueryBuilder(query)
      .search(['requisitionNo', 'department', 'section'])
      .filter(['unit', 'department', 'status'])
      .sort(['createdAt', 'requisitionDate'], 'createdAt')
      .paginate(100);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.manpowerRequisition.findMany({ where: opts.where, orderBy: opts.orderBy, skip: opts.skip, take: opts.take }),
      prisma.manpowerRequisition.count({ where: opts.where }),
    ]);
    return { meta: qb.buildMeta(total), data: rows };
  },

  async createManpowerRequisition(payload: Record<string, unknown>, userId?: string) {
    const req = await prisma.manpowerRequisition.create({
      data: {
        requisitionNo: String(payload.requisitionNo),
        unit: String(payload.unit ?? 'Regards Fashion Ltd.'),
        requisitionDate: payload.requisitionDate ? (payload.requisitionDate as Date) : new Date(),
        department: String(payload.department),
        section: String(payload.section),
        lineNumber: payload.lineNumber ? String(payload.lineNumber) : null,
        existingCount: Number(payload.existingCount ?? 0),
        budgetCount: Number(payload.budgetCount ?? 0),
        requiredCount: Number(payload.requiredCount),
        remarks: payload.remarks ? String(payload.remarks) : null,
      },
    });
    await enqueueAuditLog({ userId, action: 'CREATE', entity: 'ManpowerRequisition', entityId: req.id });
    return req;
  },

  async updateRequisitionStatus(id: string, status: string, userId?: string) {
    const updated = await prisma.manpowerRequisition.update({
      where: { id },
      data: { status },
    });
    await enqueueAuditLog({ userId, action: `REQUISITION_${status.toUpperCase()}`, entity: 'ManpowerRequisition', entityId: id });
    return updated;
  },
};
