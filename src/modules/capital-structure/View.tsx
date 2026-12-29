"use client";
import { useEffect, useMemo, useState } from "react";
import { Badge, Caveats, ErrorBox, Field, FilterBar, Loading, NumberInput, Panel, Segmented, Select } from "@/components/ui";
import { TimeChart } from "@/components/charts";
import { DataTable } from "@/components/DataTable";
import { api, daysAgo, fk, useFk, useLoad } from "@/lib/client/api";
import { usePreferredUniverse, type PrefX } from "@/lib/client/universe";
import { closes, indexTo100, toRows, usePrices } from "@/lib/client/series";
import { fmt, tone } from "@/lib/client/format";
import { annualize, beta, drawdownSeries, maxDrawdown, modifiedSharpe, simpleReturns, sortino, sharpe, tailRisk } from "@/lib/quant/risk";
import { oas } from "@/lib/quant/oas";
import { afterTaxYield, DEFAULT_TAX, defaultQdiShare, taxEquivalentOrdinary, type TaxInputs } from "@/lib/quant/tax";
import { COUPON_LABEL } from "@/lib/quant/credit";
import { sampleQuality } from "@/lib/quant/stats";
import type { DividendRow, SearchResult, StockStats } from "@/lib/finkit/types";
import { TickerPicker, toPickables } from "@/modules/yield-monitor/TickerPicker";

type ManualPair = { common: string; prefs: string[] };
const PAIRS_KEY = "piv.capstructure.pairs.v1";

export default function CapitalStructure() {
  const uni = usePreferredUniverse();
  const issuers = useMemo(() => {
    const m = new Map<string, PrefX[]>();
    (uni.data?.rows ?? []).forEach((r) => r.issuer_asset_id && m.set(r.issuer_asset_id, [...(m.get(r.issuer_asset_id) ?? []), r]));
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [uni.data]);
  // manual pairings for preferreds whose issuer_asset_id is null (or to override the link)
  const [pairs, setPairs] = useState<ManualPair[]>([]);
  useEffect(() => { try { setPairs(JSON.parse(localStorage.getItem(PAIRS_KEY) ?? "[]")); } catch { /* ignore */ } }, []);
  const savePairs = (p: ManualPair[]) => { setPairs(p); localStorage.setItem(PAIRS_KEY, JSON.stringify(p)); };
  const [issuer, setIssuer] = useState("");
  const [editing, setEditing] = useState(false);
  const manual = pairs.find((p) => `manual:${p.common}` === issuer);
  const iss = manual ? manual.common : issuer || issuers[0]?.[0] || "";
  const prefs = manual ? (uni.data?.rows ?? []).filter((r) => manual.prefs.includes(r.asset_id)) : issuers.find(([k]) => k === iss)?.[1] ?? [];
  const [years, setYears] = useState("3");
  const [alpha, setAlpha] = useState("0.95");
  const [rf, setRf] = useState(4.0);
  const ids = iss ? [iss, ...prefs.map((p) => p.asset_id)] : [];
  const px = usePrices(ids, daysAgo(365 * Number(years)), { adjust: "dividends" });
  const stats = useFk<"/v1/stocks/stats", Record<string, StockStats>>("/v1/stocks/stats", iss ? { asset_ids: [iss] } : null);
  const macro = useLoad(() => api<{ series?: Record<string, number>[]; synthetic?: boolean }>("/api/macro"), []);
  const lastUst = Number(macro.data?.series?.at(-1)?.ust10y ?? 4.2);
  const [bench, setBench] = useState<number | null>(null);
  const [vol, setVol] = useState(20);
  const [tax, setTax] = useState<TaxInputs>(DEFAULT_TAX);
  const [shock, setShock] = useState(-30);

  const layers = useMemo(() => {
    if (!px.data) return [];
    const a = Number(alpha);
    const rfDaily = Math.pow(1 + rf / 100, 1 / 252) - 1;
    const common = simpleReturns(Object.values(closes(px.data.results, iss)));
    return ids.map((id) => {
      const c = closes(px.data!.results, id);
      const p = Object.keys(c).sort().map((d) => c[d]);
      const r = simpleReturns(p);
      const t = tailRisk(r, a);
      const pref = prefs.find((x) => x.asset_id === id);
      return {
        id, pref, label: pref ? `${pref.symbol} · ${COUPON_LABEL[pref.coupon]}` : `${id} · common`, n: r.length,
        annRet: annualize.ret(t.mean), annVol: annualize.vol(t.vol), t, mdd: maxDrawdown(p).mdd,
        sharpe: sharpe(r, rfDaily), msharpe: modifiedSharpe(r, rfDaily, a), sortino: sortino(r, rfDaily),
        betaToCommon: pref ? beta(r, common) : 1,
      };
    });
  }, [px.data, ids.join(), alpha, rf]);

  const perf = Object.fromEntries(ids.map((id) => [id.split(":")[0], indexTo100(closes(px.data?.results, id))]));
  const dd = Object.fromEntries(ids.map((id) => { const c = closes(px.data?.results, id); const ds = Object.keys(c).sort(); const s = drawdownSeries(ds.map((d) => c[d])); return [id.split(":")[0], Object.fromEntries(ds.map((d, i) => [d, +(s[i] * 100).toFixed(2)]))]; }));
  const cs = stats.data?.results?.[iss];
  const commonYield = cs?.dividend_yield ?? null; // /v1/stocks/stats: PERCENT
  const benchRate = bench ?? lastUst;

  const oasRows = prefs.map((p) => {
    const price = p.par_value && p.nominal_yield && p.current_yield ? (p.par_value * p.nominal_yield) / p.current_yield : NaN;
    const ytc = p.call_date ? (new Date(p.call_date).getTime() - Date.now()) / (365.25 * 864e5) : 0;
    const ytm = p.maturity_date ? (new Date(p.maturity_date).getTime() - Date.now()) / (365.25 * 864e5) : null;
    const fixedLike = p.coupon === "fixed";
    const o = fixedLike && Number.isFinite(price) ? oas({ price, par: p.par_value ?? 25, couponPct: p.nominal_yield ?? 0, freq: 4, yearsToCall: ytc, yearsToMaturity: ytm, benchmarkRatePct: benchRate, volPct: vol }) : null;
    return { p, price, o, pickup: commonYield !== null && p.current_yield ? p.current_yield - commonYield : null };
  });

  const taxRows = [
    ...(commonYield !== null ? [{ id: iss, label: `${iss} common`, gross: commonYield, q: 1 }] : []),
    ...prefs.map((p) => ({ id: p.asset_id, label: `${p.symbol} (${p.security_type ?? "?"})`, gross: p.current_yield ?? NaN, q: defaultQdiShare(p.security_type, p.sector, p.frequency) })),
  ];
  const [qOverride, setQOverride] = useState<Record<string, number>>({});

  return (
    <div className="space-y-3">
      <FilterBar>
        <Field label="Issuer (common)"><Select value={manual ? issuer : iss} onChange={setIssuer} options={[...pairs.map((p) => ({ value: `manual:${p.common}`, label: `${p.common} · ${p.prefs.length} pref · manual` })), ...issuers.map(([k, xs]) => ({ value: k, label: `${k} · ${xs.length} pref` }))]} /></Field>
        <button onClick={() => setEditing((x) => !x)} className="h-7 self-end rounded border border-ink-600 px-2 text-xs text-fg-muted hover:text-fg">{editing ? "Close pairing" : "+ Manual pairing"}</button>
        <Field label="History"><Segmented value={years} onChange={setYears} options={[{ value: "1", label: "1Y" }, { value: "2", label: "2Y" }, { value: "3", label: "3Y" }]} /></Field>
        <Field label="VaR confidence"><Segmented value={alpha} onChange={setAlpha} options={[{ value: "0.95", label: "95%" }, { value: "0.99", label: "99%" }]} /></Field>
        <Field label="Risk-free % (ann.)"><NumberInput value={rf} onChange={setRf} step={0.25} /></Field>
        <div className="ml-auto max-w-sm text-2xs text-fg-dim">Total-return series (adjust: dividends), daily simple returns. MVaR = Cornish-Fisher with sample skew & excess kurtosis. Modified Sharpe = excess mean / MVaR.</div>
      </FilterBar>
      {editing && <PairEditor all={uni.data?.rows ?? []} pairs={pairs} onSave={(p) => { savePairs(p); }} onPick={(c) => { setIssuer(`manual:${c}`); }} />}
      {(uni.loading || px.loading) && <Loading />}
      <ErrorBox error={px.error ?? uni.error} />
      {!uni.loading && !issuers.length && <div className="text-xs text-fg-muted">ⓘ No preferreds in the universe are linked to an issuer common (issuer_asset_id is null).</div>}

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="Total return, indexed to 100"><TimeChart data={toRows(perf)} lines={Object.keys(perf).map((k) => ({ key: k, label: k }))} height={240} yFmt={(v) => v.toFixed(0)} refLines={[{ y: 100, label: "" }]} /></Panel>
        <Panel title="Drawdown, %"><TimeChart data={toRows(dd)} lines={Object.keys(dd).map((k) => ({ key: k, label: k }))} height={240} yFmt={(v) => v.toFixed(0)} /></Panel>
      </div>

      <Panel dense title="Tail risk & risk-adjusted return by layer" sub={`VaR are 1-day loss at ${Number(alpha) * 100}% (positive = loss). Annualised figures assume 252 sessions.`}>
        <DataTable rows={layers} rowKey={(l) => l.id} cols={[
          { key: "l", label: "Layer", value: (l) => l.label, render: (l) => <b className={l.pref ? "" : "text-accent"}>{l.label}</b> },
          { key: "r", label: "Ann. return", value: (l) => l.annRet, render: (l) => <span className={tone(l.annRet)}>{fmt.frac(l.annRet)}</span>, align: "right" },
          { key: "v", label: "Ann. vol", value: (l) => l.annVol, render: (l) => fmt.frac(l.annVol), align: "right" },
          { key: "s", label: "Skew", value: (l) => l.t.skew, render: (l) => fmt.num(l.t.skew), align: "right" },
          { key: "k", label: "Ex. kurt", value: (l) => l.t.exKurt, render: (l) => fmt.num(l.t.exKurt, 1), align: "right" },
          { key: "gv", label: "Gauss VaR", value: (l) => l.t.gaussianVaR, render: (l) => fmt.frac(l.t.gaussianVaR), align: "right" },
          { key: "mv", label: "MVaR (CF)", value: (l) => l.t.modifiedVaR, render: (l) => <span title={l.t.cfWarning ?? ""} className={l.t.cfWarning ? "text-warn" : ""}>{fmt.frac(l.t.modifiedVaR)}{l.t.cfWarning ? " ⚠" : ""}</span>, align: "right" },
          { key: "hv", label: "Hist VaR", value: (l) => l.t.historicalVaR, render: (l) => fmt.frac(l.t.historicalVaR), align: "right" },
          { key: "cv", label: "Hist CVaR", value: (l) => l.t.cvarHistorical, render: (l) => fmt.frac(l.t.cvarHistorical), align: "right" },
          { key: "dd", label: "Max DD", value: (l) => l.mdd, render: (l) => fmt.frac(l.mdd), align: "right" },
          { key: "sh", label: "Sharpe", value: (l) => l.sharpe, render: (l) => fmt.num(l.sharpe), align: "right" },
          { key: "ms", label: "Mod. Sharpe", value: (l) => l.msharpe, render: (l) => fmt.num(l.msharpe, 3), align: "right", title: "Per-period excess return / MVaR" },
          { key: "so", label: "Sortino", value: (l) => l.sortino, render: (l) => fmt.num(l.sortino), align: "right" },
          { key: "b", label: "β to common", value: (l) => l.betaToCommon, render: (l) => fmt.num(l.betaToCommon), align: "right" },
          { key: "n", label: "n", value: (l) => l.n, render: (l) => { const q = sampleQuality(l.n); return q.level === "ok" ? l.n : <Badge tone="warn">{l.n}</Badge>; }, align: "right" },
        ]} />
        <div className="p-2"><Caveats notes={px.notes} items={layers.filter((l) => l.t.cfWarning).map((l) => `${l.id}: ${l.t.cfWarning}`)} /></div>
      </Panel>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="OAS & yield pickup vs common" sub="Simplified lattice OAS on fixed-coupon preferreds (floating / fixed-to-float omitted: needs a forward curve)"
          right={<div className="flex items-end gap-2"><Field label="Bench %"><NumberInput value={+benchRate.toFixed(2)} onChange={setBench} step={0.05} /></Field><Field label="Rate vol %"><NumberInput value={vol} onChange={setVol} step={1} /></Field></div>}>
          <DataTable rows={oasRows} rowKey={(r) => r.p.asset_id} cols={[
            { key: "id", label: "Preferred", value: (r) => r.p.symbol, render: (r) => <b>{r.p.symbol}</b> },
            { key: "px", label: "Px≈", value: (r) => r.price, render: (r) => fmt.num(r.price), align: "right" },
            { key: "cy", label: "Cur. yield", value: (r) => r.p.current_yield, render: (r) => fmt.pct(r.p.current_yield), align: "right" },
            { key: "pu", label: "Pickup vs common", value: (r) => r.pickup, render: (r) => fmt.bp(r.pickup !== null ? r.pickup * 100 : null), align: "right", title: "Pref current yield − common dividend yield (/v1/stocks/stats, percent)" },
            { key: "z", label: "Z-spread", value: (r) => r.o?.zSpreadBp ?? null, render: (r) => fmt.bp(r.o?.zSpreadBp), align: "right" },
            { key: "o", label: "OAS", value: (r) => r.o?.oasBp ?? null, render: (r) => (r.o?.oasBp != null ? fmt.bp(r.o.oasBp) : <span className="text-fg-dim" title={r.p.coupon !== "fixed" ? "Needs a forward curve for floating / reset coupons" : "No spread reprices it: price above call price while callable (yield-to-worst ≤ benchmark)"}>{r.p.coupon !== "fixed" ? "n/a" : "px > call"}</span>), align: "right" },
            { key: "oc", label: "Option cost", value: (r) => r.o?.optionCostBp ?? null, render: (r) => fmt.bp(r.o?.optionCostBp), align: "right" },
          ]} />
          <Caveats items={[
            `Benchmark ${benchRate.toFixed(2)}% is flat (default UST 10Y${macro.data?.synthetic ? ", synthetic in mock mode" : ""}); vol ${vol}% lognormal; perpetuals truncated at 30y; issuer calls at par when optimal. A comparison tool, not a dealer OAS.`,
            `Common dividend yield: ${commonYield !== null ? fmt.pct(commonYield) : "n/a"} (/v1/stocks/stats, percent units).`,
          ]} notes={stats.notes} />
        </Panel>

        <Panel title="After-tax yield efficiency" sub="QDI share per layer is editable (ETD / trust = interest income, REIT preferreds ≈ ordinary)">
          <div className="mb-2 flex flex-wrap gap-2">
            <Field label="Ordinary %"><NumberInput value={tax.ordinaryRatePct} onChange={(v) => setTax({ ...tax, ordinaryRatePct: v })} /></Field>
            <Field label="QDI %"><NumberInput value={tax.qdiRatePct} onChange={(v) => setTax({ ...tax, qdiRatePct: v })} /></Field>
            <Field label="NIIT %"><NumberInput value={tax.niitPct} onChange={(v) => setTax({ ...tax, niitPct: v })} step={0.1} /></Field>
            <Field label="State %"><NumberInput value={tax.stateRatePct} onChange={(v) => setTax({ ...tax, stateRatePct: v })} step={0.5} /></Field>
          </div>
          <DataTable rows={taxRows} rowKey={(r) => r.id} cols={[
            { key: "l", label: "Layer", value: (r) => r.label },
            { key: "g", label: "Gross", value: (r) => r.gross, render: (r) => fmt.pct(r.gross), align: "right" },
            { key: "q", label: "QDI share", render: (r) => <NumberInput value={qOverride[r.id] ?? r.q} onChange={(v) => setQOverride({ ...qOverride, [r.id]: Math.max(0, Math.min(1, v)) })} step={0.1} min={0} max={1} className="w-16" />, align: "right" },
            { key: "a", label: "After-tax", value: (r) => afterTaxYield(r.gross, qOverride[r.id] ?? r.q, tax), render: (r) => <b>{fmt.pct(afterTaxYield(r.gross, qOverride[r.id] ?? r.q, tax))}</b>, align: "right" },
            { key: "te", label: "Ordinary-equiv.", value: (r) => taxEquivalentOrdinary(afterTaxYield(r.gross, qOverride[r.id] ?? r.q, tax), tax), render: (r) => fmt.pct(taxEquivalentOrdinary(afterTaxYield(r.gross, qOverride[r.id] ?? r.q, tax), tax)), align: "right", title: "Gross yield a fully-ordinary instrument needs to match" },
          ]} />
        </Panel>
      </div>

      <PickupHistory common={iss} prefs={prefs} years={Number(years)} />

      <Panel title="Scenario: common equity shock" sub="Linear pass-through via each preferred's historical β to the common (daily returns). Illustrative; tails are not linear."
        right={<Field label="Common shock %"><NumberInput value={shock} onChange={setShock} step={5} /></Field>}>
        <DataTable rows={layers} rowKey={(l) => l.id} cols={[
          { key: "l", label: "Layer", value: (l) => l.label },
          { key: "b", label: "β", value: (l) => l.betaToCommon, render: (l) => fmt.num(l.betaToCommon), align: "right" },
          { key: "i", label: "Implied move", value: (l) => l.betaToCommon * shock, render: (l) => <span className={tone(l.betaToCommon * shock)}>{fmt.pct(l.betaToCommon * shock)}</span>, align: "right" },
          { key: "m", label: "vs worst hist. DD", value: (l) => l.mdd, render: (l) => fmt.frac(l.mdd), align: "right" },
        ]} />
      </Panel>
    </div>
  );
}

/** Pair preferreds with a common stock by hand (saved in this browser). */
function PairEditor({ all, pairs, onSave, onPick }: { all: PrefX[]; pairs: ManualPair[]; onSave: (p: ManualPair[]) => void; onPick: (common: string) => void }) {
  const [q, setQ] = useState("");
  const [common, setCommon] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const search = useLoad(q.trim().length >= 2 ? () => fk<"/v1/assets/search", SearchResult[]>("/v1/assets/search", { queries: [q.trim()] }) : null, [q]);
  const hits = (search.data?.results?.[0]?.matches ?? []).filter((m) => m.asset_type === "stock");
  const unlinked = all.filter((r) => !r.issuer_asset_id).length;
  const pick = useMemo(() => toPickables(all, []), [all]);
  const colors = Object.fromEntries(sel.map((id) => [id, "#338ced"]));
  return (
    <Panel title="Manual pairing" sub={`${unlinked} preferreds have no linked common (issuer_asset_id is null). Pair them by hand; pairings are kept in this browser.`}>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Common stock (search)">
          <div className="flex items-center gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="name or ticker, e.g. Wells Fargo" className="h-7 w-56 rounded border border-ink-600 bg-ink-800 px-2 text-xs text-fg outline-none focus:border-accent" />
            <select value={common} onChange={(e) => setCommon(e.target.value)} className="h-7 rounded border border-ink-600 bg-ink-800 px-2 text-xs text-fg">
              <option value="">{search.loading ? "searching…" : hits.length ? "choose" : "no stock match"}</option>
              {hits.map((h) => <option key={h.asset_id} value={h.asset_id}>{h.asset_id} · {h.name}</option>)}
            </select>
          </div>
        </Field>
        <Field label="Preferreds"><TickerPicker all={pick} selected={sel} colors={colors} max={20} onAdd={(ids) => setSel((s) => [...new Set([...s, ...ids])])} onRemove={(id) => setSel((s) => s.filter((x) => x !== id))} /></Field>
        <button disabled={!common || !sel.length} onClick={() => { onSave([...pairs.filter((p) => p.common !== common), { common, prefs: sel }]); onPick(common); setSel([]); }}
          className="h-7 rounded border border-accent/60 px-3 text-xs text-accent disabled:opacity-40">Save pairing</button>
      </div>
      {pairs.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2 text-2xs">
          {pairs.map((p) => (
            <span key={p.common} className="rounded border border-ink-600 px-1.5 py-0.5">
              <button onClick={() => onPick(p.common)} className="font-semibold text-accent">{p.common}</button> ← {p.prefs.map((x) => x.split(":")[0]).join(", ")}
              <button onClick={() => onSave(pairs.filter((x) => x.common !== p.common))} className="ml-1 text-fg-dim hover:text-down">✕</button>
            </span>
          ))}
        </div>
      )}
      <Caveats notes={search.notes} />
    </Panel>
  );
}

/** Preferred current yield minus the common's trailing-12M dividend yield, over time, in bp. */
function PickupHistory({ common, prefs, years }: { common: string; prefs: PrefX[]; years: number }) {
  const ids = common ? [common, ...prefs.map((p) => p.asset_id)] : [];
  const raw = usePrices(ids, daysAgo(365 * years), { adjust: "splits" });
  const divs = useFk<"/v1/corporate-actions/dividends", Record<string, DividendRow[]>>("/v1/corporate-actions/dividends", common ? { asset_ids: [common], start_date: daysAgo(365 * years + 400) } : null);
  const { rows, last } = useMemo(() => {
    const cp = closes(raw.data?.results, common);
    const ds = [...(divs.data?.results?.[common] ?? [])].sort((a, b) => a.date.localeCompare(b.date));
    const ttm = (d: string) => { const from = new Date(new Date(d).getTime() - 365 * 864e5).toISOString().slice(0, 10); return ds.filter((x) => x.date > from && x.date <= d).reduce((a, x) => a + x.amount, 0); };
    const cy: Record<string, number> = {};
    for (const d of Object.keys(cp)) cy[d] = (ttm(d) / cp[d]) * 100;
    const ser: Record<string, Record<string, number>> = {};
    const last: Record<string, number> = {};
    for (const p of prefs) {
      const pp = closes(raw.data?.results, p.asset_id);
      const annual = ((p.nominal_yield ?? NaN) / 100) * (p.par_value ?? 25);
      const m: Record<string, number> = {};
      for (const d of Object.keys(pp)) if (d in cy && annual > 0) m[d] = +(((annual / pp[d]) * 100 - cy[d]) * 100).toFixed(1);
      ser[p.symbol] = m;
      const v = Object.keys(m).sort().at(-1); if (v) last[p.symbol] = m[v];
    }
    return { rows: toRows(ser), last };
  }, [raw.data, divs.data, common, prefs]);
  return (
    <Panel title={`Yield pickup over ${common.split(":")[0]} common, bp`} sub="Each preferred's current yield (coupon ÷ traded price) minus the common's trailing-12M dividend yield. Falling = the common is catching up or the preferred is getting rich.">
      {raw.loading || divs.loading ? <Loading /> : <TimeChart data={rows} lines={prefs.map((p) => ({ key: p.symbol, label: `${p.symbol}${last[p.symbol] !== undefined ? ` (${last[p.symbol].toFixed(0)})` : ""}` }))} height={240} yFmt={(v) => v.toFixed(0)} refLines={[{ y: 0, label: "0" }]} />}
      <Caveats notes={[...raw.notes, ...divs.notes]} items={[...(divs.data && !(divs.data.results?.[common]?.length) ? [`${common} paid no dividends in the window, so the pickup equals the preferred's current yield.`] : []), "Floating preferreds without a stated coupon are left out."]} />
    </Panel>
  );
}
