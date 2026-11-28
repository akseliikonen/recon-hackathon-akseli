// Number formatting. Honesty rule (U4): round, never fabricate precision.

const CURRENCY_SYMBOL: Record<string, string> = { EUR: "€", USD: "$", GBP: "£" };

export function currencySymbol(currency: string): string {
  return CURRENCY_SYMBOL[currency] ?? `${currency} `;
}

/** Compact money: €382M, €1.45M, €10.6k, −€3.2M. Two to three significant digits. */
export function money(value: number, currency = "EUR"): string {
  const sign = value < 0 ? "−" : "";
  const abs = Math.abs(value);
  const sym = currencySymbol(currency);
  if (abs >= 1e9) return `${sign}${sym}${trim(abs / 1e9, abs >= 1e10 ? 1 : 2)}bn`;
  if (abs >= 1e6) return `${sign}${sym}${trim(abs / 1e6, abs >= 1e8 ? 0 : abs >= 1e7 ? 1 : 2)}M`;
  if (abs >= 1e3) return `${sign}${sym}${trim(abs / 1e3, abs >= 1e5 ? 0 : 1)}k`;
  return `${sign}${sym}${trim(abs, 0)}`;
}

function trim(n: number, digits: number): string {
  return n.toFixed(digits).replace(/\.0+$|(\.\d*[1-9])0+$/, "$1");
}

/** Plain number with thin grouping: 1 180 000 → "1,180,000"; decimals trimmed. */
export function num(value: number, maxDigits = 2): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: maxDigits });
}

export function compact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e6) return `${trim(value / 1e6, abs >= 1e7 ? 1 : 2)}M`;
  if (abs >= 1e4) return `${trim(value / 1e3, 0)}k`;
  return num(value);
}

/** 26 → "26%". `fraction` treats the input as 0..1. */
export function pct(value: number, opts: { fraction?: boolean; digits?: number; signed?: boolean } = {}): string {
  const v = opts.fraction ? value * 100 : value;
  const s = trim(Math.abs(v), opts.digits ?? 1);
  const sign = v < 0 ? "−" : opts.signed && v > 0 ? "+" : "";
  return `${sign}${s}%`;
}

/** Price index vs the leader: 0.92 → "0.92". */
export function index(value: number): string {
  return value.toFixed(2);
}

/** Path plausibility: product of sim shares, 0..1 → "7.4%" / "100%" / "<0.1%". */
export function plausibilityPct(value: number): string {
  const v = value * 100;
  if (v >= 99.95) return "100%";
  if (v > 0 && v < 0.1) return "<0.1%";
  return `${v >= 10 ? v.toFixed(0) : v.toFixed(1)}%`;
}

export function titleCase(s: string): string {
  return s.replace(/[_-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

/** "Q1 2027" for a round offset from the calendar anchor. Round 0 = the anchor quarter. */
export function quarterLabel(startYear: number, startQuarter: number, round: number): string {
  const idx = startQuarter - 1 + round;
  return `Q${(idx % 4) + 1} ${startYear + Math.floor(idx / 4)}`;
}

export function shortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}
