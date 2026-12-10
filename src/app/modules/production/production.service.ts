import { prisma } from '@/app/lib/prisma';
import { QueryBuilder, QueryParams } from '@/app/builder/QueryBuilder';
import { invalidateCachePrefix } from '@/app/lib/redis';
import { enqueueAuditLog } from '@/app/lib/queue';

export const ProductionService = {
  // --- Production Lines ---
  async listLines(query: QueryParams) {
    const qb = new QueryBuilder(query)
      .search(['factoryName', 'floorName', 'lineNumber'])
      .filter(['factoryName', 'floorName', 'isActive'])
      .sort(['floorName', 'lineNumber'], 'lineNumber')
      .paginate(100);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.productionLine.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
      }),
      prisma.productionLine.count({ where: opts.where }),
    ]);
    return { meta: qb.buildMeta(total), data: rows };
  },

  async createLine(payload: { factoryName: string; floorName: string; lineNumber: string; isActive?: boolean }, userId?: string) {
    const line = await prisma.productionLine.create({ data: payload });
    await enqueueAuditLog({ userId, action: 'CREATE', entity: 'ProductionLine', entityId: line.id });
    return line;
  },

  async deleteLine(id: string) {
    await prisma.productionLine.delete({ where: { id } });
    return { id };
  },

  // --- Sewing Targets & Hourly ---
  async listSewingTargets(query: QueryParams) {
    const qb = new QueryBuilder(query)
      .filter(['lineId', 'poId'])
      .sort(['targetDate', 'totalDailyTarget'], 'targetDate')
      .paginate(100);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.dailySewingTarget.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
        include: {
          line: true,
          purchaseOrder: {
            include: {
              buyer: { select: { name: true, code: true } },
              style: { select: { styleNo: true, smv: true } },
            },
          },
          hourlyOutputs: { orderBy: { hourSlot: 'asc' } },
        },
      }),
      prisma.dailySewingTarget.count({ where: opts.where }),
    ]);
    return { meta: qb.buildMeta(total), data: rows };
  },

  async createSewingTarget(payload: Record<string, unknown>, userId?: string) {
    const target = await prisma.dailySewingTarget.create({
      data: {
        lineId: String(payload.lineId),
        poId: String(payload.poId),
        targetDate: payload.targetDate as Date,
        targetHours: Number(payload.targetHours ?? 8),
        targetEfficiencyPct: Number(payload.targetEfficiencyPct),
        operatorsCount: Number(payload.operatorsCount),
        helpersCount: Number(payload.helpersCount ?? 0),
        ironManCount: Number(payload.ironManCount ?? 0),
        hourlyTarget: Number(payload.hourlyTarget),
        totalDailyTarget: Number(payload.totalDailyTarget),
      },
      include: { line: true, purchaseOrder: true },
    });
    await enqueueAuditLog({ userId, action: 'CREATE', entity: 'DailySewingTarget', entityId: target.id });
    return target;
  },

  async upsertHourlySewing(targetId: string, payload: {
    hourSlot: number;
    isOvertime: boolean;
    actualOutput: number;
    rejectQty: number;
    recheckQty: number;
    actualOperators?: number;
    actualHelpers?: number;
  }) {
    return prisma.hourlySewingOutput.upsert({
      where: { targetId_hourSlot: { targetId, hourSlot: payload.hourSlot } },
      update: { ...payload, recordedAt: new Date() },
      create: { targetId, ...payload },
    });
  },

  async deleteSewingTarget(id: string) {
    await prisma.dailySewingTarget.delete({ where: { id } });
    return { id };
  },

  // --- Finishing Targets & Hourly ---
  async listFinishingTargets(query: QueryParams) {
    const qb = new QueryBuilder(query)
      .search(['factoryName', 'floorName', 'lineNo'])
      .filter(['factoryName', 'floorName', 'lineNo'])
      .sort(['targetDate', 'createdAt'], 'targetDate')
      .paginate(100);
    const opts = qb.build();

    const [rows, total] = await Promise.all([
      prisma.dailyFinishingTarget.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
        include: {
          allocations: true,
          hourlyOutputs: { orderBy: { hourSlot: 'asc' } },
        },
      }),
      prisma.dailyFinishingTarget.count({ where: opts.where }),
    ]);
    return { meta: qb.buildMeta(total), data: rows };
  },

  async createFinishingTarget(payload: Record<string, unknown>, userId?: string) {
    const allocations = Array.isArray(payload.allocations) ? payload.allocations : [];
    const target = await prisma.dailyFinishingTarget.create({
      data: {
        factoryName: String(payload.factoryName ?? 'Regards Fashion Ltd.'),
        floorName: String(payload.floorName),
        lineNo: String(payload.lineNo),
        targetDate: payload.targetDate as Date,
        targetHour: Number(payload.targetHour ?? 8),
        targetEfficiencyPct: Number(payload.targetEfficiencyPct ?? 85),
        qualityManCount: Number(payload.qualityManCount ?? 2),
        ironManCount: Number(payload.ironManCount ?? 4),
        suckerManCount: Number(payload.suckerManCount ?? 2),
        polyManCount: Number(payload.polyManCount ?? 4),
        packingManCount: Number(payload.packingManCount ?? 4),
        remarks: payload.remarks ? String(payload.remarks) : null,
        ...(allocations.length > 0 ? { allocations: { create: allocations } } : {}),
      },
      include: { allocations: true, hourlyOutputs: true },
    });

    await Promise.all([
      invalidateCachePrefix('erp:v1:dashboard:'),
      enqueueAuditLog({ userId, action: 'CREATE', entity: 'DailyFinishingTarget', entityId: target.id }),
    ]);
    return target;
  },

  async upsertHourlyFinishing(targetId: string, payload: {
    hourSlot: number;
    qualityMan: number;
    ironMan: number;
    suckerMan: number;
    polyMan: number;
    packingMan: number;
    actualPacked: number;
    rejectQty: number;
  }) {
    return prisma.hourlyFinishingOutput.upsert({
      where: { targetId_hourSlot: { targetId, hourSlot: payload.hourSlot } },
      update: { ...payload, recordedAt: new Date() },
      create: { targetId, ...payload },
    });
  },

  async deleteFinishingTarget(id: string) {
    await prisma.dailyFinishingTarget.delete({ where: { id } });
    await invalidateCachePrefix('erp:v1:dashboard:');
    return { id };
  },

  // --- Garment Rejections ---
  async listRejections(query: QueryParams) {
    const qb = new QueryBuilder(query)
      .search(['colorName', 'sizeLabel'])
      .filter(['poId', 'colorName', 'sizeLabel'])
      .sort(['recordedDate', 'totalReject'], 'recordedDate')
      .paginate(100);
    const opts = qb.build();
    const [rows, total] = await Promise.all([
      prisma.garmentRejection.findMany({
        where: opts.where,
        orderBy: opts.orderBy,
        skip: opts.skip,
        take: opts.take,
        include: { purchaseOrder: { select: { poNo: true } } },
      }),
      prisma.garmentRejection.count({ where: opts.where }),
    ]);
    return { meta: qb.buildMeta(total), data: rows };
  },

  async createRejection(payload: {
    poId: string;
    colorName: string;
    sizeLabel: string;
    cuttingReject: number;
    sewingReject: number;
    finishingReject: number;
  }, userId?: string) {
    const totalReject =
      payload.cuttingReject + payload.sewingReject + payload.finishingReject;
    const rec = await prisma.garmentRejection.create({
      data: { ...payload, totalReject },
    });
    await enqueueAuditLog({ userId, action: 'CREATE', entity: 'GarmentRejection', entityId: rec.id });
    return rec;
  },

  async deleteRejection(id: string) {
    await prisma.garmentRejection.delete({ where: { id } });
    return { id };
  },
};
