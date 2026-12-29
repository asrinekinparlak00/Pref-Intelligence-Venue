"use client";
import { useMemo, useState } from "react";
import { Badge, Caveats, ErrorBox, Field, FilterBar, Loading, NumberInput, Panel, Segmented, Select, Stat } from "@/components/ui";
import { Bars } from "@/components/charts";
import { DataTable } from "@/components/DataTable";
import { LiveStrip, useLive } from "@/components/LivePanel";
import { daysAgo, useFk } from "@/lib/client/api";
import { useBenchmarks } from "@/lib/client/universe";
import { useBudgetedSet } from "@/lib/client/watchset";
import { closes } from "@/lib/client/series";
import { fmt, tone } from "@/lib/client/format";
import { adv, flowImpliedDemand, flowPressure, imbalanceMetrics } from "@/lib/quant/auctions";
import type { EtfChangesResult, EtfHoldingsResult, ExposureResult, FlowResult, ImbalanceRow, PriceHistory, StreamImbalance } from "@/lib/finkit/types";
import { fk, useLoad } from "@/lib/client/api";

export default function Auctions() {
  const set = useBudgetedSet();
  const [session, setSession] = useState<"close" | "open">("close");
  const [days, setDays] = useState(120);
  const [sel, setSel] = useState<string | null>(null);
  const [liveN, setLiveN] = useState(20);
  const [live, setLive] = useState(false);

  const imb = useFk<"/v1/auctions/imbalance", Record<string, ImbalanceRow[]>>("/v1/auctions/imbalance",
    set.ids.length ? { asset_ids: set.ids, start: daysAgo(days), is_open: session === "open" } : null);
  // volume for ADV + closes for reversion (prices are not budget-limited)
  const px = useLoad(set.ids.length ? async () => {
    const parts: string[][] = []; for (let i = 0; i < set.ids.length; i += 50) parts.push(set.ids.slice(i, i + 50));
    const out = await Promise.all(parts.map((p) => fk<"/v1/prices/historical", PriceHistory>("/v1/prices/historical", { queries: p.map((asset_id) => ({ asset_id, start: daysAgo(days + 30), frequency: "d" as const, include_volume: true })) })));
    return { results: Object.assign({}, ...out.map((o) => o.results)) as PriceHistory, notes: out.map((o) => o.notes ?? "").join(""), source: out[0]?.source };
  } : null, [set.ids.join(), days]);

  // ETF flow-implied demand: who holds each name (exposure) × what those ETFs created/redeemed
  const [flowDays, setFlowDays] = useState(5);
  const [rankBy, setRankBy] = useState<"combined" | "imbalance" | "flow">("combined");
  const exp = useLoad(set.ids.length ? async () => {
    const parts: string[][] = []; for (let i = 0; i < set.ids.length; i += 50) parts.push(set.ids.slice(i, i + 50));
    const out = await Promise.all(parts.map((p) => fk<"/v1/assets/exposure", Record<string, ExposureResult>>("/v1/assets/exposure", { asset_ids: p, limit: 100 })));
    return { results: Object.assign({}, ...out.map((o) => o.results)) as Record<string, ExposureResult>, notes: out.map((o) => o.notes ?? "").join(""), source: out[0]?.source };
  } : null, [set.ids.join()]);
  const etfIds = useMemo(() => {
    const v = new Map<string, number>();
    for (const r of Object.values(exp.data?.results ?? {})) for (const h of r.holders) if (h.asset_id) v.set(h.asset_id, (v.get(h.asset_id) ?? 0) + h.value_usd);
    return [...v.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k]) => k);
  }, [exp.data]);
  const etfFlows = useFk<"/v1/etfs/flows", Record<string, FlowResult>>("/v1/etfs/flows", etfIds.length ? { queries: etfIds.map((asset_id) => ({ asset_id, start_date: daysAgo(flowDays + 4) })) } : null);
  const demand = useMemo(() => {
    const flowSum: Record<string, number | undefined> = {};
    for (const id of etfIds) {
      const fl = (etfFlows.data?.results?.[id]?.flows ?? []).filter((f) => !f.missing && f.flow !== null).slice(-flowDays);
      flowSum[id] = fl.length ? fl.reduce((a, f) => a + (f.flow as number), 0) : undefined;
    }
    return Object.fromEntries(set.ids.map((id) => {
      const hs = (exp.data?.results?.[id]?.holders ?? []).filter((h) => h.asset_id).map((h) => ({ etf: h.asset_id!, weightPct: h.weight_pct }));
      const d = flowImpliedDemand(hs, flowSum);
      const bars = px.data?.results?.[id] ?? {};
      const a = adv(bars, 20);
      const lastPx = Object.values(closes(px.data?.results, id)).at(-1) ?? NaN;
      return [id, { ...d, advUsd: a && lastPx ? a * lastPx : NaN, vsAdv: a && lastPx ? d.usd / (a * lastPx) : NaN }];
    }));
  }, [etfIds, etfFlows.data, exp.data, set.ids, flowDays, px.data]);

  const ranked = useMemo(() => {
    if (!imb.data || !px.data) return [];
    const rows = set.ids.filter((id) => imb.data!.results[id]).map((id) => {
      const m = imbalanceMetrics(id, imb.data!.results[id], closes(px.data!.results, id), adv(px.data!.results[id] ?? {}, 20));
      const d = demand[id];
      // combined: imbalance score lifted by flow-implied demand as a share of ADV (capped at +100%)
      const flowPct = Number.isFinite(d?.vsAdv) ? Math.min(1, Math.abs(d.vsAdv)) : 0;
      return { ...m, demand: d, combined: Math.round(m.score * (1 + flowPct)) };
    });
    const key = rankBy === "imbalance" ? (r: typeof rows[number]) => r.score : rankBy === "flow" ? (r: typeof rows[number]) => Math.abs(r.demand?.vsAdv ?? 0) : (r: typeof rows[number]) => r.combined;
    return rows.sort((a, b) => key(b) - key(a));
  }, [imb.data, px.data, set.ids, demand, rankBy]);

  const focus = sel ?? ranked[0]?.assetId ?? null;
  const focusRows = focus ? imb.data?.results?.[focus] ?? [] : [];
  const fm = ranked.find((r) => r.assetId === focus);

  const [liveEvents, setLiveEvents] = useState<StreamImbalance[]>([]);
  const liveIds = ranked.slice(0, Math.min(liveN, set.limit)).map((r) => r.assetId);
  const stream = useLive("auctions", { imbalance: liveIds }, live && liveIds.length > 0, (m) => {
    if (m.type === "imbalance") setLiveEvents((e) => [m as unknown as StreamImbalance, ...e].slice(0, 60));
  });

  return (
    <div className="space-y-3">
      <FilterBar>
        <Field label="Session"><Segmented value={session} onChange={setSession} options={[{ value: "close", label: "Close" }, { value: "open", label: "Open" }]} /></Field>
        <Field label="Lookback days"><NumberInput value={days} onChange={setDays} step={20} min={20} /></Field>
        <Field label="Rank by"><Segmented value={rankBy} onChange={setRankBy} options={[{ value: "combined", label: "Combined" }, { value: "imbalance", label: "Imbalance" }, { value: "flow", label: "ETF flow demand" }]} /></Field>
        <Field label="Flow window (days)"><NumberInput value={flowDays} onChange={setFlowDays} step={1} min={1} max={20} /></Field>
        <div className="text-2xs text-fg-muted">
          Pulling <b className="text-fg">{set.ids.length}</b> / {set.limit} tickers from <b className="text-fg">{set.from}</b>. Edit the set with ★ in Universe.
        </div>
        <div className="ml-auto max-w-sm text-2xs text-fg-dim">Trader plan. Listed US preferreds & CEFs only (OTC has no auction). matched_shares = 0 → unpaired session, excluded from reversion stats.</div>
      </FilterBar>
      <ErrorBox error={imb.error ?? px.error} />
      {(imb.loading || px.loading || set.loading) && <Loading label="Loading auction prints" />}

      <div className="grid gap-3 xl:grid-cols-5">
        <Panel dense className="xl:col-span-3" title={`Imbalance severity ranking · ${session}`} sub="Severity = percentile of last |imbalance| / 20d ADV vs own history. Reversion = next close moves against the leftover side. Flow demand = Σ ETF net flow × the name's weight in each ETF; Combined = score × (1 + |flow demand ÷ ADV|, capped at 1).">
          <DataTable rows={ranked} rowKey={(r) => r.assetId} onRowClick={(r) => setSel(r.assetId)} selectedKey={focus} maxHeight="460px" cols={[
            { key: "id", label: "Asset", value: (r) => r.assetId, render: (r) => <b className="text-accent">{r.assetId}</b> },
            { key: "d", label: "Last", value: (r) => r.last?.date ?? "" },
            { key: "s", label: "Side", value: (r) => r.last?.side ?? "", render: (r) => r.last?.matched_shares === 0 ? <Badge tone="warn">unpaired</Badge> : <Badge tone={r.last?.side === "buy" ? "up" : r.last?.side === "sell" ? "down" : "neutral"}>{r.last?.side}</Badge> },
            { key: "i", label: "Imbalance", value: (r) => r.last?.imbalance_shares ?? 0, render: (r) => fmt.int(r.last?.imbalance_shares), align: "right" },
            { key: "m", label: "Matched", value: (r) => r.last?.matched_shares ?? 0, render: (r) => fmt.int(r.last?.matched_shares), align: "right" },
            { key: "adv", label: "÷ ADV", value: (r) => r.lastVsAdv, render: (r) => fmt.frac(r.lastVsAdv, 1), align: "right" },
            { key: "sev", label: "Severity pct", value: (r) => r.severityPct, render: (r) => fmt.num(r.severityPct, 0), align: "right" },
            { key: "rv", label: "Reversion", value: (r) => r.reversion.hitRate, render: (r) => (r.reversion.hitRate === null ? "—" : <span title={`n=${r.reversion.n}`}>{fmt.frac(r.reversion.hitRate, 0)} <span className="text-fg-dim">n={r.reversion.n}</span></span>), align: "right" },
            { key: "un", label: "Unpaired", value: (r) => r.unpairedSessions, render: (r) => `${r.unpairedSessions}/${r.sessions}`, align: "right" },
            { key: "fd", label: `ETF flow ${flowDays}d`, value: (r) => r.demand?.usd ?? 0, render: (r) => (r.demand?.covered ? <span className={tone(r.demand.usd)} title={`${r.demand.covered} of ${r.demand.etfs} holding funds have flow data`}>{fmt.usd(r.demand.usd)}</span> : <span className="text-fg-dim">—</span>), align: "right" },
            { key: "fa", label: "÷ ADV$", value: (r) => r.demand?.vsAdv ?? 0, render: (r) => (Number.isFinite(r.demand?.vsAdv) && r.demand.covered ? <span className={Math.abs(r.demand.vsAdv) >= 0.25 ? "font-semibold text-warn" : ""}>{fmt.frac(r.demand.vsAdv, 0)}</span> : "—"), align: "right", title: "Flow-implied $ demand as a share of 20-day average $ volume" },
            { key: "sc", label: "Score", value: (r) => r.score, render: (r) => <b>{r.score}</b>, align: "right" },
            { key: "cb", label: "Combined", value: (r) => r.combined, render: (r) => <b className="text-accent">{r.combined}</b>, align: "right" },
          ]} />
          <div className="p-2"><Caveats notes={[...imb.notes, ...px.notes, ...exp.notes, ...etfFlows.notes]} items={[`Flow demand uses the ${etfIds.length} largest fund holders of the watch set (by value); it assumes creations and redemptions trade pro rata to holdings.`, ...(ranked.filter((r) => r.quality.level !== "ok").length ? [`${ranked.filter((r) => r.quality.level !== "ok").length} names have thin reversion samples (n < 120 paired sessions).`] : [])]} /></div>
        </Panel>
        <Panel className="xl:col-span-2" title={focus ? `${focus} · ${session} auction history` : "Select a ticker"} sub="Signed leftover shares (buy +, sell −). Gaps = unpaired sessions.">
          {fm && (
            <div className="mb-2 grid grid-cols-3 gap-2">
              <Stat label="Median imb/matched" value={fmt.num(fm.medianRatio)} />
              <Stat label="Buy-side share" value={fmt.frac(fm.buyShare, 0)} />
              <Stat label="Avg next-day reversal" value={fmt.bp(fm.reversion.avgNextDayMoveBp, 1)} toneClass={tone(fm.reversion.avgNextDayMoveBp)} sub={fm.quality.label} />
            </div>
          )}
          <Bars data={focusRows.map((r) => ({ date: r.date.slice(5), imbalance: r.matched_shares === 0 ? null : (r.side === "sell" ? -1 : 1) * r.imbalance_shares }))} xKey="date" bars={[{ key: "imbalance", label: "imbalance" }]} signColor height={180} yFmt={(v) => fmt.int(v)} />
          <Bars data={focusRows.map((r) => ({ date: r.date.slice(5), matched: r.matched_shares }))} xKey="date" bars={[{ key: "matched", label: "matched shares" }]} height={120} yFmt={(v) => fmt.int(v)} />
        </Panel>
      </div>

      <RebalanceContext watch={set.ids} />

      <Panel title="Live imbalance (stream)" sub="Builds into 09:30 / 16:00 ET; silence outside those windows is normal. Leases come from the shared ticker budget."
        right={<div className="flex items-end gap-2"><Field label="Top N"><NumberInput value={liveN} onChange={setLiveN} min={1} max={set.limit} /></Field><button onClick={() => setLive((x) => !x)} className={`h-7 rounded border px-2 text-xs ${live ? "border-up/60 text-up" : "border-ink-600 text-fg-muted"}`}>{live ? "■ Stop" : "▶ Start"}</button></div>}>
        <LiveStrip {...stream} />
        <DataTable rows={liveEvents} rowKey={(e) => `${e.asset_id}-${e.ts}`} maxHeight="220px" empty={live ? "Waiting for imbalance messages…" : "Stream stopped."} cols={[
          { key: "t", label: "Time (UTC)", value: (e) => e.ts, render: (e) => e.ts.slice(11, 23) },
          { key: "a", label: "Asset", value: (e) => e.asset_id },
          { key: "au", label: "Auction", value: (e) => e.auction, render: (e) => `${e.auction} ${e.auction_time} ET` },
          { key: "s", label: "Side", value: (e) => e.side, render: (e) => <Badge tone={e.side === "buy" ? "up" : e.side === "sell" ? "down" : "neutral"}>{e.side}</Badge> },
          { key: "i", label: "Imbalance", value: (e) => e.imbalance_shares, render: (e) => fmt.int(e.imbalance_shares), align: "right" },
          { key: "m", label: "Matched", value: (e) => e.matched_shares, render: (e) => e.matched_shares === 0 ? <span className="text-warn">0 · unpaired</span> : fmt.int(e.matched_shares), align: "right" },
          { key: "p", label: "Clearing", value: (e) => e.clearing_price, render: (e) => fmt.num(e.clearing_price), align: "right" },
        ]} />
      </Panel>
    </div>
  );
}

/** ETF flows / adds / drops / effective dates for preferred ETFs, cross-referenced to the watch set. */
function RebalanceContext({ watch }: { watch: string[] }) {
  const bm = useBenchmarks();
  const etfs = (bm.data?.items ?? []).filter((b) => b.role === "pref_etf" && b.asset_id).map((b) => b.asset_id!);
  const [etf, setEtf] = useState("");
  const id = etf || etfs[0] || "";
  const flows = useFk<"/v1/etfs/flows", Record<string, FlowResult>>("/v1/etfs/flows", id ? { queries: [{ asset_id: id, start_date: daysAgo(30) }] } : null);
  const changes = useFk<"/v1/etfs/changes", Record<string, EtfChangesResult>>("/v1/etfs/changes", id ? { queries: [{ asset_id: id, start_date: daysAgo(90) }] } : null);
  const hold = useFk<"/v1/etfs/holdings", Record<string, EtfHoldingsResult>>("/v1/etfs/holdings", id ? { queries: [{ asset_id: id, limit: 25 }] } : null);
  const f = flows.data?.results?.[id];
  const fp = f ? flowPressure(f.flows, null) : null;
  const ch = changes.data?.results?.[id];
  const h = hold.data?.results?.[id];
  const lagDays = h?.effective_date ? Math.round((Date.now() - new Date(h.effective_date).getTime()) / 864e5) : null;
  const watchSet = new Set(watch);
  const rows = [...(ch?.added ?? []).map((x) => ({ ...x, kind: "added" })), ...(ch?.dropped ?? []).map((x) => ({ ...x, kind: "dropped" }))];

  return (
    <Panel title="Rebalancing & flow pressure" sub="Preferred ETF creations/redemptions, constituent adds/drops (with inferred reason) and snapshot dates"
      right={<Select value={id} onChange={setEtf} options={etfs.map((e) => ({ value: e, label: e }))} />}>
      <div className="grid gap-3 xl:grid-cols-3">
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Net flow 30d" value={fmt.usd(fp?.totalUsd)} toneClass={tone(fp?.totalUsd)} />
            <Stat label="Missing / zero days" value={`${fp?.missingDays ?? "—"} / ${fp?.zeroDays ?? "—"}`} sub="missing ≠ 0" />
            <Stat label="Holdings effective" value={h?.effective_date ?? (h?.snapshot === "latest_only" ? "latest only" : "—")} sub={lagDays !== null ? `${lagDays}d old${lagDays > 5 ? " · late reporter" : ""}` : ""} toneClass={lagDays !== null && lagDays > 5 ? "text-warn" : "text-fg"} />
            <Stat label="Weight sum" value={fmt.pct(h?.weight_sum_pct)} sub={h && Math.abs(h.weight_sum_pct - 100) > 2 ? "≠100%: leverage / cash / shorts" : ""} />
          </div>
          <Bars data={(f?.flows ?? []).map((x) => ({ date: x.date.slice(5), flow: x.missing ? null : x.flow }))} xKey="date" bars={[{ key: "flow", label: "flow" }]} signColor height={140} yFmt={(v) => fmt.usd(v)} />
        </div>
        <div className="xl:col-span-2">
          <DataTable rows={rows} rowKey={(r) => r.kind + (r.ticker ?? r.name)} maxHeight="280px" empty="No adds or drops in the last 90 days." cols={[
            { key: "k", label: "Change", value: (r) => r.kind, render: (r) => <Badge tone={r.kind === "added" ? "up" : "down"}>{r.kind}</Badge> },
            { key: "t", label: "Holding", value: (r) => r.ticker ?? r.name, render: (r) => <span>{r.asset_id ?? r.ticker} {r.asset_id && watchSet.has(r.asset_id) && <Badge tone="accent">in watch set</Badge>}</span> },
            { key: "w", label: "Weight", value: (r) => r.weight_pct, render: (r) => fmt.pct(r.weight_pct, 3), align: "right" },
            { key: "r", label: "Reason", value: (r) => r.reason ?? "", render: (r) => r.reason ?? <span className="text-fg-dim">unknown</span> },
            { key: "rd", label: "Reason date", value: (r) => r.reason_date ?? "" },
          ]} />
          <div className="mt-1 text-2xs text-fg-dim">{ch ? `${ch.start.effective_date} → ${ch.end.effective_date} · ${ch.identifier_changes.length} identifier changes (same security, new CUSIP/ISIN) not counted as adds/drops` : ""}</div>
        </div>
      </div>
      <Caveats notes={[...flows.notes, ...changes.notes, ...hold.notes]} items={["Reasons are inferred from listing data, not issuer notices; null means no evidence either way."]} />
    </Panel>
  );
}
