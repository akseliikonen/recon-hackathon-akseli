// Small seeded text helpers for mocks. Wording is generic; every name comes from the packs.
import type { Rng } from "../rng";

export function lowerFirst(s: string): string {
  return s ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

export function upperFirst(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

export function stripDot(s: string): string {
  return s.trim().replace(/[.\s]+$/, "");
}

export function joinList(items: readonly string[], word = "and"): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} ${word} ${items[items.length - 1]}`;
}

/** Lower-case word tokens (≥ 3 chars) of free text / ids, for keyword relevance. */
export function tokens(text: string): Set<string> {
  const out = new Set<string>();
  for (const t of text.toLowerCase().split(/[^a-z0-9]+/)) if (t.length >= 3) out.add(t);
  return out;
}

export function overlap(a: Set<string>, b: Set<string>): number {
  let n = 0;
  for (const t of a) if (b.has(t)) n++;
  return n;
}

export function pick<T>(rng: Rng, arr: readonly T[]): T {
  return rng.pick(arr);
}

/** Rounds to a step (0.05 by default), never below `min`. */
export function roundTo(v: number, step = 0.05, min = 0): number {
  return Math.max(min, Math.round(v / step) * step);
}

/** Normalises weights to rough likelihoods that sum to 1 (2-decimal rounding, remainder on the largest). */
export function roughLikelihoods(weights: readonly number[]): number[] {
  const w = weights.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const sum = w.reduce((s, x) => s + x, 0);
  const base = sum > 0 ? w.map((x) => x / sum) : w.map(() => 1 / w.length);
  const r = base.map((x) => Math.max(0.05, Math.round(x * 20) / 20));
  const diff = Math.round((1 - r.reduce((s, x) => s + x, 0)) * 100) / 100;
  if (diff !== 0 && r.length) {
    const i = r.indexOf(Math.max(...r));
    r[i] = Math.round(Math.min(1, Math.max(0.05, r[i] + diff)) * 100) / 100;
  }
  return r.map((x) => Math.round(x * 100) / 100);
}

/** Compact money formatting for narratives (no false precision). */
export function fmtMoney(v: number, currency = ""): string {
  const a = Math.abs(v);
  const s = a >= 1e9 ? `${(v / 1e9).toFixed(1)}bn` : a >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : a >= 1e3 ? `${Math.round(v / 1e3)}k` : `${Math.round(v)}`;
  return currency ? `${s} ${currency}` : s;
}
