import httpStatus from 'http-status';
import { catchAsync } from '@/app/utils/catchAsync';
import { sendResponse } from '@/app/utils/sendResponse';
import { PayrollService } from './payroll.service';

export const PayrollController = {
  listEmployees: catchAsync(async (req, res) => {
    const resData = await PayrollService.listEmployees(req.query);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Employees retrieved', ...resData });
  }),
  createEmployee: catchAsync(async (req, res) => {
    const data = await PayrollService.createEmployee(req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Employee created', data });
  }),
  bulkCreateEmployees: catchAsync(async (req, res) => {
    const data = await PayrollService.bulkCreateEmployees(req.body.employees, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Employees bulk uploaded', data });
  }),
  updateEmployee: catchAsync(async (req, res) => {
    const data = await PayrollService.updateEmployee(String(req.params.id), req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Employee updated', data });
  }),
  deleteEmployee: catchAsync(async (req, res) => {
    const data = await PayrollService.deleteEmployee(String(req.params.id), req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Employee deleted', data });
  }),

  listAttendance: catchAsync(async (req, res) => {
    const resData = await PayrollService.listAttendance(req.query);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Attendance records retrieved', ...resData });
  }),
  upsertAttendance: catchAsync(async (req, res) => {
    const data = await PayrollService.upsertAttendance(req.body);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Attendance recorded', data });
  }),

  listLeaves: catchAsync(async (req, res) => {
    const resData = await PayrollService.listLeaves(req.query);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Leave applications retrieved', ...resData });
  }),
  createLeave: catchAsync(async (req, res) => {
    const data = await PayrollService.createLeave(req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Leave application submitted', data });
  }),
  actionLeave: catchAsync(async (req, res) => {
    const data = await PayrollService.actionLeave(String(req.params.id), req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Leave application updated', data });
  }),

  listManpowerBudgets: catchAsync(async (req, res) => {
    const resData = await PayrollService.listManpowerBudgets(req.query);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Manpower budgets retrieved', ...resData });
  }),
  createManpowerBudget: catchAsync(async (req, res) => {
    const data = await PayrollService.createManpowerBudget(req.body);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Manpower budget created', data });
  }),
  deleteManpowerBudget: catchAsync(async (req, res) => {
    const data = await PayrollService.deleteManpowerBudget(String(req.params.id));
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Manpower budget deleted', data });
  }),

  listManpowerRequisitions: catchAsync(async (req, res) => {
    const resData = await PayrollService.listManpowerRequisitions(req.query);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Manpower requisitions retrieved', ...resData });
  }),
  createManpowerRequisition: catchAsync(async (req, res) => {
    const data = await PayrollService.createManpowerRequisition(req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Manpower requisition created', data });
  }),
  updateRequisitionStatus: catchAsync(async (req, res) => {
    const data = await PayrollService.updateRequisitionStatus(
      String(req.params.id),
      req.body.status,
      req.user?.userId
    );
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Requisition status updated', data });
  }),
};
