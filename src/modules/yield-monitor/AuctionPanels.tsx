"use client";
/**
 * Current yield at the auction price.
 *  - AuctionHistory: final open / close auction prints (HTTP /v1/auctions/imbalance, through yesterday)
 *    turned into current yields, with the gap to where the day actually traded (VWAP) and to the prior close.
 *  - AuctionLive: the indicative clearing price as the auction builds (stream `imbalance` channel),
 *    as a yield, against the live NBBO-mid yield. The build-up is recorded server-side (auction tape).
 */
import { useEffect, useMemo, useState } from "react";
import { Badge, Caveats, ErrorBox, Field, FilterBar, Loading, Panel, Segmented } from "@/components/ui";
import { DataTable } from "@/components/DataTable";
import { LiveStrip, useLive } from "@/components/LivePanel";
import { api, daysAgo, fk, useLoad, type FkResponse } from "@/lib/client/api";
import { fmt } from "@/lib/client/format";
import { mean } from "@/lib/quant/stats";
import { nyDate, nyTime } from "@/lib/time";
import type { ImbalanceRow, PriceHistory, StreamImbalance, StreamQuote } from "@/lib/finkit/types";
import { YieldChart, type SeriesDef } from "./YieldChart";

export type Measure = "current" | "stripped";
export type YieldAt = (m: Measure, id: string, t: string, price: number | null | undefined) => number;
const SHORT: Record<Measure, string> = { current: "CY", stripped: "SY" };
function MeasurePick({ value, onChange }: { value: Measure; onChange: (m: Measure) => void }) {
  return <Field label="Yield"><Segmented value={value} onChange={onChange} options={[{ value: "current", label: "Current" }, { value: "stripped", label: "Stripped" }]} /></Field>;
}
const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const dFmt = (t: string) => DAY.format(new Date(t + "T00:00:00Z"));
type Session = "open" | "close";
type AWin = "1M" | "3M" | "6M" | "1Y";
const AWIN: Record<AWin, number> = { "1M": 31, "3M": 92, "6M": 183, "1Y": 365 };

// --------------------------------------------------------------------------------------------
export function AuctionHistory({ sel, label, colors, yieldAt, defaultMeasure }: { sel: string[]; label: (id: string) => string; colors: Record<string, string>; yieldAt: YieldAt; defaultMeasure: Measure }) {
  const [measure, setMeasure] = useState<Measure>(defaultMeasure);
  useEffect(() => setMeasure(defaultMeasure), [defaultMeasure]);
  const M = SHORT[measure];
  const [session, setSession] = useState<Session>("open");
  const [win, setWin] = useState<AWin>("1M");
  const [show, setShow] = useState<"cy" | "gap" | "rel">("gap");
  const start = daysAgo(AWIN[win] + 5);
  const imb = useLoad<FkResponse<Record<string, ImbalanceRow[]>>>(sel.length ? () => fk<"/v1/auctions/imbalance", Record<string, ImbalanceRow[]>>("/v1/auctions/imbalance", { asset_ids: sel, start, is_open: session === "open" }) : null, [sel.join(), session, win]);
  const px = useLoad<FkResponse<PriceHistory>>(sel.length ? () => fk<"/v1/prices/historical", PriceHistory>("/v1/prices/historical", {
    queries: sel.map((asset_id) => ({ asset_id, start: daysAgo(AWIN[win] + 12), frequency: "d", include_vwap: true })),
  }) : null, [sel.join(), win]);

  const { rows, stats } = useMemo(() => {
    const ims = imb.data?.results ?? {}, bars = px.data?.results ?? {};
    const base = sel[0];
    type P = { date: string; auctionCy: number; vwapCy: number; prevCy: number; gap: number; gapPrev: number; matched: number; imb: number; side: string; clearing: number | null };
    const per: Record<string, P[]> = {};
    for (const id of sel) {
      const b = bars[id] ?? {};
      const dates = Object.keys(b).sort();
      per[id] = (ims[id] ?? []).filter((r) => r.date >= daysAgo(AWIN[win])).map((r) => {
        const day = b[r.date];
        const prevD = dates.filter((d) => d < r.date).at(-1);
        const auctionCy = yieldAt(measure, id, r.date, r.clearing_price), vwapCy = yieldAt(measure, id, r.date, day?.vwap ?? day?.price), prevCy = prevD ? yieldAt(measure, id, prevD, b[prevD].price) : NaN;
        return { date: r.date, auctionCy, vwapCy, prevCy, gap: (auctionCy - vwapCy) * 100, gapPrev: (auctionCy - prevCy) * 100, matched: r.matched_shares, imb: r.imbalance_shares, side: r.side, clearing: r.clearing_price };
      });
    }
    const allDates = [...new Set(Object.values(per).flatMap((p) => p.map((x) => x.date)))].sort();
    const at = (id: string, d: string) => per[id]?.find((x) => x.date === d);
    const rows = allDates.map((d) => {
      const r: Record<string, unknown> = { t: d };
      const bA = at(base, d);
      for (const id of sel) {
        const p = at(id, d);
        const v = !p ? NaN : show === "cy" ? p.auctionCy : show === "gap" ? p.gap
          : bA ? ((p.auctionCy - bA.auctionCy) - (p.vwapCy - bA.vwapCy)) * 100 : NaN;
        r[id] = Number.isFinite(v) ? +v.toFixed(show === "cy" ? 4 : 2) : null;
      }
      return r;
    });
    const stats = sel.map((id) => {
      const ps = per[id] ?? [];
      const paired = ps.filter((p) => p.matched > 0 && Number.isFinite(p.gap));
      const last = paired.at(-1);
      const big = [...paired].sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap))[0];
      const bLast = last && at(base, last.date);
      return {
        id, label: label(id), lastDate: last?.date ?? "", clearing: last?.clearing ?? NaN, auctionCy: last?.auctionCy ?? NaN, vwapCy: last?.vwapCy ?? NaN,
        gap: last?.gap ?? NaN, gapPrev: last?.gapPrev ?? NaN,
        rel: last && bLast && id !== base ? ((last.auctionCy - bLast.auctionCy) - (last.vwapCy - bLast.vwapCy)) * 100 : NaN,
        avgAbs: mean(paired.map((p) => Math.abs(p.gap))), maxAbs: big?.gap ?? NaN, maxDate: big?.date ?? "",
        unpaired: ps.filter((p) => p.matched === 0).length, sessions: ps.length, imb: last?.imb ?? NaN, side: last?.side ?? "",
      };
    });
    return { rows, stats };
  }, [imb.data, px.data, sel, yieldAt, measure, show, win, label]);

  const series: SeriesDef[] = sel.map((id) => ({ key: id, label: label(id), color: colors[id] }));
  const S = session === "open" ? "Open" : "Close";
  return (
    <Panel title={`${measure === "current" ? "Current" : "Stripped"} yield at the ${S.toLowerCase()} auction`} sub="Final auction print each day (FinKit keeps the final print, through yesterday). Gap = auction yield − yield at that day's VWAP, in bp. Positive = the auction printed cheaper (higher yield) than where the day traded."
      right={<span className="flex gap-1">{imb.source && <Badge tone={imb.source === "live" ? "up" : "warn"}>{imb.source}</Badge>}<Badge tone="muted">Trader plan</Badge></span>}>
      <FilterBar>
        <Field label="Auction"><Segmented value={session} onChange={setSession} options={[{ value: "open", label: "Open 09:30" }, { value: "close", label: "Close 16:00" }]} /></Field>
        <Field label="Window"><Segmented value={win} onChange={setWin} options={(Object.keys(AWIN) as AWin[]).map((w) => ({ value: w, label: w }))} /></Field>
        <MeasurePick value={measure} onChange={setMeasure} />
        <Field label="Plot"><Segmented value={show} onChange={setShow} options={[{ value: "gap", label: "Gap vs VWAP (bp)" }, { value: "cy", label: `Auction ${M} %` }, { value: "rel", label: `Gap vs ${label(sel[0] ?? "")} (bp)` }]} /></Field>
      </FilterBar>
      {(imb.loading || px.loading) && <Loading label="Loading auction prints" />}
      <ErrorBox error={imb.error ?? px.error} />
      {!imb.loading && !imb.error && sel.length > 0 && (
        <>
          <YieldChart rows={rows} series={series} height={300} xFmt={dFmt} yFmt={show === "cy" ? (v) => v.toFixed(2) : (v) => v.toFixed(0)} unit={show === "cy" ? "%" : " bp"} />
          <div className="mt-2">
            <DataTable rows={stats} rowKey={(r) => r.id} initialSort={{ key: "avg", desc: true }} cols={[
              { key: "t", label: "Ticker", value: (r) => r.label, render: (r) => <span className="flex items-center gap-1.5"><span className="inline-block h-2 w-2 rounded-full" style={{ background: colors[r.id] }} /><b>{r.label}</b></span> },
              { key: "d", label: "Last auction", value: (r) => r.lastDate, render: (r) => r.lastDate || "—" },
              { key: "px", label: "Clearing px", value: (r) => r.clearing, render: (r) => fmt.num(r.clearing, 3), align: "right" },
              { key: "acy", label: `${S} ${M}`, value: (r) => r.auctionCy, render: (r) => <b>{fmt.pct(r.auctionCy)}</b>, align: "right" },
              { key: "vcy", label: `VWAP ${M}`, value: (r) => r.vwapCy, render: (r) => fmt.pct(r.vwapCy), align: "right" },
              { key: "gap", label: "Gap bp", value: (r) => r.gap, render: (r) => <GapCell v={r.gap} />, align: "right", title: "Auction yield − VWAP yield" },
              ...(session === "open" ? [{ key: "gp", label: "vs prior close", value: (r: typeof stats[number]) => r.gapPrev, render: (r: typeof stats[number]) => <GapCell v={r.gapPrev} />, align: "right" as const, title: "Open auction yield − prior close yield" }] : []),
              { key: "rel", label: `vs ${label(sel[0] ?? "")}`, value: (r) => r.rel, render: (r) => (r.id === sel[0] ? <span className="text-fg-dim">base</span> : <GapCell v={r.rel} />), align: "right", title: "How much the spread to the base ticker moved at the auction vs at VWAP. Big values = the pair dislocated in the auction." },
              { key: "avg", label: "Avg |gap|", value: (r) => r.avgAbs, render: (r) => fmt.num(r.avgAbs, 1), align: "right" },
              { key: "max", label: "Largest", value: (r) => Math.abs(r.maxAbs), render: (r) => <span title={r.maxDate}><GapCell v={r.maxAbs} /> <span className="text-fg-dim">{r.maxDate ? dFmt(r.maxDate) : ""}</span></span>, align: "right" },
              { key: "imb", label: "Last imbalance", value: (r) => r.imb, render: (r) => (Number.isFinite(r.imb) ? <span>{fmt.int(r.imb)} <span className={r.side === "buy" ? "text-up" : r.side === "sell" ? "text-down" : "text-fg-dim"}>{r.side}</span></span> : "—"), align: "right" },
              { key: "un", label: "Unpaired", value: (r) => r.unpaired, render: (r) => `${r.unpaired}/${r.sessions}`, align: "right", title: "Sessions where the auction did not pair (matched 0): no clearing yield that day" },
            ]} />
          </div>
          <div className="mt-2"><Caveats notes={[...imb.notes, ...px.notes]} items={[
            "Today's auction appears here from tomorrow. For today, use the live indicative panel above.",
            "Imbalance coverage is mainly NYSE-listed preferreds and CEFs; Nasdaq names are sparse.",
          ]} /></div>
        </>
      )}
    </Panel>
  );
}

function GapCell({ v }: { v: number }) {
  if (!Number.isFinite(v)) return <span className="text-fg-dim">—</span>;
  const a = Math.abs(v);
  return <span className={`num ${a >= 25 ? "font-semibold text-warn" : ""}`}>{fmt.signed(v, 1)}</span>;
}

// --------------------------------------------------------------------------------------------
interface Ind { ts: string; auction: string; auction_time: string; clearing_price: number | null; imbalance_shares: number; side: string; matched_shares: number }

export function AuctionLive({ sel, label, colors, yieldAt, defaultMeasure, enabled }: { sel: string[]; label: (id: string) => string; colors: Record<string, string>; yieldAt: YieldAt; defaultMeasure: Measure; enabled: boolean }) {
  const [measure, setMeasure] = useState<Measure>(defaultMeasure);
  useEffect(() => setMeasure(defaultMeasure), [defaultMeasure]);
  const M = SHORT[measure];
  const today = nyDate();
  const [date, setDate] = useState(today);
  const [which, setWhich] = useState<"auto" | Session>("auto");
  const dates = useLoad<{ dates: string[] }>(() => api("/api/auction-tape"), [enabled]);
  const recorded = useLoad<{ events: Record<string, Ind[]>; from: string }>(sel.length ? () => api(`/api/auction-tape?date=${date}&ids=${encodeURIComponent(sel.join(","))}`) : null, [sel.join(), date, enabled]);
  const [liveInd, setLiveInd] = useState<Record<string, Ind[]>>({});
  const [mid, setMid] = useState<Record<string, { mid: number; ts: string }>>({});
  useEffect(() => { setLiveInd({}); }, [sel.join(), date]);

  const isToday = date === today;
  const stream = useLive("yield-monitor-auction", { imbalance: sel, quotes: sel }, enabled && isToday && sel.length > 0, (m) => {
    if (m.type === "imbalance") {
      const e = m as unknown as StreamImbalance;
      setLiveInd((p) => ({ ...p, [e.asset_id]: [...(p[e.asset_id] ?? []), e].slice(-5000) }));
    } else if (m.type === "quote") {
      const q = m as unknown as StreamQuote;
      if (q.mid) setMid((p) => ({ ...p, [q.asset_id]: { mid: q.mid!, ts: q.ts } }));
    }
  });

  const merged = useMemo(() => {
    const out: Record<string, Ind[]> = {};
    for (const id of sel) {
      const seen = new Set<string>();
      out[id] = [...(recorded.data?.events?.[id] ?? []), ...(liveInd[id] ?? [])].filter((e) => (seen.has(e.ts) ? false : (seen.add(e.ts), true))).sort((a, b) => a.ts.localeCompare(b.ts));
    }
    return out;
  }, [sel, recorded.data, liveInd]);

  // which auction to draw: the latest one seen unless forced
  const latestKind = useMemo(() => {
    const last = Object.values(merged).flat().sort((a, b) => a.ts.localeCompare(b.ts)).at(-1);
    return last ? (last.auction.startsWith("close") ? "close" : "open") : "close";
  }, [merged]);
  const kind: Session = which === "auto" ? latestKind : which;
  const ofKind = (e: Ind) => (kind === "close" ? e.auction.startsWith("close") : !e.auction.startsWith("close"));

  const { rows, table } = useMemo(() => {
    const evs = sel.flatMap((id) => merged[id].filter(ofKind).map((e) => ({ id, ...e })));
    const times = [...new Set(evs.map((e) => e.ts))].sort();
    const lastV: Record<string, number> = {};
    const byTs = new Map<string, typeof evs>();
    evs.forEach((e) => byTs.set(e.ts, [...(byTs.get(e.ts) ?? []), e]));
    const rows = times.map((t) => {
      for (const e of byTs.get(t) ?? []) { const v = yieldAt(measure, e.id, date, e.clearing_price); if (Number.isFinite(v)) lastV[e.id] = +v.toFixed(4); }
      return { t, ...Object.fromEntries(sel.map((id) => [id, lastV[id] ?? null])) };
    });
    const base = sel[0];
    const midCy = (id: string) => (mid[id] ? yieldAt(measure, id, date, mid[id].mid) : NaN);
    const lastInd = (id: string) => merged[id].filter(ofKind).at(-1);
    const table = sel.map((id) => {
      const e = lastInd(id), b = lastInd(base);
      const indCy = yieldAt(measure, id, date, e?.clearing_price), bInd = yieldAt(measure, base, date, b?.clearing_price);
      const mCy = midCy(id), bMid = midCy(base);
      return {
        id, label: label(id), e, indCy, midCy: mCy, gap: (indCy - mCy) * 100,
        spreadInd: (indCy - bInd) * 100, spreadMid: (mCy - bMid) * 100, rel: ((indCy - bInd) - (mCy - bMid)) * 100,
        prints: merged[id].filter(ofKind).length,
      };
    });
    return { rows, table };
  }, [merged, sel, kind, mid, yieldAt, measure, date, label]); // eslint-disable-line react-hooks/exhaustive-deps

  const series: SeriesDef[] = sel.map((id) => ({ key: id, label: label(id), color: colors[id] }));
  const anyEvents = rows.length > 0;
  return (
    <Panel title={`Indicative ${kind} auction · ${measure === "current" ? "current" : "stripped"} yield${isToday ? "" : ` · ${date}`}`}
      sub="Yield at the indicative clearing price as the auction builds, against the yield at the live NBBO mid. Gap = indicative − mid, in bp; positive = the auction is indicating cheaper."
      right={<span className="flex gap-1">{isToday && enabled && <Badge tone="up">watching</Badge>}{recorded.data?.from === "disk" && <Badge tone="muted">recorded</Badge>}</span>}>
      <FilterBar>
        <MeasurePick value={measure} onChange={setMeasure} />
        <Field label="Auction"><Segmented value={which} onChange={setWhich} options={[{ value: "auto", label: `Auto (${latestKind})` }, { value: "open", label: "Open 09:30" }, { value: "close", label: "Close 16:00" }]} /></Field>
        <Field label="Day">
          <select value={date} onChange={(e) => setDate(e.target.value)} className="h-7 rounded border border-ink-600 bg-ink-800 px-2 text-xs text-fg">
            {[today, ...(dates.data?.dates ?? []).filter((d) => d !== today)].map((d) => <option key={d} value={d}>{d === today ? `Today (${d})` : d}</option>)}
          </select>
        </Field>
        {isToday && enabled && <div className="self-end"><LiveStrip {...stream} /></div>}
      </FilterBar>
      {!enabled && isToday && <div className="p-4 text-xs text-fg-muted">ⓘ Turn on <b>Auction watch</b> above to stream the indicative price for the selected tickers. It uses 2 ticker-budget slots per ticker (imbalance + quotes). Events arrive mostly in the minutes before 09:30 and 16:00 New York time; silence outside those windows is normal.</div>}
      {(enabled || !isToday) && !anyEvents && !recorded.loading && <div className="p-4 text-xs text-fg-muted">ⓘ No {kind} auction indications recorded {isToday ? "yet today" : "for this day"}. Indications start around 09:00 ET for the open and 15:50 ET for the close. The build-up is only kept while this watch is on.</div>}
      <ErrorBox error={recorded.error} />
      {anyEvents && <YieldChart rows={rows} series={series} height={260} xFmt={(t) => nyTime(t)} yFmt={(v) => v.toFixed(2)} unit="%" />}
      {(anyEvents || Object.keys(mid).length > 0) && (
        <div className="mt-2">
          <DataTable rows={table} rowKey={(r) => r.id} initialSort={{ key: "gap", desc: true }} cols={[
            { key: "t", label: "Ticker", value: (r) => r.label, render: (r) => <span className="flex items-center gap-1.5"><span className="inline-block h-2 w-2 rounded-full" style={{ background: colors[r.id] }} /><b>{r.label}</b></span> },
            { key: "px", label: "Indicative px", value: (r) => r.e?.clearing_price ?? NaN, render: (r) => fmt.num(r.e?.clearing_price, 3), align: "right" },
            { key: "icy", label: `Indicative ${M}`, value: (r) => r.indCy, render: (r) => <b>{fmt.pct(r.indCy)}</b>, align: "right" },
            { key: "mcy", label: `Mid ${M}`, value: (r) => r.midCy, render: (r) => fmt.pct(r.midCy), align: "right" },
            { key: "gap", label: "Gap bp", value: (r) => Math.abs(r.gap), render: (r) => <GapCell v={r.gap} />, align: "right" },
            { key: "rel", label: `Pair shift vs ${label(sel[0] ?? "")}`, value: (r) => r.rel, render: (r) => (r.id === sel[0] ? <span className="text-fg-dim">base</span> : <GapCell v={r.rel} />), align: "right", title: "Spread to the base ticker at the indicative price minus the spread at the mid" },
            { key: "imb", label: "Imbalance", value: (r) => r.e?.imbalance_shares ?? NaN, render: (r) => (r.e ? <span>{fmt.int(r.e.imbalance_shares)} <span className={r.e.side === "buy" ? "text-up" : r.e.side === "sell" ? "text-down" : "text-fg-dim"}>{r.e.side}</span></span> : "—"), align: "right" },
            { key: "m", label: "Paired", value: (r) => r.e?.matched_shares ?? NaN, render: (r) => (r.e ? (r.e.matched_shares === 0 ? <span className="text-warn">not paired</span> : fmt.int(r.e.matched_shares)) : "—"), align: "right" },
            { key: "u", label: "Updated (ET)", value: (r) => r.e?.ts ?? "", render: (r) => (r.e ? nyTime(r.e.ts) : "—") },
            { key: "n", label: "Prints", value: (r) => r.prints, align: "right" },
          ]} />
        </div>
      )}
    </Panel>
  );
}
