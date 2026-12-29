/** Core descriptive statistics. All functions ignore non-finite values. */
export const finite = (xs: (number | null | undefined)[]): number[] => xs.filter((x): x is number => typeof x === "number" && Number.isFinite(x));

export function mean(xs: number[]): number {
  const v = finite(xs);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN;
}
/** Sample standard deviation (n-1). */
export function std(xs: number[]): number {
  const v = finite(xs);
  if (v.length < 2) return NaN;
  const m = mean(v);
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
}
/** Sample skewness (adjusted Fisher-Pearson). */
export function skewness(xs: number[]): number {
  const v = finite(xs); const n = v.length;
  if (n < 3) return NaN;
  const m = mean(v);
  const m2 = v.reduce((a, b) => a + (b - m) ** 2, 0) / n;
  const m3 = v.reduce((a, b) => a + (b - m) ** 3, 0) / n;
  const g1 = m3 / Math.pow(m2, 1.5);
  return (Math.sqrt(n * (n - 1)) / (n - 2)) * g1;
}
/** Sample EXCESS kurtosis (unbiased estimator, normal = 0). */
export function excessKurtosis(xs: number[]): number {
  const v = finite(xs); const n = v.length;
  if (n < 4) return NaN;
  const m = mean(v);
  const m2 = v.reduce((a, b) => a + (b - m) ** 2, 0) / n;
  const m4 = v.reduce((a, b) => a + (b - m) ** 4, 0) / n;
  const g2 = m4 / (m2 * m2) - 3;
  return ((n - 1) / ((n - 2) * (n - 3))) * ((n + 1) * g2 + 6);
}
/** Linear-interpolated quantile, q in [0,1]. */
export function quantile(xs: number[], q: number): number {
  const v = finite(xs).sort((a, b) => a - b);
  if (!v.length) return NaN;
  const pos = (v.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return v[lo] + (v[hi] - v[lo]) * (pos - lo);
}
export const median = (xs: number[]) => quantile(xs, 0.5);

/** Percentile rank of x within xs, 0..100. */
export function percentileRank(xs: number[], x: number): number {
  const v = finite(xs);
  if (!v.length || !Number.isFinite(x)) return NaN;
  let below = 0, equal = 0;
  for (const y of v) { if (y < x) below++; else if (y === x) equal++; }
  return ((below + 0.5 * equal) / v.length) * 100;
}

export function zscore(xs: number[], x: number): number {
  const s = std(xs);
  return s > 0 ? (x - mean(xs)) / s : NaN;
}

/** Rolling window helper; output aligned to input, NaN until the window fills. */
export function rolling(xs: number[], window: number, fn: (w: number[], last: number) => number): number[] {
  return xs.map((x, i) => (i + 1 < window ? NaN : fn(xs.slice(i + 1 - window, i + 1), x)));
}
export const rollingZ = (xs: number[], w: number) => rolling(xs, w, (win, last) => zscore(win, last));
export const rollingPercentile = (xs: number[], w: number) => rolling(xs, w, (win, last) => percentileRank(win, last));
export const rollingMean = (xs: number[], w: number) => rolling(xs, w, (win) => mean(win));

export interface Summary { n: number; mean: number; median: number; std: number; p5: number; p25: number; p75: number; p95: number; iqr: number; lowerFence: number; upperFence: number; outliers: number; min: number; max: number }
/** Distribution summary with Tukey fences (1.5 × IQR). */
export function summarize(xs: number[]): Summary {
  const v = finite(xs);
  const p25 = quantile(v, 0.25), p75 = quantile(v, 0.75), iqr = p75 - p25;
  const lowerFence = p25 - 1.5 * iqr, upperFence = p75 + 1.5 * iqr;
  return {
    n: v.length, mean: mean(v), median: median(v), std: std(v), p5: quantile(v, 0.05), p25, p75, p95: quantile(v, 0.95),
    iqr, lowerFence, upperFence, outliers: v.filter((x) => x < lowerFence || x > upperFence).length,
    min: v.length ? Math.min(...v) : NaN, max: v.length ? Math.max(...v) : NaN,
  };
}

/** Pearson correlation on paired finite values. */
export function correlation(a: number[], b: number[]): number {
  const pairs: [number, number][] = [];
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (Number.isFinite(a[i]) && Number.isFinite(b[i])) pairs.push([a[i], b[i]]);
  if (pairs.length < 3) return NaN;
  const ma = mean(pairs.map((p) => p[0])), mb = mean(pairs.map((p) => p[1]));
  let sab = 0, saa = 0, sbb = 0;
  for (const [x, y] of pairs) { sab += (x - ma) * (y - mb); saa += (x - ma) ** 2; sbb += (y - mb) ** 2; }
  return sab / Math.sqrt(saa * sbb);
}

/** Inverse standard normal CDF (Acklam's rational approximation, |err| < 1.15e-9). */
export function normInv(p: number): number {
  if (p <= 0 || p >= 1) return p <= 0 ? -Infinity : Infinity;
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5, r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** Sample-size honesty: label thin samples in the UI. */
export function sampleQuality(n: number): { level: "ok" | "thin" | "insufficient"; label: string } {
  if (n < 30) return { level: "insufficient", label: `n=${n}: too few observations to trust` };
  if (n < 120) return { level: "thin", label: `n=${n}: thin sample, read with care` };
  return { level: "ok", label: `n=${n}` };
}
