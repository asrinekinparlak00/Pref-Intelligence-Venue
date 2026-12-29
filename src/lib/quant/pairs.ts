/** Relative-value pair analytics on aligned daily series. */
import { mean, percentileRank, rollingPercentile, rollingZ, std, sampleQuality, correlation } from "./stats";

export interface Aligned { dates: string[]; a: number[]; b: number[] }

/** Inner-join two date-keyed series. */
export function align(a: Record<string, number>, b: Record<string, number>): Aligned {
  const dates = Object.keys(a).filter((d) => d in b && Number.isFinite(a[d]) && Number.isFinite(b[d])).sort();
  return { dates, a: dates.map((d) => a[d]), b: dates.map((d) => b[d]) };
}

export type SpreadKind = "yield_diff" | "price_ratio" | "log_ratio";

export interface PairStats {
  dates: string[]; spread: number[]; z: number[]; pct: number[];
  last: number; mean: number; std: number; zLast: number; pctLast: number;
  halfLife: number | null; corr: number; signal: "rich" | "cheap" | "neutral"; quality: ReturnType<typeof sampleQuality>;
  lookback: number; threshold: number;
}

/**
 * Spread of A over B. For yields: A − B (bp-style, positive = A yields more = A cheap).
 * Signal is from A's point of view: z ≥ +threshold → A cheap vs B; z ≤ −threshold → A rich.
 */
export function pairStats(al: Aligned, kind: SpreadKind, lookback = 120, threshold = 2): PairStats {
  const spread = al.a.map((x, i) => kind === "yield_diff" ? x - al.b[i] : kind === "price_ratio" ? x / al.b[i] : Math.log(x / al.b[i]));
  const z = rollingZ(spread, lookback);
  const pct = rollingPercentile(spread, lookback);
  const win = spread.slice(-lookback);
  const last = spread[spread.length - 1];
  const zLast = z[z.length - 1];
  const higherIsCheap = kind === "yield_diff";
  let signal: PairStats["signal"] = "neutral";
  if (Number.isFinite(zLast) && Math.abs(zLast) >= threshold) signal = (zLast > 0) === higherIsCheap ? "cheap" : "rich";
  return {
    dates: al.dates, spread, z, pct, last, mean: mean(win), std: std(win), zLast, pctLast: percentileRank(win, last),
    halfLife: halfLife(spread.slice(-Math.max(lookback, 60))), corr: correlation(diff(al.a), diff(al.b)),
    signal, quality: sampleQuality(Math.min(win.length, spread.length)), lookback, threshold,
  };
}

const diff = (xs: number[]) => xs.slice(1).map((x, i) => x - xs[i]);

/** OU half-life from AR(1) regression Δs = a + b·s_{t-1}; null when not mean-reverting. */
export function halfLife(s: number[]): number | null {
  if (s.length < 20) return null;
  const x = s.slice(0, -1), y = diff(s);
  const mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0;
  for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; }
  const b = sxy / sxx;
  if (!(b < 0)) return null;
  return Math.log(2) / -Math.log(1 + b);
}
