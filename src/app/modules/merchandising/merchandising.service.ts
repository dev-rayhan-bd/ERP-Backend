import { prisma } from '@/app/lib/prisma';
import { QueryBuilder, QueryParams } from '@/app/builder/QueryBuilder';
import { getOrSetCache, invalidateCachePrefix } from '@/app/lib/redis';
import { enqueueAuditLog } from '@/app/lib/queue';

const CACHE_PREFIX = 'erp:v1:merchandising:';

export const MerchandisingService = {
  // --- Buyers ---
  async listBuyers(query: QueryParams) {
    const qb = new QueryBuilder(query)
      .search(['code', 'name', 'country', 'contactPerson', 'email'])
      .filter(['isActive', 'country', 'incoterms'])
      .sort(['createdAt', 'name', 'code'], 'createdAt')
      .paginate(100);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.buyer.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
        include: { _count: { select: { styles: true, purchaseOrders: true } } },
      }),
      prisma.buyer.count({ where: opts.where }),
    ]);
    return { meta: qb.buildMeta(total), data: rows };
  },

  async createBuyer(payload: Record<string, unknown>, userId?: string) {
    const buyer = await prisma.buyer.create({
      data: {
        code: String(payload.code).toUpperCase(),
        name: String(payload.name),
        contactPerson: payload.contactPerson ? String(payload.contactPerson) : null,
        phone: payload.phone ? String(payload.phone) : null,
        email: payload.email ? String(payload.email) : null,
        country: payload.country ? String(payload.country) : null,
        incoterms: payload.incoterms ? String(payload.incoterms) : 'FOB',
        isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : true,
      },
    });
    await Promise.all([
      invalidateCachePrefix('erp:v1:dashboard:'),
      invalidateCachePrefix(CACHE_PREFIX),
      enqueueAuditLog({ userId, action: 'CREATE', entity: 'Buyer', entityId: buyer.id }),
    ]);
    return buyer;
  },

  async updateBuyer(id: string, payload: Record<string, unknown>, userId?: string) {
    const updated = await prisma.buyer.update({ where: { id }, data: payload });
    await Promise.all([
      invalidateCachePrefix('erp:v1:dashboard:'),
      invalidateCachePrefix(CACHE_PREFIX),
      enqueueAuditLog({ userId, action: 'UPDATE', entity: 'Buyer', entityId: id }),
    ]);
    return updated;
  },

  async deleteBuyer(id: string, userId?: string) {
    await prisma.buyer.delete({ where: { id } });
    await Promise.all([
      invalidateCachePrefix('erp:v1:dashboard:'),
      invalidateCachePrefix(CACHE_PREFIX),
      enqueueAuditLog({ userId, action: 'DELETE', entity: 'Buyer', entityId: id }),
    ]);
    return { id };
  },

  // --- Buyer Brands ---
  async listBuyerBrands(query: QueryParams) {
    const qb = new QueryBuilder(query)
      .search(['name', 'remarks'])
      .filter(['buyerId', 'isActive'])
      .sort(['createdAt', 'name'], 'createdAt')
      .paginate(100);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.buyerBrand.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
      }),
      prisma.buyerBrand.count({ where: opts.where }),
    ]);
    return { meta: qb.buildMeta(total), data: rows };
  },

  async createBuyerBrand(payload: { buyerId: string; name: string; remarks?: string; isActive?: boolean }, userId?: string) {
    const brand = await prisma.buyerBrand.create({ data: payload });
    await enqueueAuditLog({ userId, action: 'CREATE', entity: 'BuyerBrand', entityId: brand.id });
    return brand;
  },

  async deleteBuyerBrand(id: string, userId?: string) {
    await prisma.buyerBrand.delete({ where: { id } });
    await enqueueAuditLog({ userId, action: 'DELETE', entity: 'BuyerBrand', entityId: id });
    return { id };
  },

  // --- Product Types ---
  async listProductTypes(query: QueryParams) {
    const qb = new QueryBuilder(query)
      .search(['name', 'category'])
      .filter(['category', 'isActive'])
      .sort(['createdAt', 'name'], 'name')
      .paginate(100);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.productType.findMany({ where: opts.where, orderBy: opts.orderBy, skip: opts.skip, take: opts.take }),
      prisma.productType.count({ where: opts.where }),
    ]);
    return { meta: qb.buildMeta(total), data: rows };
  },

  async createProductType(payload: { name: string; category: string; remarks?: string; isActive?: boolean }) {
    return prisma.productType.create({ data: payload });
  },

  async deleteProductType(id: string) {
    await prisma.productType.delete({ where: { id } });
    return { id };
  },

  // --- Seasons ---
  async listSeasons(query: QueryParams) {
    return getOrSetCache(`${CACHE_PREFIX}seasons:${JSON.stringify(query)}`, 60, async () => {
      const qb = new QueryBuilder(query)
        .search(['name', 'code'])
        .filter(['isActive'])
        .sort(['createdAt', 'name'], 'createdAt')
        .paginate(100);
      const opts = qb.build();
      const [rows, total] = await Promise.all([
        prisma.season.findMany({ where: opts.where, orderBy: opts.orderBy, skip: opts.skip, take: opts.take }),
        prisma.season.count({ where: opts.where }),
      ]);
      return { meta: qb.buildMeta(total), data: rows };
    });
  },

  async createSeason(payload: { name: string; code?: string; isActive?: boolean }, userId?: string) {
    const season = await prisma.season.create({ data: payload });
    await Promise.all([
      invalidateCachePrefix(`${CACHE_PREFIX}seasons:`),
      enqueueAuditLog({ userId, action: 'CREATE', entity: 'Season', entityId: season.id }),
    ]);
    return season;
  },

  async deleteSeason(id: string, userId?: string) {
    await prisma.season.delete({ where: { id } });
    await Promise.all([
      invalidateCachePrefix(`${CACHE_PREFIX}seasons:`),
      enqueueAuditLog({ userId, action: 'DELETE', entity: 'Season', entityId: id }),
    ]);
    return { id };
  },

  // --- Styles ---
  async listStyles(query: QueryParams) {
    const qb = new QueryBuilder(query)
      .search(['styleNo', 'description', 'productType', 'season'])
      .filter(['buyerId', 'productType', 'season', 'isActive'])
      .sort(['createdAt', 'styleNo', 'fobPrice', 'smv'], 'createdAt')
      .paginate(100);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.style.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
        include: {
          buyer: { select: { id: true, code: true, name: true } },
          fabricBoms: true,
          setBreakdowns: true,
          _count: { select: { purchaseOrders: true } },
        },
      }),
      prisma.style.count({ where: opts.where }),
    ]);
    return { meta: qb.buildMeta(total), data: rows };
  },

  async createStyle(payload: Record<string, unknown>, userId?: string) {
    const fabricBoms = Array.isArray(payload.fabricBoms) ? payload.fabricBoms : [];
    const setBreakdowns = Array.isArray(payload.setBreakdowns) ? payload.setBreakdowns : [];

    const style = await prisma.style.create({
      data: {
        buyerId: String(payload.buyerId),
        styleNo: String(payload.styleNo),
        description: payload.description ? String(payload.description) : null,
        productType: String(payload.productType),
        season: String(payload.season),
        department: payload.department ? String(payload.department) : null,
        smv: Number(payload.smv ?? 0),
        fobPrice: Number(payload.fobPrice ?? 0),
        targetCm: Number(payload.targetCm ?? 0),
        currency: String(payload.currency ?? 'USD'),
        isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : true,
        ...(fabricBoms.length > 0 ? { fabricBoms: { create: fabricBoms } } : {}),
        ...(setBreakdowns.length > 0 ? { setBreakdowns: { create: setBreakdowns } } : {}),
      },
      include: { buyer: true, fabricBoms: true, setBreakdowns: true },
    });

    await Promise.all([
      invalidateCachePrefix('erp:v1:dashboard:'),
      enqueueAuditLog({ userId, action: 'CREATE', entity: 'Style', entityId: style.id }),
    ]);
    return style;
  },

  async updateStyle(id: string, payload: Record<string, unknown>, userId?: string) {
    const updated = await prisma.style.update({ where: { id }, data: payload });
    await Promise.all([
      invalidateCachePrefix('erp:v1:dashboard:'),
      enqueueAuditLog({ userId, action: 'UPDATE', entity: 'Style', entityId: id }),
    ]);
    return updated;
  },

  async deleteStyle(id: string, userId?: string) {
    await prisma.style.delete({ where: { id } });
    await Promise.all([
      invalidateCachePrefix('erp:v1:dashboard:'),
      enqueueAuditLog({ userId, action: 'DELETE', entity: 'Style', entityId: id }),
    ]);
    return { id };
  },

  // --- Purchase Orders ---
  async listPurchaseOrders(query: QueryParams) {
    const qb = new QueryBuilder(query)
      .search(['poNo', 'jobNo', 'status'])
      .filter(['buyerId', 'styleId', 'status'])
      .sort(['createdAt', 'shipmentDate', 'orderQty', 'poNo'], 'createdAt')
      .paginate(100);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.purchaseOrder.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
        include: {
          buyer: { select: { id: true, code: true, name: true } },
          style: { select: { id: true, styleNo: true, productType: true } },
          colorBreakdowns: true,
        },
      }),
      prisma.purchaseOrder.count({ where: opts.where }),
    ]);
    return { meta: qb.buildMeta(total), data: rows };
  },

  async createPurchaseOrder(payload: Record<string, unknown>, userId?: string) {
    const colorBreakdowns = Array.isArray(payload.colorBreakdowns) ? payload.colorBreakdowns : [];

    const po = await prisma.purchaseOrder.create({
      data: {
        buyerId: String(payload.buyerId),
        styleId: String(payload.styleId),
        poNo: String(payload.poNo),
        jobNo: payload.jobNo ? String(payload.jobNo) : null,
        orderDate: payload.orderDate as Date,
        shipmentDate: payload.shipmentDate as Date,
        orderQty: Number(payload.orderQty),
        unitPrice: Number(payload.unitPrice),
        excessCutPct: Number(payload.excessCutPct ?? 3),
        status: String(payload.status ?? 'Confirmed'),
        ...(colorBreakdowns.length > 0 ? { colorBreakdowns: { create: colorBreakdowns } } : {}),
      },
      include: { buyer: true, style: true, colorBreakdowns: true },
    });

    await Promise.all([
      invalidateCachePrefix('erp:v1:dashboard:'),
      enqueueAuditLog({ userId, action: 'CREATE', entity: 'PurchaseOrder', entityId: po.id }),
    ]);
    return po;
  },

  async updatePurchaseOrder(id: string, payload: Record<string, unknown>, userId?: string) {
    const updated = await prisma.purchaseOrder.update({ where: { id }, data: payload });
    await Promise.all([
      invalidateCachePrefix('erp:v1:dashboard:'),
      enqueueAuditLog({ userId, action: 'UPDATE', entity: 'PurchaseOrder', entityId: id }),
    ]);
    return updated;
  },

  async deletePurchaseOrder(id: string, userId?: string) {
    await prisma.purchaseOrder.delete({ where: { id } });
    await Promise.all([
      invalidateCachePrefix('erp:v1:dashboard:'),
      enqueueAuditLog({ userId, action: 'DELETE', entity: 'PurchaseOrder', entityId: id }),
    ]);
    return { id };
  },

  // --- Job PO Combine ---
  async listPoCombines(query: QueryParams) {
    const qb = new QueryBuilder(query)
      .search(['jobNo', 'poId'])
      .filter(['jobNo', 'poId'])
      .sort(['createdAt', 'jobNo'], 'createdAt')
      .paginate(100);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.jobPoCombine.findMany({ where: opts.where, orderBy: opts.orderBy, skip: opts.skip, take: opts.take }),
      prisma.jobPoCombine.count({ where: opts.where }),
    ]);
    return { meta: qb.buildMeta(total), data: rows };
  },

  async createPoCombine(payload: { jobNo: string; poId: string; allocatedQty: number }, userId?: string) {
    const rec = await prisma.jobPoCombine.create({ data: payload });
    await enqueueAuditLog({ userId, action: 'CREATE', entity: 'JobPoCombine', entityId: rec.id });
    return rec;
  },

  async deletePoCombine(id: string) {
    await prisma.jobPoCombine.delete({ where: { id } });
    return { id };
  },

  // --- Work Orders ---
  async listWorkOrders(query: QueryParams) {
    const qb = new QueryBuilder(query)
      .search(['workOrderNo', 'woType', 'supplierName'])
      .filter(['woType', 'approvalStatus', 'poId'])
      .sort(['createdAt', 'issueDate', 'totalAmount'], 'createdAt')
      .paginate(100);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.workOrder.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
        include: {
          purchaseOrder: { select: { poNo: true } },
          items: true,
        },
      }),
      prisma.workOrder.count({ where: opts.where }),
    ]);
    return { meta: qb.buildMeta(total), data: rows };
  },

  async createWorkOrder(
    payload: {
      workOrderNo: string;
      woType: string;
      poId: string;
      supplierName: string;
      supplierContact?: string;
      issueDate: Date;
      deliveryDate: Date;
      items: Array<{ itemColor?: string; uom: string; bookingQty: number; unitPrice: number }>;
    },
    userId?: string
  ) {
    const computedItems = payload.items.map((item) => ({
      ...item,
      totalPrice: Number((item.bookingQty * item.unitPrice).toFixed(2)),
    }));
    const totalAmount = Number(
      computedItems.reduce((sum, i) => sum + i.totalPrice, 0).toFixed(2)
    );

    const wo = await prisma.workOrder.create({
      data: {
        workOrderNo: payload.workOrderNo,
        woType: payload.woType,
        poId: payload.poId,
        supplierName: payload.supplierName,
        supplierContact: payload.supplierContact,
        issueDate: payload.issueDate,
        deliveryDate: payload.deliveryDate,
        totalAmount,
        items: { create: computedItems },
      },
      include: { items: true },
    });

    await enqueueAuditLog({ userId, action: 'CREATE', entity: 'WorkOrder', entityId: wo.id });
    return wo;
  },

  async updateWorkOrderApproval(id: string, approvalStatus: string, userId?: string) {
    const updated = await prisma.workOrder.update({
      where: { id },
      data: { approvalStatus },
    });
    await enqueueAuditLog({
      userId,
      action: 'APPROVAL_UPDATE',
      entity: 'WorkOrder',
      entityId: id,
      metadata: { approvalStatus },
    });
    return updated;
  },

  async deleteWorkOrder(id: string, userId?: string) {
    await prisma.workOrder.delete({ where: { id } });
    await enqueueAuditLog({ userId, action: 'DELETE', entity: 'WorkOrder', entityId: id });
    return { id };
  },
};
