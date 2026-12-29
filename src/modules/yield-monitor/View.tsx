"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge, Caveats, ErrorBox, Field, FilterBar, Loading, Panel, Segmented } from "@/components/ui";
import { DataTable } from "@/components/DataTable";
import { SERIES } from "@/components/charts";
import { LiveStrip, useLive } from "@/components/LivePanel";
import { daysAgo, fk, useLoad, type FkResponse } from "@/lib/client/api";
import { useCefUniverse, usePreferredUniverse } from "@/lib/client/universe";
import { fmt } from "@/lib/client/format";
import { COUPON_LABEL } from "@/lib/quant/credit";
import { mean, percentileRank, std } from "@/lib/quant/stats";
import { periodsPerYear, accruedDividend, currentYield, strippedYield } from "@/lib/quant/yield";
import type { PriceFrequency } from "@/lib/finkit/enums";
import type { DividendRow, PriceHistory, StreamQuote } from "@/lib/finkit/types";
import { TickerPicker, toPickables } from "./TickerPicker";
import { YieldChart } from "./YieldChart";
import { AuctionHistory, AuctionLive, type Measure, type YieldAt } from "./AuctionPanels";

const MAX = 8;
const KEY = "piv.yieldmonitor.v1";
type Range = "1D" | "5D" | "1M" | "3M" | "6M" | "1Y" | "3Y";
const RANGES: Record<Range, { freq: PriceFrequency; calDays: number; sessions?: number }> = {
  "1D": { freq: "5min", calDays: 5, sessions: 1 },
  "5D": { freq: "15min", calDays: 9, sessions: 5 },
  "1M": { freq: "1hour", calDays: 31 },
  "3M": { freq: "d", calDays: 92 },
  "6M": { freq: "d", calDays: 183 },
  "1Y": { freq: "d", calDays: 365 },
  "3Y": { freq: "d", calDays: 1095 },
};
type Basis = "coupon" | "ttm";
type Mode = "yield" | "spread";
type Show = "both" | Measure;
const ML: Record<Measure, { short: string; long: string }> = { current: { short: "CY", long: "Current Yield" }, stripped: { short: "SY", long: "Stripped Yield" } };

const ET = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "2-digit", timeZone: "UTC" });
const isIntraday = (t: string) => t.length > 10;
const xFmt = (t: string) => (isIntraday(t) ? ET.format(new Date(t.replace(" ", "T") + ":00Z")) : DAY.format(new Date(t + "T00:00:00Z")));
const CEF_PERIODS: Record<string, number> = { Monthly: 12, Quarterly: 4, "Semi-Annual": 2, Annual: 1 };

function loadSel(): string[] {
  if (typeof window === "undefined") return [];
  try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; }
}

export default function YieldMonitor() {
  const prefs = usePreferredUniverse();
  const cefs = useCefUniverse();
  // preferreds only (operating-company and CEF-issued); fund common shares are not listed
  const all = useMemo(() => toPickables(prefs.data?.rows ?? [], []), [prefs.data]);
  const [sel, setSel] = useState<string[]>([]);
  useEffect(() => { setSel(loadSel()); }, []);
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(sel)); }, [sel]);
  // default: the issuer with the most preferreds, so the page is never empty on first open
  useEffect(() => {
    if (sel.length || !prefs.data?.rows.length || loadSel().length) return;
    const m = new Map<string, string[]>();
    prefs.data.rows.forEach((r) => r.issuer_asset_id && m.set(r.issuer_asset_id, [...(m.get(r.issuer_asset_id) ?? []), r.asset_id]));
    const top = [...m.values()].sort((a, b) => b.length - a.length)[0];
    if (top) setSel(top.slice(0, 5));
  }, [prefs.data, sel.length]);

  const [range, setRange] = useState<Range>("5D");
  const [basis, setBasis] = useState<Basis>("coupon");
  const [mode, setMode] = useState<Mode>("yield");
  const [show, setShow] = useState<Show>("both");
  const [live, setLive] = useState(false);
  const R = RANGES[range];
  const primary: Measure = show === "stripped" ? "stripped" : "current";

  // stable color per ticker (by selection order; never re-painted on filter)
  const colors = useMemo(() => Object.fromEntries(sel.map((id, i) => [id, SERIES[i % SERIES.length]])), [sel]);
  const meta = useMemo(() => {
    const pm = new Map((prefs.data?.rows ?? []).map((p) => [p.asset_id, p]));
    const cm = new Map((cefs.data?.rows ?? []).map((c) => [c.asset_id, c]));
    return Object.fromEntries(sel.map((id) => {
      const p = pm.get(id), c = cm.get(id);
      const annual = p ? ((p.nominal_yield ?? NaN) / 100) * (p.par_value ?? 25)
        : c ? (c.current_distribution ?? c.distribution_amount ?? NaN) * (CEF_PERIODS[c.distribution_frequency ?? ""] ?? 12) : NaN;
      return [id, { id, label: p?.symbol ?? c?.symbol ?? id.split(":")[0], name: p?.name ?? c?.name ?? id, annual, freq: p?.frequency ?? c?.distribution_frequency ?? null, nextEx: p?.next_ex_date ?? null, pref: p, cef: c }];
    }));
  }, [sel, prefs.data, cefs.data]);

  const start = daysAgo(R.calDays);
  const px = useLoad<FkResponse<PriceHistory>>(sel.length ? () => fk<"/v1/prices/historical", PriceHistory>("/v1/prices/historical", {
    queries: sel.map((asset_id) => ({ asset_id, start, frequency: R.freq })),
  }) : null, [sel.join(), range]);
  // ex-dates drive the stripped yield and the trailing-12M basis
  const divs = useLoad<FkResponse<Record<string, DividendRow[]>>>(sel.length ? () => fk<"/v1/corporate-actions/dividends", Record<string, DividendRow[]>>("/v1/corporate-actions/dividends", {
    asset_ids: sel, start_date: daysAgo(1500),
  }) : null, [sel.join()]);
  const ttm = useCallback((id: string, d: string): number => {
    const ds = divs.data?.results?.[id] ?? [];
    const from = new Date(new Date(d).getTime() - 365 * 864e5).toISOString().slice(0, 10);
    return ds.filter((x) => x.date > from && x.date <= d).reduce((a, x) => a + x.amount, 0);
  }, [divs.data]);
  const annualAt = useCallback((id: string, d: string) => (basis === "coupon" ? meta[id]?.annual ?? NaN : ttm(id, d.slice(0, 10))), [basis, meta, ttm]);
  const accrualAt = useCallback((id: string, t: string) => {
    const m = meta[id];
    const annual = annualAt(id, t);
    const ds = divs.data?.results?.[id] ?? [];
    const ppy = periodsPerYear(m?.freq, ds);
    return accruedDividend({ t, dividends: ds, periodic: annual / ppy, periodsPerYear: ppy, nextEx: m?.nextEx, usePaid: basis === "ttm" });
  }, [meta, annualAt, divs.data, basis]);
  const yieldAt: YieldAt = useCallback((measure, id, t, price) => {
    if (!(typeof price === "number" && price > 0)) return NaN;
    const annual = annualAt(id, t);
    return measure === "current" ? currentYield(annual, price) : strippedYield(annual, price, accrualAt(id, t).accrued);
  }, [annualAt, accrualAt]);
  const label = useCallback((id: string) => meta[id]?.label ?? id.split(":")[0], [meta]);
  const [auctionWatch, setAuctionWatch] = useState(false);
  useEffect(() => { setAuctionWatch(localStorage.getItem(KEY + ".auction") === "1"); }, []);
  useEffect(() => { localStorage.setItem(KEY + ".auction", auctionWatch ? "1" : "0"); }, [auctionWatch]);

  // live quotes → yield points appended to the intraday chart
  const [livePts, setLivePts] = useState<Record<string, Record<string, number>>>({});
  useEffect(() => setLivePts({}), [sel.join(), range]);
  const stream = useLive("yield-monitor", { quotes: sel }, live && sel.length > 0, (m) => {
    if (m.type !== "quote") return;
    const q = m as unknown as StreamQuote;
    if (!q.mid) return;
    const t = new Date(q.ts).toISOString().slice(0, 16).replace("T", " ");
    setLivePts((prev) => ({ ...prev, [q.asset_id]: { ...(prev[q.asset_id] ?? {}), [t]: q.mid! } }));
  });

  const { charts, stats, staleFilled, divMissing, noSchedule } = useMemo(() => {
    const res = px.data?.results ?? {};
    const priceOf: Record<string, Record<string, number>> = {};
    for (const id of sel) {
      priceOf[id] = Object.fromEntries(Object.entries(res[id] ?? {}).map(([k, b]) => [k, b.price]));
      if (isIntraday(Object.keys(priceOf[id])[0] ?? "x x")) Object.assign(priceOf[id], livePts[id] ?? {});
    }
    let times = [...new Set(Object.values(priceOf).flatMap((m) => Object.keys(m)))].sort();
    if (R.sessions) {
      const sessions = [...new Set(times.map((t) => t.slice(0, 10)))].slice(-R.sessions);
      times = times.filter((t) => sessions.includes(t.slice(0, 10)));
    }
    const divMissing = basis === "ttm" ? sel.filter((id) => !(divs.data?.results?.[id]?.length)) : [];
    let staleFilled = 0;
    const lastPx: Record<string, number> = {};
    // one pass: price per (t, id), carried forward intraday only
    const pxRows = times.map((t) => {
      const row: Record<string, number | undefined> = {};
      for (const id of sel) {
        const p = priceOf[id][t];
        if (typeof p === "number") lastPx[id] = p;
        else if (lastPx[id] !== undefined && isIntraday(t)) staleFilled++;
        row[id] = typeof p === "number" ? p : isIntraday(t) ? lastPx[id] : undefined;
      }
      return row;
    });
    const base = sel[0];
    const build = (measure: Measure) => {
      const yRows = times.map((t, i) => {
        const row: Record<string, unknown> = { t };
        for (const id of sel) { const y = yieldAt(measure, id, t, pxRows[i][id]); row[id] = Number.isFinite(y) ? +y.toFixed(4) : null; }
        return row;
      });
      const plotted = mode === "spread" && base
        ? yRows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === "t" ? v : typeof v === "number" && typeof r[base] === "number" ? +((v - (r[base] as number)) * 100).toFixed(2) : null])))
        : yRows;
      const st = Object.fromEntries(sel.map((id) => {
        const ys = yRows.map((r) => r[id]).filter((v): v is number => typeof v === "number");
        const last = ys.at(-1) ?? NaN, first = ys[0] ?? NaN;
        const baseLast = yRows.map((r) => r[base]).filter((v): v is number => typeof v === "number").at(-1) ?? NaN;
        return [id, { last, chgBp: (last - first) * 100, min: Math.min(...ys), max: Math.max(...ys), avg: mean(ys), pct: percentileRank(ys, last), z: std(ys) > 0 ? (last - mean(ys)) / std(ys) : NaN, vsBaseBp: (last - baseLast) * 100, n: ys.length }];
      }));
      return { plotted, st };
    };
    const cur = build("current"), str = build("stripped");
    const tLast = times.at(-1) ?? new Date().toISOString().slice(0, 10);
    const stats = sel.map((id) => {
      const lastPrice = Object.entries(priceOf[id]).sort((a, b) => a[0].localeCompare(b[0])).at(-1)?.[1] ?? NaN;
      const acc = accrualAt(id, tLast);
      const P = primary === "current" ? cur.st[id] : str.st[id];
      return { ...meta[id], ...P, id, cy: cur.st[id].last, sy: str.st[id].last, lastPrice, accrued: acc.accrued, lastEx: acc.lastEx, nextExCalc: acc.nextEx };
    });
    const noSchedule = sel.filter((id) => !Number.isFinite(accrualAt(id, tLast).accrued));
    return { charts: { current: cur.plotted, stripped: str.plotted }, stats, staleFilled, divMissing, noSchedule };
  }, [px.data, divs.data, sel, meta, basis, mode, livePts, R.sessions, yieldAt, accrualAt, primary]);

  const series = sel.map((id) => ({ key: id, label: meta[id]?.label ?? id, color: colors[id] }));
  const unit = mode === "spread" ? " bp" : "%";
  const yFmt = mode === "spread" ? (v: number) => v.toFixed(0) : (v: number) => v.toFixed(2);
  const intraday = R.freq !== "d";
  const shown: Measure[] = show === "both" ? ["current", "stripped"] : [show];
  const baseLabel = meta[sel[0]]?.label ?? "first";
  const subOf = (m: Measure) => (m === "current"
    ? (basis === "coupon" ? "Annual coupon (coupon rate × par; CEF: latest distribution × periods) ÷ price" : "Distributions with ex-date in the trailing 365 days ÷ price")
    : "Same payout ÷ (price − dividend accrued since the last ex-date). Removes the saw-tooth of the coming dividend, so names on different ex-date cycles compare fairly.");

  return (
    <div className="space-y-3">
      <FilterBar>
        <Field label={`Tickers (${sel.length}/${MAX})`}>
          <TickerPicker all={all} selected={sel} colors={colors} max={MAX}
            onAdd={(ids) => setSel((s) => [...s, ...ids.filter((i) => !s.includes(i))].slice(0, MAX))}
            onRemove={(id) => setSel((s) => s.filter((x) => x !== id))} />
        </Field>
        {sel.length > 0 && <button onClick={() => setSel([])} className="h-7 self-end rounded border border-ink-600 px-2 text-xs text-fg-muted hover:text-fg">Clear</button>}
      </FilterBar>
      <FilterBar>
        <Field label="Range"><Segmented value={range} onChange={setRange} options={(Object.keys(RANGES) as Range[]).map((r) => ({ value: r, label: r }))} /></Field>
        <Field label="Yield"><Segmented value={show} onChange={setShow} options={[{ value: "both", label: "Current + Stripped" }, { value: "current", label: "Current" }, { value: "stripped", label: "Stripped" }]} /></Field>
        <Field label="Payout basis"><Segmented value={basis} onChange={setBasis} options={[{ value: "coupon", label: "Coupon" }, { value: "ttm", label: "Trailing 12M paid" }]} /></Field>
        <Field label="Show"><Segmented value={mode} onChange={setMode} options={[{ value: "yield", label: "Yield %" }, { value: "spread", label: `Spread vs ${baseLabel} (bp)` }]} /></Field>
        <Field label="Live">
          <button disabled={!intraday} onClick={() => setLive((x) => !x)} title={intraday ? "Append live NBBO mid as yield points (uses the ticker budget)" : "Live updates apply to intraday ranges (1D / 5D / 1M)"}
            className={`h-7 rounded border px-2 text-xs disabled:opacity-40 ${live ? "border-up/60 text-up" : "border-ink-600 text-fg-muted"}`}>{live ? "● Live" : "○ Off"}</button>
        </Field>
        <Field label="Auction watch">
          <button onClick={() => setAuctionWatch((x) => !x)} title="Stream the indicative open / close auction price for the selected tickers (imbalance + quotes: 2 budget slots per ticker)"
            className={`h-7 rounded border px-2 text-xs ${auctionWatch ? "border-up/60 text-up" : "border-ink-600 text-fg-muted"}`}>{auctionWatch ? "● On" : "○ Off"}</button>
        </Field>
        <div className="ml-auto text-2xs text-fg-dim">{R.freq === "d" ? "Daily closes" : `${R.freq} bars, regular hours`} · times in New York</div>
      </FilterBar>

      <div className="grid gap-3 2xl:grid-cols-4">
        <div className="space-y-3 2xl:col-span-3">
          {shown.map((m) => (
            <Panel key={m} title={mode === "yield" ? `${ML[m].long} %` : `${ML[m].long} spread vs ${baseLabel} (bp)`} sub={subOf(m)}
              right={<span className="flex gap-1">{px.source && <Badge tone={px.source === "live" ? "up" : "warn"}>{px.source}</Badge>}{live && <Badge tone="up">streaming</Badge>}</span>}>
              {(px.loading || prefs.loading) && <Loading label={prefs.loading ? "Loading universe" : "Loading prices"} />}
              <ErrorBox error={px.error ?? prefs.error} />
              {!sel.length && !prefs.loading && <div className="p-6 text-xs text-fg-muted">ⓘ Add tickers above to compare their yields.</div>}
              {sel.length > 0 && !px.loading && <YieldChart rows={charts[m]} series={series} yFmt={yFmt} xFmt={xFmt} unit={unit} height={show === "both" ? 320 : 420} />}
              {live && m === shown[0] && <div className="mt-1"><LiveStrip {...stream} /></div>}
            </Panel>
          ))}
        </div>

        <Panel dense title="Latest" sub={`Δ and spread use ${ML[primary].long.toLowerCase()} over the ${range} window`}>
          <DataTable rows={stats} rowKey={(r) => r.id} initialSort={{ key: primary === "current" ? "cy" : "sy", desc: true }} maxHeight="680px" cols={[
            { key: "t", label: "Ticker", value: (r) => r.label, render: (r) => <span className="flex items-center gap-1.5"><span className="inline-block h-2 w-2 rounded-full" style={{ background: colors[r.id] }} /><b style={{ color: colors[r.id] }}>{r.label}</b></span> },
            { key: "cy", label: "CY", value: (r) => r.cy, render: (r) => <b>{fmt.pct(r.cy)}</b>, align: "right" },
            { key: "sy", label: "SY", value: (r) => r.sy, render: (r) => <b>{fmt.pct(r.sy)}</b>, align: "right", title: "Stripped yield" },
            { key: "chg", label: "Δ bp", value: (r) => r.chgBp, render: (r) => <span className={r.chgBp > 0 ? "text-up" : r.chgBp < 0 ? "text-down" : ""}>{fmt.signed(r.chgBp, 0)}</span>, align: "right", title: "Change in yield over the window (up = cheaper)" },
            { key: "vs", label: `vs ${baseLabel}`, value: (r) => r.vsBaseBp, render: (r) => (r.id === sel[0] ? <span className="text-fg-dim">base</span> : fmt.signed(r.vsBaseBp, 0)), align: "right" },
          ]} />
        </Panel>
      </div>

      {sel.length > 0 && <AuctionLive sel={sel} label={label} colors={colors} yieldAt={yieldAt} defaultMeasure={primary} enabled={auctionWatch} />}
      {sel.length > 0 && <AuctionHistory sel={sel} label={label} colors={colors} yieldAt={yieldAt} defaultMeasure={primary} />}

      <Panel dense title="Comparison detail" sub={`Min, max, average, percentile and z use ${ML[primary].long.toLowerCase()} for this window. Thin intraday samples are common on quiet preferreds.`}>
        <DataTable rows={stats} rowKey={(r) => r.id} initialSort={{ key: "cy", desc: true }} cols={[
          { key: "t", label: "Ticker", value: (r) => r.label, render: (r) => <span className="flex items-center gap-1.5"><span className="inline-block h-2 w-2 rounded-full" style={{ background: colors[r.id] }} /><b>{r.id}</b></span> },
          { key: "n", label: "Name", value: (r) => r.name, render: (r) => <span className="inline-block max-w-[280px] truncate align-bottom text-fg-muted" title={r.name}>{r.name}</span> },
          { key: "s", label: "Structure", value: (r) => r.pref?.coupon ?? "cef", render: (r) => (r.pref ? COUPON_LABEL[r.pref.coupon] : "CEF") },
          { key: "cp", label: "Coupon", value: (r) => r.pref?.nominal_yield ?? null, render: (r) => fmt.pct(r.pref?.nominal_yield, 3), align: "right" },
          { key: "px", label: "Price", value: (r) => r.lastPrice, render: (r) => fmt.num(r.lastPrice), align: "right" },
          { key: "acc", label: "Accrued", value: (r) => r.accrued, render: (r) => fmt.num(r.accrued, 3), align: "right", title: "Dividend accrued since the last ex-date, per share" },
          { key: "spx", label: "Stripped px", value: (r) => r.lastPrice - r.accrued, render: (r) => fmt.num(r.lastPrice - r.accrued), align: "right" },
          { key: "cy", label: "CY", value: (r) => r.cy, render: (r) => <b>{fmt.pct(r.cy)}</b>, align: "right" },
          { key: "sy", label: "SY", value: (r) => r.sy, render: (r) => <b>{fmt.pct(r.sy)}</b>, align: "right" },
          { key: "min", label: "Min", value: (r) => r.min, render: (r) => fmt.pct(r.min), align: "right" },
          { key: "max", label: "Max", value: (r) => r.max, render: (r) => fmt.pct(r.max), align: "right" },
          { key: "avg", label: "Avg", value: (r) => r.avg, render: (r) => fmt.pct(r.avg), align: "right" },
          { key: "pct", label: "Pctile", value: (r) => r.pct, render: (r) => fmt.num(r.pct, 0), align: "right" },
          { key: "z", label: "z", value: (r) => r.z, render: (r) => <span className={Math.abs(r.z) >= 2 ? "font-semibold text-warn" : ""}>{fmt.signed(r.z)}</span>, align: "right" },
          { key: "lex", label: "Last ex", value: (r) => r.lastEx ?? "", render: (r) => r.lastEx ?? "—" },
          { key: "ex", label: "Next ex", value: (r) => r.nextExCalc ?? "", render: (r) => r.nextExCalc ?? "—" },
          { key: "call", label: "Call", value: (r) => r.pref?.call_date ?? "", render: (r) => r.pref?.call_date ?? "—" },
          { key: "tier", label: "Rating", value: (r) => r.pref?.notch ?? 99, render: (r) => (r.pref ? `${r.pref.sp_rating ?? "—"} / ${r.pref.moodys_rating ?? "—"}` : "—") },
          { key: "obs", label: "n", value: (r) => r.n, align: "right" },
        ]} />
        <div className="p-2">
          <Caveats notes={[...px.notes, ...divs.notes]} items={[
            ...(staleFilled ? [`${staleFilled} intraday points carried forward from the previous bar (no print in that bar).`] : []),
            ...divMissing.map((id) => `${id}: no distributions in the window, so the trailing-12M yield is blank.`),
            ...noSchedule.map((id) => `${id}: no payment schedule (suspended or deferred, or no ex-dates on file), so the stripped yield is blank.`),
            "Stripped yield accrues the next dividend linearly between ex-dates. Next ex-date comes from the dividend history, then the screener's next_ex_date, then the regular schedule.",
            "Current and stripped yield are not yield-to-call or yield-to-worst: a preferred trading above its call price can show a high yield and a much lower yield to worst.",
            ...(basis === "coupon" ? ["Coupon basis uses the screener's nominal coupon; for floating and reset preferreds after their reset date the paid rate can differ. Switch to trailing-12M to use what was actually paid."] : []),
          ]} />
        </div>
      </Panel>
    </div>
  );
}
