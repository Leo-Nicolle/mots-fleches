import { describe, it, expect } from 'vitest'
import {
  Constructor,
  buildRawSlots,
  buildRuns,
  DictionaryIndex,
  AC3Solver,
  Filler,
} from '../src/index'
import type { GridCell, ConstructorPlacement } from '../src/index'
import { makeCells, setText, gridCapTruncated } from './helpers/grids'

/**
 * Word-first construction (`auto-fill/src/constructor.ts`), tested against the
 * contract in `.agents/tmp/constructor-contract.md`.
 *
 * Everything here is deterministic: tiny explicit dictionaries, no
 * `Math.random`/`Date.now`, and no reliance on the 460k-word dictionary.
 *
 * Semantics the tests assume (matching the engine + the contract's resolved
 * decisions, so an assertion failing means a real regression):
 *
 * - A word shorter than its run adds exactly ONE Definition at the cell
 *   immediately after the word (`run.cells[word.length]`); an equal-length word
 *   adds none.
 * - A one-letter run is only invalid when its direction's grid dimension is
 *   ≥ 2 (a 1-row grid's vertical single cells, and a 1-column grid's horizontal
 *   single cells, are inherent and not a one-letter *word*).
 * - Connectivity is only enforced in genuine 2D grids; a 1×N / N×1 grid's
 *   Definition-split is allowed.
 * - 180° rotational symmetry mirrors `(x, y) → (cols-1-x, rows-1-y)`.
 * - Candidate words of every length in `[2, run.length]` are pooled and ranked
 *   by freedom score, so a shorter word may rank before a longer one.
 */

// ─── Helpers ────────────────────────────────────────────────────────────

/** Every word (run of length ≥ 2) in a complete grid, both directions. */
function collectWords(cells: GridCell[][]): string[] {
  return buildRuns(cells)
    .filter((r) => r.length >= 2)
    .map((r) => r.pattern)
}

/**
 * Orthogonal flood-fill over Letter cells (Definition cells excluded).
 * Mirrors the engine's own exemption: a 1-row or 1-column grid is connected by
 * construction (its Definition-split is inherent, not isolation).
 */
function isConnected(cells: GridCell[][]): boolean {
  const rows = cells.length
  const cols = cells[0]?.length ?? 0
  if (rows <= 1 || cols <= 1) return true

  const letters: { x: number; y: number }[] = []
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (!cells[y][x].definition) letters.push({ x, y })
    }
  }
  if (letters.length === 0) return true

  const seen = new Set<string>()
  const stack = [letters[0]]
  seen.add(`${letters[0].x},${letters[0].y}`)
  while (stack.length > 0) {
    const { x, y } = stack.pop()!
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx
      const ny = y + dy
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
      if (cells[ny][nx].definition) continue
      const key = `${nx},${ny}`
      if (seen.has(key)) continue
      seen.add(key)
      stack.push({ x: nx, y: ny })
    }
  }
  return seen.size === letters.length
}

/** A one-letter run in a direction whose grid dimension is ≥ 2 (invalid). */
function hasInvalidLength1Run(cells: GridCell[][]): boolean {
  const rows = cells.length
  const cols = cells[0]?.length ?? 0
  for (const run of buildRuns(cells)) {
    if (run.length !== 1) continue
    if (run.direction === 'horizontal' && cols >= 2) return true
    if (run.direction === 'vertical' && rows >= 2) return true
  }
  return false
}

/** Definition-cell coordinates. */
function definitionCells(cells: GridCell[][]): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = []
  cells.forEach((row, y) =>
    row.forEach((c, x) => {
      if (c.definition) out.push({ x, y })
    })
  )
  return out
}

/** True when the Definition pattern is 180° rotationally symmetric. */
function is180Symmetric(cells: GridCell[][]): boolean {
  const rows = cells.length
  const cols = cells[0]?.length ?? 0
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (cells[y][x].definition !== cells[rows - 1 - y][cols - 1 - x].definition) {
        return false
      }
    }
  }
  return true
}

/**
 * The shared invariants of every returned complete grid: no empty Letter cell,
 * no text on a Definition cell, every word in the dictionary, connected, and no
 * invalid one-letter run.
 */
function expectCompleteAndValid(cells: GridCell[][], words: string[]): void {
  for (const row of cells) {
    for (const c of row) {
      if (c.definition) expect(c.text).toBe('')
      else expect(c.text).toHaveLength(1)
    }
  }
  for (const w of collectWords(cells)) expect(words).toContain(w)
  expect(isConnected(cells)).toBe(true)
  expect(hasInvalidLength1Run(cells)).toBe(false)
}

/** The termination rule: a Definition sits immediately after the word's cells. */
function expectDefinitionImmediatelyAfterWord(p: ConstructorPlacement): void {
  if (p.definitionAdded === null) return
  const last = p.cells[p.cells.length - 1]
  if (p.direction === 'horizontal') {
    expect(p.definitionAdded).toEqual({ x: last.x + 1, y: last.y })
  } else {
    expect(p.definitionAdded).toEqual({ x: last.x, y: last.y + 1 })
  }
}

// ─── Tests ──────────────────────────────────────────────────────────────

describe('Constructor', () => {
  it('places an equal-length word with no Definition (1x3)', () => {
    const words = ['DOG', 'CAT', 'RAT']
    const result = new Constructor(new DictionaryIndex(words)).construct({
      rows: 1,
      cols: 3,
    })

    expect(result.status).toBe('solved')
    if (result.status !== 'solved') return

    expect(result.placements).toHaveLength(1)
    const p = result.placements[0]
    expect(p.word).toHaveLength(3)
    expect(words).toContain(p.word)
    // equal-length word fills the run → no Definition, no mirror
    expect(p.definitionAdded).toBeNull()
    expect(p.definitionMirrored).toBeNull()

    expect(definitionCells(result.cells)).toHaveLength(0)
    expectCompleteAndValid(result.cells, words)
  })

  it('adds exactly one Definition immediately after a shorter word (1x4)', () => {
    // A length-4 run filled with a 3-letter word: the Definition lands at the
    // run's last cell (index 3), leaving no remainder and no disconnect.
    const words = ['CAT', 'DOG', 'RAT']
    const result = new Constructor(new DictionaryIndex(words)).construct({
      rows: 1,
      cols: 4,
    })

    expect(result.status).toBe('solved')
    if (result.status !== 'solved') return

    expect(result.placements).toHaveLength(1)
    const p = result.placements[0]
    expect(p.word).toHaveLength(3)
    expect(words).toContain(p.word)
    // exactly one Definition, immediately after the word (run.cells[word.length])
    expect(p.definitionAdded).toEqual({ x: p.word.length, y: 0 })
    expect(p.definitionMirrored).toBeNull()
    expectDefinitionImmediatelyAfterWord(p)

    expect(definitionCells(result.cells)).toEqual([{ x: 3, y: 0 }])
    expectCompleteAndValid(result.cells, words)
  })

  it('splits a 1x6 run into [word][def][remainder] and fills the remainder', () => {
    // No 6-letter word: the first (shorter) word adds a Definition, and the
    // remaining run is filled by a second word. Assertions are structural —
    // the ranking may place a 2-letter word before a 3-letter one.
    const words = ['CAT', 'DOG', 'RAT', 'AB', 'CD', 'EF']
    const result = new Constructor(new DictionaryIndex(words)).construct({
      rows: 1,
      cols: 6,
    })

    expect(result.status).toBe('solved')
    if (result.status !== 'solved') return

    expect(result.placements.length).toBeGreaterThanOrEqual(1)

    // Termination rule: every Definition is immediately after its word; at least
    // one shorter word added a Definition (there is no 6-letter word).
    let definitionsAdded = 0
    for (const p of result.placements) {
      expectDefinitionImmediatelyAfterWord(p)
      if (p.definitionAdded !== null) definitionsAdded++
    }
    expect(definitionsAdded).toBeGreaterThan(0)

    // Every word slot is length >= 2, and the grid is complete and valid.
    expect(buildRawSlots(result.cells).every((s) => s.cells.length >= 2)).toBe(true)
    expectCompleteAndValid(result.cells, words)
  })

  it('rejects every candidate that leaves a one-letter run (1x5)', () => {
    // A 3-letter word in a length-5 run always leaves a length-1 remainder, so
    // every candidate is rejected and construct reports unsolved.
    const words = ['DOG', 'CAT', 'RAT']
    const result = new Constructor(new DictionaryIndex(words)).construct({
      rows: 1,
      cols: 5,
    })

    expect(result.status).toBe('unsolved')
    if (result.status === 'unsolved') {
      // a verdict (tree explored and pruned), never a budget cut
      expect(['dead-end', 'exhausted']).toContain(result.reason)
    }
  })

  it('AC-3 reports hasDeadEnd for a hand-built letter clash (2x2)', () => {
    // dict {AB, AC, BD}: the open 2x2 is AC-3 clean, but pre-filling row 0
    // with "AC" forces column 1 to start with 'C', and no word starts with 'C',
    // so column 1's domain is empty.
    const dict = new DictionaryIndex(['AB', 'AC', 'BD'])
    const cells = makeCells(2, 2, new Set())
    setText(cells, 0, 0, 'A')
    setText(cells, 1, 0, 'C') // row 0 = "AC"

    const solver = new AC3Solver(dict)
    solver.buildGraph(cells, buildRawSlots(cells))
    const res = solver.solve()

    expect(res.hasDeadEnd).toBe(true)
    expect(res.deadSlots.length).toBeGreaterThan(0)
  })

  it('AC-3 catches a placement that contradicts a crossing letter', () => {
    const dict = new DictionaryIndex(['AB', 'AC', 'BD'])
    const cells = makeCells(2, 2, new Set())
    const solver = new AC3Solver(dict)
    solver.buildGraph(cells, buildRawSlots(cells))
    expect(solver.solve().hasDeadEnd).toBe(false) // the open 2x2 is clean

    // placing "AC" in slot 0 (row 0) forces column 1 (slot 3) to start with 'C'
    const res = solver.setWord(0, 'AC')
    expect(res.hasDeadEnd).toBe(true)
    solver.revert()
  })

  it('backtracks past dead ends to complete a grid needing a non-first candidate', () => {
    // gridCapTruncated's 3x3 open grid has a unique fill (PLA/LAC/ACO) whose
    // first run's freedom-ranked candidates (LAC, then OFF) both dead-end, so
    // the constructor must undo two placements before PLA succeeds.
    const words = gridCapTruncated().words
    const dict = new DictionaryIndex(words)
    const result = new Constructor(dict).construct({ rows: 3, cols: 3 })

    expect(result.status).toBe('solved')
    if (result.status !== 'solved') return

    // more placement commits than the final solution's placements ⇒ an undo
    expect(result.nodes).toBeGreaterThan(result.placements.length)
    expectCompleteAndValid(result.cells, words)
  })

  it('is deterministic for identical options (1x3)', () => {
    const dict = new DictionaryIndex(['DOG', 'CAT', 'RAT'])
    const a = new Constructor(dict).construct({ rows: 1, cols: 3 })
    const b = new Constructor(dict).construct({ rows: 1, cols: 3 })

    expect(a.status).toBe('solved')
    expect(b.status).toBe('solved')
    if (a.status !== 'solved' || b.status !== 'solved') return

    expect(JSON.stringify(a.cells)).toBe(JSON.stringify(b.cells))
    expect(JSON.stringify(a.placements)).toBe(JSON.stringify(b.placements))
  })

  it('a 2x2 crossing grid satisfies every invariant', () => {
    const words = ['AB', 'CD', 'AC', 'BD']
    const result = new Constructor(new DictionaryIndex(words)).construct({
      rows: 2,
      cols: 2,
    })

    expect(result.status).toBe('solved')
    if (result.status !== 'solved') return

    // in a genuine 2D grid every maximal run (including length-1) is >= 2
    expect(buildRuns(result.cells).every((r) => r.length >= 2)).toBe(true)
    // two horizontal + two vertical words
    expect(collectWords(result.cells)).toHaveLength(4)
    expectCompleteAndValid(result.cells, words)
  })

  it('never completes a crossing run into a non-dictionary word', () => {
    // With {AB, BC, AC}, the branch AC/AB/BC would complete column 1 as "CC"
    // (not a word). The constructor must reject it and find AB/AB/BC instead,
    // whose column 1 is "BC" — a real word. `expectCompleteAndValid` would fail
    // if "CC" were ever emitted.
    const words = ['AB', 'BC', 'AC']
    const result = new Constructor(new DictionaryIndex(words)).construct({
      rows: 2,
      cols: 2,
    })

    expect(result.status).toBe('solved')
    if (result.status !== 'solved') return
    expectCompleteAndValid(result.cells, words)
  })

  it('a constructed grid re-feeds to AC3Solver/Filler as solved (2x2)', () => {
    const words = ['AB', 'CD', 'AC', 'BD']
    const dict = new DictionaryIndex(words)
    const result = new Constructor(dict).construct({ rows: 2, cols: 2 })

    expect(result.status).toBe('solved')
    if (result.status !== 'solved') return

    const cells = result.cells
    const slots = buildRawSlots(cells)

    // AC-3: no dead slot
    const solver = new AC3Solver(dict)
    solver.buildGraph(cells, slots)
    const solved = solver.solve()
    expect(solved.hasDeadEnd).toBe(false)
    expect(solved.deadSlots).toHaveLength(0)

    // Filler: already complete → solved with no further placements
    const fill = new Filler(dict).fill(cells, slots)
    expect(fill.status).toBe('solved')
  })

  it('symmetry: true yields a 180°-symmetric Definition pattern (1x6)', () => {
    // A shorter word's Definition is mirrored to (cols-1-x, rows-1-y): the
    // "AB" split adds Definitions at (2,0) and its mirror (3,0).
    const words = ['CAT', 'DOG', 'RAT', 'AB', 'CD', 'EF']
    const dict = new DictionaryIndex(words)
    const result = new Constructor(dict).construct({ rows: 1, cols: 6, symmetry: true })

    expect(result.status).toBe('solved')
    if (result.status !== 'solved') return

    expect(is180Symmetric(result.cells)).toBe(true)
    // a shorter word did trigger a (mirrored) Definition
    expect(definitionCells(result.cells).length).toBeGreaterThan(0)
    expectCompleteAndValid(result.cells, words)
  })

  it('symmetry: false and symmetry: true are both deterministic', () => {
    const dict = new DictionaryIndex(['DOG', 'CAT', 'RAT'])
    const offA = new Constructor(dict).construct({ rows: 1, cols: 3, symmetry: false })
    const offB = new Constructor(dict).construct({ rows: 1, cols: 3, symmetry: false })
    const onA = new Constructor(dict).construct({ rows: 1, cols: 3, symmetry: true })
    const onB = new Constructor(dict).construct({ rows: 1, cols: 3, symmetry: true })

    for (const r of [offA, offB, onA, onB]) expect(r.status).toBe('solved')
    if (
      offA.status !== 'solved' ||
      offB.status !== 'solved' ||
      onA.status !== 'solved' ||
      onB.status !== 'solved'
    ) {
      return
    }

    expect(JSON.stringify(offA.cells)).toBe(JSON.stringify(offB.cells))
    expect(JSON.stringify(onA.cells)).toBe(JSON.stringify(onB.cells))
  })
})
