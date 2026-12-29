"use client";
import { useMemo, useState } from "react";
import { Badge, Caveats, ErrorBox, Field, FilterBar, Loading, NumberInput, Panel, Segmented, Select, Stat } from "@/components/ui";
import { TimeChart } from "@/components/charts";
import { DataTable } from "@/components/DataTable";
import { daysAgo, useFk } from "@/lib/client/api";
import { usePreferredUniverse, type PrefX } from "@/lib/client/universe";
import { closes, indexTo100, toRows, usePrices, usePricesChunked } from "@/lib/client/series";
import { fmt } from "@/lib/client/format";
import { align, pairStats, type PairStats } from "@/lib/quant/pairs";
import { COUPON_LABEL, parseFloatTerms, yieldToCall, yieldToWorst, type CouponStructure } from "@/lib/quant/credit";
import { median, std } from "@/lib/quant/stats";
import type { DividendRow, PriceHistory } from "@/lib/finkit/types";

/** Current-yield history from price history: coupon × par / price (percent). */
function yieldSeries(h: PriceHistory | undefined, r: PrefX): Record<string, number> {
  const c = closes(h, r.asset_id);
  const cpn = r.nominal_yield ?? NaN, par = r.par_value ?? 25;
  return Object.fromEntries(Object.entries(c).map(([d, p]) => [d, (cpn * par) / p]));
}
const TODAY = new Date().toISOString().slice(0, 10);

export default function RelativeValue() {
  const uni = usePreferredUniverse();
  const all = uni.data?.rows ?? [];
  const [mode, setMode] = useState<"intra" | "cross">("intra");
  const [structure, setStructure] = useState<CouponStructure>("fixed");
  const [lookback, setLookback] = useState(120);
  const [thr, setThr] = useState(2);
  const [win, setWin] = useState("365");

  // Peer cross-section (same structure + tier): rich/cheap vs peers today
  const peers = useMemo(() => {
    const rows = all.filter((r) => r.coupon === structure && r.current_yield);
    const byTier = new Map<string, PrefX[]>();
    rows.forEach((r) => byTier.set(r.tier, [...(byTier.get(r.tier) ?? []), r]));
    return rows.map((r) => {
      const g = byTier.get(r.tier)!;
      const ys = g.map((x) => x.current_yield!);
      const px = r.par_value && r.nominal_yield && r.current_yield ? (r.par_value * r.nominal_yield) / r.current_yield : NaN;
      return { r, px, ytc: yieldToCall(px, r.nominal_yield ?? 0, r.par_value ?? 25, r.call_date, TODAY), ytw: yieldToWorst(px, r.nominal_yield ?? 0, r.par_value ?? 25, r.call_date, TODAY), fl: parseFloatTerms(r.name), vsPeer: r.current_yield! - median(ys), z: (r.current_yield! - median(ys)) / (std(ys) || NaN), n: g.length };
    });
  }, [all, structure]);

  // Issuers with ≥ 2 preferreds → intra-issuer pair scan
  const issuers = useMemo(() => {
    const m = new Map<string, PrefX[]>();
    all.forEach((r) => r.issuer_asset_id && m.set(r.issuer_asset_id, [...(m.get(r.issuer_asset_id) ?? []), r]));
    return [...m.entries()].filter(([, xs]) => xs.length >= 2).sort((a, b) => b[1].length - a[1].length);
  }, [all]);
  const [issuer, setIssuer] = useState("");
  const scanIssuers = issuers.slice(0, 25);
  const scanIds = useMemo(() => scanIssuers.flatMap(([, xs]) => xs.map((x) => x.asset_id)), [scanIssuers]);
  const [a, setA] = useState(""); const [b, setB] = useState("");
  const crossIds = mode === "cross" && a && b ? [a, b] : [];
  const px = usePricesChunked([...new Set([...scanIds, ...crossIds])], daysAgo(Number(win)), "splits");

  const scan = useMemo(() => {
    if (!px.data) return [] as { iss: string; A: PrefX; B: PrefX; st: PairStats }[];
    const out: { iss: string; A: PrefX; B: PrefX; st: PairStats }[] = [];
    for (const [iss, xs] of scanIssuers) for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) {
      const al = align(yieldSeries(px.data.results, xs[i]), yieldSeries(px.data.results, xs[j]));
      if (al.dates.length < 30) continue;
      out.push({ iss, A: xs[i], B: xs[j], st: pairStats(al, "yield_diff", lookback, thr) });
    }
    return out.sort((x, y) => Math.abs(y.st.zLast) - Math.abs(x.st.zLast));
  }, [px.data, scanIssuers, lookback, thr]);

  const [pick, setPick] = useState<string | null>(null);
  const chosen = useMemo(() => {
    if (mode === "cross") {
      const A = all.find((r) => r.asset_id === a), B = all.find((r) => r.asset_id === b);
      if (!A || !B || !px.data) return null;
      return { A, B, st: pairStats(align(yieldSeries(px.data.results, A), yieldSeries(px.data.results, B)), "yield_diff", lookback, thr) };
    }
    const list = issuer ? scan.filter((s) => s.iss === issuer) : scan;
    return list.find((s) => `${s.A.asset_id}|${s.B.asset_id}` === pick) ?? list[0] ?? null;
  }, [mode, a, b, all, px.data, scan, pick, issuer, lookback, thr]);

  const candidates = all.filter((r) => r.coupon === structure);

  return (
    <div className="space-y-3">
      <FilterBar>
        <Field label="Pair mode"><Segmented value={mode} onChange={setMode} options={[{ value: "intra", label: "Intra-issuer" }, { value: "cross", label: "Cross-issuer" }]} /></Field>
        <Field label="Coupon structure"><Segmented value={structure} onChange={setStructure} options={(["fixed", "floating", "fixed_to_float"] as const).map((v) => ({ value: v, label: COUPON_LABEL[v] }))} /></Field>
        <Field label="History"><Select value={win} onChange={setWin} options={[{ value: "365", label: "1Y" }, { value: "730", label: "2Y" }, { value: "1095", label: "3Y" }]} /></Field>
        <Field label="Z lookback (days)"><NumberInput value={lookback} onChange={setLookback} step={10} min={20} /></Field>
        <Field label="Signal |z| ≥"><NumberInput value={thr} onChange={setThr} step={0.25} min={0.5} /></Field>
        {mode === "intra" ? (
          <Field label="Issuer"><Select value={issuer} onChange={(v) => { setIssuer(v); setPick(null); }} options={[{ value: "", label: "All scanned" }, ...issuers.map(([k, xs]) => ({ value: k, label: `${k} (${xs.length})` }))]} /></Field>
        ) : (<>
          <Field label="Leg A"><Select value={a} onChange={setA} options={[{ value: "", label: "choose" }, ...candidates.map((r) => ({ value: r.asset_id, label: r.asset_id }))]} /></Field>
          <Field label="Leg B"><Select value={b} onChange={setB} options={[{ value: "", label: "choose" }, ...candidates.map((r) => ({ value: r.asset_id, label: r.asset_id }))]} /></Field>
        </>)}
      </FilterBar>

      {(uni.loading || px.loading) && <Loading label="Loading prices for pair scan" />}
      <ErrorBox error={px.error ?? uni.error} />

      {chosen && <PairPanel A={chosen.A} B={chosen.B} st={chosen.st} h={px.data?.results} />}

      <div className="grid gap-3 xl:grid-cols-2">
        {mode === "intra" && (
          <Panel dense title="Intra-issuer pair scan" sub={`Top ${scanIssuers.length} issuers by number of preferreds · ranked by |z| of current-yield spread`}>
            <DataTable rows={issuer ? scan.filter((s) => s.iss === issuer) : scan} rowKey={(s) => `${s.A.asset_id}|${s.B.asset_id}`} onRowClick={(s) => setPick(`${s.A.asset_id}|${s.B.asset_id}`)}
              selectedKey={chosen ? `${chosen.A.asset_id}|${chosen.B.asset_id}` : null} maxHeight="380px" cols={[
                { key: "p", label: "A / B", value: (s) => s.A.asset_id, render: (s) => <span><b className="text-accent">{s.A.symbol}</b> / {s.B.symbol}</span> },
                { key: "s", label: "Structures", value: (s) => s.A.coupon + s.B.coupon, render: (s) => <span className="text-fg-muted">{COUPON_LABEL[s.A.coupon]} / {COUPON_LABEL[s.B.coupon]}</span> },
                { key: "sp", label: "Spread", value: (s) => s.st.last, render: (s) => fmt.bp(s.st.last * 100), align: "right" },
                { key: "z", label: "z", value: (s) => s.st.zLast, render: (s) => <span className={Math.abs(s.st.zLast) >= thr ? "font-semibold text-warn" : ""}>{fmt.signed(s.st.zLast)}</span>, align: "right" },
                { key: "pc", label: "Pctile", value: (s) => s.st.pctLast, render: (s) => fmt.num(s.st.pctLast, 0), align: "right" },
                { key: "hl", label: "Half-life", value: (s) => s.st.halfLife ?? 1e9, render: (s) => (s.st.halfLife ? `${s.st.halfLife.toFixed(0)}d` : "—"), align: "right" },
                { key: "sig", label: "Signal (A)", value: (s) => s.st.signal, render: (s) => <SignalBadge s={s.st.signal} /> },
              ]} />
            <div className="p-2"><Caveats notes={px.notes} items={issuers.length > 25 ? [`Scan limited to the 25 issuers with the most preferreds (${issuers.length} have ≥2). Pick an issuer to focus.`] : []} /></div>
          </Panel>
        )}
        <Panel dense title={`Peer cross-section · ${COUPON_LABEL[structure]}`} sub="Current yield vs median of same structure & credit tier (today). Positive = yields more than peers (cheap).">
          <DataTable rows={peers} rowKey={(p) => p.r.asset_id} initialSort={{ key: "z", desc: true }} maxHeight="380px"
            onRowClick={(p) => { setMode("cross"); if (!a || (a && b)) { setA(p.r.asset_id); setB(""); } else setB(p.r.asset_id); }} cols={[
              { key: "id", label: "Asset", value: (p) => p.r.asset_id, render: (p) => <b className="text-accent">{p.r.asset_id}</b> },
              { key: "t", label: "Tier", value: (p) => p.r.tier },
              { key: "cy", label: "Cur. yield", value: (p) => p.r.current_yield, render: (p) => fmt.pct(p.r.current_yield), align: "right" },
              { key: "ytc", label: "YTC", value: (p) => p.ytc ?? -1, render: (p) => (p.ytc === null ? <span className="text-fg-dim">callable</span> : fmt.pct(p.ytc)), align: "right", title: "Yield to first call at par (approx.)" },
              { key: "ytw", label: "YTW", value: (p) => p.ytw, render: (p) => <span className={p.ytw < (p.r.current_yield ?? 0) - 0.25 ? "text-warn" : ""}>{fmt.pct(p.ytw)}</span>, align: "right", title: "Yield to worst: lower of yield to first call (at par) and current yield. Orange = call risk pulls it well below current yield." },
              ...(structure !== "fixed" ? [{ key: "fl", label: "Float terms", value: (p: typeof peers[number]) => p.fl?.spreadBp ?? -1, render: (p: typeof peers[number]) => (p.fl ? `${p.fl.index} + ${p.fl.spreadBp.toFixed(0)}bp` : <span className="text-fg-dim">not in name</span>) }] : []),
              { key: "vp", label: "vs peers", value: (p) => p.vsPeer, render: (p) => fmt.bp(p.vsPeer * 100), align: "right" },
              { key: "z", label: "z", value: (p) => p.z, render: (p) => fmt.signed(p.z), align: "right" },
              { key: "call", label: "Call", value: (p) => p.r.call_date ?? "" },
              { key: "ex", label: "Next ex", value: (p) => p.r.next_ex_date ?? "" },
              { key: "n", label: "Peers", value: (p) => p.n, align: "right" },
            ]} />
          <div className="p-2 text-2xs text-fg-dim">Click two rows to build a cross-issuer pair.</div>
        </Panel>
      </div>
    </div>
  );
}

function SignalBadge({ s }: { s: PairStats["signal"] }) {
  return s === "cheap" ? <Badge tone="up">A cheap</Badge> : s === "rich" ? <Badge tone="down">A rich</Badge> : <Badge>neutral</Badge>;
}

function PairPanel({ A, B, st, h }: { A: PrefX; B: PrefX; st: PairStats; h?: PriceHistory }) {
  const divs = useFk<"/v1/corporate-actions/dividends", Record<string, DividendRow[]>>("/v1/corporate-actions/dividends", { asset_ids: [A.asset_id, B.asset_id], start_date: daysAgo(400) });
  const yA = yieldSeries(h, A), yB = yieldSeries(h, B);
  const first = st.dates[0] ?? daysAgo(365);
  const tr = usePrices([A.asset_id, B.asset_id], first, { adjust: "dividends" });
  const trA = indexTo100(closes(tr.data?.results, A.asset_id)), trB = indexTo100(closes(tr.data?.results, B.asset_id));
  const trRet = (x: Record<string, number>) => { const v = Object.values(x); return v.length ? v[v.length - 1] / 100 - 1 : NaN; };
  const lastPx = (r: PrefX) => Object.values(closes(h, r.asset_id)).at(-1) ?? NaN;
  const ytw = (r: PrefX) => yieldToWorst(lastPx(r), r.nominal_yield ?? 0, r.par_value ?? 25, r.call_date, TODAY);
  const rows = st.dates.map((d, i) => ({ date: d, spread: st.spread[i] * 100, z: Number.isFinite(st.z[i]) ? st.z[i] : null, pct: Number.isFinite(st.pct[i]) ? st.pct[i] : null }));
  const soon = (d: string | null) => d && d >= TODAY && (new Date(d).getTime() - Date.now()) / 864e5 <= 14;
  const caveats: string[] = [];
  if (A.coupon !== B.coupon) caveats.push(`Structures differ (${COUPON_LABEL[A.coupon]} vs ${COUPON_LABEL[B.coupon]}): spread carries rate-reset/duration risk, not just relative value.`);
  if (soon(A.next_ex_date) || soon(B.next_ex_date)) caveats.push("An ex-date falls within 14 days: current yield jumps on the ex-date as price drops by the coupon; compare on a total-return basis around it.");
  if ((A.call_date ?? "9") <= TODAY || (B.call_date ?? "9") <= TODAY) caveats.push("At least one leg is past its first call date: upside is capped near the call price; yield-to-worst ≈ yield-to-call-now.");
  caveats.push("YTW assumes a call at par on the first call date (30 days out if already callable and above par). Floating terms are read from the security name and may be missing.");
  caveats.push(`Yields are current yields from daily closes (coupon × par / price, splits basis). Lookback ${st.lookback}d, threshold |z| ≥ ${st.threshold}.`);
  return (
    <Panel title={<span>{A.asset_id} vs {B.asset_id}</span>} sub={`${A.name.slice(0, 70)} · vs · ${B.name.slice(0, 70)}`} right={<SignalBadge s={st.signal} />}>
      <div className="mb-3 grid grid-cols-3 gap-2 md:grid-cols-10">
        <Stat label="Spread (A−B)" value={fmt.bp(st.last * 100)} />
        <Stat label="Mean (lookback)" value={fmt.bp(st.mean * 100)} />
        <Stat label="z-score" value={fmt.signed(st.zLast)} toneClass={Math.abs(st.zLast) >= st.threshold ? "text-warn" : "text-fg"} />
        <Stat label="Percentile" value={fmt.num(st.pctLast, 0)} sub="of lookback window" />
        <Stat label="Half-life" value={st.halfLife ? `${st.halfLife.toFixed(1)} d` : "n/a"} sub="AR(1) / OU" />
        <Stat label="Δ-correlation" value={fmt.num(st.corr)} />
        <Stat label="Sample" value={st.quality.label} toneClass={st.quality.level === "ok" ? "text-fg" : "text-warn"} />
        <Stat label={`YTW ${A.symbol} / ${B.symbol}`} value={`${fmt.pct(ytw(A))} / ${fmt.pct(ytw(B))}`} sub={`YTW spread ${fmt.bp((ytw(A) - ytw(B)) * 100)}`} />
        <Stat label="Total return A / B" value={`${fmt.frac(trRet(trA))} / ${fmt.frac(trRet(trB))}`} sub="over the pair window" />
        <Stat label="TR gap (A − B)" value={fmt.frac(trRet(trA) - trRet(trB))} toneClass={trRet(trA) - trRet(trB) >= 0 ? "text-up" : "text-down"} />
      </div>
      <div className="grid gap-3 xl:grid-cols-3">
        <div><div className="text-2xs uppercase text-fg-dim">Current yields %</div><TimeChart data={toRows({ [A.symbol]: yA, [B.symbol]: yB })} lines={[{ key: A.symbol, label: A.symbol }, { key: B.symbol, label: B.symbol }]} height={200} /></div>
        <div><div className="text-2xs uppercase text-fg-dim">Spread, bp (band = mean ± 2σ)</div><TimeChart data={rows} lines={[{ key: "spread", label: "spread bp" }]} height={200} yFmt={(v) => v.toFixed(0)} band={{ y1: (st.mean - 2 * st.std) * 100, y2: (st.mean + 2 * st.std) * 100 }} refLines={[{ y: st.mean * 100, label: "mean" }]} /></div>
        <div><div className="text-2xs uppercase text-fg-dim">Rolling z-score</div><TimeChart data={rows} lines={[{ key: "z", label: "z", color: "#e76624" }]} height={200} refLines={[{ y: st.threshold, label: `+${st.threshold}` }, { y: -st.threshold, label: `−${st.threshold}` }, { y: 0, label: "" }]} /></div>
        <div><div className="text-2xs uppercase text-fg-dim">Rolling percentile of the spread ({st.lookback}d)</div><TimeChart data={rows} lines={[{ key: "pct", label: "percentile", color: "#9887ef" }]} height={200} yFmt={(v) => v.toFixed(0)} yDomain={[0, 100]} refLines={[{ y: 90, label: "90" }, { y: 10, label: "10" }]} /></div>
        <div className="xl:col-span-2"><div className="text-2xs uppercase text-fg-dim">Total return, base 100 (dividends reinvested)</div>
          {tr.loading ? <Loading /> : <TimeChart data={toRows({ [A.symbol]: trA, [B.symbol]: trB })} lines={[{ key: A.symbol, label: A.symbol }, { key: B.symbol, label: B.symbol }]} height={200} yFmt={(v) => v.toFixed(1)} refLines={[{ y: 100, label: "" }]} />}
        </div>
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {[A, B].map((r) => (
          <div key={r.asset_id} className="rounded border border-ink-700 p-2 text-2xs text-fg-muted">
            <div className="mb-1 font-semibold text-fg">{r.asset_id} <Badge>{COUPON_LABEL[r.coupon]}</Badge> <Badge tone={r.tier === "IG" ? "up" : r.tier === "HY" ? "down" : "neutral"}>{r.tier}</Badge></div>
            coupon {fmt.pct(r.nominal_yield, 3)} · CY {fmt.pct(r.current_yield)} · YTW {fmt.pct(ytw(r))}{parseFloatTerms(r.name) ? ` · ${parseFloatTerms(r.name)!.index} + ${parseFloatTerms(r.name)!.spreadBp.toFixed(0)}bp` : ""} · call {r.call_date ?? "—"} · next ex {r.next_ex_date ?? "—"} · {r.cumulative ? "cum." : "non-cum."} · {r.frequency}
            <div className="mt-1">Last payments: {(divs.data?.results?.[r.asset_id] ?? []).slice(0, 4).map((d) => `${d.date} ${fmt.num(d.amount, 4)}`).join(" · ") || "—"}</div>
          </div>
        ))}
      </div>
      <div className="mt-2"><Caveats items={caveats} notes={divs.notes} title="Pair context & caveats" /></div>
    </Panel>
  );
}
