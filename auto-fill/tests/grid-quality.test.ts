import { describe, it, expect } from 'vitest'
import { gridQuality, gridScore, algebraicConnectivity } from '../src/grid-quality'
import type { GridCell } from '../src/index'

/** '#' = clue cell, anything else = letter. */
function grid(rows: string[]): GridCell[][] {
  return rows.map((r, y) => [...r].map((ch, x) => ({ x, y, definition: ch === '#', text: ch === '#' ? '' : ch })))
}

describe('algebraicConnectivity', () => {
  it('is 0 for a disconnected graph and positive for a connected one', () => {
    expect(algebraicConnectivity(4, [[0, 1], [2, 3]])).toBeCloseTo(0)
    // Complete graph K3: normalised Laplacian eigenvalues 0, 1.5, 1.5.
    expect(algebraicConnectivity(3, [[0, 1], [1, 2], [0, 2]])).toBeCloseTo(1.5)
  })
})

describe('gridQuality', () => {
  const g = grid([
    '#A#B',
    'CDEF',
    '#GHI',
    'JK#L',
  ])
  const q = gridQuality(g)

  it('counts words, lengths and clue density', () => {
    // Across: CDEF, GHI, JK. Down: ADGK, BFIL, EH.
    expect(q.words).toBe(6)
    expect(q.clues).toBe(4)
    expect(q.clueDensity).toBeCloseTo(4 / 16)
    expect(q.avgLength).toBeCloseTo((4 + 3 + 2 + 4 + 4 + 2) / 6)
    expect(q.twoShare).toBeCloseTo(2 / 6)
  })

  it('leaves row 0 and column 0 out of the checked rate', () => {
    // Checkable letters: D E F G H I K L (8); L is only in BFIL (down).
    expect(q.checkedRate).toBeCloseTo(7 / 8)
  })

  it('reports the words through the bottom-right corner', () => {
    expect(q.cornerAcross).toBe(0) // L is alone across
    expect(q.cornerDown).toBe(4)
  })

  it('counts clue cells side by side off the staircase', () => {
    expect(q.touchingShare).toBe(0) // (2,3) is the only one
    const t = gridQuality(grid(['#A#B#', 'CD#EF', '#G#HI', 'JKLMN']))
    // Off the staircase: (2,1) and (2,2) touch each other.
    expect(t.touchingShare).toBe(1)
  })

  it('scores more theme letters and fewer short words higher', () => {
    expect(gridScore(q, 0.5)).toBeGreaterThan(gridScore(q, 0))
    expect(gridScore({ ...q, twoShare: 0 })).toBeGreaterThan(gridScore(q))
  })
})
