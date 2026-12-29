/** Rating tiers and coupon-structure classification for preferreds. */
import type { PreferredRow } from "../finkit/types";

const SP = ["AAA", "AA+", "AA", "AA-", "A+", "A", "A-", "BBB+", "BBB", "BBB-", "BB+", "BB", "BB-", "B+", "B", "B-", "CCC+", "CCC", "CCC-", "CC", "C", "D"];
const MD = ["Aaa", "Aa1", "Aa2", "Aa3", "A1", "A2", "A3", "Baa1", "Baa2", "Baa3", "Ba1", "Ba2", "Ba3", "B1", "B2", "B3", "Caa1", "Caa2", "Caa3", "Ca", "C"];
const IG_CUTOFF = SP.indexOf("BBB-"); // index 9, same position as Baa3 in MD

export type CreditTier = "IG" | "HY" | "NR";

/** Numeric notch (0 = AAA). Uses the LOWER of S&P / Moody's when both rated (conservative). */
export function ratingNotch(sp: string | null | undefined, moodys: string | null | undefined): number | null {
  const a = sp ? SP.indexOf(sp.replace(/\s.*$/, "")) : -1;
  const b = moodys ? MD.indexOf(moodys.replace(/\s.*$/, "")) : -1;
  const xs = [a, b].filter((x) => x >= 0);
  return xs.length ? Math.max(...xs) : null;
}
export function creditTier(sp: string | null | undefined, moodys: string | null | undefined): CreditTier {
  const n = ratingNotch(sp, moodys);
  if (n === null) return "NR";
  return n <= IG_CUTOFF ? "IG" : "HY";
}
export const notchLabel = (n: number | null) => (n === null ? "NR" : SP[n] ?? "NR");

export type CouponStructure = "fixed" | "floating" | "fixed_to_float";
/**
 * FinKit's preferred screener has no coupon-type column, so it is inferred from
 * the security name (the convention issuers and FinKit names follow). Shown as
 * "inferred" in the UI; override per asset in config if a name is ambiguous.
 */
export function couponStructure(row: Pick<PreferredRow, "name">, overrides: Record<string, CouponStructure> = {}, assetId?: string): CouponStructure {
  if (assetId && overrides[assetId]) return overrides[assetId];
  const n = row.name.toLowerCase();
  if (/fixed[\s-]*(rate)?[\s-]*(to|\/)[\s-]*float|fixed[\s-]*to[\s-]*reset|fixed-rate reset|reset rate/.test(n)) return "fixed_to_float";
  if (/floating|float rate|adjustable|sofr|libor/.test(n)) return "floating";
  return "fixed";
}
export const COUPON_LABEL: Record<CouponStructure, string> = { fixed: "Fixed", floating: "Floating", fixed_to_float: "Fixed-to-Float" };

/** Approximate yield to call for a preferred at par call, coupon paid `freq` times/year. Percent. */
export function yieldToCall(price: number, couponPct: number, par: number, callDate: string | null, asOf: string, freq = 4): number | null {
  if (!callDate || !(price > 0)) return null;
  const years = (new Date(callDate).getTime() - new Date(asOf).getTime()) / (365.25 * 864e5);
  if (years <= 0) return null; // already callable: yield-to-worst is effectively current yield / call at any time
  const n = Math.max(1, Math.round(years * freq));
  const c = (couponPct / 100) * par / freq;
  const pv = (y: number) => { let v = 0; for (let k = 1; k <= n; k++) v += c / Math.pow(1 + y / freq, k); return v + par / Math.pow(1 + y / freq, n); };
  let lo = -0.9, hi = 2;
  for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (pv(m) > price) lo = m; else hi = m; }
  return ((lo + hi) / 2) * 100;
}

/** Current yield from coupon, par and price (percent). */
export const currentYield = (couponPct: number, par: number, price: number) => (price > 0 ? (couponPct * par) / price : NaN);

/**
 * Yield to worst for a preferred at `price`: the lower of yield to first call (at par) and
 * the perpetual / running current yield. Already-callable issues trading above par are
 * worked out as a call in 30 days, which is the realistic worst case.
 */
export function yieldToWorst(price: number, couponPct: number, par: number, callDate: string | null, asOf: string, freq = 4): number {
  const cy = currentYield(couponPct, par, price);
  if (!(price > 0) || !(couponPct > 0)) return NaN;
  let ytc = yieldToCall(price, couponPct, par, callDate, asOf, freq);
  if (ytc === null && callDate && callDate <= asOf && price > par) {
    const soon = new Date(new Date(asOf).getTime() + 30 * 864e5).toISOString().slice(0, 10);
    ytc = yieldToCall(price, couponPct, par, soon, asOf, 12);
  }
  return ytc === null ? cy : Math.min(cy, ytc);
}

export interface FloatTerms { index: string; spreadBp: number }
/** Floating / reset terms from a security name, e.g. "3M SOFR + 0.50%", "3-mo LIBOR + 0.65", "5yr UST + 3.2". */
export function parseFloatTerms(name: string): FloatTerms | null {
  const m = name.match(/((?:\d+\s*-?\s*(?:m|mo|month|yr|y|year)s?\.?\s*)?(?:term\s+)?(SOFR|LIBOR|UST|Treasury|CMT|T-?Bill|Prime))\s*\+\s*(\d+(?:\.\d+)?)\s*(%|bps?|bp)?/i);
  if (!m) return null;
  const v = Number(m[3]);
  const unit = (m[4] ?? "").toLowerCase();
  const spreadBp = unit.startsWith("bp") ? v : v < 20 ? v * 100 : v; // "0.50" → 50bp, "325" → 325bp
  return { index: m[1].replace(/\s+/g, " ").trim(), spreadBp };
}
