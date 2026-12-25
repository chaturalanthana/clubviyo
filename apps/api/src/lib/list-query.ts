import {
  DEFAULT_PAGE_LIMIT,
  MAX_PAGE_LIMIT,
  listQuerySchema,
  parseSort,
  type ListQueryConfig,
  type ListResponse,
  type PageMeta,
} from '@cluberp/shared';
import { Errors } from '../errors/app-error.js';

export type ResolvedListQuery = {
  limit: number;
  offset: number;
  sortField: string;
  sortDirection: 'asc' | 'desc';
  sort: string;
  search?: string;
  filters: Record<string, string>;
};

const FILTER_PREFIX = 'filter[';

export function parseListQuery(raw: Record<string, unknown>, config: ListQueryConfig): ResolvedListQuery {
  const parsed = listQuerySchema.safeParse(raw);
  if (!parsed.success) {
    throw Errors.validation('Invalid list query.');
  }
  const sort = parsed.data.sort || config.defaultSort;
  const { field, direction } = parseSort(sort);
  if (!config.allowedSortFields.includes(field)) {
    throw Errors.validation('Sort field is not allowed.', { sort: `Field "${field}" is not sortable.` });
  }
  const filters: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!key.startsWith(FILTER_PREFIX) || !key.endsWith(']')) continue;
    const filterKey = key.slice(FILTER_PREFIX.length, -1);
    if (!config.allowedFilterKeys.includes(filterKey)) {
      throw Errors.validation('Filter is not allowed.', { [key]: `Filter "${filterKey}" is not allowed.` });
    }
    if (typeof value !== 'string' || value.length === 0) {
      throw Errors.validation('Filter values must be non-empty strings.', { [key]: 'Invalid filter.' });
    }
    filters[filterKey] = value;
  }
  const nestedFilters = raw.filter;
  if (nestedFilters && typeof nestedFilters === 'object' && !Array.isArray(nestedFilters)) {
    for (const [filterKey, value] of Object.entries(nestedFilters as Record<string, unknown>)) {
      if (!config.allowedFilterKeys.includes(filterKey)) {
        throw Errors.validation('Filter is not allowed.', {
          [`filter[${filterKey}]`]: `Filter "${filterKey}" is not allowed.`,
        });
      }
      if (typeof value === 'string' && value.length > 0) filters[filterKey] = value;
    }
  }
  return {
    limit: Math.min(parsed.data.limit ?? DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT),
    offset: parsed.data.offset ?? 0,
    sortField: field,
    sortDirection: direction,
    sort,
    search: parsed.data.search,
    filters,
  };
}

export function listResponse<T>(input: {
  items: T[];
  limit: number;
  sort: string;
  filters: Record<string, string>;
  offset?: number;
  total?: number;
  hasMore: boolean;
}): ListResponse<T> {
  const page: PageMeta = {
    limit: input.limit,
    nextCursor: null,
    hasMore: input.hasMore,
  };
  if (input.offset !== undefined) page.offset = input.offset;
  if (input.total !== undefined) page.total = input.total;
  return { items: input.items, page, sort: input.sort, filters: input.filters };
}

export function pageSlice<T>(rows: T[], limit: number): { items: T[]; hasMore: boolean } {
  const hasMore = rows.length > limit;
  return { items: hasMore ? rows.slice(0, limit) : rows, hasMore };
}
