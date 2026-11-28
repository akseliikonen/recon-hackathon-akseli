import { describe, expect, it } from "vitest";
import { createRng } from "../src/engine/rng";

const take = <T>(n: number, f: () => T): T[] => Array.from({ length: n }, f);

describe("rng determinism", () => {
  it("same keys give the same sequence", () => {
    const a = createRng(42, "node-1", 3, "surprise");
    const b = createRng(42, "node-1", 3, "surprise");
    expect(take(50, () => a.next())).toEqual(take(50, () => b.next()));
  });

  it("numbers and their string form are the same key", () => {
    expect(createRng(42).next()).toBe(createRng("42").next());
  });

  it("fork is deterministic and equals createRng with the concatenated keys", () => {
    const parent = createRng(7, "root");
    parent.next(); // parent's position must not matter
    const f1 = parent.fork("actor", "comp-a");
    const f2 = createRng(7, "root", "actor", "comp-a");
    expect(take(20, () => f1.next())).toEqual(take(20, () => f2.next()));
    expect(f1.keys).toEqual([7, "root", "actor", "comp-a"]);
  });
});

describe("rng stream independence", () => {
  it("different keys give different sequences", () => {
    const streams = [
      createRng(42, "n", 1, "surprise"),
      createRng(42, "n", 1, "macro"),
      createRng(42, "n", 2, "surprise"),
      createRng(43, "n", 1, "surprise"),
      createRng(42, "n1", "surprise"),
    ].map((r) => take(10, () => r.next()));
    const unique = new Set(streams.map((s) => s.join(",")));
    expect(unique.size).toBe(streams.length);
  });

  it("key boundaries matter (\"ab\",\"c\" ≠ \"a\",\"bc\")", () => {
    expect(createRng("ab", "c").next()).not.toBe(createRng("a", "bc").next());
  });

  it("consuming one stream does not affect another", () => {
    const a1 = createRng(1, "a");
    const b1 = createRng(1, "b");
    const bRef = take(5, () => b1.next());
    const a2 = createRng(1, "a");
    take(100, () => a2.next());
    const b2 = createRng(1, "b");
    expect(take(5, () => b2.next())).toEqual(bRef);
    expect(a1.next()).toBe(createRng(1, "a").next());
  });

  it("adjacent seeds are uncorrelated (rough check)", () => {
    const xs = take(500, (() => { let i = 0; return () => createRng(i++).next(); })());
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    expect(mean).toBeGreaterThan(0.43);
    expect(mean).toBeLessThan(0.57);
  });
});

describe("rng ranges", () => {
  const r = createRng("ranges");

  it("next() is in [0, 1) with a sane mean", () => {
    const xs = take(10_000, () => r.next());
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThan(1);
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    expect(Math.abs(mean - 0.5)).toBeLessThan(0.02);
  });

  it("int(min, max) is inclusive on both ends and integer", () => {
    const xs = take(5_000, () => r.int(-2, 3));
    expect(xs.every(Number.isInteger)).toBe(true);
    expect(new Set(xs)).toEqual(new Set([-2, -1, 0, 1, 2, 3]));
    expect(r.int(5, 5)).toBe(5);
    expect(() => r.int(3, 2)).toThrow(RangeError);
    expect(() => r.int(0.5, 2)).toThrow(RangeError);
  });

  it("pick returns elements of the array and covers all of them", () => {
    const arr = ["a", "b", "c"] as const;
    const picks = take(300, () => r.pick(arr));
    expect(new Set(picks)).toEqual(new Set(arr));
    expect(() => r.pick([])).toThrow(RangeError);
  });

  it("chance(p) respects edges and frequency", () => {
    expect(take(100, () => (r.chance(0) ? 1 : 0)).every((x) => x === 0)).toBe(true);
    expect(take(100, () => (r.chance(1) ? 1 : 0)).every((x) => x === 1)).toBe(true);
    expect(() => r.chance(Number.NaN)).toThrow(RangeError);
    const hits = take(10_000, () => (r.chance(0.3) ? 1 : 0)).reduce((s: number, x) => s + x, 0);
    expect(hits / 10_000).toBeGreaterThan(0.28);
    expect(hits / 10_000).toBeLessThan(0.32);
  });

  it("normal(mean, sd) has roughly the requested moments", () => {
    const xs = take(20_000, () => r.normal(10, 2));
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length);
    expect(Math.abs(mean - 10)).toBeLessThan(0.1);
    expect(Math.abs(sd - 2)).toBeLessThan(0.1);
    expect(xs.every(Number.isFinite)).toBe(true);
  });
});
