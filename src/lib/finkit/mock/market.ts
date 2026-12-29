/**
 * Synthetic market: shared factors (rates, credit, equity) drive every mock series so
 * correlations, spreads and tail behaviour look realistic enough to exercise the analytics.
 */
import { businessDays, rngFor } from "./rng";
import { MOCK_AS_OF, MOCK_CEFS, MOCK_ETFS, MOCK_HISTORY_START, MOCK_ISSUERS, MOCK_PREFERREDS, etfId } from "./universe";

export const DAYS = businessDays(MOCK_HISTORY_START, MOCK_AS_OF);

interface Factors { rate10y: number[]; dRate: number[]; credit: number[]; equity: number[]; cds5y: number[]; sofr: number[] }

let _factors: Factors | null = null;
export function factors(): Factors {
  if (_factors) return _factors;
  const g = rngFor("factors");
  const n = DAYS.length;
  const rate10y: number[] = [], dRate: number[] = [], credit: number[] = [], equity: number[] = [], cds5y: number[] = [], sofr: number[] = [];
  let r = 4.05, c = 0, cds = 68, s = 5.3;
  for (let i = 0; i < n; i++) {
    const eq = g.fat(0.015, 3.5, -0.8) * 0.0095 + 0.0004;
    const cr = -0.45 * eq / 0.0095 + g.normal() * 0.9; // credit shock, negatively tied to equity
    const dr = g.normal() * 0.055 + 0.25 * cr * 0.01 - (r - 4.2) * 0.002;
    r += dr; c = c * 0.995 + cr; cds = Math.max(35, cds * 0.996 + 68 * 0.004 + cr * 1.6);
    s = Math.max(3.4, s - 0.0018 + g.normal() * 0.004);
    rate10y.push(+r.toFixed(4)); dRate.push(dr); credit.push(cr); equity.push(eq); cds5y.push(+cds.toFixed(2)); sofr.push(+s.toFixed(3));
  }
  _factors = { rate10y, dRate, credit, equity, cds5y, sofr };
  return _factors;
}

export interface Series { price: number[]; div: number[]; volume: number[]; nav?: number[] }
const cache = new Map<string, Series>();

function exDayIndices(freqPerYear: number, seed: string): Set<number> {
  const g = rngFor("ex-" + seed);
  const step = Math.round(252 / freqPerYear);
  const offset = Math.floor(g.r() * step);
  const s = new Set<number>();
  for (let i = offset; i < DAYS.length; i += step) s.add(i);
  return s;
}

/** Back out a path ending at `last` from multiplicative returns. */
function pathFromReturns(rets: number[], last: number): number[] {
  const p = new Array(rets.length);
  p[rets.length - 1] = last;
  for (let i = rets.length - 1; i > 0; i--) p[i - 1] = p[i] / (1 + rets[i]);
  return p;
}

export function seriesFor(assetId: string): Series | null {
  if (cache.has(assetId)) return cache.get(assetId)!;
  const F = factors();
  const n = DAYS.length;
  let out: Series | null = null;

  const pref = MOCK_PREFERREDS.find((p) => p.asset_id === assetId);
  const iss = MOCK_ISSUERS.find((i) => `${i.ticker}:${i.exchange}` === assetId);
  const cef = MOCK_CEFS.find((c) => c.asset_id === assetId);
  const etf = MOCK_ETFS.find((e) => etfId(e) === assetId);

  if (pref) {
    const g = rngFor("px-" + assetId);
    const dur = pref._coupon === "floating" ? 1.2 : pref._coupon === "fixed_to_float" ? 4.5 : 11 * (25 / Math.max(pref.nominal_yield ?? 5, 3)) / 4;
    const hy = !/^BBB|^A/.test(pref.sp_rating ?? "") ? 1.8 : 1;
    const ex = exDayIndices(4, assetId);
    const div = new Array(n).fill(0);
    const rets = new Array(n).fill(0);
    const q = ((pref.nominal_yield ?? 5) / 100) * 25 / 4;
    const lastPx = 25 * (pref.nominal_yield ?? 5) / (pref.current_yield ?? 6);
    for (let i = 1; i < n; i++) {
      const carry = q / lastPx / 63;
      rets[i] = -dur * F.dRate[i] / 100 - 0.0006 * hy * F.credit[i] + 0.12 * F.equity[i] + g.fat(0.01, 3, -0.5) * 0.0035 * hy + carry;
      if (ex.has(i)) { div[i] = +q.toFixed(4); rets[i] -= q / lastPx; }
    }
    out = { price: pathFromReturns(rets, lastPx).map((x) => +x.toFixed(3)), div, volume: rets.map(() => Math.round(Math.max(800, (pref.size ?? 1e8) / 25 * 0.0012 * (0.4 + g.r() * 1.6)))) };
  } else if (iss) {
    const g = rngFor("px-" + assetId);
    const beta = iss.sector === "utilities" ? 0.55 : iss.sector === "real_estate" ? 1.1 : 1.15;
    const idio = iss.vol / Math.sqrt(252);
    const ex = exDayIndices(4, assetId);
    const div = new Array(n).fill(0);
    const rets = new Array(n).fill(0);
    const q = iss.price * iss.divYield / 100 / 4;
    for (let i = 1; i < n; i++) {
      rets[i] = beta * F.equity[i] - 0.001 * F.credit[i] * (iss.sp.startsWith("B") && !iss.sp.startsWith("BBB") ? 2 : 1) + g.fat(0.02, 3.5, -0.7) * idio * 0.75;
      if (ex.has(i)) { div[i] = +q.toFixed(4); rets[i] -= q / iss.price; }
    }
    out = { price: pathFromReturns(rets, iss.price).map((x) => +x.toFixed(2)), div, volume: rets.map(() => Math.round(iss.mcapUsd / iss.price * 0.004 * (0.5 + g.r()))) };
  } else if (cef) {
    const g = rngFor("px-" + assetId);
    const lev = (cef.leverage_ratio ?? 0) / 100;
    const eqBeta = ["us_equity", "covered_call", "sector_equity", "mlp", "real_estate"].includes(cef.category ?? "") ? 0.9 : 0.3;
    const dur = cef.category?.startsWith("municipal") ? 8 : cef.category === "preferreds" ? 6 : 3;
    const ex = exDayIndices(12, assetId);
    const navRets = new Array(n).fill(0);
    const div = new Array(n).fill(0);
    const d0 = cef.discount ?? -5;
    const discPath: number[] = new Array(n).fill(d0);
    for (let i = n - 2; i >= 0; i--) discPath[i] = d0 + (discPath[i + 1] - d0) * 0.97 + g.normal() * 0.55;
    for (let i = 1; i < n; i++) {
      navRets[i] = (1 / (1 - lev)) * (eqBeta * F.equity[i] - dur * F.dRate[i] / 100 * 0.6 - 0.0004 * F.credit[i]) + g.normal() * 0.002;
      if (ex.has(i)) { div[i] = cef.distribution_amount ?? 0; navRets[i] -= (cef.distribution_amount ?? 0) / (cef.nav ?? 10); }
    }
    const nav = pathFromReturns(navRets, cef.nav ?? 10);
    out = {
      nav: nav.map((x) => +x.toFixed(3)),
      price: nav.map((x, i) => +(x * (1 + discPath[i] / 100)).toFixed(3)),
      div, volume: navRets.map(() => Math.round(60_000 + g.r() * 250_000)),
    };
  } else if (etf) {
    const g = rngFor("px-" + assetId);
    const rets = new Array(n).fill(0);
    const div = new Array(n).fill(0);
    const ex = exDayIndices(12, assetId);
    for (let i = 1; i < n; i++) {
      if (etf.ticker === "BRDX") rets[i] = F.equity[i] + g.normal() * 0.0008;
      else if (etf.ticker === "LTRX") rets[i] = -17 * F.dRate[i] / 100 + g.normal() * 0.001;
      else if (etf.ticker === "HYBX") rets[i] = 0.3 * F.equity[i] - 3.5 * F.dRate[i] / 100 - 0.0008 * F.credit[i] + g.normal() * 0.0012;
      else rets[i] = -6 * F.dRate[i] / 100 - 0.0009 * F.credit[i] + 0.15 * F.equity[i] + g.normal() * 0.0015 + 0.0002;
      if (ex.has(i) && etf.ticker !== "BRDX") { div[i] = 0.16; rets[i] -= 0.005; }
    }
    const last = etf.ticker === "BRDX" ? 312 : etf.ticker === "LTRX" ? 88 : etf.ticker === "HYBX" ? 79 : 31.5;
    out = { price: pathFromReturns(rets, last).map((x) => +x.toFixed(3)), div, volume: rets.map(() => Math.round(etf.aum / last * 0.01 * (0.5 + g.r()))) };
  }
  if (out) cache.set(assetId, out);
  return out;
}

export function indexOfDate(d: string): number {
  // first index >= d
  let lo = 0, hi = DAYS.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (DAYS[m] < d) lo = m + 1; else hi = m; }
  return lo;
}
