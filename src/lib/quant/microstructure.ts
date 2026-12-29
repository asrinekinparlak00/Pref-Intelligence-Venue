/** Spread distribution and venue-flow analytics from NBBO quotes and trades. */
import type { QuoteRow, TradeRow } from "../finkit/types";
import { summarize, median, percentileRank } from "./stats";

export interface SpreadAnalysis {
  bps: ReturnType<typeof summarize>;
  cents: ReturnType<typeof summarize>;
  buckets: { bucket: string; medianBps: number; p75Bps: number; n: number }[];
  staleShare: number;        // share of bars whose quote printed > staleSec before bar end
  oneSided: number;          // rows with null bid/ask
  medianStalenessSec: number;
}

/** Bucket label in New York time (HH:MM floor to `minutes`). */
function nyBucket(iso: string, minutes: number): string {
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  const fm = Math.floor((h * 60 + m) / minutes) * minutes;
  return `${String(Math.floor(fm / 60)).padStart(2, "0")}:${String(fm % 60).padStart(2, "0")}`;
}

const NYHM = new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hour12: false });
/** Quote time inside 09:30–16:00 New York. */
export function inRth(iso: string): boolean {
  const [h, m] = NYHM.format(new Date(iso)).split(":").map(Number);
  const mins = (h % 24) * 60 + m;
  return mins >= 570 && mins <= 960;
}

export function spreadAnalysis(rows: QuoteRow[], bucketMinutes = 30, staleSec = 300): SpreadAnalysis {
  // regular hours only: a pre-open quote carried into the first bar is often very wide
  const live = rows.filter((r) => r.bid !== null && r.ask !== null && r.mid && r.mid > 0 && inRth(r.ts));
  const bps = live.map((r) => ((r.ask! - r.bid!) / r.mid!) * 1e4);
  const cents = live.map((r) => (r.ask! - r.bid!) * 100);
  const groups = new Map<string, number[]>();
  live.forEach((r, i) => {
    const k = nyBucket(r.bar_ts ?? r.ts, bucketMinutes);
    groups.set(k, [...(groups.get(k) ?? []), bps[i]]);
  });
  const staleness = rows.filter((r) => r.bar_ts).map((r) => (new Date(r.bar_ts!).getTime() - new Date(r.ts).getTime()) / 1000);
  return {
    bps: summarize(bps), cents: summarize(cents),
    buckets: [...groups.entries()].sort().map(([bucket, xs]) => ({ bucket, medianBps: median(xs), p75Bps: summarize(xs).p75, n: xs.length })),
    staleShare: staleness.length ? staleness.filter((s) => s > staleSec).length / staleness.length : 0,
    oneSided: rows.length - live.length,
    medianStalenessSec: staleness.length ? median(staleness) : 0,
  };
}

export interface VenueRow { venue: string; type: "lit" | "off_exchange"; trades: number; shares: number; notional: number; sharePct: number; avgSize: number }
export function venueFlow(trades: TradeRow[]): { rows: VenueRow[]; offExchangePct: number; total: number } {
  const m = new Map<string, VenueRow>();
  let total = 0;
  for (const t of trades) {
    const off = t.venue_type === "trf" || !!t.trf_id;
    const name = off ? (t.trf ?? t.venue ?? "TRF") : (t.venue ?? t.mic ?? `ex ${t.exchange}`);
    const row = m.get(name) ?? { venue: name, type: off ? "off_exchange" : "lit", trades: 0, shares: 0, notional: 0, sharePct: 0, avgSize: 0 };
    row.trades++; row.shares += t.size; row.notional += t.size * t.price; total += t.size;
    m.set(name, row);
  }
  const rows = [...m.values()].map((r) => ({ ...r, sharePct: total ? (r.shares / total) * 100 : 0, avgSize: r.trades ? r.shares / r.trades : 0 })).sort((a, b) => b.shares - a.shares);
  return { rows, total, offExchangePct: rows.filter((r) => r.type === "off_exchange").reduce((a, r) => a + r.sharePct, 0) };
}

export interface SpreadAlertRule { assetId: string; widenPct: number; tightenPct: number }
/** Alert when a live spread leaves its historical band, and when it reverts back inside. */
export function evaluateSpreadAlert(liveBps: number, hist: number[], rule: SpreadAlertRule) {
  const pct = percentileRank(hist, liveBps);
  if (pct >= rule.widenPct) return { kind: "widened" as const, pct };
  if (pct <= rule.tightenPct) return { kind: "tight" as const, pct };
  return { kind: "normal" as const, pct };
}
