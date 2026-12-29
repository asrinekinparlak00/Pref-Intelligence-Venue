"use client";
import { useMemo, useState } from "react";
import { Badge, Caveats, ErrorBox, Field, FilterBar, Loading, Panel, Segmented, Select } from "@/components/ui";
import { Bars, TimeChart } from "@/components/charts";
import { DataTable } from "@/components/DataTable";
import { api, daysAgo, useFk, useLoad } from "@/lib/client/api";
import { useBenchmarks, usePreferredUniverse, type PrefX } from "@/lib/client/universe";
import { closes, toRows, usePricesChunked } from "@/lib/client/series";
import { fmt, tone } from "@/lib/client/format";
import { buildIndex, indexYieldSeries, type Weighting } from "@/lib/quant/indices";
import { maxDrawdown, tailRisk } from "@/lib/quant/risk";
import { mean, median, std } from "@/lib/quant/stats";
import { COUPON_LABEL } from "@/lib/quant/credit";
import type { EtfAllocationResult, ExposureResult, FlowResult } from "@/lib/finkit/types";

type Dim = "coupon" | "tier" | "sector" | "broad";
const DIMS: { value: Dim; label: string }[] = [
  { value: "coupon", label: "Coupon structure" }, { value: "tier", label: "Credit tier" },
  { value: "sector", label: "Sector" }, { value: "broad", label: "Broad only" },
];

function groupKey(r: PrefX, d: Dim): string {
  if (d === "coupon") return COUPON_LABEL[r.coupon];
  if (d === "tier") return r.tier === "IG" ? "Investment grade" : r.tier === "HY" ? "Non-IG (HY)" : "Not rated";
  if (d === "sector") return r.sector ?? "unlinked";
  return "Broad";
}

export default function Indices() {
  const uni = usePreferredUniverse();
  const [dim, setDim] = useState<Dim>("coupon");
  const [w, setW] = useState<Weighting>("equal");
  const [win, setWin] = useState("365");
  const all = uni.data?.rows ?? [];
  const ids = useMemo(() => all.map((r) => r.asset_id), [all]);
  const px = usePricesChunked(ids, daysAgo(Number(win)), "dividends");

  const indices = useMemo(() => {
    if (!px.data) return [];
    const groups = new Map<string, PrefX[]>();
    groups.set("Broad", all);
    if (dim !== "broad") all.forEach((r) => { const k = groupKey(r, dim); groups.set(k, [...(groups.get(k) ?? []), r]); });
    return [...groups.entries()].map(([name, members]) => {
      const idx = buildIndex(members.map((m) => ({ id: m.asset_id, size: m.size, shares: m.offering_shares, prices: closes(px.data!.results, m.asset_id) })), w);
      const rets = idx.returns.slice(1);
      const tr = tailRisk(rets, 0.95);
      return {
        name, idx, n: members.length,
        ret: idx.level[idx.level.length - 1] / 100 - 1,
        vol: std(rets) * Math.sqrt(252), mdd: maxDrawdown(idx.level).mdd, mvar: tr.modifiedVaR,
        medCY: median(members.map((m) => m.current_yield ?? NaN)),
        wCY: w === "equal" ? mean(members.map((m) => m.current_yield ?? NaN)) : (() => {
          let s = 0, t = 0;
          members.forEach((m) => {
            const lastPx = Object.values(closes(px.data!.results, m.asset_id)).at(-1) ?? 0;
            const wt = w === "mv" ? (m.offering_shares ?? 0) * lastPx : m.size ?? 0;
            if (wt > 0 && m.current_yield) { s += wt * m.current_yield; t += wt; }
          });
          return t ? s / t : NaN;
        })(),
        members,
      };
    }).filter((x) => x.idx.dates.length > 1).sort((a, b) => (a.name === "Broad" ? -1 : b.name === "Broad" ? 1 : b.n - a.n));
  }, [px.data, all, dim, w]);

  const chartSeries = Object.fromEntries(indices.slice(0, 8).map((x) => [x.name, Object.fromEntries(x.idx.dates.map((d, i) => [d, +x.idx.level[i].toFixed(3)]))]));
  const macro = useLoad(() => api<{ available: boolean; synthetic?: boolean; reason?: string; series?: Record<string, number | string>[] }>("/api/macro"), []);
  const ust = Number(macro.data?.series?.at(-1)?.ust10y ?? NaN);

  return (
    <div className="space-y-3">
      <FilterBar>
        <Field label="Segment by"><Segmented value={dim} onChange={setDim} options={DIMS} /></Field>
        <Field label="Weighting"><Segmented value={w} onChange={setW} options={[{ value: "equal", label: "Equal" }, { value: "size", label: "Face size" }, { value: "mv", label: "Market value" }]} /></Field>
        <Field label="Window"><Select value={win} onChange={setWin} options={[{ value: "182", label: "6M" }, { value: "365", label: "1Y" }, { value: "730", label: "2Y" }, { value: "1095", label: "3Y" }]} /></Field>
        <div className="ml-auto max-w-md text-2xs text-fg-dim">Total-return basis (adjust: dividends), daily rebalance to target weights, base 100. Coupon structure is inferred from security names.</div>
      </FilterBar>

      <Panel title="Index levels" sub={`${indices[0]?.idx.coverageNote ?? ""}`} right={<Badge tone={px.source === "live" ? "up" : "warn"}>{px.source ?? "…"}</Badge>}>
        {(uni.loading || px.loading) ? <Loading label={uni.loading ? "Loading universe" : `Fetching ${ids.length} total-return series in batches of 50`} /> :
          <TimeChart data={toRows(chartSeries)} lines={Object.keys(chartSeries).map((k) => (k === "Broad" ? { key: k, label: k, color: "#d7dee8", width: 2.5 } : { key: k, label: k }))} refLines={[{ y: 100, label: "base" }]} height={300} yFmt={(v) => v.toFixed(1)} />}
        <ErrorBox error={px.error ?? uni.error} />
        <Caveats notes={px.notes} items={indices.filter((x) => x.idx.missingObs).map((x) => `${x.name}: ${x.idx.missingObs} constituent-day gaps skipped (weight redistributed that day)`)} />
      </Panel>

      <Panel dense title="Index statistics" sub={`Yield spread uses UST 10Y ${Number.isFinite(ust) ? ust.toFixed(2) + "%" : "n/a"}${macro.data?.synthetic ? " (synthetic)" : ""}. Current yield ≠ yield-to-worst.`}>
        <DataTable rows={indices} rowKey={(r) => r.name} cols={[
          { key: "n", label: "Index", value: (r) => r.name, render: (r) => <span className="font-semibold">{r.name}</span> },
          { key: "m", label: "Members", value: (r) => r.n, align: "right" },
          { key: "r", label: "Total return", value: (r) => r.ret, render: (r) => <span className={tone(r.ret)}>{fmt.frac(r.ret)}</span>, align: "right" },
          { key: "v", label: "Vol (ann.)", value: (r) => r.vol, render: (r) => fmt.frac(r.vol), align: "right" },
          { key: "d", label: "Max DD", value: (r) => r.mdd, render: (r) => fmt.frac(r.mdd), align: "right" },
          { key: "mv", label: "MVaR 95% 1d", value: (r) => r.mvar, render: (r) => fmt.frac(r.mvar), align: "right", title: "Cornish-Fisher modified VaR on daily index returns" },
          { key: "cy", label: w === "equal" ? "Avg cur. yield" : w === "mv" ? "MV-wtd cur. yield" : "Size-wtd cur. yield", value: (r) => r.wCY, render: (r) => fmt.pct(r.wCY), align: "right" },
          { key: "med", label: "Median CY", value: (r) => r.medCY, render: (r) => fmt.pct(r.medCY), align: "right" },
          { key: "sp", label: "Spread to UST10", value: (r) => r.wCY - ust, render: (r) => fmt.bp((r.wCY - ust) * 100), align: "right" },
          { key: "q", label: "Sample", value: (r) => r.idx.dates.length, render: (r) => r.idx.dates.length < 120 ? <Badge tone="warn">thin n={r.idx.dates.length}</Badge> : `n=${r.idx.dates.length}`, align: "right" },
        ]} maxHeight="360px" />
      </Panel>

      <SpreadHistory groups={indices.slice(0, 8).map((x) => ({ name: x.name, members: x.members }))} weighting={w} start={daysAgo(Number(win))} macro={macro.data} />

      <Overlays members={all} />
    </div>
  );
}

type MacroResp = { available: boolean; synthetic?: boolean; reason?: string; series?: Record<string, number | string>[] } | null;

/** Index current yield minus the UST 10Y (FRED), over time, with ICE BofA IG / HY OAS for credit context. */
function SpreadHistory({ groups, weighting, start, macro }: { groups: { name: string; members: PrefX[] }[]; weighting: Weighting; start: string; macro: MacroResp }) {
  const [on, setOn] = useState(false);
  const ids = useMemo(() => [...new Set(groups.flatMap((g) => g.members.map((m) => m.asset_id)))], [groups]);
  // yields need traded prices, not the dividend-adjusted total-return series used for index levels
  const raw = usePricesChunked(on ? ids : [], start, "splits");
  const rows = useMemo(() => {
    if (!raw.data || !macro?.series?.length) return [];
    const fred = macro.series as Record<string, number | string>[];
    const out: Record<string, Record<string, number>> = {};
    for (const g of groups) {
      const ys = indexYieldSeries(g.members.map((m) => ({ id: m.asset_id, size: m.size, shares: m.offering_shares, annual: ((m.nominal_yield ?? NaN) / 100) * (m.par_value ?? 25), prices: closes(raw.data!.results, m.asset_id) })), weighting);
      let fi = 0, ust = NaN;
      const ser: Record<string, number> = {};
      for (const d of Object.keys(ys).sort()) {
        while (fi < fred.length && String(fred[fi].date) <= d) { const v = Number(fred[fi].ust10y); if (Number.isFinite(v)) ust = v; fi++; }
        if (Number.isFinite(ust)) ser[d] = +((ys[d] - ust) * 100).toFixed(1);
      }
      out[g.name] = ser;
    }
    const ig: Record<string, number> = {}, hy: Record<string, number> = {};
    for (const r of fred) { if (String(r.date) < start) continue; if (Number.isFinite(Number(r.ig_oas))) ig[String(r.date)] = Number(r.ig_oas); if (Number.isFinite(Number(r.hy_oas))) hy[String(r.date)] = Number(r.hy_oas); }
    out["IG corp OAS"] = ig; out["HY corp OAS"] = hy;
    return toRows(out);
  }, [raw.data, macro, groups, weighting, start]);
  const names = groups.map((g) => g.name);
  return (
    <Panel title="Index yield spread to UST 10Y, bp" sub="Index current yield (traded prices, same weighting as above) minus the 10-year Treasury yield from FRED. Dashed: ICE BofA US corporate IG and HY option-adjusted spreads for credit context."
      right={macro?.synthetic ? <Badge tone="warn">synthetic rates</Badge> : macro?.available ? <Badge tone="up">FRED</Badge> : <Badge tone="warn">rates unavailable</Badge>}>
      {!on ? (
        <div className="flex items-center gap-3 p-3 text-xs text-fg-muted">
          <button onClick={() => setOn(true)} className="h-7 rounded border border-accent/60 px-3 text-xs text-accent hover:bg-accent/10">Load spread history</button>
          Fetches {ids.length} unadjusted price series ({Math.ceil(ids.length / 50)} requests). Not counted against the live ticker budget.
        </div>
      ) : raw.loading ? <Loading label={`Fetching ${ids.length} price series`} /> : (
        <TimeChart data={rows} height={300} yFmt={(v) => v.toFixed(0)}
          lines={[...names.map((k) => (k === "Broad" ? { key: k, label: k, color: "#d7dee8", width: 2.5 } : { key: k, label: k })), { key: "IG corp OAS", label: "IG corp OAS", dashed: true, color: "#8b97a8" }, { key: "HY corp OAS", label: "HY corp OAS", dashed: true, color: "#5b6676" }]} />
      )}
      <ErrorBox error={raw.error} />
      {!macro?.available && <Caveats items={[`Rates unavailable: ${macro?.reason ?? "FRED did not answer"}`]} />}
      <Caveats notes={raw.notes} items={["Floating-rate preferreds without a stated coupon are left out of the yield. Current yield is not yield to worst."]} />
    </Panel>
  );
}

function Overlays({ members }: { members: PrefX[] }) {
  const bm = useBenchmarks();
  const prefEtfs = (bm.data?.items ?? []).filter((b) => b.role === "pref_etf" && b.asset_id).map((b) => b.asset_id!);
  const flows = useFk<"/v1/etfs/flows", Record<string, FlowResult>>("/v1/etfs/flows", prefEtfs.length ? { queries: prefEtfs.map((asset_id) => ({ asset_id, start_date: daysAgo(365) })) } : null);
  const alloc = useFk<"/v1/etfs/allocation", Record<string, EtfAllocationResult>>("/v1/etfs/allocation", prefEtfs.length ? { asset_ids: prefEtfs, allocations: ["sectors"] } : null);
  const top = useMemo(() => [...members].sort((a, b) => (b.size ?? 0) - (a.size ?? 0)).slice(0, 15).map((m) => m.asset_id), [members]);
  const exp = useFk<"/v1/assets/exposure", Record<string, ExposureResult>>("/v1/assets/exposure", top.length ? { asset_ids: top, limit: 50 } : null);

  const cum = useMemo(() => {
    const s: Record<string, Record<string, number>> = {};
    for (const id of prefEtfs) {
      let c = 0; const m: Record<string, number> = {};
      for (const f of flows.data?.results?.[id]?.flows ?? []) { if (f.missing || f.flow === null) continue; c += f.flow; m[f.date] = c / 1e6; }
      s[id.split(":")[0]] = m;
    }
    return s;
  }, [flows.data, prefEtfs.join()]);

  const holders = useMemo(() => {
    const agg = new Map<string, { holder: string; value: number; names: number }>();
    for (const r of Object.values(exp.data?.results ?? {})) for (const h of r.holders) {
      const a = agg.get(h.holder) ?? { holder: h.holder, value: 0, names: 0 };
      a.value += h.value_usd; a.names++; agg.set(h.holder, a);
    }
    return [...agg.values()].sort((a, b) => b.value - a.value).slice(0, 12);
  }, [exp.data]);

  const missingDays = Object.values(flows.data?.results ?? {}).reduce((a, r) => a + r.missing_days, 0);

  return (
    <div className="grid gap-3 xl:grid-cols-3">
      <Panel title="ETF flow overlay · cumulative, $M" sub="Published days only; missing days are skipped (not zero-filled)">
        {flows.loading ? <Loading /> : <TimeChart data={toRows(cum)} lines={Object.keys(cum).map((k) => ({ key: k, label: k }))} yFmt={(v) => v.toFixed(0)} refLines={[{ y: 0, label: "0" }]} />}
        <Caveats notes={flows.notes} items={missingDays ? [`${missingDays} unpublished flow days (missing: true) across these ETFs`] : []} />
      </Panel>
      <Panel title="Who owns the largest 15 issues" sub="/v1/assets/exposure, summed by holder, USD snapshot value">
        {exp.loading ? <Loading /> : <Bars data={holders.map((h) => ({ holder: h.holder, value: h.value / 1e6 }))} xKey="holder" bars={[{ key: "value", label: "$M held" }]} layout="vertical" height={260} yFmt={(v) => v.toFixed(0)} />}
        <Caveats notes={exp.notes} />
      </Panel>
      <Panel title="Preferred ETF sector allocation" sub="/v1/etfs/allocation (percent of fund)">
        {alloc.loading ? <Loading /> : (
          <DataTable rows={Object.entries(alloc.data?.results ?? {}).flatMap(([id, a]) => Object.entries(a.sectors ?? {}).map(([s, wgt]) => ({ id, s, wgt })))}
            rowKey={(r) => r.id + r.s} maxHeight="260px" initialSort={{ key: "w", desc: true }} cols={[
              { key: "id", label: "ETF", value: (r) => r.id.split(":")[0] },
              { key: "s", label: "Sector", value: (r) => r.s },
              { key: "w", label: "Weight", value: (r) => r.wgt, render: (r) => fmt.pct(r.wgt), align: "right" },
            ]} />
        )}
        <ErrorBox error={alloc.error} />
        <Caveats notes={alloc.notes} />
      </Panel>
    </div>
  );
}
