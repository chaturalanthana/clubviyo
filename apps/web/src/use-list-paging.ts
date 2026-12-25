import { useCallback, useState } from 'react';

export const LIST_PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;
export type ListPageSize = (typeof LIST_PAGE_SIZE_OPTIONS)[number];

export function useListPaging(defaultLimit: ListPageSize = 25) {
  const [offset, setOffset] = useState(0);
  const [limit, setLimitState] = useState<ListPageSize>(defaultLimit);
  const setLimit = useCallback((next: number) => {
    setLimitState((LIST_PAGE_SIZE_OPTIONS as readonly number[]).includes(next) ? (next as ListPageSize) : 25);
    setOffset(0);
  }, []);
  return { offset, setOffset, limit, setLimit };
}
