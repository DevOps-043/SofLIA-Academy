import type { PostgrestError } from '@supabase/supabase-js'

export const DEFAULT_PAGE_SIZE = 50
export const MAX_PAGE_SIZE = 100

type PageResponse<Row, Failure> = { data: Row[] | null; error: Failure | null }
type PageResult<Row, Failure> =
  | { data: Row[]; error: null }
  | { data: null; error: Failure }

/** Recorre una colección ordenada sin conservar las páginas procesadas. */
export async function visitSupabasePages<Row, Failure extends { message: string } = PostgrestError>(
  readPage: (from: number, to: number) => PromiseLike<PageResponse<Row, Failure>>,
  visit: (rows: Row[]) => void,
): Promise<Failure | null> {
  let offset = 0

  for (;;) {
    const result = await readPage(offset, offset + MAX_PAGE_SIZE - 1)
    if (result.error !== null) return result.error
    if (!result.data?.length) return null

    visit(result.data)
    offset += result.data.length
  }
}

/** Recoge una colección que el contrato requiere completa. Cada consulta debe usar un orden total. */
export async function readAllSupabasePages<Row, Failure extends { message: string } = PostgrestError>(
  readPage: (from: number, to: number) => PromiseLike<PageResponse<Row, Failure>>,
): Promise<PageResult<Row, Failure>> {
  const rows: Row[] = []
  const error = await visitSupabasePages(readPage, page => rows.push(...page))
  return error ? { data: null, error } : { data: rows, error: null }
}

/** Acota tanto las filas por página como los identificadores enviados en cada filtro IN. */
export async function readSupabasePagesByIds<Row, Failure extends { message: string } = PostgrestError>(
  ids: readonly string[],
  readPage: (ids: string[], from: number, to: number) => PromiseLike<PageResponse<Row, Failure>>,
): Promise<PageResult<Row, Failure>> {
  const keys = [...new Set(ids)]
  const rows: Row[] = []
  for (let offset = 0; offset < keys.length; offset += MAX_PAGE_SIZE) {
    const batch = keys.slice(offset, offset + MAX_PAGE_SIZE)
    const error = await visitSupabasePages((from, to) => readPage(batch, from, to), page => rows.push(...page))
    if (error) return { data: null, error }
  }
  return { data: rows, error: null }
}

export interface PaginationParams {
  page: number
  pageSize: number
  rangeFrom: number
  rangeTo: number
}

export interface OffsetPaginationParams {
  limit: number
  offset: number
  rangeFrom: number
  rangeTo: number
}

export interface PaginationMetadata {
  hasNextPage: boolean
  page: number
  pageSize: number
  total: number
  totalPages: number
}

export function parsePositiveInteger(
  value: string | null,
  fallback: number,
  max = Number.MAX_SAFE_INTEGER,
): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 1) return fallback
  return Math.min(Math.floor(parsed), max)
}

export function parsePaginationParams(
  searchParams: URLSearchParams,
  options?: { defaultPageSize?: number; maxPageSize?: number },
): PaginationParams {
  const pageSize = parsePositiveInteger(
    searchParams.get('pageSize') ?? searchParams.get('limit'),
    options?.defaultPageSize ?? DEFAULT_PAGE_SIZE,
    options?.maxPageSize ?? MAX_PAGE_SIZE,
  )
  const page = parsePositiveInteger(
    searchParams.get('page'), 1, Math.floor(Number.MAX_SAFE_INTEGER / pageSize),
  )
  const rangeFrom = (page - 1) * pageSize

  return {
    page,
    pageSize,
    rangeFrom,
    rangeTo: rangeFrom + pageSize - 1,
  }
}

export function parseOffsetPaginationParams(
  searchParams: URLSearchParams,
  options?: { defaultLimit?: number; maxLimit?: number },
): OffsetPaginationParams {
  const limit = parsePositiveInteger(
    searchParams.get('limit'),
    options?.defaultLimit ?? DEFAULT_PAGE_SIZE,
    options?.maxLimit ?? MAX_PAGE_SIZE,
  )
  const requestedOffset = Number(searchParams.get('offset') ?? 0)
  const offset = Number.isSafeInteger(requestedOffset) && requestedOffset >= 0 &&
    requestedOffset <= Number.MAX_SAFE_INTEGER - limit + 1
    ? requestedOffset
    : 0

  return {
    limit,
    offset,
    rangeFrom: offset,
    rangeTo: offset + limit - 1,
  }
}

export function buildPaginationMetadata(
  page: number,
  pageSize: number,
  total: number,
): PaginationMetadata {
  const totalPages = total > 0 ? Math.ceil(total / pageSize) : 0
  return {
    page,
    pageSize,
    total,
    totalPages,
    hasNextPage: page < totalPages,
  }
}
