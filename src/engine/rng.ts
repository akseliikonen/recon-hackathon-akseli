/**
 * Seeded, stream-keyed RNG. All engine randomness goes through here (no global random source).
 *
 * createRng(...keys) hashes the keys (xmur3 over the keys joined with a unit
 * separator; numbers and strings are stringified, so 42 and "42" are the same key)
 * into four 32-bit seeds for sfc32. Different key lists give independent streams,
 * e.g. createRng(seed, nodeId, round, "surprise") for common random numbers (U6).
 */

export type RngKey = string | number;

export interface Rng {
  /** The keys this stream was created from. */
  readonly keys: readonly RngKey[];
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform integer in [min, maxInclusive]. */
  int(min: number, maxInclusive: number): number;
  /** Uniform element of a non-empty array. */
  pick<T>(arr: readonly T[]): T;
  /** True with probability p (p ≤ 0 → never, p ≥ 1 → always; NaN throws RangeError). */
  chance(p: number): boolean;
  /** Normally distributed sample (Box–Muller). */
  normal(mean?: number, sd?: number): number;
  /** Independent child stream keyed by this stream's keys + the extra keys. */
  fork(...keys: RngKey[]): Rng;
}

const SEP = "\u001f";

/** xmur3 string hash → generator of 32-bit seeds. */
function xmur3(str: string): () => number {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return h >>> 0;
  };
}

/** sfc32 PRNG → floats in [0, 1). */
function sfc32(a: number, b: number, c: number, d: number): () => number {
  return () => {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
}

export function createRng(...keys: RngKey[]): Rng {
  const frozen = Object.freeze([...keys]);
  const seed = xmur3(frozen.map(String).join(SEP));
  const raw = sfc32(seed(), seed(), seed(), seed());
  // Warm up: discard the first outputs so similar keys diverge fully.
  for (let i = 0; i < 12; i++) raw();

  let spareNormal: number | null = null;

  const rng: Rng = {
    keys: frozen,
    next: raw,
    int(min, maxInclusive) {
      if (!Number.isInteger(min) || !Number.isInteger(maxInclusive)) {
        throw new RangeError(`rng.int needs integers, got ${min}..${maxInclusive}`);
      }
      if (maxInclusive < min) throw new RangeError(`rng.int: max ${maxInclusive} < min ${min}`);
      return min + Math.floor(raw() * (maxInclusive - min + 1));
    },
    pick(arr) {
      if (arr.length === 0) throw new RangeError("rng.pick on an empty array");
      return arr[Math.floor(raw() * arr.length)];
    },
    chance(p) {
      if (Number.isNaN(p)) throw new RangeError("rng.chance(NaN)");
      if (p <= 0) return false;
      if (p >= 1) return true;
      return raw() < p;
    },
    normal(mean = 0, sd = 1) {
      if (spareNormal !== null) {
        const z = spareNormal;
        spareNormal = null;
        return mean + sd * z;
      }
      let u = 0;
      while (u === 0) u = raw();
      const v = raw();
      const r = Math.sqrt(-2 * Math.log(u));
      spareNormal = r * Math.sin(2 * Math.PI * v);
      return mean + sd * r * Math.cos(2 * Math.PI * v);
    },
    fork(...more) {
      return createRng(...frozen, ...more);
    },
  };
  return rng;
}
