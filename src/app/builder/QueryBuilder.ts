export interface QueryParams {
  searchTerm?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc' | string;
  page?: number | string;
  limit?: number | string;
  fields?: string;
  [key: string]: unknown;
}

export interface PrismaQueryOptions {
  where: Record<string, unknown>;
  orderBy: Record<string, 'asc' | 'desc'>[];
  skip: number;
  take: number;
  select?: Record<string, boolean>;
}

const RESERVED_KEYS = new Set([
  'searchTerm',
  'sortBy',
  'sortOrder',
  'page',
  'limit',
  'fields',
]);

/**
 * Reusable Prisma QueryBuilder supporting search, dynamic exact/boolean filtering,
 * multi-field safe sorting, field projection, and bounded pagination.
 */
export class QueryBuilder {
  private readonly query: QueryParams;
  private whereClause: Record<string, unknown> = {};
  private orderByClause: Record<string, 'asc' | 'desc'>[] = [{ createdAt: 'desc' }];
  private skipCount = 0;
  private takeCount = 20;
  private currentPage = 1;
  private selectClause?: Record<string, boolean>;

  constructor(query: QueryParams) {
    this.query = query;
  }

  search(searchableFields: string[]): this {
    const term = typeof this.query.searchTerm === 'string' ? this.query.searchTerm.trim() : '';
    if (term && searchableFields.length > 0) {
      this.whereClause.OR = searchableFields.map((field) => ({
        [field]: {
          contains: term,
          mode: 'insensitive',
        },
      }));
    }
    return this;
  }

  filter(allowedFilterFields: string[]): this {
    const allowed = new Set(allowedFilterFields);
    for (const [key, rawVal] of Object.entries(this.query)) {
      if (RESERVED_KEYS.has(key) || !allowed.has(key)) continue;
      if (rawVal === undefined || rawVal === null || rawVal === '') continue;

      if (rawVal === 'true' || rawVal === true) {
        this.whereClause[key] = true;
      } else if (rawVal === 'false' || rawVal === false) {
        this.whereClause[key] = false;
      } else {
        this.whereClause[key] = String(rawVal).trim();
      }
    }
    return this;
  }

  sort(allowedSortFields: string[], defaultSortField = 'createdAt'): this {
    const requestedField =
      typeof this.query.sortBy === 'string' && allowedSortFields.includes(this.query.sortBy)
        ? this.query.sortBy
        : defaultSortField;

    const order: 'asc' | 'desc' =
      this.query.sortOrder === 'asc' ? 'asc' : 'desc';

    this.orderByClause = [{ [requestedField]: order }];
    return this;
  }

  paginate(maxLimit = 100): this {
    const page = Math.max(1, Number(this.query.page) || 1);
    const limit = Math.min(maxLimit, Math.max(1, Number(this.query.limit) || 20));
    this.currentPage = page;
    this.takeCount = limit;
    this.skipCount = (page - 1) * limit;
    return this;
  }

  fields(allowedFields: string[]): this {
    if (typeof this.query.fields === 'string' && this.query.fields.trim()) {
      const allowed = new Set(allowedFields);
      const selected: Record<string, boolean> = {};
      for (const f of this.query.fields.split(',')) {
        const clean = f.trim();
        if (allowed.has(clean)) {
          selected[clean] = true;
        }
      }
      if (Object.keys(selected).length > 0) {
        this.selectClause = selected;
      }
    }
    return this;
  }

  build(): PrismaQueryOptions {
    return {
      where: this.whereClause,
      orderBy: this.orderByClause,
      skip: this.skipCount,
      take: this.takeCount,
      ...(this.selectClause ? { select: this.selectClause } : {}),
    };
  }

  buildMeta(total: number) {
    return {
      page: this.currentPage,
      limit: this.takeCount,
      total,
      totalPage: Math.max(1, Math.ceil(total / this.takeCount)),
    };
  }
}
