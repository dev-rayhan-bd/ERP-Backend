import { Router } from 'express';
import { auth } from '@/app/middlewares/auth';
import { validateRequest } from '@/app/middlewares/validateRequest';
import { ProductionController } from './production.controller';
import {
  createFinishingTargetSchema,
  createLineSchema,
  createRejectionSchema,
  createSewingTargetSchema,
  upsertHourlyFinishingSchema,
  upsertHourlySewingSchema,
} from './production.validation';

const router = Router();
const prodWrite = auth('PRODUCTION', 'PLANNER');
const prodRead = auth();

// Production Lines
router.get('/lines', prodRead, ProductionController.listLines);
router.post('/lines', prodWrite, validateRequest(createLineSchema), ProductionController.createLine);
router.delete('/lines/:id', prodWrite, ProductionController.deleteLine);

// Sewing Targets & Hourly
router.get('/sewing-targets', prodRead, ProductionController.listSewingTargets);
router.post('/sewing-targets', prodWrite, validateRequest(createSewingTargetSchema), ProductionController.createSewingTarget);
router.post(
  '/sewing-targets/:id/hourly',
  prodWrite,
  validateRequest(upsertHourlySewingSchema),
  ProductionController.upsertHourlySewing
);
router.delete('/sewing-targets/:id', prodWrite, ProductionController.deleteSewingTarget);

// Finishing Targets & Hourly
router.get('/finishing-targets', prodRead, ProductionController.listFinishingTargets);
router.post('/finishing-targets', prodWrite, validateRequest(createFinishingTargetSchema), ProductionController.createFinishingTarget);
router.post(
  '/finishing-targets/:id/hourly',
  prodWrite,
  validateRequest(upsertHourlyFinishingSchema),
  ProductionController.upsertHourlyFinishing
);
router.delete('/finishing-targets/:id', prodWrite, ProductionController.deleteFinishingTarget);

// Garment Rejections
router.get('/rejections', prodRead, ProductionController.listRejections);
router.post('/rejections', prodWrite, validateRequest(createRejectionSchema), ProductionController.createRejection);
router.delete('/rejections/:id', prodWrite, ProductionController.deleteRejection);

export const ProductionRoutes = router;
