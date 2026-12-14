import request from 'supertest';
import jwt from 'jsonwebtoken';
import app from '@/app';
import { config } from '@/app/config';
import { prisma } from '@/app/lib/prisma';
import { closeRedis } from '@/app/lib/redis';

describe('ERP Modules Security, RBAC & Validation', () => {
  afterAll(async () => {
    await closeRedis();
  });
  const routesToGuard = [
    ['get', '/api/v1/dashboard/summary'],
    ['get', '/api/v1/merchandising/buyers'],
    ['get', '/api/v1/merchandising/styles'],
    ['get', '/api/v1/merchandising/purchase-orders'],
    ['get', '/api/v1/production/sewing-targets'],
    ['get', '/api/v1/production/finishing-targets'],
    ['get', '/api/v1/payroll/employees'],
    ['get', '/api/v1/payroll/leaves'],
    ['get', '/api/v1/settings/approval-groups'],
    ['get', '/api/v1/settings/roles'],
    ['get', '/api/v1/inventory/fabric-lots'],
    ['get', '/api/v1/quality/inspections'],
    ['get', '/api/v1/subcontract/challans'],
    ['get', '/api/v1/planning/tna'],
    ['get', '/api/v1/planning/missing-dates'],
    ['get', '/api/v1/commercial/btb-lcs'],
    ['get', '/api/v1/commercial/shipments'],
    ['get', '/api/v1/compliance/machines'],
    ['get', '/api/v1/compliance/audits'],
    ['get', '/api/v1/dashboard/audit-logs'],
    ['get', '/api/v1/accounting/overview'],
    ['get', '/api/v1/accounting/accounts'],
    ['get', '/api/v1/accounting/vouchers'],
    ['get', '/api/v1/accounting/export-lcs'],
    ['get', '/api/v1/payroll/overview'],
    ['get', '/api/v1/payroll/salary-sheet'],
    ['get', '/api/v1/payroll/tour-entries'],
  ] as const;

  it.each(routesToGuard)(
    'rejects unauthenticated %s %s with 401',
    async (method, url) => {
      const res = await request(app)[method](url);
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    }
  );

  it('enforces RBAC: rejects HR_ADMIN from creating a Buyer (403)', async () => {
    const findUniqueSpy = jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
      id: 'hr-user-1',
      username: 'HRADMIN',
      email: 'hr@regards.com',
      role: 'HR_ADMIN',
      factory: 'Regards Fashion Ltd.',
      isActive: true,
    } as never);

    const token = jwt.sign(
      {
        userId: 'hr-user-1',
        username: 'HRADMIN',
        email: 'hr@regards.com',
        role: 'HR_ADMIN',
        factory: 'Regards Fashion Ltd.',
      },
      config.jwt.accessSecret,
      {
        expiresIn: '5m',
        issuer: config.jwt.issuer,
        audience: config.jwt.audience,
      }
    );

    const res = await request(app)
      .post('/api/v1/merchandising/buyers')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'TEST', name: 'Test Buyer' });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    findUniqueSpy.mockRestore();
  });

  it('validates Buyer creation payload with Zod when authorized as MERCHANDISER', async () => {
    const findUniqueSpy = jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
      id: 'merch-1',
      username: 'MERCH',
      email: 'merch@regards.com',
      role: 'MERCHANDISER',
      factory: 'Regards Fashion Ltd.',
      isActive: true,
    } as never);

    const token = jwt.sign(
      {
        userId: 'merch-1',
        username: 'MERCH',
        email: 'merch@regards.com',
        role: 'MERCHANDISER',
        factory: 'Regards Fashion Ltd.',
      },
      config.jwt.accessSecret,
      {
        expiresIn: '5m',
        issuer: config.jwt.issuer,
        audience: config.jwt.audience,
      }
    );

    const res = await request(app)
      .post('/api/v1/merchandising/buyers')
      .set('Authorization', `Bearer ${token}`)
      .send({ code: 'A', name: 'X' }); // Too short -> Zod 400

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toBe('Validation failed');
    findUniqueSpy.mockRestore();
  });

  it('returns paginated Buyers with QueryBuilder meta when authorized', async () => {
    const findUniqueSpy = jest.spyOn(prisma.user, 'findUnique').mockResolvedValue({
      id: 'sa-1',
      username: 'SUPERADMIN',
      email: 'regardstech.team@gmail.com',
      role: 'SUPERADMIN',
      factory: 'Regards Fashion Ltd.',
      isActive: true,
    } as never);

    const findManySpy = jest.spyOn(prisma.buyer, 'findMany').mockResolvedValue([
      {
        id: 'b-1',
        code: 'AURORA',
        name: 'Aurora Textiles',
        isActive: true,
      } as never,
    ]);
    const countSpy = jest.spyOn(prisma.buyer, 'count').mockResolvedValue(1);

    const token = jwt.sign(
      {
        userId: 'sa-1',
        username: 'SUPERADMIN',
        email: 'regardstech.team@gmail.com',
        role: 'SUPERADMIN',
        factory: 'Regards Fashion Ltd.',
      },
      config.jwt.accessSecret,
      {
        expiresIn: '5m',
        issuer: config.jwt.issuer,
        audience: config.jwt.audience,
      }
    );

    const res = await request(app)
      .get('/api/v1/merchandising/buyers?searchTerm=aurora&page=1&limit=10')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.meta).toEqual({ page: 1, limit: 10, total: 1, totalPage: 1 });
    expect(res.body.data).toHaveLength(1);

    findUniqueSpy.mockRestore();
    findManySpy.mockRestore();
    countSpy.mockRestore();
  });
});
