import { describe, it, expect } from 'vitest';
import { Dico } from '../../src/worker/utils/dico';

/**
 * The knowability grades reach `Dico` as one byte per `dico.txt` spelling, in
 * `dico.txt` order, while `Dico` dedupes and folds the words into `words`. These
 * tests pin that alignment: a misalignment would silently score words with their
 * neighbour's grade, which is worse than no grades at all.
 */
describe('Dico knowability grades', () => {
  it('aligns a grade with its raw spelling, through the fold and the dedupe', () => {
    // `CÔTE` and `COTE` fold to the same key: the first occurrence keeps the
    // grade, exactly like it keeps the `wordsMap` slot.
    const raw = ['CHAT', 'CÔTE', 'COTE', 'ZORG'];
    const grades = new Uint8Array([grade(5), grade(2), grade(0), grade(0.5)]);
    const dico = new Dico();
    dico.load(raw, [], grades);

    expect(dico.zipfOf('CHAT')).toBeCloseTo(5, 5);
    expect(dico.zipfOf('COTE')).toBeCloseTo(2, 5);
    expect(dico.zipfOf('ZORG')).toBeCloseTo(0.5, 5);
    // Only one entry survived the dedupe, and it is the first one's grade.
    expect(dico.words.filter((w) => w === 'COTE')).toHaveLength(1);
  });

  it('reports an unattested word as zipf 0, not as unknown', () => {
    const dico = new Dico();
    dico.load(['LOBOPODE', 'CHAT'], [], new Uint8Array([0, grade(5)]));
    expect(dico.zipfOf('LOBOPODE')).toBe(0);
    expect(dico.zipfOf('CHAT')).toBeCloseTo(5, 5);
  });

  it('leaves a word past the asset unscored (a user word), not unattested', () => {
    // The user's own words are appended after the zip's, so they have no grade.
    const dico = new Dico();
    dico.load(['CHAT', 'MONMOT'], [], new Uint8Array([grade(5)]));
    expect(dico.zipfOf('MONMOT')).toBeUndefined();
    expect(dico.knowabilityMap().has('MONMOT')).toBe(false);
  });

  it('has no grades at all when the zip has no asset', () => {
    const dico = new Dico();
    dico.load(['CHAT'], [], null);
    expect(dico.grades).toBeNull();
    expect(dico.zipfOf('CHAT')).toBeUndefined();
    expect(dico.knowabilityMap().size).toBe(0);
  });

  it('folds a faithful spelling on lookup, so the UI can pass either', () => {
    const dico = new Dico();
    dico.load(['CÔTÉ'], [], new Uint8Array([grade(3)]));
    expect(dico.zipfOf('COTE')).toBeCloseTo(3, 5);
    expect(dico.zipfOf('Côté')).toBeCloseTo(3, 5);
  });

  it('reads a grade by word index, matching zipfOf', () => {
    const dico = new Dico();
    dico.load(['CHAT', 'LOBOPODE', 'VILIPENDASSIONS'], [], new Uint8Array([grade(5), 0, grade(2)]));
    // `words` is the deduped dictionary; its indexes are what `sorted`/`wordsMap` use.
    for (let i = 0; i < dico.words.length; i++) {
      expect(dico.zipfAt(i)).toBe(dico.zipfOf(dico.words[i]));
    }
    expect(dico.zipfAt(999)).toBeUndefined();
  });

  it('respects banned words when aligning grades', () => {
    const dico = new Dico();
    dico.load(['CHAT', 'CHIEN', 'ZORG'], ['CHIEN'], new Uint8Array([grade(5), grade(9), grade(1)]));
    expect(dico.zipfOf('CHIEN')).toBeUndefined();
    expect(dico.zipfOf('ZORG')).toBeCloseTo(1, 5);
  });
});

/** The byte `freq.bin` stores for a zipf value (scale 32, 0 = unattested). */
function grade(zipf: number): number {
  return zipf <= 0 ? 0 : Math.min(255, Math.max(1, Math.round(zipf * 32)));
}
