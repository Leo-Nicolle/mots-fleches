import { describe, it, expect } from 'vitest'
import { gridLayout } from '../src/grid-layout'
import type { GridCell } from '../src/index'

/** '#' = clue cell, anything else = letter. */
function grid(rows: string[]): GridCell[][] {
  return rows.map((r, y) => [...r].map((ch, x) => ({ x, y, definition: ch === '#', text: ch === '#' ? '' : ch })))
}

describe('gridLayout', () => {
  it('counts islands when a line of clue cells cuts the grid in two', () => {
    const l = gridLayout(grid(['#A#B#', 'CDEFG', '#####', 'HIJKL', 'MNOPQ']))
    expect(l.islands).toBe(2)
    expect(l.components).toBe(2)
  })

  it('finds the word two regions hang on, and the seam beside it', () => {
    // Two 3×2 blocks joined only through the row-2 word.
    const l = gridLayout(grid(['ABC#DEF', 'GHI#JKL', 'MNOPQRS']))
    expect(l.islands).toBe(1)
    expect(l.components).toBe(1)
    expect(l.cutWords).toBeGreaterThanOrEqual(1)
    expect(l.seamCrossings).toBeGreaterThan(0)
  })

  it('reports a well-knit open grid as one piece with no cut word', () => {
    const l = gridLayout(grid(['ABCD', 'EFGH', 'IJKL', 'MNOP']))
    expect(l.islands).toBe(1)
    expect(l.cutWords).toBe(0)
    expect(l.bridges).toBe(0)
    expect(l.largestOpenSquare).toBe(4)
  })

  it('tells clustered clue cells from evenly spread ones', () => {
    const clustered = gridLayout(grid(['AAAAAAA', 'A##AAAA', 'A##AAAA', 'AAAAAAA', 'AAAAAAA', 'AAAAAAA', 'AAAAAAA']))
    const spread = gridLayout(grid(['AAAAAAA', 'A#AAAAA', 'AAAAAAA', 'AAAA#AA', 'AAAAAAA', 'A#AAAAA', 'AAAAAA#']))
    expect(clustered.touchingShare).toBe(1)
    expect(spread.touchingShare).toBe(0)
    expect(spread.clarkEvans).toBeGreaterThan(clustered.clarkEvans)
  })
})
