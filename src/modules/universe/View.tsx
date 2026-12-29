"use client";
import { useMemo, useState } from "react";
import { Badge, Caveats, ErrorBox, Field, FilterBar, Loading, NumberInput, Panel, Segmented, Select, TextInput } from "@/components/ui";
import { DataTable, type Col } from "@/components/DataTable";
import { useMode, usePreferredUniverse, type PrefX } from "@/lib/client/universe";
import { useWatchlist } from "@/lib/client/watchlist";
import { fmt } from "@/lib/client/format";
import { COUPON_LABEL, notchLabel } from "@/lib/quant/credit";
import { PREFERRED_EXCHANGES, PREFERRED_FREQUENCIES, SECTORS } from "@/lib/finkit/enums";
import { AssetDrawer } from "./AssetDrawer";

const ALL = "all";

export default function Universe() {
  return (
    <div className="space-y-3">
      <Prefs />
    </div>
  );
}

function WatchCell({ id }: { id: string }) {
  const { tickerLimit } = useMode();
  const wl = useWatchlist(tickerLimit);
  const on = wl.has(id);
  return (
    <button onClick={(e) => { e.stopPropagation(); on ? wl.remove(id) : wl.add([id]); }} disabled={!on && wl.full}
      title={on ? "Remove from watchlist" : wl.full ? `Watchlist full (${tickerLimit})` : "Add to watchlist (auctions / microstructure)"}
      className={`text-sm ${on ? "text-warn" : "text-fg-dim hover:text-fg"} disabled:opacity-30`}>{on ? "★" : "☆"}</button>
  );
}

function Prefs() {
  const uni = usePreferredUniverse();
  const { tickerLimit } = useMode();
  const wl = useWatchlist(tickerLimit);
  const [q, setQ] = useState("");
  const [ex, setEx] = useState(ALL);
  const [freq, setFreq] = useState(ALL);
  const [coupon, setCoupon] = useState(ALL);
  const [tier, setTier] = useState(ALL);
  const [sector, setSector] = useState(ALL);
  const [minY, setMinY] = useState(0);
  const [kind, setKind] = useState<"all" | "cef" | "op">("all");
  const [sel, setSel] = useState<string | null>(null);

  const rows = useMemo(() => (uni.data?.rows ?? []).filter((r) =>
    (!q || `${r.asset_id} ${r.name}`.toLowerCase().includes(q.toLowerCase())) &&
    (ex === ALL || r.exchange === ex) && (freq === ALL || r.frequency === freq) &&
    (coupon === ALL || r.coupon === coupon) && (tier === ALL || r.tier === tier) &&
    (sector === ALL || (r.sector ?? "unlinked") === sector) && (r.current_yield ?? 0) >= minY &&
    (kind === "all" || (kind === "cef") === !!r.cef_pref)), [uni.data, q, ex, freq, coupon, tier, sector, minY, kind]);
  const nCef = (uni.data?.rows ?? []).filter((r) => r.cef_pref).length;

  const cols: Col<PrefX>[] = [
    { key: "w", label: "★", render: (r) => <WatchCell id={r.asset_id} />, align: "center", width: "28px" },
    { key: "id", label: "Asset", value: (r) => r.asset_id, render: (r) => <span className="font-semibold text-accent">{r.asset_id}</span> },
    { key: "name", label: "Name", value: (r) => r.name, render: (r) => <span className="inline-block max-w-[340px] truncate align-bottom text-fg-muted" title={r.name}>{r.name}</span> },
    { key: "iss", label: "Issuer", value: (r) => (r.cef_pref ? 1 : 0), render: (r) => (r.cef_pref ? <Badge tone="accent" title={r.cef_issuer ? `Issued by fund ${r.cef_issuer}` : "\"Fund\" in the name; fund not found in the CEF list"}>CEF{r.cef_issuer ? ` · ${r.cef_issuer.split(":")[0]}` : "?"}</Badge> : <span className="text-fg-dim">op. co</span>) },
    { key: "cpn", label: "Structure", value: (r) => r.coupon, render: (r) => <Badge tone={r.coupon === "fixed" ? "neutral" : r.coupon === "floating" ? "accent" : "warn"}>{COUPON_LABEL[r.coupon]}</Badge>, title: "Inferred from security name" },
    { key: "nom", label: "Coupon", value: (r) => r.nominal_yield, render: (r) => fmt.pct(r.nominal_yield, 3), align: "right" },
    { key: "cy", label: "Cur. yield", value: (r) => r.current_yield, render: (r) => fmt.pct(r.current_yield), align: "right" },
    { key: "px", label: "Px≈", value: (r) => (r.par_value && r.nominal_yield && r.current_yield ? (r.par_value * r.nominal_yield) / r.current_yield : null), render: (r) => fmt.num(r.par_value && r.nominal_yield && r.current_yield ? (r.par_value * r.nominal_yield) / r.current_yield : null), align: "right", title: "Implied from par × coupon / current yield" },
    { key: "tier", label: "Tier", value: (r) => r.notch ?? 99, render: (r) => <Badge tone={r.tier === "IG" ? "up" : r.tier === "HY" ? "down" : "neutral"}>{r.tier} {notchLabel(r.notch)}</Badge> },
    { key: "call", label: "Call", value: (r) => r.call_date ?? "", render: (r) => r.call_date ?? "—" },
    { key: "mat", label: "Maturity", value: (r) => r.maturity_date ?? "9999", render: (r) => r.maturity_date ?? "perp." },
    { key: "nx", label: "Next ex", value: (r) => r.next_ex_date ?? "", render: (r) => r.next_ex_date ?? "—" },
    { key: "freq", label: "Freq", value: (r) => r.frequency ?? "" },
    { key: "type", label: "Type", value: (r) => r.security_type ?? "" },
    { key: "cum", label: "Cum.", value: (r) => (r.cumulative ? 1 : 0), render: (r) => (r.cumulative ? "Y" : "N"), align: "center" },
    { key: "size", label: "Size", value: (r) => r.size, render: (r) => fmt.usd(r.size), align: "right" },
    { key: "sector", label: "Sector", value: (r) => r.sector ?? "", render: (r) => r.sector ?? <span className="text-fg-dim">unlinked</span> },
  ];

  return (
    <>
      <FilterBar>
        <Field label="Search"><TextInput value={q} onChange={setQ} placeholder="ticker or name" /></Field>
        <Field label="Issuer"><Segmented value={kind} onChange={setKind} options={[{ value: "all", label: "All" }, { value: "cef", label: `CEF preferreds (${nCef})` }, { value: "op", label: "Operating cos." }]} /></Field>
        <Field label="Exchange"><Select value={ex} onChange={setEx} options={[ALL, ...PREFERRED_EXCHANGES]} /></Field>
        <Field label="Frequency"><Select value={freq} onChange={setFreq} options={[ALL, ...PREFERRED_FREQUENCIES]} /></Field>
        <Field label="Structure"><Select value={coupon} onChange={setCoupon} options={[ALL, "fixed", "floating", "fixed_to_float"]} /></Field>
        <Field label="Tier"><Select value={tier} onChange={setTier} options={[ALL, "IG", "HY", "NR"]} /></Field>
        <Field label="Sector"><Select value={sector} onChange={setSector} options={[ALL, ...SECTORS, "unlinked"]} /></Field>
        <Field label="Min cur. yield %"><NumberInput value={minY} onChange={setMinY} step={0.25} /></Field>
        <button onClick={() => { const left = wl.add(rows.map((r) => r.asset_id)); if (left) alert(`${left} not added: watchlist capped at ${tickerLimit}.`); }}
          className="h-7 rounded border border-ink-600 px-2 text-xs text-fg-muted hover:text-fg">★ Add filtered to watchlist</button>
        <div className="ml-auto text-2xs text-fg-muted">Watchlist <span className="num text-fg">{wl.list.length}/{tickerLimit}</span> · <button onClick={wl.clear} className="underline">clear</button></div>
      </FilterBar>
      <Panel dense title={`US preferreds · ${rows.length} of ${uni.data?.rows.length ?? "…"}`} sub="Full universe crawled from /v1/screen/preferreds (50-row cap per call, partitioned by exchange × frequency × yield band). Yields are percents."
        right={uni.data && <span className="text-2xs text-fg-dim">{uni.data.calls} calls · {new Date(uni.data.crawledAt).toLocaleString()}</span>}>
        {uni.loading && <Loading label="Crawling the preferred universe" />}
        <ErrorBox error={uni.error} />
        {uni.data && <DataTable rows={rows} cols={cols} rowKey={(r) => r.asset_id} onRowClick={(r) => setSel(r.asset_id)} selectedKey={sel} initialSort={{ key: "cy", desc: true }} maxHeight="68vh" />}
        <div className="p-2"><Caveats items={[...(uni.data?.caveats ?? []), ...(uni.data?.notes ?? [])]} title="Crawl caveats" /></div>
      </Panel>
      <AssetDrawer id={sel} onClose={() => setSel(null)} kind="preferred" />
    </>
  );
}

