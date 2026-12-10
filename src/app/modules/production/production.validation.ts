import { z } from 'zod';

export const createLineSchema = z.object({
  body: z.object({
    factoryName: z.string().trim().default('Regards Fashion Ltd.'),
    floorName: z.string().trim().min(1),
    lineNumber: z.string().trim().min(1),
    isActive: z.boolean().optional(),
  }),
});

export const createSewingTargetSchema = z.object({
  body: z.object({
    lineId: z.string().uuid(),
    poId: z.string().uuid(),
    targetDate: z.coerce.date(),
    targetHours: z.coerce.number().positive().default(8),
    targetEfficiencyPct: z.coerce.number().min(1).max(200),
    operatorsCount: z.coerce.number().int().min(1),
    helpersCount: z.coerce.number().int().min(0).default(0),
    ironManCount: z.coerce.number().int().min(0).default(0),
    hourlyTarget: z.coerce.number().int().min(1),
    totalDailyTarget: z.coerce.number().int().min(1),
  }),
});

export const upsertHourlySewingSchema = z.object({
  body: z.object({
    hourSlot: z.coerce.number().int().min(1).max(16),
    isOvertime: z.boolean().default(false),
    actualOutput: z.coerce.number().int().min(0),
    rejectQty: z.coerce.number().int().min(0).default(0),
    recheckQty: z.coerce.number().int().min(0).default(0),
    actualOperators: z.coerce.number().int().min(0).optional(),
    actualHelpers: z.coerce.number().int().min(0).optional(),
  }),
});

export const createFinishingTargetSchema = z.object({
  body: z.object({
    factoryName: z.string().trim().default('Regards Fashion Ltd.'),
    floorName: z.string().trim().min(1),
    lineNo: z.string().trim().min(1),
    targetDate: z.coerce.date(),
    targetHour: z.coerce.number().positive().default(8),
    targetEfficiencyPct: z.coerce.number().min(1).max(200).default(85),
    qualityManCount: z.coerce.number().int().min(0).default(2),
    ironManCount: z.coerce.number().int().min(0).default(4),
    suckerManCount: z.coerce.number().int().min(0).default(2),
    polyManCount: z.coerce.number().int().min(0).default(4),
    packingManCount: z.coerce.number().int().min(0).default(4),
    remarks: z.string().trim().optional(),
    allocations: z
      .array(
        z.object({
          buyerName: z.string().trim().min(1),
          styleNo: z.string().trim().min(1),
          poNo: z.string().trim().min(1),
          orderQty: z.coerce.number().int().min(0).default(0),
          dayTarget: z.coerce.number().int().min(0).default(0),
          targetPerHour: z.coerce.number().int().min(0).default(0),
          requiredHour: z.coerce.number().min(0).default(8),
          efficiencyPct: z.coerce.number().min(0).default(85),
          remarks: z.string().trim().optional(),
        })
      )
      .optional(),
  }),
});

export const upsertHourlyFinishingSchema = z.object({
  body: z.object({
    hourSlot: z.coerce.number().int().min(1).max(16),
    qualityMan: z.coerce.number().int().min(0).default(2),
    ironMan: z.coerce.number().int().min(0).default(4),
    suckerMan: z.coerce.number().int().min(0).default(2),
    polyMan: z.coerce.number().int().min(0).default(4),
    packingMan: z.coerce.number().int().min(0).default(4),
    actualPacked: z.coerce.number().int().min(0),
    rejectQty: z.coerce.number().int().min(0).default(0),
  }),
});

export const createRejectionSchema = z.object({
  body: z.object({
    poId: z.string().uuid(),
    colorName: z.string().trim().min(1),
    sizeLabel: z.string().trim().min(1),
    cuttingReject: z.coerce.number().int().min(0).default(0),
    sewingReject: z.coerce.number().int().min(0).default(0),
    finishingReject: z.coerce.number().int().min(0).default(0),
  }),
});
