/** Return, tail-risk and risk-adjusted metrics. Returns are simple, per period. */
import { excessKurtosis, mean, normInv, quantile, skewness, std } from "./stats";

export function simpleReturns(prices: number[]): number[] {
  const r: number[] = [];
  for (let i = 1; i < prices.length; i++) if (prices[i - 1] > 0 && Number.isFinite(prices[i])) r.push(prices[i] / prices[i - 1] - 1);
  return r;
}

/**
 * Cornish-Fisher adjusted quantile z_cf for confidence `alpha` (e.g. 0.95 → left tail 5%).
 *   z_cf = z + (z²−1)S/6 + (z³−3z)K/24 − (2z³−5z)S²/36
 * S = skewness, K = EXCESS kurtosis.
 */
export function cornishFisherZ(alpha: number, S: number, K: number): number {
  const z = normInv(1 - alpha);
  return z + ((z * z - 1) * S) / 6 + ((z ** 3 - 3 * z) * K) / 24 - ((2 * z ** 3 - 5 * z) * S * S) / 36;
}

export interface TailRisk {
  n: number; mean: number; vol: number; skew: number; exKurt: number;
  gaussianVaR: number; modifiedVaR: number; historicalVaR: number; cvarHistorical: number; alpha: number;
  /** Cornish-Fisher is only reliable for moderate moments (Maillard 2012); flagged in the UI. */
  cfWarning: string | null;
}

/** VaR figures are positive loss fractions per period (0.02 = 2% loss). */
export function tailRisk(returns: number[], alpha = 0.95): TailRisk {
  const mu = mean(returns), sd = std(returns), S = skewness(returns), K = excessKurtosis(returns);
  const zg = normInv(1 - alpha);
  const zcf = cornishFisherZ(alpha, S, K);
  const hv = -quantile(returns, 1 - alpha);
  const tail = returns.filter((r) => r <= -hv);
  return {
    n: returns.length, mean: mu, vol: sd, skew: S, exKurt: K, alpha,
    gaussianVaR: -(mu + zg * sd), modifiedVaR: -(mu + zcf * sd), historicalVaR: hv,
    cvarHistorical: tail.length ? -mean(tail) : NaN,
    cfWarning: cfDomainWarning(S, K, zcf, zg),
  };
}

export function maxDrawdown(prices: number[]): { mdd: number; peakIdx: number; troughIdx: number } {
  let peak = -Infinity, peakIdx = 0, mdd = 0, best = { mdd: 0, peakIdx: 0, troughIdx: 0 };
  prices.forEach((p, i) => {
    if (p > peak) { peak = p; peakIdx = i; }
    const dd = p / peak - 1;
    if (dd < mdd) { mdd = dd; best = { mdd: -dd, peakIdx, troughIdx: i }; }
  });
  return best;
}

export function drawdownSeries(prices: number[]): number[] {
  let peak = -Infinity;
  return prices.map((p) => { peak = Math.max(peak, p); return p / peak - 1; });
}

/**
 * Modified Sharpe = (mean excess return per period) / MVaR per period.
 * (Gregoriou & Gueyie). Sign-safe: negative MVaR (no loss) returns NaN.
 */
export function modifiedSharpe(returns: number[], rfPerPeriod = 0, alpha = 0.95): number {
  const t = tailRisk(returns, alpha);
  return t.modifiedVaR > 0 ? (t.mean - rfPerPeriod) / t.modifiedVaR : NaN;
}

export function sharpe(returns: number[], rfPerPeriod = 0, periodsPerYear = 252): number {
  const sd = std(returns);
  return sd > 0 ? ((mean(returns) - rfPerPeriod) / sd) * Math.sqrt(periodsPerYear) : NaN;
}

export function sortino(returns: number[], rfPerPeriod = 0, periodsPerYear = 252): number {
  const downside = returns.map((r) => Math.min(0, r - rfPerPeriod));
  const dd = Math.sqrt(downside.reduce((a, b) => a + b * b, 0) / Math.max(1, downside.length));
  return dd > 0 ? ((mean(returns) - rfPerPeriod) / dd) * Math.sqrt(periodsPerYear) : NaN;
}

export const annualize = {
  ret: (meanPerPeriod: number, ppy = 252) => Math.pow(1 + meanPerPeriod, ppy) - 1,
  vol: (sdPerPeriod: number, ppy = 252) => sdPerPeriod * Math.sqrt(ppy),
  /** √t scaling of a 1-period VaR (assumes iid; label it as such in UI). */
  var: (v: number, horizon: number) => v * Math.sqrt(horizon),
};

export function beta(asset: number[], market: number[]): number {
  const n = Math.min(asset.length, market.length);
  const a = asset.slice(-n), m = market.slice(-n);
  const ma = mean(a), mm = mean(m);
  let cov = 0, vm = 0;
  for (let i = 0; i < n; i++) { cov += (a[i] - ma) * (m[i] - mm); vm += (m[i] - mm) ** 2; }
  return vm > 0 ? cov / vm : NaN;
}

/** Outside this rough domain the CF expansion stops being monotone and can understate tail risk. */
export function cfDomainWarning(S: number, K: number, zcf: number, zg: number): string | null {
  if (!Number.isFinite(S) || !Number.isFinite(K)) return "moments undefined (too few observations)";
  if (Math.abs(S) > 2 || K > 15) return `extreme moments (skew ${S.toFixed(2)}, ex-kurt ${K.toFixed(1)}): Cornish-Fisher unreliable, compare with historical VaR`;
  if (S < 0 && K > 0 && zcf > zg) return "CF quantile less extreme than Gaussian despite negative skew: expansion outside its valid domain";
  return null;
}
