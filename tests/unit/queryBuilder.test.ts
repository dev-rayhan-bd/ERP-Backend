import { QueryBuilder } from '@/app/builder/QueryBuilder';

describe('QueryBuilder', () => {
  it('builds search, filter, sort, pagination, and field selection safely', () => {
    const qb = new QueryBuilder({
      searchTerm: 'aurora',
      isActive: 'true',
      country: 'France',
      hackAttempt: 'DROP TABLE',
      sortBy: 'name',
      sortOrder: 'asc',
      page: '2',
      limit: '10',
      fields: 'id,name,secretField',
    })
      .search(['name', 'code'])
      .filter(['isActive', 'country'])
      .sort(['name', 'createdAt'])
      .paginate(50)
      .fields(['id', 'name', 'code']);

    const opts = qb.build();

    expect(opts.where).toEqual({
      OR: [
        { name: { contains: 'aurora', mode: 'insensitive' } },
        { code: { contains: 'aurora', mode: 'insensitive' } },
      ],
      isActive: true,
      country: 'France',
    });
    expect(opts.orderBy).toEqual([{ name: 'asc' }]);
    expect(opts.skip).toBe(10);
    expect(opts.take).toBe(10);
    expect(opts.select).toEqual({ id: true, name: true });
    expect(qb.buildMeta(35)).toEqual({
      page: 2,
      limit: 10,
      total: 35,
      totalPage: 4,
    });
  });

  it('clamps page and limit to safe bounds and ignores unknown sort fields', () => {
    const qb = new QueryBuilder({
      page: '-5',
      limit: '9999',
      sortBy: 'passwordHash',
      sortOrder: 'invalid',
    })
      .sort(['createdAt', 'name'], 'createdAt')
      .paginate(100);

    const opts = qb.build();
    expect(opts.skip).toBe(0);
    expect(opts.take).toBe(100);
    expect(opts.orderBy).toEqual([{ createdAt: 'desc' }]);
  });
});
