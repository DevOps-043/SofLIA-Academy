import { describe, expect, it, vi } from 'vitest'
import {
  parseOffsetPaginationParams,
  parsePaginationParams,
  readAllSupabasePages,
  readSupabasePagesByIds,
} from '../pagination'

describe('parsePaginationParams', () => {
  it('mantiene los índices del rango dentro de enteros representables', () => {
    const { rangeFrom, rangeTo } = parsePaginationParams(new URLSearchParams({
      page: String(Number.MAX_SAFE_INTEGER),
      limit: '100',
    }))
    expect(Number.isSafeInteger(rangeFrom)).toBe(true)
    expect(Number.isSafeInteger(rangeTo)).toBe(true)
    expect(rangeTo - rangeFrom).toBe(99)
  })
})

describe('parseOffsetPaginationParams', () => {
  it.each(['-1', 'Infinity', '0.5', '9007199254740991'])(
    'restablece el desplazamiento inválido %s y limita el tamaño de página',
    (offset) => {
      expect(parseOffsetPaginationParams(new URLSearchParams({ limit: '1000', offset })))
        .toEqual({ limit: 100, offset: 0, rangeFrom: 0, rangeTo: 99 })
    },
  )
})

describe('readAllSupabasePages', () => {
  it('avanza por las filas recibidas hasta agotar la colección', async () => {
    const readPage = vi.fn()
      .mockResolvedValueOnce({ data: [1, 2], error: null })
      .mockResolvedValueOnce({ data: [3], error: null })
      .mockResolvedValueOnce({ data: [], error: null })

    await expect(readAllSupabasePages<number>(readPage))
      .resolves.toEqual({ data: [1, 2, 3], error: null })
    expect(readPage.mock.calls).toEqual([[0, 99], [2, 101], [3, 102]])
  })

  it('propaga un error sin devolver una colección parcial', async () => {
    const error = { code: '42501', message: 'Permiso denegado', details: '', hint: '' }
    const readPage = vi.fn()
      .mockResolvedValueOnce({ data: [1], error: null })
      .mockResolvedValueOnce({ data: null, error })

    await expect(readAllSupabasePages<number>(readPage))
      .resolves.toEqual({ data: null, error })
    expect(readPage).toHaveBeenCalledTimes(2)
  })
})

describe('readSupabasePagesByIds', () => {
  it('agrupa identificadores únicos y pagina cada lote de forma independiente', async () => {
    const ids = Array.from({ length: 101 }, (_, index) => String(index))
    const readPage = vi.fn(async (batch: string[], from: number, to: number) => ({
      data: batch.slice(from, to + 1),
      error: null,
    }))

    await expect(readSupabasePagesByIds([...ids, '0'], readPage))
      .resolves.toEqual({ data: ids, error: null })
    expect(readPage.mock.calls).toEqual([
      [ids.slice(0, 100), 0, 99],
      [ids.slice(0, 100), 100, 199],
      [['100'], 0, 99],
      [['100'], 1, 100],
    ])
  })
})
