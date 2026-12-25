import type { ListResponse } from '@cluberp/shared';

export function itemsAsList<T>(
  items: T[] | undefined,
  options?: { search?: string; match?: (row: T, search: string) => boolean; limit?: number; offset?: number },
): ListResponse<T> {
  const search = options?.search?.trim().toLowerCase() ?? '';
  const filtered =
    search && options?.match ? (items ?? []).filter((row) => options.match!(row, search)) : (items ?? []);
  const limit = options?.limit ?? 25;
  const offset = options?.offset ?? 0;
  const pageItems = filtered.slice(offset, offset + limit);
  return {
    items: pageItems,
    page: {
      limit,
      nextCursor: null,
      offset,
      total: filtered.length,
      hasMore: offset + limit < filtered.length,
    },
    sort: 'createdAt.desc',
    filters: {},
  };
}
