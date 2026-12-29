import "server-only";
/**
 * Live macro series (FinKit has no rates / CDS route).
 *
 * Source: FRED (Federal Reserve Bank of St. Louis) public CSV download, no key needed.
 *   UST 2Y / 10Y / 30Y constant maturity (DGS2, DGS10, DGS30), SOFR,
 *   ICE BofA option-adjusted spreads: US Corporate IG (BAMLC0A0CM), BBB (BAMLC0A4CBBB),
 *   BB (BAMLH0A1HYBB), High Yield (BAMLH0A0HYM2). OAS come in percent; returned here in bp.
 * CDS is NOT available from any free source; the ICE BofA OAS are the credit-spread proxy.
 * To use a CDS vendor, add its series here with the same row shape.
 */
export interface MacroRow { date: string; ust2y?: number; ust10y?: number; ust30y?: number; sofr?: number; ig_oas?: number; bbb_oas?: number; bb_oas?: number; hy_oas?: number }
export interface MacroResponse { available: boolean; synthetic?: boolean; reason?: string; series?: MacroRow[]; source: string; sources?: Record<string, string>; failed?: string[]; asOf?: string }

const SERIES: { id: string; key: keyof MacroRow; scale: number; label: string }[] = [
  { id: "DGS2", key: "ust2y", scale: 1, label: "UST 2Y %" },
  { id: "DGS10", key: "ust10y", scale: 1, label: "UST 10Y %" },
  { id: "DGS30", key: "ust30y", scale: 1, label: "UST 30Y %" },
  { id: "SOFR", key: "sofr", scale: 1, label: "SOFR %" },
  { id: "BAMLC0A0CM", key: "ig_oas", scale: 100, label: "ICE BofA US IG OAS bp" },
  { id: "BAMLC0A4CBBB", key: "bbb_oas", scale: 100, label: "ICE BofA BBB OAS bp" },
  { id: "BAMLH0A1HYBB", key: "bb_oas", scale: 100, label: "ICE BofA BB OAS bp" },
  { id: "BAMLH0A0HYM2", key: "hy_oas", scale: 100, label: "ICE BofA US HY OAS bp" },
];

let cache: { at: number; data: MacroResponse } | null = null;
const TTL = 6 * 3600_000;

async function fetchSeries(id: string, start: string): Promise<Map<string, number>> {
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${start}`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { "user-agent": "pref-intelligence-venue/0.2" }, cache: "no-store" });
    if (!res.ok) throw new Error(`${id}: HTTP ${res.status}`);
    const text = await res.text();
    const out = new Map<string, number>();
    for (const line of text.trim().split("\n").slice(1)) {
      const [d, v] = line.split(",");
      const x = Number(v);
      if (d && v && v !== "." && Number.isFinite(x)) out.set(d, x);
    }
    return out;
  } finally {
    clearTimeout(t);
  }
}

export async function liveMacro(): Promise<MacroResponse> {
  if (cache && Date.now() - cache.at < TTL) return cache.data;
  const start = new Date(Date.now() - 3 * 365 * 864e5).toISOString().slice(0, 10);
  const results = await Promise.allSettled(SERIES.map((s) => fetchSeries(s.id, start)));
  const rows = new Map<string, MacroRow>();
  const failed: string[] = [];
  results.forEach((r, i) => {
    const s = SERIES[i];
    if (r.status === "rejected") { failed.push(`${s.id} (${String(r.reason).slice(0, 80)})`); return; }
    for (const [d, v] of r.value) {
      const row = rows.get(d) ?? { date: d };
      (row[s.key] as number) = +(v * s.scale).toFixed(3);
      rows.set(d, row);
    }
  });
  if (!rows.size) {
    return { available: false, reason: `Could not reach FRED for rates / credit spreads: ${failed.join("; ")}. FinKit itself has no rates or CDS route.`, source: "live", failed };
  }
  const series = [...rows.values()].sort((a, b) => a.date.localeCompare(b.date));
  const data: MacroResponse = {
    available: true, series, source: "FRED", failed, asOf: series.at(-1)?.date,
    sources: Object.fromEntries(SERIES.map((s) => [s.key, `${s.label} · FRED ${s.id}`])),
  };
  cache = { at: Date.now(), data };
  return data;
}
