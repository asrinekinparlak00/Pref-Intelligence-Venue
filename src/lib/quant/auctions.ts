/** Auction imbalance analytics. */
import type { ImbalanceRow } from "../finkit/types";
import { mean, median, percentileRank, sampleQuality } from "./stats";

export interface ImbalanceMetrics {
  assetId: string;
  sessions: number;
  unpairedSessions: number;          // matched_shares === 0
  last: ImbalanceRow | null;
  lastRatio: number | null;          // imbalance / matched (null when unpaired)
  lastVsAdv: number | null;          // imbalance / ADV
  severityPct: number | null;        // percentile of last |imbalance|/ADV vs own history
  medianRatio: number | null;
  buyShare: number;                  // share of sessions with buy-side leftover
  reversion: { n: number; hitRate: number | null; avgNextDayMoveBp: number | null };
  quality: ReturnType<typeof sampleQuality>;
  score: number;                     // ranking score (0..100)
}

/**
 * Reversion test: after a close session with leftover on side S at clearing price P,
 * did the next close move AGAINST S (buy imbalance → price falls back)? hit = reversal.
 * Unpaired sessions are excluded: their close is last sale, not an auction price.
 */
export function imbalanceMetrics(assetId: string, rows: ImbalanceRow[], closes: Record<string, number>, adv: number | null): ImbalanceMetrics {
  const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
  const paired = sorted.filter((r) => r.matched_shares > 0);
  const ratios = paired.map((r) => r.imbalance_shares / r.matched_shares);
  const advRatios = adv && adv > 0 ? sorted.map((r) => r.imbalance_shares / adv) : [];
  const last = sorted[sorted.length - 1] ?? null;
  const closeDates = Object.keys(closes).sort();
  let n = 0, hits = 0; const moves: number[] = [];
  for (const r of paired) {
    if (r.side === "none" || !r.clearing_price) continue;
    const i = closeDates.indexOf(r.date);
    if (i < 0 || i + 1 >= closeDates.length) continue;
    const next = closes[closeDates[i + 1]];
    const moveBp = (next / r.clearing_price - 1) * 1e4;
    const reverted = r.side === "buy" ? moveBp < 0 : moveBp > 0;
    n++; if (reverted) hits++; moves.push(r.side === "buy" ? -moveBp : moveBp);
  }
  const lastVsAdv = last && adv ? last.imbalance_shares / adv : null;
  const severityPct = lastVsAdv !== null && advRatios.length ? percentileRank(advRatios, lastVsAdv) : null;
  const hitRate = n ? hits / n : null;
  const score = Math.round(
    0.6 * (severityPct ?? 0) + 0.25 * (hitRate !== null ? hitRate * 100 : 50) + 0.15 * Math.min(100, (lastVsAdv ?? 0) * 100),
  );
  return {
    assetId, sessions: sorted.length, unpairedSessions: sorted.length - paired.length, last,
    lastRatio: last && last.matched_shares > 0 ? last.imbalance_shares / last.matched_shares : null,
    lastVsAdv, severityPct, medianRatio: ratios.length ? median(ratios) : null,
    buyShare: sorted.length ? sorted.filter((r) => r.side === "buy").length / sorted.length : 0,
    reversion: { n, hitRate, avgNextDayMoveBp: moves.length ? mean(moves) : null },
    quality: sampleQuality(n), score,
  };
}

/** Average daily volume from a date→{volume} map over the last `days`. */
export function adv(bars: Record<string, { volume?: number }>, days = 20): number | null {
  const v = Object.keys(bars).sort().slice(-days).map((d) => bars[d].volume).filter((x): x is number => typeof x === "number");
  return v.length ? mean(v) : null;
}

/** ETF flow pressure: sums only published days; missing days are counted, never zero-filled. */
export function flowPressure(flows: { flow: number | null; missing?: boolean }[], aumUsd: number | null) {
  const pub = flows.filter((f) => !f.missing && f.flow !== null);
  const total = pub.reduce((a, f) => a + (f.flow as number), 0);
  return {
    totalUsd: total, publishedDays: pub.length, missingDays: flows.length - pub.length,
    zeroDays: pub.filter((f) => f.flow === 0).length,
    pctOfAum: aumUsd ? (total / aumUsd) * 100 : null,
  };
}

/**
 * Flow-implied demand for one security: Σ over ETFs holding it of (ETF net flow over the
 * window × the security's weight in that ETF). Assumes creations/redemptions are executed
 * pro rata to holdings, which is how index ETFs mostly trade. Positive = implied buying.
 */
export function flowImpliedDemand(
  holders: { etf: string; weightPct: number }[],
  etfFlowUsd: Record<string, number | undefined>,
): { usd: number; etfs: number; covered: number } {
  let usd = 0, etfs = 0, covered = 0;
  for (const h of holders) {
    etfs++;
    const f = etfFlowUsd[h.etf];
    if (f === undefined || !Number.isFinite(f) || !(h.weightPct > 0)) continue;
    usd += f * (h.weightPct / 100); covered++;
  }
  return { usd, etfs, covered };
}
