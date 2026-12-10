import httpStatus from 'http-status';
import { catchAsync } from '@/app/utils/catchAsync';
import { sendResponse } from '@/app/utils/sendResponse';
import { ProductionService } from './production.service';

export const ProductionController = {
  listLines: catchAsync(async (req, res) => {
    const resData = await ProductionService.listLines(req.query);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Production lines retrieved', ...resData });
  }),
  createLine: catchAsync(async (req, res) => {
    const data = await ProductionService.createLine(req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Production line created', data });
  }),
  deleteLine: catchAsync(async (req, res) => {
    const data = await ProductionService.deleteLine(String(req.params.id));
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Production line deleted', data });
  }),

  listSewingTargets: catchAsync(async (req, res) => {
    const resData = await ProductionService.listSewingTargets(req.query);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Sewing targets retrieved', ...resData });
  }),
  createSewingTarget: catchAsync(async (req, res) => {
    const data = await ProductionService.createSewingTarget(req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Sewing target created', data });
  }),
  upsertHourlySewing: catchAsync(async (req, res) => {
    const data = await ProductionService.upsertHourlySewing(String(req.params.id), req.body);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Hourly sewing output recorded', data });
  }),
  deleteSewingTarget: catchAsync(async (req, res) => {
    const data = await ProductionService.deleteSewingTarget(String(req.params.id));
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Sewing target deleted', data });
  }),

  listFinishingTargets: catchAsync(async (req, res) => {
    const resData = await ProductionService.listFinishingTargets(req.query);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Finishing targets retrieved', ...resData });
  }),
  createFinishingTarget: catchAsync(async (req, res) => {
    const data = await ProductionService.createFinishingTarget(req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Finishing target created', data });
  }),
  upsertHourlyFinishing: catchAsync(async (req, res) => {
    const data = await ProductionService.upsertHourlyFinishing(String(req.params.id), req.body);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Hourly finishing output recorded', data });
  }),
  deleteFinishingTarget: catchAsync(async (req, res) => {
    const data = await ProductionService.deleteFinishingTarget(String(req.params.id));
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Finishing target deleted', data });
  }),

  listRejections: catchAsync(async (req, res) => {
    const resData = await ProductionService.listRejections(req.query);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Garment rejections retrieved', ...resData });
  }),
  createRejection: catchAsync(async (req, res) => {
    const data = await ProductionService.createRejection(req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Garment rejection recorded', data });
  }),
  deleteRejection: catchAsync(async (req, res) => {
    const data = await ProductionService.deleteRejection(String(req.params.id));
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Garment rejection deleted', data });
  }),
};
