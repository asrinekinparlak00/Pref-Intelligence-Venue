"use client";
import { Badge, Caveats, Drawer, ErrorBox, Loading, Panel, Stat } from "@/components/ui";
import { TimeChart } from "@/components/charts";
import { DataTable } from "@/components/DataTable";
import { daysAgo, useFk } from "@/lib/client/api";
import { closes, field, toRows, usePrices } from "@/lib/client/series";
import { fmt } from "@/lib/client/format";
import type { DividendRow, ExposureResult, Profile } from "@/lib/finkit/types";

/** Reusable drill-down for any preferred / CEF / stock id. */
export function AssetDrawer({ id, onClose, kind }: { id: string | null; onClose: () => void; kind: "preferred" | "cef" }) {
  const prof = useFk<"/v1/assets/profile", Record<string, Profile>>("/v1/assets/profile", id ? { asset_ids: [id] } : null);
  const px = usePrices(id ? [id] : [], daysAgo(365), { nav: kind === "cef" });
  const divs = useFk<"/v1/corporate-actions/dividends", Record<string, DividendRow[]>>("/v1/corporate-actions/dividends", id ? { asset_ids: [id], start_date: daysAgo(730) } : null);
  const exp = useFk<"/v1/assets/exposure", Record<string, ExposureResult>>("/v1/assets/exposure", id && kind === "preferred" ? { asset_ids: [id], limit: 25 } : null);
  const p = id ? prof.data?.results?.[id] : undefined;
  const series: Record<string, Record<string, number>> = id ? (kind === "cef" ? { price: closes(px.data?.results, id), nav: field(px.data?.results, id, "nav") } : { price: closes(px.data?.results, id) }) : {};
  const disc = id && kind === "cef" ? field(px.data?.results, id, "discount") : {};
  const ex = id ? exp.data?.results?.[id] : undefined;

  return (
    <Drawer open={!!id} onClose={onClose} title={<span>{id} <span className="font-normal text-fg-muted">{p?.name as string}</span></span>}>
      {prof.loading && <Loading />}
      <ErrorBox error={prof.error} />
      {p && (
        <div className="grid grid-cols-3 gap-2">
          {kind === "preferred" ? (<>
            <Stat label="Coupon (nominal)" value={fmt.pct(p.nominal_yield as number, 3)} />
            <Stat label="Current yield" value={fmt.pct(p.current_yield as number, 2)} />
            <Stat label="Par" value={fmt.num(p.par_value as number)} />
            <Stat label="Call date" value={(p.call_date as string) ?? "—"} />
            <Stat label="Next ex-date" value={(p.next_ex_date as string) ?? "—"} sub="one interval after last ex" />
            <Stat label="Ratings S&P / Moody's" value={`${p.sp_rating ?? "—"} / ${p.moodys_rating ?? "—"}`} />
            <Stat label="Type" value={(p.security_type as string) ?? "—"} sub={`${p.cumulative ? "cumulative" : "non-cumulative"} · ${p.frequency ?? ""}`} />
            <Stat label="Issuer common" value={(p.issuer_asset_id as string) ?? "unlinked"} />
            <Stat label="Offering size" value={fmt.usd(p.size as number)} sub="USD face" />
          </>) : (<>
            <Stat label="Discount" value={fmt.pct(p.discount as number)} sub="percent vs NAV" />
            <Stat label="Dist. rate (price)" value={fmt.pct(p.distribution_rate_price as number)} />
            <Stat label="Leverage" value={fmt.pct(p.leverage_ratio as number)} sub="% of assets" />
            <Stat label="z-score 1y" value={fmt.num(p.z_score_1y as number)} />
            <Stat label="UNII / share" value={fmt.num(p.unii_per_share as number, 3)} />
            <Stat label="Expense ratio" value={fmt.pct(p.expense_ratio as number)} />
          </>)}
        </div>
      )}
      {p?.description && <p className="text-xs leading-relaxed text-fg-muted">{String(p.description)}</p>}
      <Panel title="Price, 1 year" sub={kind === "cef" ? "Price and NAV (daily, splits basis)" : "Traded price (splits basis)"}>
        {px.loading ? <Loading /> : <TimeChart data={toRows(series)} lines={Object.keys(series).map((k) => ({ key: k, label: k }))} height={200} />}
        {kind === "cef" && <TimeChart data={toRows({ discount: disc })} lines={[{ key: "discount", label: "discount %" }]} height={120} refLines={[{ y: 0, label: "par to NAV" }]} />}
        <Caveats notes={px.notes} />
      </Panel>
      <Panel title="Distributions" sub="Ex-date, per-payment amount (asset currency), TTM yield %">
        <DataTable rows={(id && divs.data?.results?.[id]) || []} rowKey={(r) => r.date} maxHeight="200px" cols={[
          { key: "d", label: "Ex-date", value: (r) => r.date },
          { key: "a", label: "Amount", value: (r) => r.amount, render: (r) => fmt.num(r.amount, 4), align: "right" },
          { key: "y", label: "TTM yield", value: (r) => r.yield, render: (r) => fmt.pct(r.yield), align: "right" },
          { key: "p", label: "Pay date", value: (r) => r.pay_date ?? "", render: (r) => r.pay_date ?? "—" },
        ]} />
        <Caveats notes={divs.notes} />
      </Panel>
      {kind === "preferred" && (
        <Panel title="Who holds it" sub={ex ? `${ex.count} holders as of ${ex.as_of} · USD · value_usd is snapshot value` : ""}>
          {exp.loading ? <Loading /> : (
            <DataTable rows={ex?.holders ?? []} rowKey={(r) => r.holder} maxHeight="220px" cols={[
              { key: "h", label: "Holder", value: (r) => r.holder, render: (r) => <span>{r.holder} <span className="text-fg-dim">{r.name}</span></span> },
              { key: "w", label: "Weight", value: (r) => r.weight_pct, render: (r) => fmt.pct(r.weight_pct, 3), align: "right" },
              { key: "v", label: "Value", value: (r) => r.value_usd, render: (r) => fmt.usd(r.value_usd), align: "right" },
              { key: "s", label: "Shares", value: (r) => r.shares, render: (r) => fmt.int(r.shares), align: "right" },
            ]} />
          )}
          <Caveats notes={exp.notes} />
        </Panel>
      )}
      <div className="text-2xs text-fg-dim">Source: <Badge tone={prof.source === "live" ? "up" : "warn"}>{prof.source ?? "…"}</Badge></div>
    </Drawer>
  );
}
