"use client";
import { useMemo, useRef, useState } from "react";
import { Badge, Caveats, ErrorBox, Field, FilterBar, Loading, NumberInput, Panel, Segmented, Select, Stat } from "@/components/ui";
import { Bars, Histogram } from "@/components/charts";
import { DataTable } from "@/components/DataTable";
import { LiveStrip, useLive } from "@/components/LivePanel";
import { daysAgo, fk, useLoad } from "@/lib/client/api";
import { useBudgetedSet } from "@/lib/client/watchset";
import { fmt } from "@/lib/client/format";
import { evaluateSpreadAlert, inRth, spreadAnalysis, venueFlow } from "@/lib/quant/microstructure";
import { median } from "@/lib/quant/stats";
import type { QuoteFrequency } from "@/lib/finkit/enums";
import type { Coverage, QuoteRow, StreamQuote, StreamTrade, TradeRow } from "@/lib/finkit/types";

const GRAINS: { value: QuoteFrequency; label: string; days: number }[] = [
  { value: "5min", label: "5 min · 20d", days: 20 },
  { value: "15min", label: "15 min · 60d", days: 60 },
  { value: "1hour", label: "1 hour · 1y", days: 365 },
];

/** Page /v1/quotes/historical forward by `bar_ts` (or `ts` for tick) up to maxPages. */
async function fetchQuotes(id: string, start: string, frequency: QuoteFrequency, maxPages = 4) {
  let rows: QuoteRow[] = []; let notes = ""; let coverage: Coverage | undefined; let cursor = start; let source: string | undefined;
  for (let p = 0; p < maxPages; p++) {
    const r = await fk<"/v1/quotes/historical", Record<string, QuoteRow[]>>("/v1/quotes/historical", { queries: [{ asset_id: id, start: cursor, frequency, limit: 2000 }] });
    const page = r.results?.[id] ?? [];
    rows = rows.concat(page); notes += r.notes ?? ""; coverage = r.coverage; source = r.source;
    if (page.length < 2000) break;
    const last = page[page.length - 1];
    cursor = new Date(new Date(last.bar_ts ?? last.ts).getTime() + 1).toISOString();
  }
  return { rows, notes, coverage, source };
}
async function fetchTrades(id: string, day: string, maxPages = 3) {
  let rows: TradeRow[] = []; let notes = ""; let cursor = `${day}T08:00:00Z`; const end = `${day}T23:59:59Z`; let coverage: Coverage | undefined; let source: string | undefined;
  for (let p = 0; p < maxPages; p++) {
    const r = await fk<"/v1/trades/historical", Record<string, TradeRow[]>>("/v1/trades/historical", { queries: [{ asset_id: id, start: cursor, end, limit: 5000 }] });
    const page = r.results?.[id] ?? [];
    rows = rows.concat(page); notes += r.notes ?? ""; coverage = r.coverage; source = r.source;
    if (page.length < 5000) break;
    cursor = new Date(new Date(page[page.length - 1].ts).getTime() + 1).toISOString();
  }
  return { rows, notes, coverage, source };
}

function lastSession(): string {
  const d = new Date(); d.setUTCDate(d.getUTCDate() - 1);
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export default function Microstructure() {
  const set = useBudgetedSet();
  const [pick, setPick] = useState("");
  const id = pick || set.ids[0] || "";
  const [grain, setGrain] = useState<QuoteFrequency>("15min");
  const [bucket, setBucket] = useState(30);
  const [staleSec, setStaleSec] = useState(300);
  const [day, setDay] = useState(lastSession());
  const g = GRAINS.find((x) => x.value === grain)!;
  const quotes = useLoad(id ? () => fetchQuotes(id, `${daysAgo(g.days)}T13:30:00Z`, grain) : null, [id, grain]);
  const trades = useLoad(id ? () => fetchTrades(id, day) : null, [id, day]);
  const sa = useMemo(() => (quotes.data ? spreadAnalysis(quotes.data.rows, bucket, staleSec) : null), [quotes.data, bucket, staleSec]);
  const vf = useMemo(() => (trades.data ? venueFlow(trades.data.rows) : null), [trades.data]);
  const histBps = useMemo(() => (quotes.data?.rows ?? []).filter((r) => r.bid !== null && r.ask !== null && r.mid && inRth(r.ts)).map((r) => ((r.ask! - r.bid!) / r.mid!) * 1e4), [quotes.data]);

  return (
    <div className="space-y-3">
      <FilterBar>
        <Field label="Ticker"><Select value={id} onChange={setPick} options={set.ids.map((x) => ({ value: x, label: x }))} /></Field>
        <Field label="Quote grain"><Segmented value={grain} onChange={setGrain} options={GRAINS.map((x) => ({ value: x.value, label: x.label }))} /></Field>
        <Field label="Intraday bucket (min)"><NumberInput value={bucket} onChange={setBucket} step={15} min={15} /></Field>
        <Field label="Stale if quote older than (s)"><NumberInput value={staleSec} onChange={setStaleSec} step={60} /></Field>
        <Field label="Trades day"><input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="h-7 rounded border border-ink-600 bg-ink-800 px-2 text-xs" /></Field>
        <div className="ml-auto text-2xs text-fg-dim">Ticker set: {set.ids.length}/{set.limit} from {set.from}. Trader plan · US listings only.</div>
      </FilterBar>

      <div className="grid gap-3 xl:grid-cols-3">
        <Panel title={`${id} · bid-ask spread distribution`} sub={`NBBO at each ${grain} bar end (last quote at or before bar_ts), regular hours`}>
          {quotes.loading ? <Loading label="Paging quotes" /> : sa && (<>
            <div className="mb-2 grid grid-cols-3 gap-2">
              <Stat label="Median" value={fmt.bp(sa.bps.median, 1)} sub={`${fmt.num(sa.cents.median, 1)}¢`} />
              <Stat label="IQR" value={fmt.bp(sa.bps.iqr, 1)} sub={`p25 ${fmt.num(sa.bps.p25, 1)} · p75 ${fmt.num(sa.bps.p75, 1)}`} />
              <Stat label="p95" value={fmt.bp(sa.bps.p95, 1)} sub={`${sa.bps.outliers} Tukey outliers`} />
              <Stat label="Mean" value={fmt.bp(sa.bps.mean, 1)} />
              <Stat label="Stale bars" value={fmt.frac(sa.staleShare, 0)} sub={`median age ${fmt.num(sa.medianStalenessSec, 0)}s`} toneClass={sa.staleShare > 0.25 ? "text-warn" : "text-fg"} />
              <Stat label="One-sided" value={sa.oneSided} sub={`of ${sa.bps.n + sa.oneSided} bars`} />
            </div>
            <Histogram values={histBps} xFmt={(v) => v.toFixed(0)} markers={[{ y: sa.bps.median, label: "median" }, { y: sa.bps.p95, label: "p95", color: "#e76624" }]} />
          </>)}
          <ErrorBox error={quotes.error} />
          <Caveats notes={[]} items={[
            ...(quotes.data?.notes ? quotes.data.notes.trim().split("\n") : []),
            "bar_ts is the bucket end; ts is when that NBBO actually printed. On a quiet preferred the same quote is carried forward across bars; stale bars are counted, not dropped.",
            ...(quotes.data?.coverage?.delay ? [`coverage: ${quotes.data.coverage.delay}, ${quotes.data.coverage.session ?? ""}`] : []),
          ]} />
        </Panel>
        <Panel title="Intraday spread profile (NY time)" sub={`Median and p75 spread per ${bucket}-min bucket`}>
          {sa && <Bars data={sa.buckets.map((b) => ({ bucket: b.bucket, median: +b.medianBps.toFixed(1), p75: +b.p75Bps.toFixed(1) }))} xKey="bucket" bars={[{ key: "median", label: "median bp" }, { key: "p75", label: "p75 bp" }]} height={260} yFmt={(v) => v.toFixed(0)} />}
          {sa && sa.buckets.some((b) => b.n < 10) && <div className="text-2xs text-warn">Some buckets have fewer than 10 observations.</div>}
        </Panel>
        <Panel title={`Venue flow · ${day}`} sub="Lit exchange vs off-exchange (FINRA TRF) prints, by shares">
          {trades.loading ? <Loading label="Paging trades" /> : vf && (<>
            <div className="mb-2 grid grid-cols-3 gap-2">
              <Stat label="Off-exchange" value={fmt.pct(vf.offExchangePct, 1)} />
              <Stat label="Prints" value={fmt.int(trades.data?.rows.length)} />
              <Stat label="Shares" value={fmt.int(vf.total)} />
            </div>
            <DataTable rows={vf.rows} rowKey={(r) => r.venue} maxHeight="220px" cols={[
              { key: "v", label: "Venue", value: (r) => r.venue, render: (r) => <span>{r.venue} {r.type === "off_exchange" && <Badge tone="warn">TRF</Badge>}</span> },
              { key: "s", label: "Share %", value: (r) => r.sharePct, render: (r) => fmt.pct(r.sharePct, 1), align: "right" },
              { key: "t", label: "Prints", value: (r) => r.trades, align: "right" },
              { key: "a", label: "Avg size", value: (r) => r.avgSize, render: (r) => fmt.int(r.avgSize), align: "right" },
              { key: "n", label: "Notional", value: (r) => r.notional, render: (r) => fmt.usd(r.notional), align: "right" },
            ]} />
          </>)}
          <ErrorBox error={trades.error} />
          <Caveats items={(trades.data?.notes ?? "").trim().split("\n").filter(Boolean).concat(trades.data && !trades.data.rows.length ? ["No prints that day (holiday, or a quiet name). An empty result is an answer, not an error."] : [])} />
        </Panel>
      </div>

      <SpreadLeague ids={set.ids} selected={id} onPick={setPick} />

      <LiveAlerts ids={set.ids} limit={set.limit} defaultId={id} hist={histBps} />
    </div>
  );
}

/** Spread league table: hourly NBBO over 20 sessions for every name in the watch set. */
function SpreadLeague({ ids, selected, onPick }: { ids: string[]; selected: string; onPick: (id: string) => void }) {
  const [on, setOn] = useState(false);
  const data = useLoad(on && ids.length ? async () => {
    const parts: string[][] = []; for (let i = 0; i < ids.length; i += 25) parts.push(ids.slice(i, i + 25));
    const start = `${daysAgo(30)}T13:30:00Z`;
    const out = await Promise.all(parts.map((p) => fk<"/v1/quotes/historical", Record<string, QuoteRow[]>>("/v1/quotes/historical", { queries: p.map((asset_id) => ({ asset_id, start, frequency: "1hour" as const, limit: 400 })) })));
    return { results: Object.assign({}, ...out.map((o) => o.results)) as Record<string, QuoteRow[]>, notes: out.map((o) => o.notes ?? "").join(""), source: out[0]?.source };
  } : null, [on, ids.join()]);
  const rows = useMemo(() => {
    if (!data.data) return [];
    return ids.map((id) => {
      const q = data.data!.results[id] ?? [];
      const sa = spreadAnalysis(q, 60, 300);
      const live = q.filter((r) => r.bid !== null && r.ask !== null && r.mid && inRth(r.ts));
      const bps = live.map((r) => ((r.ask! - r.bid!) / r.mid!) * 1e4);
      const last = bps.at(-1) ?? NaN;
      const sorted = [...bps].sort((a, b) => a - b);
      const pctLast = sorted.length ? (sorted.filter((x) => x <= last).length / sorted.length) * 100 : NaN;
      return { id, n: live.length, med: sa.bps.median, p75: sa.bps.p75, p95: sa.bps.p95, cents: sa.cents.median, last, pctLast, oneSided: q.length ? sa.oneSided / q.length : NaN, stale: sa.staleShare };
    }).filter((r) => r.n > 0);
  }, [data.data, ids]);
  return (
    <Panel dense title="Spread league table · watch set" sub="Hourly NBBO at bar end over ~20 sessions, regular hours. Last = latest bar; its percentile is against the name's own 20-day history. Click a row to analyse it above."
      right={data.source && <Badge tone={data.source === "live" ? "up" : "warn"}>{data.source}</Badge>}>
      {!on ? (
        <div className="flex items-center gap-3 p-3 text-xs text-fg-muted">
          <button onClick={() => setOn(true)} className="h-7 rounded border border-accent/60 px-3 text-xs text-accent hover:bg-accent/10">Load league table</button>
          Fetches hourly quotes for the {ids.length} names in the watch set ({Math.ceil(ids.length / 25)} requests). Historical quotes do not use the live ticker budget.
        </div>
      ) : data.loading ? <Loading label={`Fetching quotes for ${ids.length} names`} /> : (
        <DataTable rows={rows} rowKey={(r) => r.id} onRowClick={(r) => onPick(r.id)} selectedKey={selected} initialSort={{ key: "med", desc: false }} maxHeight="420px" cols={[
          { key: "id", label: "Asset", value: (r) => r.id, render: (r) => <b className="text-accent">{r.id}</b> },
          { key: "med", label: "Median bp", value: (r) => r.med, render: (r) => fmt.num(r.med, 1), align: "right" },
          { key: "p75", label: "p75 bp", value: (r) => r.p75, render: (r) => fmt.num(r.p75, 1), align: "right" },
          { key: "p95", label: "p95 bp", value: (r) => r.p95, render: (r) => fmt.num(r.p95, 1), align: "right" },
          { key: "c", label: "Median ¢", value: (r) => r.cents, render: (r) => fmt.num(r.cents, 1), align: "right" },
          { key: "last", label: "Last bp", value: (r) => r.last, render: (r) => fmt.num(r.last, 1), align: "right" },
          { key: "pl", label: "Last pctile", value: (r) => r.pctLast, render: (r) => <span className={r.pctLast >= 90 ? "font-semibold text-warn" : r.pctLast <= 10 ? "text-up" : ""}>{fmt.num(r.pctLast, 0)}</span>, align: "right", title: "≥90 = unusually wide now; ≤10 = unusually tight" },
          { key: "os", label: "One-sided", value: (r) => r.oneSided, render: (r) => fmt.frac(r.oneSided, 0), align: "right" },
          { key: "st", label: "Stale >5m", value: (r) => r.stale, render: (r) => fmt.frac(r.stale, 0), align: "right" },
          { key: "n", label: "Bars", value: (r) => r.n, align: "right" },
        ]} />
      )}
      <ErrorBox error={data.error} />
      <Caveats notes={data.notes} items={["Each name is capped at 400 hourly bars per request; a note says when the cap was hit."]} />
    </Panel>
  );
}

interface Alert { ts: string; id: string; kind: "widened" | "reverted"; bps: number; pct: number }

function LiveAlerts({ ids, limit, defaultId, hist }: { ids: string[]; limit: number; defaultId: string; hist: number[] }) {
  const [on, setOn] = useState(false);
  const [n, setN] = useState(10);
  const [widen, setWiden] = useState(95);
  const [revert, setRevert] = useState(60);
  const [rows, setRows] = useState<Record<string, { q?: StreamQuote; t?: StreamTrade; trf: number; lit: number; spreads: number[]; state: "normal" | "wide" }>>({});
  const [alerts, setAlerts] = useState<Alert[]>([]);
  // Two channels per ticker count against the budget, so watch at most limit/2 names.
  const watch = [defaultId, ...ids.filter((x) => x !== defaultId)].filter(Boolean).slice(0, Math.min(n, Math.floor(limit / 2)));
  const histRef = useRef(hist); histRef.current = hist;
  const stream = useLive("microstructure", { quotes: watch, trades: watch }, on && watch.length > 0, (m) => {
    const id = m.asset_id as string;
    setRows((prev) => {
      const cur = prev[id] ?? { trf: 0, lit: 0, spreads: [], state: "normal" as const };
      if (m.type === "quote") {
        const q = m as unknown as StreamQuote;
        if (q.bid === null || q.ask === null || !q.mid) return { ...prev, [id]: { ...cur, q } };
        const bps = ((q.ask - q.bid) / q.mid) * 1e4;
        const baseline = id === defaultId && histRef.current.length > 30 ? histRef.current : cur.spreads;
        const ev = baseline.length > 30 ? evaluateSpreadAlert(bps, baseline, { assetId: id, widenPct: widen, tightenPct: revert }) : null;
        let state = cur.state;
        if (ev && ev.kind === "widened" && cur.state === "normal") { state = "wide"; setAlerts((a) => [{ ts: q.ts, id, kind: "widened" as const, bps, pct: ev.pct }, ...a].slice(0, 50)); }
        else if (ev && ev.pct <= revert && cur.state === "wide") { state = "normal"; setAlerts((a) => [{ ts: q.ts, id, kind: "reverted" as const, bps, pct: ev.pct }, ...a].slice(0, 50)); }
        return { ...prev, [id]: { ...cur, q, state, spreads: [...cur.spreads.slice(-499), bps] } };
      }
      if (m.type === "trade") {
        const t = m as unknown as StreamTrade;
        const off = t.venue_type === "trf" || !!t.trf_id;
        return { ...prev, [id]: { ...cur, t, trf: cur.trf + (off ? t.size : 0), lit: cur.lit + (off ? 0 : t.size) } };
      }
      return prev;
    });
  });
  const table = watch.map((id) => ({ id, ...(rows[id] ?? { trf: 0, lit: 0, spreads: [], state: "normal" as const }) }));

  return (
    <Panel title="Live spread-reversion alerts" sub={`Alert when the live spread crosses the p${widen} of its history and again when it reverts below p${revert}. Baseline: the selected ticker uses its quote history; others use their live session.`}
      right={<div className="flex items-end gap-2">
        <Field label="Names"><NumberInput value={n} onChange={setN} min={1} max={Math.floor(limit / 2)} className="w-16" /></Field>
        <Field label="Widen pct"><NumberInput value={widen} onChange={setWiden} min={50} max={99.9} className="w-16" /></Field>
        <Field label="Revert pct"><NumberInput value={revert} onChange={setRevert} min={1} max={90} className="w-16" /></Field>
        <button onClick={() => setOn((x) => !x)} className={`h-7 rounded border px-2 text-xs ${on ? "border-up/60 text-up" : "border-ink-600 text-fg-muted"}`}>{on ? "■ Stop" : "▶ Start"}</button>
      </div>}>
      <LiveStrip {...stream} />
      <div className="mt-2 grid gap-3 xl:grid-cols-2">
        <DataTable rows={table} rowKey={(r) => r.id} maxHeight="260px" cols={[
          { key: "id", label: "Asset", value: (r) => r.id, render: (r) => <span>{r.id} {r.state === "wide" && <Badge tone="warn">wide</Badge>}</span> },
          { key: "b", label: "Bid", value: (r) => r.q?.bid ?? null, render: (r) => fmt.num(r.q?.bid), align: "right" },
          { key: "a", label: "Ask", value: (r) => r.q?.ask ?? null, render: (r) => fmt.num(r.q?.ask), align: "right" },
          { key: "s", label: "Spread", value: (r) => r.spreads.at(-1) ?? null, render: (r) => fmt.bp(r.spreads.at(-1), 1), align: "right" },
          { key: "m", label: "Session median", value: (r) => median(r.spreads), render: (r) => fmt.bp(median(r.spreads), 1), align: "right" },
          { key: "l", label: "Last print", value: (r) => r.t?.price ?? null, render: (r) => r.t ? `${fmt.num(r.t.price)} · ${r.t.venue ?? r.t.mic}` : "—", align: "right" },
          { key: "o", label: "Off-exch %", value: (r) => (r.trf + r.lit ? r.trf / (r.trf + r.lit) : null), render: (r) => (r.trf + r.lit ? fmt.frac(r.trf / (r.trf + r.lit), 0) : "—"), align: "right" },
        ]} />
        <DataTable rows={alerts} rowKey={(a) => `${a.id}-${a.ts}-${a.kind}`} maxHeight="260px" empty={on ? "No alerts yet." : "Start the stream to arm alerts."} cols={[
          { key: "t", label: "Time (UTC)", value: (a) => a.ts, render: (a) => a.ts.slice(11, 19) },
          { key: "id", label: "Asset", value: (a) => a.id },
          { key: "k", label: "Event", value: (a) => a.kind, render: (a) => <Badge tone={a.kind === "widened" ? "warn" : "up"}>{a.kind}</Badge> },
          { key: "b", label: "Spread", value: (a) => a.bps, render: (a) => fmt.bp(a.bps, 1), align: "right" },
          { key: "p", label: "Pctile", value: (a) => a.pct, render: (a) => fmt.num(a.pct, 0), align: "right" },
        ]} />
      </div>
      <Caveats items={[`Quotes and trades each use one subscription per ticker, so ${watch.length} names hold ${watch.length * 2} of the ${limit}-ticker budget. Top of book only (NBBO), no depth.`]} />
    </Panel>
  );
}
