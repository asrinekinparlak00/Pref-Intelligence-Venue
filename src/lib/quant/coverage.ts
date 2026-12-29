/**
 * Investment Company Act of 1940, Section 18 asset-coverage tests for closed-end funds.
 *
 *  Debt (senior securities representing indebtedness):
 *    coverage_debt = (Total assets − liabilities not represented by senior securities) / Senior debt  ≥ 300%
 *  Preferred stock (senior equity):
 *    coverage_pref = (Total assets − liabilities not represented by senior securities) / (Senior debt + Preferred liquidation)  ≥ 200%
 *
 * Funds typically must redeem/repay (often forcing a call of preferreds) when a test
 * is failed at a test date and not cured, and cannot pay common distributions while
 * below the threshold. Cushion = the % fall in total assets that reaches the line.
 */
export interface CoverageInputs {
  totalAssets: number;
  /** Liabilities that are NOT senior securities (payables, accrued). */
  otherLiabilities: number;
  seniorDebt: number;
  preferredLiquidation: number;
}

export interface CoverageResult {
  coverageDebt: number | null;          // ratio (3.0 = 300%)
  coveragePref: number | null;          // ratio (2.0 = 200%)
  cushionDebt: number | null;           // fraction of total assets that can be lost before 300% breach
  cushionPref: number | null;           // fraction before 200% breach
  bindingTest: "debt" | "preferred" | "none";
  bindingCushion: number | null;
  status: "breach" | "critical" | "watch" | "ok" | "unlevered";
  effectiveLeverage: number;            // (debt + pref) / total assets
}

export const DEBT_MIN = 3.0;
export const PREF_MIN = 2.0;

export function assetCoverage(i: CoverageInputs, watch = 0.2, critical = 0.1): CoverageResult {
  const net = i.totalAssets - i.otherLiabilities;
  const senior = i.seniorDebt + i.preferredLiquidation;
  if (senior <= 0) return { coverageDebt: null, coveragePref: null, cushionDebt: null, cushionPref: null, bindingTest: "none", bindingCushion: null, status: "unlevered", effectiveLeverage: 0 };
  const coverageDebt = i.seniorDebt > 0 ? net / i.seniorDebt : null;
  const coveragePref = net / senior;
  // assets fall by x (fraction of total assets) → (net − x·TA)/D = 3 → x = (net − 3D)/TA
  const cushionDebt = i.seniorDebt > 0 ? (net - DEBT_MIN * i.seniorDebt) / i.totalAssets : null;
  const cushionPref = i.preferredLiquidation > 0 ? (net - PREF_MIN * senior) / i.totalAssets : null;
  const cands: ["debt" | "preferred", number][] = [];
  if (cushionDebt !== null) cands.push(["debt", cushionDebt]);
  if (cushionPref !== null) cands.push(["preferred", cushionPref]);
  cands.sort((a, b) => a[1] - b[1]);
  const [bindingTest, bindingCushion] = cands[0] ?? ["none", null];
  const status = bindingCushion === null ? "ok" : bindingCushion < 0 ? "breach" : bindingCushion < critical ? "critical" : bindingCushion < watch ? "watch" : "ok";
  return { coverageDebt, coveragePref, cushionDebt, cushionPref, bindingTest, bindingCushion, status, effectiveLeverage: senior / i.totalAssets };
}

/**
 * When only the screener's `leverage_ratio` (percent of total assets) is known,
 * rebuild a balance sheet from net assets and an ASSUMED debt/preferred split.
 * The UI must label these as assumptions.
 */
export function inputsFromLeverage(netAssets: number, leveragePct: number, debtShare: number, otherLiabPct = 0.4): CoverageInputs & { assumed: true } {
  const L = Math.min(0.95, Math.max(0, leveragePct / 100));
  const totalAssets = netAssets / (1 - L);
  const lev = totalAssets - netAssets;
  return { totalAssets: totalAssets * (1 + otherLiabPct / 100), otherLiabilities: totalAssets * otherLiabPct / 100, seniorDebt: lev * debtShare, preferredLiquidation: lev * (1 - debtShare), assumed: true };
}

/** Stress: apply an asset shock (e.g. −0.25) and recompute. */
export function stressCoverage(i: CoverageInputs, shock: number): CoverageResult {
  return assetCoverage({ ...i, totalAssets: i.totalAssets * (1 + shock) });
}

export interface CallRiskInputs {
  cushion: number | null; discountPct: number | null; zScore1y: number | null; uniiPerShare: number | null;
  distributionRateNav: number | null; isTerm: boolean | null; leveragePct: number | null;
  /** From distributionCuts(): regular-distribution cuts in the last 12 months. */ cuts?: { count12m: number; lastPct: number | null; lastDate: string | null } | null;
}
/**
 * Heuristic 0–100 call / redemption / repricing risk score (transparent weights, shown in UI).
 * Not a probability.
 */
export function callRiskScore(x: CallRiskInputs) {
  const parts: { label: string; points: number; why: string }[] = [];
  if (x.cushion !== null) {
    const p = x.cushion < 0 ? 45 : x.cushion < 0.1 ? 35 : x.cushion < 0.2 ? 20 : x.cushion < 0.3 ? 8 : 0;
    parts.push({ label: "Coverage cushion", points: p, why: `${(x.cushion * 100).toFixed(1)}% asset decline to breach` });
  }
  if (x.uniiPerShare !== null && x.uniiPerShare < 0) parts.push({ label: "Negative UNII", points: Math.min(15, Math.round(-x.uniiPerShare * 100)), why: `UNII ${x.uniiPerShare.toFixed(3)}/sh: distribution not covered by income → cut/reset risk` });
  if (x.discountPct !== null && x.discountPct < -10) parts.push({ label: "Wide discount", points: x.discountPct < -15 ? 12 : 7, why: `${x.discountPct.toFixed(1)}% to NAV invites activist tender / restructuring` });
  if (x.zScore1y !== null && x.zScore1y < -2) parts.push({ label: "Discount z-score", points: 6, why: `1y z ${x.zScore1y.toFixed(2)}: discount unusually wide` });
  if (x.distributionRateNav !== null && x.distributionRateNav > 11) parts.push({ label: "High NAV distribution rate", points: 8, why: `${x.distributionRateNav.toFixed(1)}% of NAV likely includes return of capital` });
  if (x.cuts && x.cuts.count12m > 0) {
    const sev = Math.abs(x.cuts.lastPct ?? 0);
    parts.push({ label: "Distribution cut", points: Math.min(20, 8 + 4 * (x.cuts.count12m - 1) + (sev >= 10 ? 6 : 0)), why: `${x.cuts.count12m} cut${x.cuts.count12m > 1 ? "s" : ""} in 12 months, last ${x.cuts.lastPct?.toFixed(1)}% on ${x.cuts.lastDate}` });
  }
  if (x.isTerm) parts.push({ label: "Term structure", points: 5, why: "Term fund: liquidation/tender date drives redemption of leverage" });
  if (x.leveragePct !== null && x.leveragePct > 38) parts.push({ label: "High leverage", points: 8, why: `${x.leveragePct.toFixed(1)}% of assets` });
  const score = Math.min(100, parts.reduce((a, p) => a + p.points, 0));
  return { score, level: score >= 50 ? "high" : score >= 25 ? "elevated" : "low", parts } as const;
}

export interface DistributionCut { date: string; from: number; to: number; pct: number }
/**
 * Regular-distribution changes from the dividend history. Specials (more than 1.75× the
 * median payment) are set aside so a year-end capital-gains distribution is not read as a cut.
 */
export function distributionCuts(rows: { date: string; amount: number }[], asOf: string, tolerancePct = 2) {
  const all = [...rows].filter((r) => r.amount > 0).sort((a, b) => a.date.localeCompare(b.date));
  const amounts = [...all.map((r) => r.amount)].sort((a, b) => a - b);
  const med = amounts.length ? amounts[Math.floor(amounts.length / 2)] : NaN;
  const regular = all.filter((r) => !(r.amount > med * 1.75));
  const specials = all.filter((r) => r.amount > med * 1.75);
  const cuts: DistributionCut[] = [], raises: DistributionCut[] = [];
  for (let i = 1; i < regular.length; i++) {
    const a = regular[i - 1].amount, b = regular[i].amount;
    const pct = (b / a - 1) * 100;
    if (pct <= -tolerancePct) cuts.push({ date: regular[i].date, from: a, to: b, pct });
    else if (pct >= tolerancePct) raises.push({ date: regular[i].date, from: a, to: b, pct });
  }
  const yearAgo = new Date(new Date(asOf).getTime() - 365 * 864e5).toISOString().slice(0, 10);
  const recent = cuts.filter((c) => c.date > yearAgo);
  const last = cuts.at(-1) ?? null;
  return { cuts, raises, specials, regular, count12m: recent.length, lastPct: last?.pct ?? null, lastDate: last?.date ?? null };
}
