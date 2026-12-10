import httpStatus from 'http-status';
import { catchAsync } from '@/app/utils/catchAsync';
import { sendResponse } from '@/app/utils/sendResponse';
import { MerchandisingService } from './merchandising.service';

export const MerchandisingController = {
  // Buyers
  listBuyers: catchAsync(async (req, res) => {
    const resData = await MerchandisingService.listBuyers(req.query);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Buyers retrieved', ...resData });
  }),
  createBuyer: catchAsync(async (req, res) => {
    const data = await MerchandisingService.createBuyer(req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Buyer created', data });
  }),
  updateBuyer: catchAsync(async (req, res) => {
    const data = await MerchandisingService.updateBuyer(String(req.params.id), req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Buyer updated', data });
  }),
  deleteBuyer: catchAsync(async (req, res) => {
    const data = await MerchandisingService.deleteBuyer(String(req.params.id), req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Buyer deleted', data });
  }),

  // Buyer Brands
  listBuyerBrands: catchAsync(async (req, res) => {
    const resData = await MerchandisingService.listBuyerBrands(req.query);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Buyer brands retrieved', ...resData });
  }),
  createBuyerBrand: catchAsync(async (req, res) => {
    const data = await MerchandisingService.createBuyerBrand(req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Buyer brand created', data });
  }),
  deleteBuyerBrand: catchAsync(async (req, res) => {
    const data = await MerchandisingService.deleteBuyerBrand(String(req.params.id), req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Buyer brand deleted', data });
  }),

  // Product Types
  listProductTypes: catchAsync(async (req, res) => {
    const resData = await MerchandisingService.listProductTypes(req.query);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Product types retrieved', ...resData });
  }),
  createProductType: catchAsync(async (req, res) => {
    const data = await MerchandisingService.createProductType(req.body);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Product type created', data });
  }),
  deleteProductType: catchAsync(async (req, res) => {
    const data = await MerchandisingService.deleteProductType(String(req.params.id));
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Product type deleted', data });
  }),

  // Seasons
  listSeasons: catchAsync(async (req, res) => {
    const resData = await MerchandisingService.listSeasons(req.query);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Seasons retrieved', ...resData });
  }),
  createSeason: catchAsync(async (req, res) => {
    const data = await MerchandisingService.createSeason(req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Season created', data });
  }),
  deleteSeason: catchAsync(async (req, res) => {
    const data = await MerchandisingService.deleteSeason(String(req.params.id), req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Season deleted', data });
  }),

  // Styles
  listStyles: catchAsync(async (req, res) => {
    const resData = await MerchandisingService.listStyles(req.query);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Styles retrieved', ...resData });
  }),
  createStyle: catchAsync(async (req, res) => {
    const data = await MerchandisingService.createStyle(req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Style created', data });
  }),
  updateStyle: catchAsync(async (req, res) => {
    const data = await MerchandisingService.updateStyle(String(req.params.id), req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Style updated', data });
  }),
  deleteStyle: catchAsync(async (req, res) => {
    const data = await MerchandisingService.deleteStyle(String(req.params.id), req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Style deleted', data });
  }),

  // Purchase Orders
  listPurchaseOrders: catchAsync(async (req, res) => {
    const resData = await MerchandisingService.listPurchaseOrders(req.query);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Purchase orders retrieved', ...resData });
  }),
  createPurchaseOrder: catchAsync(async (req, res) => {
    const data = await MerchandisingService.createPurchaseOrder(req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Purchase order created', data });
  }),
  updatePurchaseOrder: catchAsync(async (req, res) => {
    const data = await MerchandisingService.updatePurchaseOrder(String(req.params.id), req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Purchase order updated', data });
  }),
  deletePurchaseOrder: catchAsync(async (req, res) => {
    const data = await MerchandisingService.deletePurchaseOrder(String(req.params.id), req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Purchase order deleted', data });
  }),

  // PO Combine
  listPoCombines: catchAsync(async (req, res) => {
    const resData = await MerchandisingService.listPoCombines(req.query);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'PO combines retrieved', ...resData });
  }),
  createPoCombine: catchAsync(async (req, res) => {
    const data = await MerchandisingService.createPoCombine(req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'PO combine created', data });
  }),
  deletePoCombine: catchAsync(async (req, res) => {
    const data = await MerchandisingService.deletePoCombine(String(req.params.id));
    sendResponse(res, { statusCode: httpStatus.OK, message: 'PO combine deleted', data });
  }),

  // Work Orders
  listWorkOrders: catchAsync(async (req, res) => {
    const resData = await MerchandisingService.listWorkOrders(req.query);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Work orders retrieved', ...resData });
  }),
  createWorkOrder: catchAsync(async (req, res) => {
    const data = await MerchandisingService.createWorkOrder(req.body, req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.CREATED, message: 'Work order created', data });
  }),
  updateWorkOrderApproval: catchAsync(async (req, res) => {
    const data = await MerchandisingService.updateWorkOrderApproval(
      String(req.params.id),
      req.body.approvalStatus,
      req.user?.userId
    );
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Work order approval updated', data });
  }),
  deleteWorkOrder: catchAsync(async (req, res) => {
    const data = await MerchandisingService.deleteWorkOrder(String(req.params.id), req.user?.userId);
    sendResponse(res, { statusCode: httpStatus.OK, message: 'Work order deleted', data });
  }),
};
