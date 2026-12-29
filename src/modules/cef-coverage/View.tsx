"use client";
import { useMemo, useState } from "react";
import { Badge, Caveats, ErrorBox, Field, FilterBar, Loading, NumberInput, Panel, Segmented, Select, Stat } from "@/components/ui";
import { Bars, TimeChart } from "@/components/charts";
import { DataTable } from "@/components/DataTable";
import { daysAgo, fk, useFk, useLoad } from "@/lib/client/api";
import { useCefUniverse, usePreferredUniverse } from "@/lib/client/universe";
import { yieldToWorst } from "@/lib/quant/credit";
import { closes, field, toRows, usePrices } from "@/lib/client/series";
import { fmt } from "@/lib/client/format";
import { assetCoverage, callRiskScore, distributionCuts, inputsFromLeverage, stressCoverage, DEBT_MIN, PREF_MIN, type CoverageInputs } from "@/lib/quant/coverage";
import { CEF_CATEGORIES } from "@/lib/finkit/enums";
import type { CefHoldingsResult, CefRow, DividendRow } from "@/lib/finkit/types";

/** Default share of leverage that is debt (rest preferred), by category. An ASSUMPTION, editable. */
function defaultDebtShare(cat: string | null): number {
  if (!cat) return 0.6;
  if (cat.startsWith("municipal") || cat === "taxable_muni") return 0.1; // munis lean on VRDP/VMTP preferred
  if (cat === "preferreds" || cat === "senior_loans" || cat === "high_yield") return 0.8;
  return 0.65;
}
const STATUS_TONE = { breach: "down", critical: "down", watch: "warn", ok: "up", unlevered: "neutral" } as const;

export default function CefCoverage() {
  const prefsU = usePreferredUniverse();
  const uni = useCefUniverse(); // fund data behind the preferreds; the funds themselves are not listed
  const [cat, setCat] = useState("all");
  const [shareOverride, setShareOverride] = useState<number | null>(null);
  const [otherLiab, setOtherLiab] = useState(0.5);
  const [sel, setSel] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  const fundById = useMemo(() => new Map((uni.data?.rows ?? []).map((f) => [f.asset_id, f])), [uni.data]);
  const cefPrefs = useMemo(() => (prefsU.data?.rows ?? []).filter((p) => p.cef_pref), [prefsU.data]);
  const fundIds = useMemo(() => [...new Set(cefPrefs.map((p) => p.cef_issuer).filter((x): x is string => !!x))], [cefPrefs]);

  // fund distribution history (2y): cuts feed the risk score
  const divs = useLoad(fundIds.length ? async () => {
    const parts: string[][] = []; for (let i = 0; i < fundIds.length; i += 50) parts.push(fundIds.slice(i, i + 50));
    const out = await Promise.all(parts.map((p) => fk<"/v1/corporate-actions/dividends", Record<string, DividendRow[]>>("/v1/corporate-actions/dividends", { asset_ids: p, start_date: daysAgo(730) })));
    return { results: Object.assign({}, ...out.map((o) => o.results)) as Record<string, DividendRow[]>, notes: out.map((o) => o.notes ?? "").join("") };
  } : null, [fundIds.join()]);

  const fundCalc = useMemo(() => new Map(fundIds.map((id) => {
    const r = fundById.get(id);
    if (!r) return [id, null] as const;
    const share = shareOverride ?? defaultDebtShare(r.category);
    const net = r.aum_usd ?? (r.nav && r.size ? r.size / (1 + (r.discount ?? 0) / 100) : null);
    const inp = net ? inputsFromLeverage(net, r.leverage_ratio ?? 0, share, otherLiab) : null;
    const cov = inp ? assetCoverage(inp) : null;
    const dc = divs.data?.results?.[id] ? distributionCuts(divs.data.results[id], today) : null;
    const risk = callRiskScore({ cushion: cov?.bindingCushion ?? null, discountPct: r.discount, zScore1y: r.z_score_1y, uniiPerShare: r.unii_per_share, distributionRateNav: r.distribution_rate_nav, isTerm: r.is_term, leveragePct: r.leverage_ratio, cuts: dc });
    return [id, { r, share, inp, cov, risk, dc }] as const;
  })), [fundIds, fundById, shareOverride, otherLiab, divs.data, today]);

  const rows = useMemo(() => cefPrefs.map((p) => {
    const f = p.cef_issuer ? fundCalc.get(p.cef_issuer) ?? null : null;
    const px = p.par_value && p.nominal_yield && p.current_yield ? (p.par_value * p.nominal_yield) / p.current_yield : NaN;
    // Fund baby bonds sit in the preferreds list too; for them only the 300% debt test applies.
    const isNote = /\b(notes?|debentures?|bonds?)\b/i.test(p.name ?? "") && !/preferred/i.test(p.name ?? "");
    const cov = f?.cov ?? null;
    const cushion = cov ? (isNote ? cov.cushionDebt : cov.bindingCushion) : null;
    const test = isNote ? "debt" : cov?.bindingTest;
    const status: keyof typeof STATUS_TONE | null = !cov ? null : isNote ? (cushion === null ? "ok" : cushion < 0 ? "breach" : cushion < 0.1 ? "critical" : cushion < 0.2 ? "watch" : "ok") : cov.status;
    return { p, f, px, isNote, cushion, test, status, ytw: yieldToWorst(px, p.nominal_yield ?? 0, p.par_value ?? 25, p.call_date, today) };
  }).filter((x) => cat === "all" || x.f?.r.category === cat), [cefPrefs, fundCalc, cat, today]);

  const selRow = rows.find((x) => x.p.asset_id === sel) ?? [...rows].sort((a, b) => (b.f?.risk.score ?? -1) - (a.f?.risk.score ?? -1))[0];
  const unmatched = rows.filter((x) => !x.f).length;

  return (
    <div className="space-y-3">
      <FilterBar>
        <Field label="Fund category"><Select value={cat} onChange={setCat} options={["all", ...CEF_CATEGORIES]} /></Field>
        <Field label="Debt share of fund leverage"><Select value={shareOverride === null ? "auto" : String(shareOverride)} onChange={(v) => setShareOverride(v === "auto" ? null : Number(v))} options={[{ value: "auto", label: "by category (assumed)" }, ...[0, 0.25, 0.5, 0.75, 1].map((x) => ({ value: String(x), label: `${x * 100}% debt` }))]} /></Field>
        <Field label="Other liabilities % TA"><NumberInput value={otherLiab} onChange={setOtherLiab} step={0.1} /></Field>
        <div className="ml-auto max-w-md text-2xs text-fg-dim">
          1940 Act §18: a fund&apos;s preferreds need ≥ {PREF_MIN * 100}% asset coverage (debt ≥ {DEBT_MIN * 100}%). A breach forces the fund to redeem preferreds or repay debt. The screener gives total leverage only; the debt / preferred split is assumed until the fund&apos;s NPORT-P (drill-down) supplies it.
        </div>
      </FilterBar>
      {(prefsU.loading || uni.loading) && <Loading label="Loading preferreds and their funds" />}
      <ErrorBox error={prefsU.error ?? uni.error} />

      <Panel dense title={`CEF-issued preferreds & notes · ${rows.length}`} sub="Each preferred is checked against its issuing fund. Cushion = fall in the fund's total assets that reaches the binding test. Risk score is a transparent heuristic (0–100), not a probability.">
        <DataTable rows={rows} rowKey={(x) => x.p.asset_id} onRowClick={(x) => setSel(x.p.asset_id)} selectedKey={selRow?.p.asset_id} initialSort={{ key: "score", desc: true }} maxHeight="440px" cols={[
          { key: "id", label: "Preferred", value: (x) => x.p.asset_id, render: (x) => <b className="text-accent">{x.p.asset_id}</b> },
          { key: "t", label: "Type", value: (x) => (x.isNote ? "note" : "pref"), render: (x) => (x.isNote ? <span className="text-fg-muted" title="Exchange-listed fund debt (baby bond): ranks ahead of the preferreds; 300% test">note</span> : "pref") },
          { key: "f", label: "Fund", value: (x) => x.p.cef_issuer ?? "", render: (x) => (x.p.cef_issuer ? <span title={x.f?.r.name}>{x.p.cef_issuer.split(":")[0]}</span> : <span className="text-fg-dim" title="'Fund' in the name, but the issuer is not in the CEF list">not found</span>) },
          { key: "c", label: "Fund category", value: (x) => x.f?.r.category ?? "" },
          { key: "cp", label: "Coupon", value: (x) => x.p.nominal_yield, render: (x) => fmt.pct(x.p.nominal_yield, 3), align: "right" },
          { key: "cy", label: "Cur. yield", value: (x) => x.p.current_yield, render: (x) => fmt.pct(x.p.current_yield), align: "right" },
          { key: "ytw", label: "YTW", value: (x) => x.ytw, render: (x) => fmt.pct(x.ytw), align: "right" },
          { key: "m", label: "Term / maturity", value: (x) => x.p.maturity_date ?? "9999", render: (x) => x.p.maturity_date ?? <span className="text-fg-dim">perpetual</span> },
          { key: "call", label: "Call", value: (x) => x.p.call_date ?? "", render: (x) => <span className={x.p.call_date && x.p.call_date <= today ? "text-warn" : ""}>{x.p.call_date ?? "—"}</span> },
          { key: "l", label: "Fund leverage", value: (x) => x.f?.r.leverage_ratio ?? null, render: (x) => fmt.pct(x.f?.r.leverage_ratio, 1), align: "right" },
          { key: "cpv", label: "Pref cov.", value: (x) => x.f?.cov?.coveragePref ?? null, render: (x) => <CovCell v={x.f?.cov?.coveragePref} min={PREF_MIN} />, align: "right" },
          { key: "cd", label: "Debt cov.", value: (x) => x.f?.cov?.coverageDebt ?? null, render: (x) => <CovCell v={x.f?.cov?.coverageDebt} min={DEBT_MIN} />, align: "right" },
          { key: "cu", label: "Cushion", value: (x) => x.cushion, render: (x) => (x.cushion === null ? "—" : `${fmt.frac(x.cushion, 1)} (${x.test})`), align: "right", title: "Preferreds: the binding test (either breach blocks dividends / forces redemption). Notes: the 300% debt test only." },
          { key: "st", label: "Status", value: (x) => x.status ?? "", render: (x) => (x.status ? <Badge tone={STATUS_TONE[x.status]}>{x.status}</Badge> : "—") },
          { key: "d", label: "Fund disc.", value: (x) => x.f?.r.discount ?? null, render: (x) => fmt.pct(x.f?.r.discount), align: "right" },
          { key: "cut", label: "Fund cuts 12m", value: (x) => x.f?.dc?.count12m ?? -1, render: (x) => (!x.f?.dc ? <span className="text-fg-dim">{divs.loading ? "…" : "—"}</span> : x.f.dc.count12m ? <span className="font-semibold text-down" title={`last ${x.f.dc.lastPct?.toFixed(1)}% on ${x.f.dc.lastDate}`}>{x.f.dc.count12m} ({x.f.dc.lastPct?.toFixed(0)}%)</span> : <span className="text-fg-muted">0</span>), align: "right", title: "Cuts of the fund's regular distribution (2%+, specials excluded)" },
          { key: "score", label: "Call/redemption risk", value: (x) => x.f?.risk.score ?? -1, render: (x) => (x.f ? <Badge tone={x.f.risk.level === "high" ? "down" : x.f.risk.level === "elevated" ? "warn" : "neutral"}>{x.f.risk.score} · {x.f.risk.level}</Badge> : "—"), align: "right" },
        ]} />
        <div className="p-2"><Caveats notes={divs.notes} items={[
          ...(unmatched ? [`${unmatched} preferreds look fund-issued ("Fund" in the name) but their issuer is not in the CEF list, so no coverage is shown for them.`] : []),
          "Coverage uses an assumed debt / preferred split of the fund's leverage; the drill-down switches to the NPORT-P balance sheet when it is available.",
        ]} /></div>
      </Panel>

      {selRow?.f && <FundDetail r={selRow.f.r} inp={selRow.f.inp} risk={selRow.f.risk} share={selRow.f.share} dist={divs.data?.results?.[selRow.f.r.asset_id] ?? []} prefs={cefPrefs.filter((p) => p.cef_issuer === selRow.f!.r.asset_id).map((p) => p.symbol)} />}
    </div>
  );
}

function CovCell({ v, min }: { v: number | null | undefined; min: number }) {
  if (v === null || v === undefined || !Number.isFinite(v)) return <span className="text-fg-dim">—</span>;
  const c = v < min ? "text-down font-semibold" : v < min * 1.15 ? "text-warn" : "text-fg";
  return <span className={c}>{(v * 100).toFixed(0)}%</span>;
}

function FundDetail({ r, inp, risk, share, dist, prefs }: { r: CefRow; inp: CoverageInputs | null; risk: ReturnType<typeof callRiskScore>; share: number; dist: DividendRow[]; prefs: string[] }) {
  const dc = distributionCuts(dist, new Date().toISOString().slice(0, 10));
  const specialSet = new Set(dc.specials.map((x) => x.date));
  const cutSet = new Set(dc.cuts.map((x) => x.date));
  const nport = useFk<"/v1/cefs/holdings", Record<string, CefHoldingsResult>>("/v1/cefs/holdings", { asset_ids: [r.asset_id] });
  const px = usePrices([r.asset_id], daysAgo(730), { nav: true });
  const rep = nport.data?.results?.[r.asset_id];
  // Prefer reported balance-sheet figures when the filing carries them
  // Live NPORT-P carries total_assets, total_liabilities and bank_borrow_1y (bank debt due within a year);
  // preferred liquidation is not in the filing, so it comes from the leverage-based estimate.
  const repDebt = rep?.borrowings ?? rep?.bank_borrow_1y;
  const reported: CoverageInputs | null = rep && rep.total_assets && (repDebt !== undefined || rep.preferred_liquidation !== undefined)
    ? { totalAssets: rep.total_assets, otherLiabilities: Math.max(0, (rep.total_liabilities ?? 0) - (repDebt ?? 0)), seniorDebt: repDebt ?? 0, preferredLiquidation: rep.preferred_liquidation ?? inp?.preferredLiquidation ?? 0 }
    : null;
  const base = reported ?? inp;
  const stress = base ? [-50, -40, -30, -25, -20, -15, -10, -5, 0].map((s) => { const c = stressCoverage(base, s / 100); return { shock: `${s}%`, debt: c.coverageDebt ? c.coverageDebt * 100 : null, pref: c.coveragePref ? c.coveragePref * 100 : null }; }) : [];
  const series = { price: closes(px.data?.results, r.asset_id), nav: field(px.data?.results, r.asset_id, "nav") };
  const disc = field(px.data?.results, r.asset_id, "discount");
  const wsum = rep?.holdings.reduce((a, h) => a + h.weight_pct, 0) ?? 0;

  return (
    <div className="grid gap-3 xl:grid-cols-3">
      <Panel title={`Fund ${r.asset_id} · coverage stress`} sub={`${r.name} · issues ${prefs.join(", ")} · ${reported ? "balance sheet from NPORT-P filing" : `assumed: ${fmt.frac(share, 0)} of leverage is debt`}`} right={<Badge tone={reported ? "up" : "warn"}>{reported ? "reported" : "assumed"}</Badge>}>
        <Bars data={stress} xKey="shock" bars={[{ key: "debt", label: "Debt coverage %" }, { key: "pref", label: "Pref coverage %" }]} height={220} yFmt={(v) => v.toFixed(0)}
          refLines={[{ y: 300, label: "300% debt", color: "#eb6263" }, { y: 200, label: "200% pref", color: "#f18a59" }]} />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Stat label="Total assets" value={fmt.usd(base?.totalAssets)} />
          <Stat label="Senior debt / pref" value={`${fmt.usd(base?.seniorDebt)} / ${fmt.usd(base?.preferredLiquidation)}`} />
        </div>
      </Panel>
      <Panel title="Call / redemption / reset risk" sub={`Score ${risk.score} (${risk.level})`}>
        <ul className="space-y-1 text-xs">
          {risk.parts.length === 0 && <li className="text-fg-muted">No risk factors triggered.</li>}
          {risk.parts.map((p) => (<li key={p.label} className="flex justify-between gap-2"><span><b>{p.label}</b> <span className="text-fg-muted">{p.why}</span></span><span className="num text-warn">+{p.points}</span></li>))}
        </ul>
        <p className="mt-3 text-2xs text-fg-dim">A breached test forces deleveraging (debt repayment and/or mandatory redemption of the fund&apos;s preferreds) and blocks common distributions until cured. Negative UNII and NAV distribution rates far above income raise the odds of a distribution cut or reset.</p>
      </Panel>
      <Panel title="Price, NAV & discount · 2y" sub="Daily CEF bars with include_nav">
        {px.loading ? <Loading /> : (<>
          <TimeChart data={toRows(series)} lines={[{ key: "price", label: "price" }, { key: "nav", label: "NAV" }]} height={140} />
          <TimeChart data={toRows({ discount: disc })} lines={[{ key: "discount", label: "discount %", color: "#e76624" }]} height={110} refLines={[{ y: 0, label: "" }]} />
        </>)}
        <Caveats notes={px.notes} />
      </Panel>
      <Panel className="xl:col-span-3" title={`${r.asset_id} · distribution history (2y)`} sub={`${dc.cuts.length} cuts, ${dc.raises.length} raises, ${dc.specials.length} specials. Bars by ex-date; cuts and specials marked in the table.`}>
        <div className="grid gap-3 xl:grid-cols-3">
          <div className="xl:col-span-2"><Bars data={[...dist].sort((a, b) => a.date.localeCompare(b.date)).map((d) => ({ date: d.date, regular: specialSet.has(d.date) ? null : d.amount, special: specialSet.has(d.date) ? d.amount : null }))} xKey="date" bars={[{ key: "regular", label: "regular" }, { key: "special", label: "special" }]} height={200} yFmt={(v) => v.toFixed(3)} /></div>
          <DataTable rows={[...dc.cuts.map((c) => ({ ...c, kind: "cut" })), ...dc.raises.map((c) => ({ ...c, kind: "raise" }))].sort((a, b) => b.date.localeCompare(a.date))} rowKey={(x) => x.kind + x.date} maxHeight="200px" empty="No changes in the regular distribution." cols={[
            { key: "d", label: "Ex-date", value: (x) => x.date, render: (x) => <span className={cutSet.has(x.date) ? "text-down" : ""}>{x.date}</span> },
            { key: "k", label: "Change", value: (x) => x.kind, render: (x) => <Badge tone={x.kind === "cut" ? "down" : "up"}>{x.kind}</Badge> },
            { key: "f", label: "From → to", value: (x) => x.to, render: (x) => `${x.from.toFixed(4)} → ${x.to.toFixed(4)}`, align: "right" },
            { key: "p", label: "%", value: (x) => x.pct, render: (x) => fmt.signed(x.pct, 1), align: "right" },
          ]} />
        </div>
      </Panel>
      <Panel className="xl:col-span-3" dense title={`NPORT-P holdings${rep ? ` · as of ${rep.as_of}, filed ${rep.filed}` : ""}`} sub={rep ? `Net assets ${fmt.usd(rep.net_assets)} · weights sum to ${wsum.toFixed(1)}% of NAV${wsum > 100 ? " (levered: >100% is expected)" : ""}` : ""}>
        {nport.loading ? <Loading label="Fetching and parsing the SEC filing (several seconds)" /> : (
          <DataTable rows={rep?.holdings ?? []} rowKey={(h) => `${h.ticker}-${h.cusip}-${h.value_usd}`} maxHeight="260px" initialSort={{ key: "w", desc: true }} cols={[
            { key: "t", label: "Holding", value: (h) => h.ticker ?? h.name ?? "", render: (h) => <span>{h.ticker ?? "—"} <span className="text-fg-dim">{h.name}</span></span> },
            { key: "a", label: "Asset id", value: (h) => h.asset_id ?? "", render: (h) => h.asset_id ?? <span className="text-fg-dim">not listed</span> },
            { key: "w", label: "% NAV", value: (h) => h.weight_pct, render: (h) => fmt.pct(h.weight_pct, 3), align: "right" },
            { key: "v", label: "Value", value: (h) => h.value_usd, render: (h) => fmt.usd(h.value_usd), align: "right" },
            { key: "c", label: "Category", value: (h) => h.asset_category ?? "" },
          ]} />
        )}
        <ErrorBox error={nport.error} />
        <div className="p-2"><Caveats notes={nport.notes} items={["Futures can report notional as value_usd; physical-metal trusts have no NPORT-P."]} /></div>
      </Panel>
    </div>
  );
}
