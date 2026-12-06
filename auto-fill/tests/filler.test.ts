import { describe, it, expect } from 'vitest'
import { DictionaryIndex, Filler } from '../src/index'
import type { GridCell, RawSlot, Placement } from '../src/index'

const normalize = (w: string) =>
  w.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()

const WORDS = [
  'DOG', 'CAT', 'RAT', 'BAT', 'POT', 'NOT', 'LOT', 'MAN', 'PAN', 'FAN',
  'SON', 'SUN', 'RUN', 'BUG', 'MUD', 'BED', 'RED', 'TEN', 'PEN', 'HEN',
].map(normalize)

function makeCells(rows: number, cols: number, def: Set<string>): GridCell[][] {
  return Array.from({ length: rows }, (_, y) =>
    Array.from({ length: cols }, (_, x) => ({
      x,
      y,
      definition: def.has(`${x},${y}`),
      text: '',
    }))
  )
}

function applyPlacements(cells: GridCell[][], placements: Placement[]): GridCell[][] {
  const out = cells.map((row) => row.map((c) => ({ ...c })))
  for (const p of placements) {
    p.cells.forEach(({ x, y }, i) => {
      out[y][x] = { ...out[y][x], text: p.word[i] }
    })
  }
  return out
}

function buildSlots(cells: GridCell[][], rows: number, cols: number): RawSlot[] {
  const slots: RawSlot[] = []
  for (let y = 0; y < rows; y++) {
    let run: { x: number; y: number }[] = []
    for (let x = 0; x <= cols; x++) {
      if (x === cols || cells[y][x].definition) {
        if (run.length > 1) slots.push({ direction: 'horizontal', cells: run })
        run = []
      } else run.push({ x, y })
    }
  }
  for (let x = 0; x < cols; x++) {
    let run: { x: number; y: number }[] = []
    for (let y = 0; y <= rows; y++) {
      if (y === rows || cells[y][x].definition) {
        if (run.length > 1) slots.push({ direction: 'vertical', cells: run })
        run = []
      } else run.push({ x, y })
    }
  }
  return slots
}

// 3x3 with two length-3 slots crossing at (1,1):
//   D . D
//   . . .
//   D . D
const CROSS_DEF = new Set(['0,0', '2,0', '0,2', '2,2'])

describe('Filler', () => {
  it('completes a crossing grid and respects intersections', () => {
    const dict = new DictionaryIndex(WORDS)
    const cells = makeCells(3, 3, CROSS_DEF)
    const filler = new Filler(dict)

    const result = filler.fill(cells, buildSlots(cells, 3, 3))
    expect(result.status).toBe('solved')
    const filled = result.status === 'solved'
      ? applyPlacements(cells, result.placements)
      : cells

    // every letter cell filled
    for (const row of filled) {
      for (const c of row) {
        if (!c.definition) expect(c.text).toHaveLength(1)
      }
    }

    // the two words share the letter at the crossing (1,1)
    const h = [filled[1][0].text, filled[1][1].text, filled[1][2].text].join('')
    const v = [filled[0][1].text, filled[1][1].text, filled[2][1].text].join('')
    expect(h[1]).toBe(v[1])
    expect(WORDS).toContain(h)
    expect(WORDS).toContain(v)
  })

  it('reports unsolved with dead slots when a slot has no valid word', () => {
    const dict = new DictionaryIndex(WORDS) // only length-3 words
    // 1x4 grid → a single length-4 slot, which has no word in the dict
    const cells = makeCells(1, 4, new Set())
    const filler = new Filler(dict)

    const result = filler.fill(cells, buildSlots(cells, 1, 4))
    expect(result.status).toBe('unsolved')
    if (result.status === 'unsolved') {
      expect(result.deadSlots.length).toBeGreaterThan(0)
    }
  })

  it('prefers priority words when filling', () => {
    const dict = new DictionaryIndex(['DOG', 'CAT', 'RAT'].map(normalize))
    // 1x3 grid → a single length-3 slot, no crossings
    const cells = makeCells(1, 3, new Set())
    const filler = new Filler(dict)
    const priority = new Map([['CAT', 1]])

    const result = filler.fill(cells, buildSlots(cells, 1, 3), { priority })
    expect(result.status).toBe('solved')
    if (result.status === 'solved') {
      expect(result.placements[0]?.word).toBe('CAT')
    }
  })

  it('fills the longest slot first with variableOrder "longest-first"', () => {
    // One 2-letter slot (domain 3) and one 4-letter slot (domain 4) on a single
    // row. MRV fills the 2-letter slot first; longest-first fills the 4-letter
    // slot first.
    const dict = new DictionaryIndex(
      ['AB', 'AC', 'AD', 'LION', 'CHAT', 'BIRD', 'WOLF'].map(normalize)
    )
    const cells = makeCells(1, 7, new Set(['2,0']))
    const slots = buildSlots(cells, 1, 7)

    const mrv = new Filler(dict).fill(cells, slots)
    expect(mrv.status).toBe('solved')
    if (mrv.status === 'solved') expect(mrv.placements[0].cells.length).toBe(2)

    const longest = new Filler(dict).fill(cells, slots, { variableOrder: 'longest-first' })
    expect(longest.status).toBe('solved')
    if (longest.status === 'solved') expect(longest.placements[0].cells.length).toBe(4)
  })
})
