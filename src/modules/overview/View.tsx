"use client";
import { useMemo, useState } from "react";
import { Badge, Caveats, ErrorBox, Field, FilterBar, Loading, Panel, Segmented, Select, Stat } from "@/components/ui";
import { Bars, TimeChart } from "@/components/charts";
import { DataTable } from "@/components/DataTable";
import { api, daysAgo, useFk, useLoad } from "@/lib/client/api";
import { useBenchmarks, usePreferredUniverse } from "@/lib/client/universe";
import { closes, indexTo100, toRows, usePrices } from "@/lib/client/series";
import { fmt, tone } from "@/lib/client/format";
import { flowPressure } from "@/lib/quant/auctions";
import { median } from "@/lib/quant/stats";
import { COUPON_LABEL } from "@/lib/quant/credit";
import type { FlowResult } from "@/lib/finkit/types";

const WINDOWS = [{ value: "90", label: "3M" }, { value: "182", label: "6M" }, { value: "365", label: "1Y" }, { value: "730", label: "2Y" }];

export default function Overview() {
  const [win, setWin] = useState("365");
  const bm = useBenchmarks();
  const ids = (bm.data?.items ?? []).map((b) => b.asset_id).filter((x): x is string => !!x);
  const prices = usePrices(ids, daysAgo(Number(win)), { adjust: "dividends" });
  const macro = useLoad(() => api<{ available: boolean; synthetic?: boolean; reason?: string; series?: Record<string, number | string>[]; failed?: string[]; asOf?: string; source?: string }>("/api/macro"), []);
  const prefEtfs = (bm.data?.items ?? []).filter((b) => b.role === "pref_etf" && b.asset_id);
  const [flowEtf, setFlowEtf] = useState<string>("");
  const flowId = flowEtf || prefEtfs[0]?.asset_id || "";
  const flows = useFk<"/v1/etfs/flows", Record<string, FlowResult>>("/v1/etfs/flows", prefEtfs.length ? { queries: prefEtfs.map((e) => ({ asset_id: e.asset_id!, start_date: daysAgo(90) })) } : null);
  const uni = usePreferredUniverse();

  const perf = useMemo(() => {
    const s: Record<string, Record<string, number>> = {};
    for (const b of bm.data?.items ?? []) if (b.asset_id) s[b.query] = indexTo100(closes(prices.data?.results, b.asset_id));
    return s;
  }, [bm.data, prices.data]);

  const breadth = useMemo(() => {
    const rows = uni.data?.rows ?? [];
    const by = <K extends string>(f: (r: (typeof rows)[number]) => K) => {
      const m = new Map<K, number[]>();
      rows.forEach((r) => m.set(f(r), [...(m.get(f(r)) ?? []), r.current_yield ?? NaN]));
      return [...m.entries()].map(([k, ys]) => ({ k, n: ys.length, medYield: median(ys) }));
    };
    return { n: rows.length, coupon: by((r) => COUPON_LABEL[r.coupon]), tier: by((r) => r.tier), sector: by((r) => r.sector ?? "unlinked").sort((a, b) => b.n - a.n) };
  }, [uni.data]);

  const flowRes = flows.data?.results?.[flowId];
  const fp = flowRes ? flowPressure(flowRes.flows, null) : null;
  const macroRows = (macro.data?.series ?? []).filter((r) => String(r.date) >= daysAgo(Number(win)));

  return (
    <div className="space-y-3">
      <FilterBar>
        <Field label="Window"><Segmented value={win} onChange={setWin} options={WINDOWS} /></Field>
        <div className="ml-auto text-2xs text-fg-dim">Benchmarks resolved via /v1/assets/search (never hard-coded ids). Total-return basis (adjust: dividends).</div>
      </FilterBar>

      <div className="grid gap-2 md:grid-cols-4">
        <Stat label="Preferreds in universe" value={fmt.int(breadth.n)} sub={uni.data ? `${uni.data.calls} screener calls · ${uni.data.source}` : "crawling…"} />
        {breadth.coupon.map((c) => <Stat key={c.k} label={`${c.k} · median current yield`} value={fmt.pct(c.medYield)} sub={`n=${c.n}`} />)}
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="Benchmarks · total return indexed to 100" sub="Preferred ETFs vs equity, duration and credit proxies" right={prices.source && <Badge tone={prices.source === "live" ? "up" : "warn"}>{prices.source}</Badge>}>
          {bm.error && <ErrorBox error={bm.error} />}
          {prices.loading ? <Loading /> : <TimeChart data={toRows(perf)} lines={Object.keys(perf).map((k) => ({ key: k, label: k }))} yFmt={(v) => v.toFixed(1)} refLines={[{ y: 100, label: "base" }]} height={260} />}
          <Caveats notes={[...prices.notes, ...bm.notes]} items={(bm.data?.items ?? []).filter((b) => !b.asset_id).map((b) => `${b.query}: no search match, left out`)} />
        </Panel>

        <Panel title="Rates & credit spreads (non-FinKit)" sub={`UST curve, SOFR and ICE BofA OAS (credit-spread proxy; CDS has no free source)${macro.data?.asOf ? ` · as of ${macro.data.asOf}` : ""}`} right={macro.data?.synthetic ? <Badge tone="warn">synthetic</Badge> : macro.data?.available ? <Badge tone="up">FRED</Badge> : null}>
          {macro.data && !macro.data.available ? (
            <div className="text-xs text-fg-muted">ⓘ {macro.data.reason}</div>
          ) : macro.loading ? <Loading /> : (
            <div className="space-y-2">
              <TimeChart data={macroRows} lines={[{ key: "ust2y", label: "UST 2Y %" }, { key: "ust10y", label: "UST 10Y %" }, { key: "ust30y", label: "UST 30Y %" }, { key: "sofr", label: "SOFR %" }]} height={140} />
              <TimeChart data={macroRows} lines={[{ key: "ig_oas", label: "IG OAS bp" }, { key: "bbb_oas", label: "BBB OAS bp" }, { key: "bb_oas", label: "BB OAS bp" }, { key: "hy_oas", label: "HY OAS bp" }]} height={140} yFmt={(v) => v.toFixed(0)} />
              {!!macro.data?.failed?.length && <Caveats items={macro.data.failed.map((f) => `FRED series unavailable: ${f}`)} />}
            </div>
          )}
        </Panel>
      </div>

      <div className="grid gap-3 xl:grid-cols-3">
        <Panel className="xl:col-span-2" title="Preferred ETF flow pressure · 90 days" sub="Daily creations − redemptions (USD). Missing days are shown as gaps, never as zero."
          right={<Select value={flowId} onChange={setFlowEtf} options={prefEtfs.map((e) => ({ value: e.asset_id!, label: e.query }))} />}>
          {flows.error && <ErrorBox error={flows.error} />}
          {flows.loading ? <Loading /> : flowRes && (
            <>
              <Bars data={flowRes.flows.map((f) => ({ date: f.date.slice(5), flow: f.missing ? null : f.flow }))} xKey="date" bars={[{ key: "flow", label: "flow" }]} signColor yFmt={(v) => fmt.usd(v)} height={200} />
              <div className="mt-2 grid grid-cols-4 gap-2">
                <Stat label="Net flow" value={fmt.usd(fp!.totalUsd)} toneClass={tone(fp!.totalUsd)} />
                <Stat label="Published days" value={fp!.publishedDays} />
                <Stat label="Real zero days" value={fp!.zeroDays} sub="flow === 0" />
                <Stat label="Missing days" value={fp!.missingDays} sub="missing: true (not 0)" toneClass={fp!.missingDays ? "text-warn" : "text-fg"} />
              </div>
            </>
          )}
          <Caveats notes={flows.notes} />
        </Panel>
        <Panel title="Breadth by credit tier" sub="Lower of S&P / Moody's; IG = BBB- / Baa3 or better">
          <DataTable rows={breadth.tier} rowKey={(r) => r.k} cols={[
            { key: "k", label: "Tier", value: (r) => r.k },
            { key: "n", label: "Count", value: (r) => r.n, align: "right" },
            { key: "y", label: "Median CY", value: (r) => r.medYield, render: (r) => fmt.pct(r.medYield), align: "right" },
          ]} maxHeight="140px" />
          <div className="mt-3 text-2xs uppercase tracking-wider text-fg-dim">By issuer sector</div>
          <DataTable rows={breadth.sector} rowKey={(r) => r.k} cols={[
            { key: "k", label: "Sector", value: (r) => r.k },
            { key: "n", label: "Count", value: (r) => r.n, align: "right" },
            { key: "y", label: "Median CY", value: (r) => r.medYield, render: (r) => fmt.pct(r.medYield), align: "right" },
          ]} maxHeight="200px" />
          <Caveats items={uni.data?.caveats ?? []} title="Universe crawl caveats" />
        </Panel>
      </div>
    </div>
  );
}
