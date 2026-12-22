import { it, expect } from 'vitest'
import { productBuffers } from './productGlass'

it.each([
  ['Architect', 3],
  ['Checkup', 1],
] as const)(
  'keeps the expected number of separate pieces for %s',
  (product, count) => {
    const { positions, normals, indices } = productBuffers(product)
    expect(
      positions.every(Number.isFinite) && normals.every(Number.isFinite),
    ).toBe(true)
    const parent = Array.from({ length: positions.length / 3 }, (_, i) => i)
    function root(i: number) {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]]
        i = parent[i]
      }
      return i
    }
    for (let i = 0; i < indices.length; i += 3) {
      const a = root(indices[i])
      parent[root(indices[i + 1])] = a
      parent[root(indices[i + 2])] = a
    }
    expect(new Set(parent.map((_, index) => root(index))).size).toBe(count)
    expect(
      indices.every(
        (index) => index >= 0 && index < parent.length && index < 65536,
      ),
    ).toBe(true)
  },
)
