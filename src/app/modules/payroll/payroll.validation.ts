import { z } from 'zod';

export const createEmployeeSchema = z.object({
  body: z.object({
    empCode: z.string().trim().min(2).max(40),
    empName: z.string().trim().min(2).max(120),
    designation: z.string().trim().min(1),
    department: z.string().trim().min(1),
    section: z.string().trim().min(1),
    category: z.enum(['Staff', 'Worker', 'Operator']).default('Staff'),
    unit: z.string().trim().default('Regards Fashion Ltd.'),
    floorName: z.string().trim().optional(),
    lineNumber: z.string().trim().optional(),
    grossSalary: z.coerce.number().min(0).default(15000),
    dateOfJoining: z.coerce.date().optional(),
    proximityCard: z.string().trim().optional(),
    status: z.enum(['Active', 'Inactive', 'Lefty']).default('Active'),
    payMode: z.enum(['Bank', 'Cash', 'Mobile Banking']).default('Bank'),
    bankName: z.string().trim().optional(),
    accountNo: z.string().trim().optional(),
    phone: z.string().trim().optional(),
    email: z.string().trim().email().optional().or(z.literal('')),
    nidNumber: z.string().trim().optional(),
    bloodGroup: z.string().trim().optional(),
    gender: z.string().trim().default('Male'),
  }),
});

export const updateEmployeeSchema = z.object({
  body: createEmployeeSchema.shape.body.partial(),
});

export const bulkEmployeesSchema = z.object({
  body: z.object({
    employees: z.array(createEmployeeSchema.shape.body).min(1).max(500),
  }),
});

export const upsertAttendanceSchema = z.object({
  body: z.object({
    empId: z.string().uuid().optional(),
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
  }),
});

export const createLeaveSchema = z.object({
  body: z.object({
    empId: z.string().uuid().optional(),
    empCode: z.string().trim().min(2),
    leaveType: z.string().trim().min(2),
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
    totalDays: z.coerce.number().int().min(1),
    reason: z.string().trim().min(3),
    appliedBy: z.string().trim().optional(),
  }),
});

export const leaveActionSchema = z.object({
  body: z.object({
    status: z.enum(['Approved', 'Rejected']),
    currentLevel: z.coerce.number().int().min(1).optional(),
    finalApproved: z.boolean().optional(),
  }),
});

export const createManpowerBudgetSchema = z.object({
  body: z.object({
    unit: z.string().trim().default('Regards Fashion Ltd.'),
    empCategory: z.string().trim().min(1),
    department: z.string().trim().min(1),
    section: z.string().trim().min(1),
    lineNumber: z.string().trim().optional(),
    designationGroup: z.string().trim().min(1),
    existingManpower: z.coerce.number().int().min(0).default(0),
    budgetManpower: z.coerce.number().int().min(0).default(0),
  }),
});

export const createManpowerRequisitionSchema = z.object({
  body: z.object({
    requisitionNo: z.string().trim().min(2),
    unit: z.string().trim().default('Regards Fashion Ltd.'),
    requisitionDate: z.coerce.date().optional(),
    department: z.string().trim().min(1),
    section: z.string().trim().min(1),
    lineNumber: z.string().trim().optional(),
    existingCount: z.coerce.number().int().min(0).default(0),
    budgetCount: z.coerce.number().int().min(0).default(0),
    requiredCount: z.coerce.number().int().min(1),
    remarks: z.string().trim().optional(),
  }),
});

export const updateRequisitionStatusSchema = z.object({
  body: z.object({
    status: z.enum(['Pending', 'Approved', 'Rejected']),
  }),
});
