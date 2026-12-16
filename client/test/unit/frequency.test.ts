import { describe, it, expect } from 'vitest';
import {
  GRADE_SCALE,
  KnowabilityTable,
  admitsWord,
  NEUTRAL_ZIPF,
  byKnowability,
  decodeFreq,
  gradePerSpelling,
  zipfOfGrade,
} from '../../src/worker/utils/frequency';

/** Encode the way `scripts/build-frequency.mjs` does, for the round-trip tests. */
function encode(grades: number[]): Uint8Array {
  const buf = new Uint8Array(4 + 1 + 4 + grades.length);
  buf.set([0x4d, 0x46, 0x46, 0x51]); // "MFFQ"
  buf[4] = 1;
  new DataView(buf.buffer).setUint32(5, grades.length, true);
  buf.set(grades, 9);
  return buf;
}

describe('freq.bin decoding', () => {
  it('reads the header and returns one byte per spelling', () => {
    const grades = decodeFreq(encode([0, 1, 96, 255]));
    expect(grades).not.toBeNull();
    expect(Array.from(grades!)).toEqual([0, 1, 96, 255]);
  });

  it('accepts an ArrayBuffer as well as a Uint8Array', () => {
    const bytes = encode([128]);
    const fromBuffer = decodeFreq(bytes.buffer);
    expect(Array.from(fromBuffer!)).toEqual([128]);
  });

  it('rejects a buffer that is not an asset, instead of throwing', () => {
    expect(decodeFreq(undefined)).toBeNull();
    expect(decodeFreq(null)).toBeNull();
    expect(decodeFreq(new Uint8Array([1, 2, 3]))).toBeNull();
    const badMagic = encode([1]);
    badMagic[0] = 0;
    expect(decodeFreq(badMagic)).toBeNull();
    const badVersion = encode([1]);
    badVersion[4] = 2;
    expect(decodeFreq(badVersion)).toBeNull();
    // A body shorter than the declared count is truncated, not a crash.
    const truncated = encode([1, 2, 3]).subarray(0, 10);
    expect(decodeFreq(truncated)).toBeNull();
  });

  it('maps a grade to zipf, keeping 0 as "unattested" and a missing grade as unknown', () => {
    expect(zipfOfGrade(0)).toBe(0);
    expect(zipfOfGrade(GRADE_SCALE * 4)).toBe(4);
    expect(zipfOfGrade(160)).toBe(5);
    expect(zipfOfGrade(undefined)).toBeUndefined();
  });
});

describe('gradePerSpelling + KnowabilityTable', () => {
  const spellings = ['CHAT', 'CÔTE', 'COTE', 'LOBOPODE', 'MONMOT'];

  it('aligns one grade per raw spelling and leaves user words unscored', () => {
    // The asset covers the first four spellings only (`MONMOT` is a user word).
    const grades = gradePerSpelling(spellings, new Uint8Array([160, 96, 0, 0]))!;
    expect(Array.from(grades.slice(0, 4))).toEqual([5, 3, 0, 0]);
    expect(Number.isNaN(grades[4])).toBe(true);
  });

  it('looks a word up by its fold, first spelling winning', () => {
    // The dictionary the solvers use is the deduped folded list, in its own order.
    const words = ['CHAT', 'COTE', 'LOBOPODE', 'MONMOT'];
    const grades = new Float32Array([5, 3, 0, NaN]);
    const table = KnowabilityTable.from(words, grades)!;
    expect(table.get('CHAT')).toBe(5);
    expect(table.get('Cote')).toBe(3); // folded on the way in
    expect(table.get('LOBOPODE')).toBe(0);
    expect(table.get('MONMOT')).toBeUndefined();
    expect(table.get('INCONNU')).toBeUndefined();
  });

  it('returns null when there is nothing to look up', () => {
    expect(KnowabilityTable.from([], new Float32Array(0))).toBeNull();
    expect(KnowabilityTable.from(['CHAT'], null)).toBeNull();
    expect(gradePerSpelling(spellings, null)).toBeNull();
  });
});

describe('admitsWord (the machine\'s floor)', () => {
  it('rejects only a word the asset says is unattested', () => {
    expect(admitsWord(0)).toBe(false);
    expect(admitsWord(0.5)).toBe(true);
    expect(admitsWord(2.13)).toBe(true); // PALERON: rare, but a fair answer
    expect(admitsWord(7)).toBe(true);
    // Unscored (a user word, a locale without an asset) is not "unknown".
    expect(admitsWord(undefined)).toBe(true);
  });
});

describe('byKnowability', () => {
  it('orders the most common word first, alphabetically among equals', () => {
    const words = [
      { word: 'ABRI', zipf: 5 },
      { word: 'ZORG', zipf: 0 },
      { word: 'CEDE', zipf: 5 },
    ];
    expect([...words].sort(byKnowability).map((w) => w.word)).toEqual(['ABRI', 'CEDE', 'ZORG']);
  });

  it('treats an unscored word as neutral, not obscure', () => {
    const words = [
      { word: 'ZORG', zipf: 0 },
      { word: 'MYOWN', zipf: undefined },
      { word: 'ABRI', zipf: 6 },
    ];
    // An unscored user word sits between "unattested" and the common core, so it
    // is neither buried nor promoted above a common word.
    expect([...words].sort(byKnowability).map((w) => w.word)).toEqual(['ABRI', 'MYOWN', 'ZORG']);
    expect(NEUTRAL_ZIPF).toBeGreaterThan(0);
    expect(NEUTRAL_ZIPF).toBeLessThan(6);
  });
});
