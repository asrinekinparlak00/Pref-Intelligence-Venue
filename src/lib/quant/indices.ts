/**
 * Custom index construction from constituent daily (ideally total-return) price series.
 * Daily-rebalanced to target weights; level chain-linked from base 100.
 * A constituent enters when it has two consecutive prices; missing days are skipped
 * for that name (its weight is redistributed that day) and counted for transparency.
 */
export type Weighting = "equal" | "size" | "mv";

export interface Constituent {
  id: string; prices: Record<string, number>; size: number | null;
  /** Shares outstanding (offering_shares) for market-value weighting. */ shares?: number | null;
}

export interface IndexSeries {
  dates: string[]; level: number[]; members: number[]; returns: number[];
  coverageNote: string; missingObs: number;
}

export function buildIndex(cons: Constituent[], weighting: Weighting, base = 100): IndexSeries {
  const dateSet = new Set<string>();
  cons.forEach((c) => Object.keys(c.prices).forEach((d) => dateSet.add(d)));
  const dates = [...dateSet].sort();
  const level = [base], members = [0], returns = [0];
  let missingObs = 0;
  for (let t = 1; t < dates.length; t++) {
    let wsum = 0, rsum = 0, m = 0;
    for (const c of cons) {
      const p0 = c.prices[dates[t - 1]], p1 = c.prices[dates[t]];
      if (!(p0 > 0) || !(p1 > 0)) { if (p0 > 0 || p1 > 0) missingObs++; continue; }
      // mv: weight by the previous day's market value (shares × price), i.e. a true cap-weighted index
      const w = weighting === "equal" ? 1 : weighting === "mv" ? Math.max(0, (c.shares ?? 0) * p0) : Math.max(0, c.size ?? 0);
      if (w <= 0) continue;
      wsum += w; rsum += w * (p1 / p0 - 1); m++;
    }
    const r = wsum > 0 ? rsum / wsum : 0;
    returns.push(r); members.push(m); level.push(level[t - 1] * (1 + r));
  }
  const noSize = weighting === "size" ? cons.filter((c) => !(c.size && c.size > 0)).length
    : weighting === "mv" ? cons.filter((c) => !(c.shares && c.shares > 0)).length : 0;
  const label = weighting === "equal" ? "equal-weight" : weighting === "mv" ? "market-value-weight (shares × price)" : "face-size-weight";
  return {
    dates, level, members, returns, missingObs,
    coverageNote: `${cons.length} constituents, ${label}, daily rebalance` +
      (noSize ? `; ${noSize} without ${weighting === "mv" ? "share count" : "size"} excluded from this weighting` : ""),
  };
}

/** Rebase any date-keyed series to 100 at its first point (for mixing currencies/levels). */
export function rebase(prices: Record<string, number>): Record<string, number> {
  const ds = Object.keys(prices).sort();
  const p0 = prices[ds[0]];
  return Object.fromEntries(ds.map((d) => [d, (prices[d] / p0) * 100]));
}

/**
 * Index current-yield history from UNADJUSTED prices.
 * equal: mean of member yields; size: face-weighted mean yield; mv: aggregate yield of the
 * cap-weighted basket = Σ shares·coupon$ / Σ shares·price. Members without a coupon are skipped.
 */
export function indexYieldSeries(cons: (Constituent & { annual: number })[], weighting: Weighting): Record<string, number> {
  const dates = [...new Set(cons.flatMap((c) => Object.keys(c.prices)))].sort();
  const out: Record<string, number> = {};
  for (const d of dates) {
    let num = 0, den = 0, n = 0;
    for (const c of cons) {
      const p = c.prices[d];
      if (!(p > 0) || !(c.annual > 0)) continue;
      if (weighting === "equal") { num += (c.annual / p) * 100; den += 1; }
      else if (weighting === "size") { const f = c.size ?? 0; if (!(f > 0)) continue; num += f * (c.annual / p) * 100; den += f; }
      else { const sh = c.shares ?? 0; if (!(sh > 0)) continue; num += sh * c.annual; den += sh * p; }
      n++;
    }
    if (n >= 3 && den > 0) out[d] = weighting === "mv" ? (num / den) * 100 : num / den;
  }
  return out;
}
