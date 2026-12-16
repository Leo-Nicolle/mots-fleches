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
  wordFamily,
  themeConstruct,
  PatternCounter,
  runsOf,
} from '../src/theme-pack'
import { cleanUp } from '../src/grid-cleanup'
import { gridQuality, gridScore } from '../src/grid-quality'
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

  it('does not take a placement whose look-ahead costs more than a theme word is worth', () => {
    const ab = new DictionaryIndex(abDictionary(7))
    // Nothing is free (a cost is ≥ 0), so -1 refuses every placement.
    expect(packThemeWords(ab, emptyBoard(7, 7), ['ABBA'], { rng: mulberry32(1), wordValue: -1 }).placed).toHaveLength(0)
    expect(packThemeWords(ab, emptyBoard(7, 7), ['ABBA'], { rng: mulberry32(1), wordValue: Infinity }).placed).toHaveLength(1)
  })

  it('steers words away from running parallel one line apart', () => {
    const ab = new DictionaryIndex(abDictionary(7))
    const words = ['ABBA', 'BAAB', 'ABAB']
    const parallelPairs = (placed: { x: number; y: number; direction: string; word: string }[]) => {
      let n = 0
      for (const p of placed)
        for (const q of placed) {
          if (p === q || p.direction !== q.direction) continue
          const h = p.direction === 'horizontal'
          const gap = h ? q.y - p.y : q.x - p.x
          const [ps, qs] = h ? [p.x, q.x] : [p.y, q.y]
          if (gap === 2 && Math.min(ps + p.word.length, qs + q.word.length) - Math.max(ps, qs) >= 2) n++
        }
      return n
    }
    const off = packThemeWords(ab, emptyBoard(7, 7), words, {
      rng: mulberry32(1),
      wordValue: Infinity,
      leftover: { single: 0, two: 0, parallel1: 0, parallel2: 0 },
    })
    const on = packThemeWords(ab, emptyBoard(7, 7), words, { rng: mulberry32(1), wordValue: Infinity })
    expect(off.placed).toHaveLength(3)
    expect(parallelPairs(off.placed)).toBeGreaterThan(0)
    expect(on.placed).toHaveLength(3)
    expect(parallelPairs(on.placed)).toBe(0)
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

describe('wordFamily', () => {
  const dict = new DictionaryIndex(['PIRATE', 'PIRATES', 'PIRATEE', 'PIRATERIE', 'PIRAT', 'CHEVAL', 'CHEVAUX', 'CHEVALIER', 'BOULANGER', 'BOULANGERE', 'RHUM', 'RHUME', 'MER', 'MERS', 'MERLE'])

  it('finds relatives by prefix, closest length first', () => {
    expect(wordFamily(dict, 'PIRATE')).toEqual(['PIRAT', 'PIRATEE', 'PIRATES'])
    expect(wordFamily(dict, 'PIRATES')).toEqual(['PIRATEE', 'PIRATE', 'PIRAT', 'PIRATERIE'])
    expect(wordFamily(dict, 'CHEVAL')).toEqual(['CHEVAUX'])
    expect(wordFamily(dict, 'BOULANGER')).toEqual(['BOULANGERE'])
  })

  it('keeps short words to their plural, and far lengths out', () => {
    expect(wordFamily(dict, 'MER')).toEqual(['MERS'])
    expect(wordFamily(dict, 'CHEVAL', { maxDelta: 3 })).toEqual(['CHEVAUX', 'CHEVALIER'])
  })

  it('lets the caller veto a form that changes the meaning', () => {
    expect(wordFamily(dict, 'RHUM')).toEqual(['RHUME'])
    expect(wordFamily(dict, 'RHUM', { related: (f) => f !== 'RHUME' })).toEqual([])
  })
})

describe('DictionaryIndex.withPrefix', () => {
  it('matches a fixed start with any number of letters after it', () => {
    const dict = new DictionaryIndex(['PIRATE', 'PIRATES', 'PIRATERIE', 'PIROGUE', 'RHUM'])
    expect(dict.withPrefix('PIRAT').sort()).toEqual(['PIRATE', 'PIRATERIE', 'PIRATES'])
    expect(dict.withPrefix('PIRAT', 7, 7)).toEqual(['PIRATES'])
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

describe('cleanUp', () => {
  const dict = new DictionaryIndex(abDictionary(6))
  const words = new Set(abDictionary(6))
  /** '#' = clue cell. */
  const grid = (lines: string[]): GridCell[][] =>
    lines.map((l, y) => [...l].map((ch, x) => ({ x, y, definition: ch === '#', text: ch === '#' ? '' : ch })))

  it('removes the clue cell boxing in a 1-letter piece and a 2-letter word, keeping the grid valid', () => {
    const before = grid([
      '#A#A#',
      'AAAAA',
      '#A#AA', // inner clue cell: A alone on its left, AA on its right
      'AAAAA',
      '#AAAA',
    ])
    const theme = [{ word: 'AAAAA', x: 0, y: 1, direction: 'horizontal' as const }]
    const tidy = cleanUp(dict, before, theme, { deadline: performance.now() + 2000, maxLen: 6 })
    expect(tidy).not.toBeNull()
    const g = tidy!.cells
    expect(g[2][2].definition).toBe(false)
    expect(gridScore(gridQuality(g), 5 / 25)).toBeGreaterThan(gridScore(gridQuality(before), 5 / 25))
    // Theme letters stay; every run is a word; every clue cell defines one.
    for (let x = 0; x < 5; x++) expect(g[1][x].text).toBe('A')
    for (const r of buildRuns(g)) {
      if (r.length < 2) continue
      expect(words.has(r.cells.map(({ x, y }) => g[y][x].text).join(''))).toBe(true)
    }
    const b = emptyBoard(5, 5)
    g.forEach((row, y) => row.forEach((c, x) => {
      b.def[at(b, x, y)] = c.definition ? 1 : 0
      b.txt[at(b, x, y)] = c.text
    }))
    expect(wallClues(b)).toEqual([])
    expect(cluesAssignable(b, runsOf(b))).toBe(true)
    // The fill lists the words that are not all theme letters, as written.
    expect(tidy!.fill.length).toBe(buildRuns(g).filter((r) => r.length >= 2).length - 1)
    for (const p of tidy!.fill) expect(p.word).toBe(p.cells.map(({ x, y }) => g[y][x].text).join(''))
  })

  it('never removes a clue cell closing a theme word', () => {
    const before = grid([
      '#A#A#',
      'AAAAA',
      '#A#AA',
      'AAAAA',
      '#AAAA',
    ])
    // AA on row 2 is a theme word: its closing clue cell (2, 2) is fixed.
    const theme = [{ word: 'AA', x: 3, y: 2, direction: 'horizontal' as const }]
    const tidy = cleanUp(dict, before, theme, { deadline: performance.now() + 2000, maxLen: 6 })
    expect(tidy?.cells[2][2].definition ?? true).toBe(true)
  })
})
