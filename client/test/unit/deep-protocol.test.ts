import { describe, it, expect } from "vitest";
import { reassemble, shard } from "../../src/worker/deep-protocol";

/**
 * The pool's only non-trivial pure logic: sharding jobs into ranges and putting
 * the answers back by index. Both are what makes a 4-worker run and a 1-worker
 * run produce the same array, so they are pinned here.
 */
describe("shard", () => {
  it("splits into contiguous, non-empty ranges in ascending order", () => {
    expect(shard(10, 3)).toEqual([
      [0, 4],
      [4, 7],
      [7, 10],
    ]);
  });

  it("covers [0, total) exactly once", () => {
    for (const [total, parts] of [
      [10, 3],
      [7, 4],
      [1, 4],
      [512, 3],
    ]) {
      const ranges = shard(total, parts);
      const covered: number[] = [];
      for (const [start, end] of ranges) {
        expect(end).toBeGreaterThan(start);
        for (let i = start; i < end; i++) covered.push(i);
      }
      expect(covered).toEqual(Array.from({ length: total }, (_, i) => i));
    }
  });

  it("returns no range when there is no work", () => {
    expect(shard(0, 4)).toEqual([]);
  });

  it("never creates empty ranges (parts clamped to total)", () => {
    expect(shard(2, 4)).toEqual([
      [0, 1],
      [1, 2],
    ]);
  });

  it("is a single range when the pool cannot parallelise (size 1)", () => {
    expect(shard(6, 1)).toEqual([[0, 6]]);
  });

  it("is deterministic and independent of the parts count beyond the clamp", () => {
    expect(shard(9, 3)).toEqual(shard(9, 3));
    expect(shard(9, 100)).toEqual(shard(9, 9));
  });
});

describe("reassemble", () => {
  it("puts chunks back at their original index, not in arrival order", () => {
    const chunks = [
      { start: 2, items: ["c", "d"] }, // e.g. the worker that answered first
      { start: 0, items: ["a", "b"] },
    ];
    expect(reassemble(4, chunks)).toEqual(["a", "b", "c", "d"]);
  });

  it("keeps a missing item as a hole instead of shortening the list", () => {
    expect(reassemble(3, [{ start: 0, items: ["a"] }])).toEqual([
      "a",
      undefined,
      undefined,
    ]);
  });

  it("round-trips a sharded list in any chunk order", () => {
    const items = Array.from({ length: 10 }, (_, i) => i);
    const ranges = shard(items.length, 3);
    const chunks = ranges.map(([start, end]) => ({
      start,
      items: items.slice(start, end),
    }));
    expect(reassemble(items.length, chunks)).toEqual(items);
    expect(reassemble(items.length, [...chunks].reverse())).toEqual(items);
  });
});
