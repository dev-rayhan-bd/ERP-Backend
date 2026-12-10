import { z } from 'zod';

export const createBuyerSchema = z.object({
  body: z.object({
    code: z.string().trim().min(2).max(50),
    name: z.string().trim().min(2).max(120),
    contactPerson: z.string().trim().optional(),
    phone: z.string().trim().optional(),
    email: z.string().trim().email().optional().or(z.literal('')),
    country: z.string().trim().optional(),
    incoterms: z.string().trim().default('FOB'),
    isActive: z.boolean().optional(),
  }),
});

export const updateBuyerSchema = z.object({
  body: createBuyerSchema.shape.body.partial(),
});

export const createBuyerBrandSchema = z.object({
  body: z.object({
    buyerId: z.string().uuid(),
    name: z.string().trim().min(2).max(120),
    remarks: z.string().trim().optional(),
    isActive: z.boolean().optional(),
  }),
});

export const createProductTypeSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(80),
    category: z.enum(['Knit', 'Woven', 'Sweater']).default('Knit'),
    remarks: z.string().trim().optional(),
    isActive: z.boolean().optional(),
  }),
});

export const createSeasonSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(80),
    code: z.string().trim().max(20).optional(),
    isActive: z.boolean().optional(),
  }),
});

export const createStyleSchema = z.object({
  body: z.object({
    buyerId: z.string().uuid(),
    styleNo: z.string().trim().min(2).max(80),
    description: z.string().trim().optional(),
    productType: z.string().trim().min(2),
    season: z.string().trim().min(2),
    department: z.string().trim().optional(),
    smv: z.coerce.number().min(0).default(0),
    fobPrice: z.coerce.number().min(0).default(0),
    targetCm: z.coerce.number().min(0).default(0),
    currency: z.string().trim().default('USD'),
    isActive: z.boolean().optional(),
    fabricBoms: z
      .array(
        z.object({
          gmtPartName: z.string().trim().min(1),
          fabricStructure: z.string().trim().min(1),
          yarnCount: z.string().trim().min(1),
          gsm: z.coerce.number().positive(),
          composition: z.string().trim().min(1),
          dyeingType: z.string().trim().optional(),
          consumptionPerDzn: z.coerce.number().min(0),
          wastagePct: z.coerce.number().min(0).max(100).default(5),
        })
      )
      .optional(),
    setBreakdowns: z
      .array(
        z.object({
          componentStyleNo: z.string().trim().min(1),
          componentColor: z.string().trim().optional(),
          componentRatio: z.coerce.number().int().min(1).default(1),
        })
      )
      .optional(),
  }),
});

export const updateStyleSchema = z.object({
  body: createStyleSchema.shape.body.omit({ fabricBoms: true, setBreakdowns: true }).partial(),
});

export const createPurchaseOrderSchema = z.object({
  body: z.object({
    buyerId: z.string().uuid(),
    styleId: z.string().uuid(),
    poNo: z.string().trim().min(2).max(80),
    jobNo: z.string().trim().optional(),
    orderDate: z.coerce.date(),
    shipmentDate: z.coerce.date(),
    orderQty: z.coerce.number().int().positive(),
    unitPrice: z.coerce.number().min(0),
    excessCutPct: z.coerce.number().min(0).max(50).default(3),
    status: z.string().trim().default('Confirmed'),
    colorBreakdowns: z
      .array(
        z.object({
          colorName: z.string().trim().min(1),
          colorCode: z.string().trim().optional(),
          sizeLabel: z.string().trim().min(1),
          quantity: z.coerce.number().int().min(0),
        })
      )
      .optional(),
  }),
});

export const updatePurchaseOrderSchema = z.object({
  body: createPurchaseOrderSchema.shape.body.omit({ colorBreakdowns: true }).partial(),
});

export const createPoCombineSchema = z.object({
  body: z.object({
    jobNo: z.string().trim().min(2).max(80),
    poId: z.string().uuid(),
    allocatedQty: z.coerce.number().int().positive(),
  }),
});

export const createWorkOrderSchema = z.object({
  body: z.object({
    workOrderNo: z.string().trim().min(2).max(80),
    woType: z.string().trim().min(2),
    poId: z.string().uuid(),
    supplierName: z.string().trim().min(2),
    supplierContact: z.string().trim().optional(),
    issueDate: z.coerce.date(),
    deliveryDate: z.coerce.date(),
    items: z
      .array(
        z.object({
          itemColor: z.string().trim().optional(),
          uom: z.string().trim().min(1),
          bookingQty: z.coerce.number().positive(),
          unitPrice: z.coerce.number().min(0),
        })
      )
      .min(1, 'At least one work order item is required'),
  }),
});

export const updateWorkOrderApprovalSchema = z.object({
  body: z.object({
    approvalStatus: z.enum(['Pending', 'Checked', 'Approved', 'HOD', 'ED']),
  }),
});
