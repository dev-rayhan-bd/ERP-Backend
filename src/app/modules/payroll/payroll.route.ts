import { Router } from 'express';
import { auth } from '@/app/middlewares/auth';
import { validateRequest } from '@/app/middlewares/validateRequest';
import { PayrollController } from './payroll.controller';
import {
  bulkEmployeesSchema,
  createEmployeeSchema,
  createLeaveSchema,
  createManpowerBudgetSchema,
  createManpowerRequisitionSchema,
  leaveActionSchema,
  updateEmployeeSchema,
  updateRequisitionStatusSchema,
  upsertAttendanceSchema,
} from './payroll.validation';

const router = Router();
const hrWrite = auth('HR_ADMIN');
const hrRead = auth();

// Employees
router.get('/employees', hrRead, PayrollController.listEmployees);
router.post('/employees', hrWrite, validateRequest(createEmployeeSchema), PayrollController.createEmployee);
router.post('/employees/bulk', hrWrite, validateRequest(bulkEmployeesSchema), PayrollController.bulkCreateEmployees);
router.patch('/employees/:id', hrWrite, validateRequest(updateEmployeeSchema), PayrollController.updateEmployee);
router.delete('/employees/:id', hrWrite, PayrollController.deleteEmployee);

// Attendance
router.get('/attendance', hrRead, PayrollController.listAttendance);
router.post('/attendance', hrWrite, validateRequest(upsertAttendanceSchema), PayrollController.upsertAttendance);

// Leaves
router.get('/leaves', hrRead, PayrollController.listLeaves);
router.post('/leaves', hrRead, validateRequest(createLeaveSchema), PayrollController.createLeave);
router.patch('/leaves/:id/action', hrWrite, validateRequest(leaveActionSchema), PayrollController.actionLeave);

// Manpower Budgets & Requisitions
router.get('/manpower-budgets', hrRead, PayrollController.listManpowerBudgets);
router.post('/manpower-budgets', hrWrite, validateRequest(createManpowerBudgetSchema), PayrollController.createManpowerBudget);
router.delete('/manpower-budgets/:id', hrWrite, PayrollController.deleteManpowerBudget);

router.get('/manpower-requisitions', hrRead, PayrollController.listManpowerRequisitions);
router.post('/manpower-requisitions', hrWrite, validateRequest(createManpowerRequisitionSchema), PayrollController.createManpowerRequisition);
router.patch(
  '/manpower-requisitions/:id/status',
  hrWrite,
  validateRequest(updateRequisitionStatusSchema),
  PayrollController.updateRequisitionStatus
);

export const PayrollRoutes = router;
