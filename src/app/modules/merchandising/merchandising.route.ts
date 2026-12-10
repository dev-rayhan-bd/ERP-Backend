import { Router } from 'express';
import { auth } from '@/app/middlewares/auth';
import { validateRequest } from '@/app/middlewares/validateRequest';
import { MerchandisingController } from './merchandising.controller';
import {
  createBuyerBrandSchema,
  createBuyerSchema,
  createPoCombineSchema,
  createProductTypeSchema,
  createPurchaseOrderSchema,
  createSeasonSchema,
  createStyleSchema,
  createWorkOrderSchema,
  updateBuyerSchema,
  updatePurchaseOrderSchema,
  updateStyleSchema,
  updateWorkOrderApprovalSchema,
} from './merchandising.validation';

const router = Router();
const merchWrite = auth('MERCHANDISER', 'PLANNER');
const merchRead = auth(); // Any authenticated ERP role can read master catalogs

// Buyers
router.get('/buyers', merchRead, MerchandisingController.listBuyers);
router.post('/buyers', merchWrite, validateRequest(createBuyerSchema), MerchandisingController.createBuyer);
router.patch('/buyers/:id', merchWrite, validateRequest(updateBuyerSchema), MerchandisingController.updateBuyer);
router.delete('/buyers/:id', merchWrite, MerchandisingController.deleteBuyer);

// Buyer Brands
router.get('/buyer-brands', merchRead, MerchandisingController.listBuyerBrands);
router.post('/buyer-brands', merchWrite, validateRequest(createBuyerBrandSchema), MerchandisingController.createBuyerBrand);
router.delete('/buyer-brands/:id', merchWrite, MerchandisingController.deleteBuyerBrand);

// Product Types
router.get('/product-types', merchRead, MerchandisingController.listProductTypes);
router.post('/product-types', merchWrite, validateRequest(createProductTypeSchema), MerchandisingController.createProductType);
router.delete('/product-types/:id', merchWrite, MerchandisingController.deleteProductType);

// Seasons
router.get('/seasons', merchRead, MerchandisingController.listSeasons);
router.post('/seasons', merchWrite, validateRequest(createSeasonSchema), MerchandisingController.createSeason);
router.delete('/seasons/:id', merchWrite, MerchandisingController.deleteSeason);

// Styles
router.get('/styles', merchRead, MerchandisingController.listStyles);
router.post('/styles', merchWrite, validateRequest(createStyleSchema), MerchandisingController.createStyle);
router.patch('/styles/:id', merchWrite, validateRequest(updateStyleSchema), MerchandisingController.updateStyle);
router.delete('/styles/:id', merchWrite, MerchandisingController.deleteStyle);

// Purchase Orders
router.get('/purchase-orders', merchRead, MerchandisingController.listPurchaseOrders);
router.post('/purchase-orders', merchWrite, validateRequest(createPurchaseOrderSchema), MerchandisingController.createPurchaseOrder);
router.patch('/purchase-orders/:id', merchWrite, validateRequest(updatePurchaseOrderSchema), MerchandisingController.updatePurchaseOrder);
router.delete('/purchase-orders/:id', merchWrite, MerchandisingController.deletePurchaseOrder);

// PO Combine
router.get('/po-combine', merchRead, MerchandisingController.listPoCombines);
router.post('/po-combine', merchWrite, validateRequest(createPoCombineSchema), MerchandisingController.createPoCombine);
router.delete('/po-combine/:id', merchWrite, MerchandisingController.deletePoCombine);

// Work Orders
router.get('/work-orders', merchRead, MerchandisingController.listWorkOrders);
router.post('/work-orders', merchWrite, validateRequest(createWorkOrderSchema), MerchandisingController.createWorkOrder);
router.patch(
  '/work-orders/:id/approval',
  auth('MERCHANDISER'),
  validateRequest(updateWorkOrderApprovalSchema),
  MerchandisingController.updateWorkOrderApproval
);
router.delete('/work-orders/:id', merchWrite, MerchandisingController.deleteWorkOrder);

export const MerchandisingRoutes = router;
