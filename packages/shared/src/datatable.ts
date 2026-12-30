import { z } from 'zod';
import { MAX_STORED_INTEGER } from './validation.js';
import { DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT, MAX_SEARCH_RESULTS } from './errors.js';

export const sortDirectionSchema = z.enum(['asc', 'desc']);

export const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_LIMIT).default(DEFAULT_PAGE_LIMIT),
  cursor: z.string().min(1).optional(),
  offset: z.coerce.number().int().min(0).max(MAX_STORED_INTEGER).optional(),
  sort: z
    .string()
    .regex(/^[a-zA-Z][a-zA-Z0-9_]*\.(asc|desc)$/)
    .optional(),
  search: z.string().max(200).optional(),
});

export type ListQueryInput = z.infer<typeof listQuerySchema>;

export type ParsedSort = {
  field: string;
  direction: 'asc' | 'desc';
};

export function parseSort(sort: string): ParsedSort {
  const [field, direction] = sort.split('.');
  if (!field || (direction !== 'asc' && direction !== 'desc')) {
    throw new Error(`Invalid sort: ${sort}`);
  }
  return { field, direction };
}

export type PageMeta = {
  limit: number;
  nextCursor: string | null;
  offset?: number;
  total?: number;
  hasMore: boolean;
};

export type ListResponse<T> = {
  items: T[];
  page: PageMeta;
  sort: string;
  filters: Record<string, string>;
};

export const liveSearchQuerySchema = z.object({
  q: z.string().min(1).max(200),
  limit: z.coerce.number().int().min(1).max(MAX_SEARCH_RESULTS).default(10),
});

export type LiveSearchItem = {
  id: string;
  label: string;
  secondary?: string;
  depth?: number;
  unitName?: string;
  onHand?: string | null;
  salesPrice?: string | null;
  purchasePrice?: string | null;
};

export type LiveSearchResponse = {
  items: LiveSearchItem[];
};

export type ListQueryConfig = {
  allowedSortFields: readonly string[];
  allowedFilterKeys: readonly string[];
  defaultSort: string;
  pagination: 'offset' | 'cursor';
  searchFields?: readonly string[];
};
