import { describe, it, expect } from 'vitest'
import { DictionaryIndex, buildRuns } from '../src/index'
import {
  emptyBoard,
  cloneBoard,
  packThemeWords,
  buildShape,
  firstDeadRun,
  arrowsAssignable,
  cluesAssignable,
  wallClues,
  lettersConnected,
  inflections,
  themeConstruct,
  PatternCounter,
} from '../src/theme-pack'
import type { Board } from '../src/theme-pack'
import type { GridCell } from '../src/index'

/** Deterministic PRNG so every test is reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Every string over {A, B} of length 2..max: any {A,B} pattern is fillable. */
function abDictionary(max: number): string[] {
  const out: string[] = []
  for (let len = 2; len <= max; len++) {
    for (let n = 0; n < 1 << len; n++) {
      let w = ''
      for (let k = 0; k < len; k++) w += n & (1 << k) ? 'B' : 'A'
      out.push(w)
    }
  }
  return out
}

const at = (b: Board, x: number, y: number) => y * b.cols + x

function runsInfo(b: Board) {
  const cells: GridCell[][] = []
  for (let y = 0; y < b.rows; y++) {
    cells.push([])
    for (let x = 0; x < b.cols; x++) {
      cells[y].push({ x, y, definition: !!b.def[at(b, x, y)], text: b.txt[at(b, x, y)] })
    }
  }
  return buildRuns(cells).map((r) => ({
    dir: r.direction,
    cells: r.cells.map(({ x, y }) => y * b.cols + x),
    pattern: r.pattern,
  }))
}

describe('emptyBoard', () => {
  it('lays the alternating clue staircase on row 0 and column 0', () => {
    const b = emptyBoard(5, 6)
    for (let x = 0; x < 6; x++) expect(!!b.def[at(b, x, 0)]).toBe(x % 2 === 0)
    for (let y = 0; y < 5; y++) expect(!!b.def[at(b, 0, y)]).toBe(y % 2 === 0)
    // Letters between the staircase clues, and the cell beside them, must stay letters.
    expect(b.keep[at(b, 1, 0)]).toBe(1)
    expect(b.keep[at(b, 1, 1)]).toBe(1)
  })
})

describe('packThemeWords', () => {
  const dict = new DictionaryIndex(['ABC', 'ABCD', 'XY', 'CAB', 'AB', 'BA'])

  it('closes a placed word with Definition cells and records it', () => {
    const res = packThemeWords(dict, emptyBoard(5, 5), ['ABC'], { rng: mulberry32(1) })
    expect(res.placed).toHaveLength(1)
    const p = res.placed[0]
    const dx = p.direction === 'horizontal' ? 1 : 0
    const dy = 1 - dx
    const b = res.board
    for (let k = 0; k < 3; k++) expect(b.txt[at(b, p.x + dx * k, p.y + dy * k)]).toBe('ABC'[k])
    const before = { x: p.x - dx, y: p.y - dy }
    const after = { x: p.x + dx * 3, y: p.y + dy * 3 }
    if (before.x >= 0 && before.y >= 0) expect(b.def[at(b, before.x, before.y)]).toBe(1)
    if (after.x < 5 && after.y < 5) expect(b.def[at(b, after.x, after.y)]).toBe(1)
  })

  it('skips a word that cannot fit anywhere', () => {
    const res = packThemeWords(dict, emptyBoard(3, 3), ['ABCD'], { rng: mulberry32(1) })
    expect(res.placed).toHaveLength(0)
    expect(res.skipped).toEqual(['ABCD'])
  })
})

describe('arrowsAssignable', () => {
  it('accepts the bare staircase grid', () => {
    const b = emptyBoard(5, 5)
    expect(arrowsAssignable(b, runsInfo(b))).toBe(true)
  })

  it('rejects two words that both need the single bottom exit of one clue', () => {
    // Column 0 below the staircase clue at (0,2) starts a vertical AND a
    // horizontal word at (0,3); only (0,2)'s bottom exit can feed either.
    const b = emptyBoard(6, 4)
    b.def[at(b, 0, 4)] = 0
    expect(arrowsAssignable(b, runsInfo(b))).toBe(false)
  })
})

describe('wallClues / cluesAssignable', () => {
  it('accepts the bare staircase grid: every clue cell defines a word', () => {
    const b = emptyBoard(5, 5)
    expect(wallClues(b)).toEqual([])
    expect(cluesAssignable(b, runsInfo(b))).toBe(true)
  })

  it('flags a clue cell with nothing to define (a wall)', () => {
    // Bottom-right corner: nothing starts right of it or below it.
    const b = emptyBoard(5, 5)
    b.def[at(b, 4, 4)] = 1
    expect(wallClues(b)).toEqual([at(b, 4, 4)])
    expect(cluesAssignable(b, runsInfo(b))).toBe(false)
  })

  it('accepts clue cells side by side when each defines its own word', () => {
    const b = emptyBoard(6, 5)
    for (const x of [2, 3, 4]) b.def[at(b, x, 3)] = 1
    // Each feeds the 2-letter run below it; the staircase above still feeds rows 1–2.
    expect(wallClues(b)).toEqual([])
    expect(cluesAssignable(b, runsInfo(b))).toBe(true)
  })

  it('a cut that leaves a staircase cell with nothing below makes it a wall', () => {
    const b = emptyBoard(5, 5)
    b.def[at(b, 4, 2)] = 1
    expect(wallClues(b)).toContain(at(b, 4, 0))
  })
})

describe('lettersConnected', () => {
  it('rejects a board split in two by a line of clue cells', () => {
    const b = emptyBoard(5, 5)
    expect(lettersConnected(b)).toBe(true)
    for (let x = 0; x < 5; x++) b.def[at(b, x, 2)] = 1
    expect(lettersConnected(b)).toBe(false)
  })
})

describe('inflections', () => {
  it('offers plural, singular and suffix feminines found in the dictionary', () => {
    const dict = new DictionaryIndex(['PIRATE', 'PIRATES', 'PIRATEE', 'CHEVAL', 'CHEVAUX', 'BOULANGER', 'BOULANGERE', 'RHUM', 'RHUME'])
    expect(inflections(dict, 'PIRATE')).toEqual(['PIRATES'])
    expect(inflections(dict, 'CHEVAL')).toEqual(['CHEVAUX'])
    expect(inflections(dict, 'PIRATES')).toEqual(['PIRATE'])
    expect(inflections(dict, 'BOULANGER')).toEqual([])
    expect(inflections(dict, 'BOULANGERE')).toEqual([])
    // A bare "+E" changes the word (RHUM → RHUME): never offered.
    expect(inflections(dict, 'RHUM')).toEqual([])
  })
})

describe('firstDeadRun', () => {
  it('names the first run that cannot be completed', () => {
    // No word has a B in the middle, so the row through (1,1) dies first.
    const dict = new DictionaryIndex(['AA', 'AB', 'BA', 'AAA', 'BAA', 'AAB'])
    const b = emptyBoard(3, 3)
    b.txt[at(b, 1, 1)] = 'B'
    const dead = firstDeadRun(dict, b)
    expect(dead).not.toBeNull()
    expect(dead!.cells).toContain(at(b, 1, 1))
  })

  it('returns null for a fillable board', () => {
    const dict = new DictionaryIndex(abDictionary(4))
    expect(firstDeadRun(dict, emptyBoard(4, 4))).toBeNull()
  })
})

describe('buildShape + themeConstruct', () => {
  const dict = new DictionaryIndex(abDictionary(9))

  it('shapes a packed board into a valid grid', () => {
    const rng = mulberry32(7)
    const pc = new PatternCounter(dict)
    const packed = packThemeWords(dict, emptyBoard(9, 9), ['ABBABA', 'BAAB'], { rng }, pc)
    const shaped = buildShape(dict, packed.board, { rng }, pc)
    expect(shaped).not.toBeNull()
    const runs = runsInfo(shaped!)
    expect(arrowsAssignable(shaped!, runs)).toBe(true)
    // Theme letters survive shaping untouched.
    packed.board.txt.forEach((t, i) => t && expect(shaped!.txt[i]).toBe(t))
    // Every letter cell is covered by a word of 2+ letters.
    const covered = new Set(runs.filter((r) => r.cells.length >= 2).flatMap((r) => r.cells))
    shaped!.def.forEach((d, i) => !d && expect(covered.has(i)).toBe(true))
    // Packing never mutates its input.
    expect(cloneBoard(packed.board)).toEqual(packed.board)
  })

  it('builds a complete grid holding the theme words', () => {
    const words = new Set(abDictionary(9))
    const res = themeConstruct(dict, 9, 9, ['ABBABA', 'BAAB', 'BBBAAA'], {
      rng: mulberry32(3),
      budgetMs: 5000,
    })
    expect(res.status).toBe('solved')
    expect(res.placed.length).toBeGreaterThan(0)
    for (const r of buildRuns(res.cells!)) {
      if (r.length < 2) continue
      expect(words.has(r.cells.map(({ x, y }) => res.cells![y][x].text).join(''))).toBe(true)
    }
    // Every clue cell defines a word, and every word gets a clue.
    const b = emptyBoard(9, 9)
    res.cells!.forEach((row, y) => row.forEach((c, x) => {
      b.def[at(b, x, y)] = c.definition ? 1 : 0
      b.txt[at(b, x, y)] = c.text
    }))
    expect(wallClues(b)).toEqual([])
    expect(cluesAssignable(b, runsInfo(b))).toBe(true)
    expect(lettersConnected(b)).toBe(true)
  })
})
