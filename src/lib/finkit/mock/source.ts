/**
 * MockFinKitSource: same interface, same request validation, same envelope
 * (`results` + `notes` + `coverage`) as live. Notes are emitted for the same
 * situations FinKit documents, so the UI's caveat handling is exercised offline.
 */
import { validateRequest, type EndpointPath, type RequestOf } from "../schemas";
import type { FinKitSource } from "../client";
import type { Envelope, PriceBar, QuoteRow, TradeRow, ImbalanceRow, FlowDay, EtfHolding } from "../types";
import { DAYS, factors, indexOfDate, seriesFor } from "./market";
import { rngFor, businessDays } from "./rng";
import { MOCK_AS_OF, MOCK_CEFS, MOCK_ETFS, MOCK_ISSUERS, MOCK_PREFERREDS, etfId } from "./universe";

type Row = Record<string, unknown>;
type Filter = { field: string; value?: unknown; min?: number | string; max?: number | string };

function applyFilters<T extends Row>(rows: T[], filters: Filter[]): T[] {
  return rows.filter((r) =>
    filters.every((f) => {
      const v = r[f.field];
      if ("value" in f && f.value !== undefined) {
        return Array.isArray(f.value) ? f.value.includes(v) : v === f.value;
      }
      if (v === null || v === undefined) return false;
      if (f.min !== undefined && (v as number | string) < f.min) return false;
      if (f.max !== undefined && (v as number | string) > f.max) return false;
      return true;
    }),
  );
}
function sortRows<T extends Row>(rows: T[], by: string, desc: boolean): T[] {
  return [...rows].sort((a, b) => {
    const x = a[by] as number | string | null, y = b[by] as number | string | null;
    if (x === null || x === undefined) return 1;
    if (y === null || y === undefined) return -1;
    return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1);
  });
}
const strip = <T extends Row>(r: T) => Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith("_")));

const ALL_IDS = () => [
  ...MOCK_PREFERREDS.map((p) => p.asset_id),
  ...MOCK_ISSUERS.map((i) => `${i.ticker}:${i.exchange}`),
  ...MOCK_CEFS.map((c) => c.asset_id),
  ...MOCK_ETFS.map(etfId),
];

function typeOf(id: string): "preferred" | "stock" | "cef" | "etf" | null {
  if (MOCK_PREFERREDS.some((p) => p.asset_id === id)) return "preferred";
  if (MOCK_ISSUERS.some((i) => `${i.ticker}:${i.exchange}` === id)) return "stock";
  if (MOCK_CEFS.some((c) => c.asset_id === id)) return "cef";
  if (MOCK_ETFS.some((e) => etfId(e) === id)) return "etf";
  return null;
}

export class MockFinKitSource implements FinKitSource {
  readonly mode = "mock" as const;

  async call<P extends EndpointPath>(path: P, body: RequestOf<P>): Promise<Envelope<unknown>> {
    const req = validateRequest(path, body) as Row;
    const notes: string[] = [];
    const ret = (results: unknown, extra: Partial<Envelope<unknown>> = {}): Envelope<unknown> => ({
      results, ...(notes.length ? { notes: notes.join("\n") + "\n" } : {}), ...extra,
    });
    const unknown = (ids: string[]) => ids.filter((id) => !typeOf(id)).forEach((id) => notes.push(`No data for ${id} in our database.`));

    switch (path) {
      case "/v1/assets/search": {
        const qs = req.queries as string[];
        return ret(qs.map((q) => {
          const ql = q.toLowerCase();
          const matches = ALL_IDS().filter((id) => {
            const name = this.nameOf(id).toLowerCase();
            return id.toLowerCase().startsWith(ql) || name.includes(ql);
          }).slice(0, 5).map((id) => ({
            asset_id: id, name: this.nameOf(id), asset_type: typeOf(id)!, exchange: id.split(":")[1], currency: "USD",
            description: `Synthetic demo asset ${id}.`,
          }));
          return { query: q, matches };
        }));
      }
      case "/v1/assets/profile": {
        const ids = req.asset_ids as string[];
        unknown(ids);
        const out: Record<string, Row> = {};
        for (const id of ids) {
          const t = typeOf(id);
          if (!t) continue;
          const base = { asset_id: id, symbol: id.split(":")[0], exchange: id.split(":")[1], name: this.nameOf(id), asset_type: t, country: "US", listing_currency: "USD", description: `Synthetic demo ${t} used in offline mode.` };
          if (t === "preferred") out[id] = { ...base, ...strip(MOCK_PREFERREDS.find((p) => p.asset_id === id)! as unknown as Row) };
          else if (t === "cef") out[id] = { ...base, ...strip(MOCK_CEFS.find((c) => c.asset_id === id)! as unknown as Row) };
          else if (t === "stock") { const i = MOCK_ISSUERS.find((x) => `${x.ticker}:${x.exchange}` === id)!; out[id] = { ...base, size: i.mcapUsd, sector: i.sector, industry: i.industry, reporting_currency: "USD" }; }
          else { const e = MOCK_ETFS.find((x) => etfId(x) === id)!; out[id] = { ...base, size: e.aum, categories: e.categories, aum_usd: e.aum, expense_ratio: 0.45 }; }
        }
        return ret(out);
      }
      case "/v1/screen/preferreds": {
        const rows = sortRows(applyFilters(MOCK_PREFERREDS as unknown as Row[], req.filters as Filter[]), (req.sort_by as string) ?? "current_yield", (req.sort_desc as boolean) ?? true);
        const lim = (req.limit as number) ?? 25;
        return ret(rows.slice(0, lim).map(strip), { count: Math.min(lim, rows.length) });
      }
      case "/v1/screen/cefs": {
        const rows = sortRows(applyFilters(MOCK_CEFS as unknown as Row[], req.filters as Filter[]), (req.sort_by as string) ?? "discount", (req.sort_desc as boolean) ?? false);
        const lim = (req.limit as number) ?? 25;
        return ret(rows.slice(0, lim).map(strip), { count: Math.min(lim, rows.length) });
      }
      case "/v1/prices/historical": {
        const out: Record<string, Record<string, PriceBar>> = {};
        for (const q of req.queries as Row[]) {
          const id = q.asset_id as string;
          const s = seriesFor(id);
          if (!s) { notes.push(`No data for ${id} in our database.`); continue; }
          if (q.frequency && q.frequency !== "d") { out[id] = mockIntradayBars(id, s.price, q.start as string, (q.end_date as string) || undefined, q.frequency as string); continue; }
          const i0 = indexOfDate(q.start as string);
          const i1 = q.end_date ? Math.min(DAYS.length - 1, indexOfDate(q.end_date as string)) : DAYS.length - 1;
          const adj = q.adjust === "dividends";
          // total-return factor: earlier bars scaled by Π(1 − div/prior close)
          const factor = new Array(DAYS.length).fill(1);
          if (adj) {
            let f = 1;
            for (let i = i1; i >= i0; i--) {
              factor[i] = f;
              if (s.div[i] > 0 && i > 0) f *= 1 - s.div[i] / s.price[i - 1];
            }
          }
          const isCef = typeOf(id) === "cef";
          if (q.include_nav && !isCef) notes.push(`${id}: NAV does not apply (not a closed-end fund).`);
          const bars: Record<string, PriceBar> = {};
          for (let i = i0; i <= i1; i++) {
            const b: PriceBar = { price: +(s.price[i] * factor[i]).toFixed(4) };
            if (q.include_volume) b.volume = s.volume[i];
            if (q.include_vwap) b.vwap = +(s.price[i] * factor[i] * (1 + (rngFor(id + i).r() - 0.5) * 0.002)).toFixed(4);
            if (q.include_ohl) { const p = b.price; b.open = +(p * 0.999).toFixed(4); b.high = +(p * 1.004).toFixed(4); b.low = +(p * 0.996).toFixed(4); }
            if (q.include_nav && isCef && s.nav) {
              b.nav = +(s.nav[i] * factor[i]).toFixed(4);
              b.discount = +((s.price[i] / s.nav[i] - 1) * 100).toFixed(3);
            }
            bars[DAYS[i]] = b;
          }
          out[id] = bars;
        }
        return ret(out);
      }
      case "/v1/quotes/historical": {
        const out: Record<string, QuoteRow[]> = {};
        for (const q of req.queries as Row[]) {
          const id = q.asset_id as string;
          const s = seriesFor(id);
          if (!s) { notes.push(`No data for ${id} in our database.`); continue; }
          out[id] = mockQuotes(id, s.price, q.start as string, (q.end as string) ?? MOCK_AS_OF + "T21:00:00Z", (q.frequency as string) ?? "tick", (q.limit as number) ?? 500, notes);
        }
        return ret(out, { coverage: { history_start: "2003-09-10T00:00:00Z", delay: "mock", session: "RTH 09:30-16:00 America/New_York" } });
      }
      case "/v1/trades/historical": {
        const out: Record<string, TradeRow[]> = {};
        for (const q of req.queries as Row[]) {
          const id = q.asset_id as string;
          const s = seriesFor(id);
          if (!s) { notes.push(`No data for ${id} in our database.`); continue; }
          out[id] = mockTrades(id, s.price, q.start as string, (q.limit as number) ?? 1000);
        }
        return ret(out, { coverage: { history_start: "2003-09-10T00:00:00Z", delay: "mock", max_span: "1d", max_limit: 5000 } });
      }
      case "/v1/auctions/imbalance": {
        const out: Record<string, ImbalanceRow[]> = {};
        for (const id of req.asset_ids as string[]) {
          const t = typeOf(id);
          if (t !== "preferred" && t !== "cef") { notes.push(`${id}: auction imbalance covers listed US preferreds and closed-end funds only.`); continue; }
          const s = seriesFor(id)!;
          const g = rngFor("imb-" + id + req.is_open);
          const i0 = indexOfDate(req.start as string), i1 = req.end ? indexOfDate(req.end as string) : DAYS.length - 1;
          const rows: ImbalanceRow[] = [];
          for (let i = i0; i <= Math.min(i1, DAYS.length - 1); i++) {
            const unpaired = g.r() < (req.is_open ? 0.18 : 0.07);
            const side = g.r() < 0.48 ? "buy" : g.r() < 0.92 ? "sell" : "none";
            const base = s.volume[i] * (req.is_open ? 0.04 : 0.12);
            const rebalanceSpike = DAYS[i].endsWith("-28") || DAYS[i].endsWith("-29") || DAYS[i].endsWith("-30") ? 3.5 : 1;
            rows.push({
              date: DAYS[i], session: req.is_open ? "open" : "close",
              matched_shares: unpaired ? 0 : Math.round(base * (0.5 + g.r())),
              imbalance_shares: side === "none" ? 0 : Math.round(base * rebalanceSpike * Math.abs(g.fat(0.04, 4, 0)) * 0.6),
              clearing_price: unpaired ? null : +((req.is_open ? s.price[Math.max(0, i - 1)] : s.price[i]) * (1 + (side === "buy" ? 1 : -1) * g.r() * (req.is_open ? 0.009 : 0.004))).toFixed(3),
              side: side as ImbalanceRow["side"],
            });
          }
          out[id] = rows;
        }
        return ret(out);
      }
      case "/v1/assets/exposure": {
        const out: Record<string, Row> = {};
        for (const id of req.asset_ids as string[]) {
          const p = MOCK_PREFERREDS.find((x) => x.asset_id === id);
          const i = MOCK_ISSUERS.find((x) => `${x.ticker}:${x.exchange}` === id);
          if (!p && !i) { notes.push(`No data for ${id} in our database.`); continue; }
          const g = rngFor("exp-" + id);
          const s = seriesFor(id)!;
          const last = s.price[s.price.length - 1];
          const holders = MOCK_ETFS.filter((e) => (p ? e.categories.includes("fixed_income" as never) && e.ticker.startsWith("P") || e.ticker === "FPAX" : e.ticker === "BRDX"))
            .map((e) => {
              const val = (p ? (p.size ?? 1e8) * (0.02 + g.r() * 0.12) : i!.mcapUsd * 0.03) * (e.ticker === "PFDX" ? 2 : 1);
              return { holder: e.ticker, asset_id: etfId(e), name: e.name, shares: Math.round(val / last), weight_pct: +(val / e.aum * 100).toFixed(4), value_usd: Math.round(val), aum_usd: e.aum, effective_date: MOCK_AS_OF };
            }).sort((a, b) => b.value_usd - a.value_usd);
          out[id] = { as_of: MOCK_AS_OF, currency: "USD", count: holders.length, holders };
        }
        return ret(out);
      }
      case "/v1/etfs/holdings": {
        const out: Record<string, Row> = {};
        for (const q of req.queries as Row[]) {
          const id = q.asset_id as string;
          const e = MOCK_ETFS.find((x) => etfId(x) === id);
          if (!e) { notes.push(`No data for ${id} in our database.`); continue; }
          const holdings = this.etfHoldings(e.ticker, (q.date as string) ?? MOCK_AS_OF).slice(0, (q.limit as number) ?? 100);
          const lag = e.ticker === "FPAX" ? 23 : 1; // simulate a late-reporting issuer
          const eff = DAYS[Math.max(0, indexOfDate((q.date as string) ?? MOCK_AS_OF) - lag)];
          const key = out[id] ? `${id}@${eff}` : id;
          out[key] = { effective_date: eff, processed_date: (q.date as string) ?? MOCK_AS_OF, holdings_count: holdings.length, weight_sum_pct: +holdings.reduce((a, h) => a + h.weight_pct, 0).toFixed(3), holdings };
        }
        return ret(out);
      }
      case "/v1/etfs/changes": {
        const out: Record<string, Row> = {};
        for (const q of req.queries as Row[]) {
          const id = q.asset_id as string;
          const e = MOCK_ETFS.find((x) => etfId(x) === id);
          if (!e) { notes.push(`No data for ${id} in our database.`); continue; }
          const g = rngFor("chg-" + id + q.start_date);
          const h = this.etfHoldings(e.ticker, MOCK_AS_OF);
          const dropped = h.slice(-3).map((x, k) => ({ ...x, reason: (["redeemed", "matured", "fund_removed"] as const)[k], reason_date: DAYS[DAYS.length - 10 - k * 7] }));
          const added = h.slice(0, 2).map((x) => ({ ...x, reason: g.r() < 0.5 ? "new_listing" : "fund_added" }));
          out[id] = {
            start: { effective_date: q.start_date, processed_date: q.start_date, holdings_count: h.length },
            end: { effective_date: q.end_date ?? MOCK_AS_OF, processed_date: q.end_date ?? MOCK_AS_OF, holdings_count: h.length },
            added_count: added.length, dropped_count: dropped.length, added, dropped,
            identifier_changes: [{ from: { ticker: h[3]?.ticker, cusip: "000000AA1" }, to: { ticker: h[3]?.ticker, cusip: "000000AB9" } }],
          };
        }
        return ret(out);
      }
      case "/v1/etfs/flows": {
        const out: Record<string, Row> = {};
        for (const q of req.queries as Row[]) {
          const id = q.asset_id as string;
          const e = MOCK_ETFS.find((x) => etfId(x) === id);
          if (!e) { notes.push(`No data for ${id} in our database.`); continue; }
          const end = (q.end_date as string) ?? MOCK_AS_OF;
          const start = (q.start_date as string) ?? DAYS[Math.max(0, indexOfDate(end) - 252)];
          const g = rngFor("flow-" + id);
          const s = seriesFor(id)!;
          let shares = e.aum / s.price[s.price.length - 1];
          const flows: FlowDay[] = businessDays(start, end).map((d) => {
            if (g.r() < 0.03) return { date: d, flow: null, nav: null, shares_outstanding: null, missing: true };
            const zero = g.r() < 0.35;
            const px = s.price[Math.min(DAYS.length - 1, indexOfDate(d))];
            const f = zero ? 0 : g.fat(0.03, 4, -0.3) * e.aum * 0.0012;
            shares += f / px;
            return { date: d, flow: Math.round(f), nav: +px.toFixed(3), shares_outstanding: Math.round(shares) };
          });
          const withData = flows.filter((f) => !f.missing);
          out[id] = { start_date: start, end_date: end, days: withData.length, missing_days: flows.length - withData.length, total_flow: withData.reduce((a, f) => a + (f.flow ?? 0), 0), flows };
        }
        return ret(out);
      }
      case "/v1/etfs/allocation": {
        const out: Record<string, Row> = {};
        for (const id of req.asset_ids as string[]) {
          const e = MOCK_ETFS.find((x) => etfId(x) === id);
          if (!e) { notes.push(`No data for ${id} in our database.`); continue; }
          const h = this.etfHoldings(e.ticker, MOCK_AS_OF);
          const sectors: Record<string, number> = {};
          for (const x of h) {
            const p = MOCK_PREFERREDS.find((pp) => pp.asset_id === x.asset_id);
            const k = p?.sector ?? "other"; sectors[k] = +((sectors[k] ?? 0) + x.weight_pct).toFixed(3);
          }
          out[id] = { holdings: h, sectors, regions: { "United States": 98.7, Other: 1.3 } };
        }
        return ret(out);
      }
      case "/v1/cefs/holdings": {
        const out: Record<string, Row> = {};
        for (const id of req.asset_ids as string[]) {
          const c = MOCK_CEFS.find((x) => x.asset_id === id);
          if (!c) { notes.push(`${id}: not a closed-end fund with an NPORT-P report.`); continue; }
          const g = rngFor("nport-" + id);
          const n = 12;
          const holdings = Array.from({ length: n }, (_, k) => {
            const p = MOCK_PREFERREDS[(k * 3 + c.symbol.length) % MOCK_PREFERREDS.length];
            const w = +(((c._totalAssets / c._netAssets) * 100) / n * (0.6 + g.r() * 0.8)).toFixed(3);
            return { ticker: p.symbol, name: p.name, asset_id: p.asset_id, cusip: null, shares: Math.round(c._netAssets * w / 100 / 24), value_usd: Math.round(c._netAssets * w / 100), weight_pct: w, asset_category: c.category === "preferreds" ? "EP" : "DBT" };
          });
          out[id] = {
            asset_id: id, form: "NPORT-P", ticker: c.symbol, cik: "0000000000", as_of: "2026-09-30", filed: "2026-11-27",
            net_assets: Math.round(c._netAssets), total_assets: Math.round(c._totalAssets),
            bank_borrow_1y: Math.round(c._debt),
            total_liabilities: Math.round(c._debt + c._totalAssets * 0.004),
            holdings,
          };
        }
        return ret(out);
      }
      case "/v1/corporate-actions/dividends": {
        const out: Record<string, Row[]> = {};
        for (const id of req.asset_ids as string[]) {
          const s = seriesFor(id);
          if (!s) { notes.push(`No data for ${id} in our database.`); continue; }
          const rows: Row[] = [];
          for (let i = DAYS.length - 1; i >= 0; i--) {
            if (s.div[i] > 0) {
              const ttm = s.div.slice(Math.max(0, i - 252), i + 1).reduce((a, b) => a + b, 0);
              rows.push({ date: DAYS[i], amount: s.div[i], yield: +(ttm / s.price[i] * 100).toFixed(3) });
            }
          }
          out[id] = rows;
        }
        return ret(out);
      }
      case "/v1/stocks/stats": {
        const out: Record<string, Row> = {};
        for (const id of req.asset_ids as string[]) {
          const i = MOCK_ISSUERS.find((x) => `${x.ticker}:${x.exchange}` === id);
          if (!i) { notes.push(typeOf(id) ? `Stats only for stocks (${id} is ${typeOf(id)}).` : `No data for ${id} in our database.`); continue; }
          out[id] = { currency: "USD", market_cap: i.mcapUsd, dividend_yield: i.divYield, payout_ratio: 35 + i.divYield * 6, net_margin: 18.4, roe: 11.2, beta: i.vol / 0.25 };
        }
        return ret(out);
      }
      default:
        notes.push(`${path}: not implemented in mock mode (live FinKit only).`);
        return ret({});
    }
  }

  nameOf(id: string): string {
    return (
      MOCK_PREFERREDS.find((p) => p.asset_id === id)?.name ??
      MOCK_ISSUERS.find((i) => `${i.ticker}:${i.exchange}` === id)?.name ??
      MOCK_CEFS.find((c) => c.asset_id === id)?.name ??
      MOCK_ETFS.find((e) => etfId(e) === id)?.name ?? id
    );
  }

  private etfHoldings(ticker: string, _date: string): EtfHolding[] {
    if (!ticker.startsWith("P") && ticker !== "FPAX") return [];
    const total = MOCK_PREFERREDS.reduce((a, p) => a + (p.size ?? 0), 0);
    return [...MOCK_PREFERREDS]
      .sort((a, b) => (b.size ?? 0) - (a.size ?? 0))
      .map((p, k) => ({
        rank: k + 1, ticker: p.symbol, name: p.name, weight_pct: +(((p.size ?? 0) / total) * 100 * (ticker === "FPAX" ? 1.01 : 0.995)).toFixed(4),
        shares: Math.round((p.size ?? 0) * 0.08 / 25), market_value: Math.round((p.size ?? 0) * 0.08), asset_class: "Equity", security_type: "Preferred",
        exchange: p.exchange, country: "US", currency: "USD", asset_id: p.asset_id,
      }));
  }
}

function mockQuotes(id: string, px: number[], start: string, end: string, freq: string, limit: number, notes: string[]): QuoteRow[] {
  const g = rngFor("q-" + id + start + freq);
  const last = px[px.length - 1];
  const tickSize = 0.01;
  const typical = Math.max(tickSize, last * (id.includes("-") ? 0.0018 : 0.0006));
  const stepMin = freq === "1min" ? 1 : freq === "5min" ? 5 : freq === "15min" ? 15 : freq === "1hour" ? 60 : freq === "d" ? 390 : 0.25;
  const rows: QuoteRow[] = [];
  const t0 = new Date(start).getTime();
  const t1 = new Date(end).getTime();
  let t = t0;
  let mid = last;
  while (t <= t1 && rows.length < limit) {
    const d = new Date(t);
    const ny = nyParts(d);
    const mins = ny.h * 60 + ny.m;
    if (ny.wd === "Sat" || ny.wd === "Sun" || mins < 9 * 60 + 30 || mins > 16 * 60) { t += stepMin * 60_000; continue; }
    const intraday = (mins - (9 * 60 + 30)) / 390; // 0..1 across the NY regular session
    const uShape = 1 + 1.8 * Math.pow(1 - Math.min(1, intraday * 4), 2) + 0.5 * Math.pow(Math.max(0, intraday - 0.9) * 10, 2);
    const spreadTicks = Math.max(1, Math.round((typical * uShape * (0.6 + g.r() * 0.9) * (g.r() < 0.04 ? 4 : 1)) / tickSize));
    const spread = +(spreadTicks * tickSize).toFixed(2);
    mid += g.normal() * typical * 0.3;
    const bid = +(mid - spread / 2).toFixed(2), ask = +(bid + spread).toFixed(2);
    const staleMs = id.includes("-") && g.r() < 0.35 ? Math.round(g.r() * stepMin * 60_000 * 3) : Math.round(g.r() * 1500);
    rows.push({
      ...(freq !== "tick" ? { bar_ts: d.toISOString() } : {}),
      ts: new Date(t - staleMs).toISOString(),
      bid, bid_size: 100 * (1 + Math.floor(g.r() * 30)), bid_mic: "XNYS", bid_venue: "NYSE",
      ask, ask_size: 100 * (1 + Math.floor(g.r() * 30)), ask_mic: g.r() < 0.5 ? "XNYS" : "ARCX", ask_venue: g.r() < 0.5 ? "NYSE" : "NYSE Arca",
      mid: +((bid + ask) / 2).toFixed(4), spread,
    });
    t += stepMin * 60_000;
  }
  if (rows.length >= limit) notes.push(`${id}: hit limit ${limit}; raise \`start\` past the last \`${freq === "tick" ? "ts" : "bar_ts"}\` for more.`);
  return rows;
}

const STEP_MIN: Record<string, number> = { "1min": 1, "5min": 5, "15min": 15, "30min": 30, "1hour": 60 };
/** Intraday bars (RTH, keys "YYYY-MM-DD HH:MM" UTC) that wander between consecutive daily closes. */
function mockIntradayBars(id: string, px: number[], start: string, end: string | undefined, freq: string): Record<string, PriceBar> {
  const step = STEP_MIN[freq] ?? 60;
  const i0 = indexOfDate(start.slice(0, 10)), i1 = end ? Math.min(DAYS.length - 1, indexOfDate(end.slice(0, 10))) : DAYS.length - 1;
  const out: Record<string, PriceBar> = {};
  for (let i = Math.max(1, i0); i <= i1; i++) {
    const g = rngFor(`intra-${id}-${DAYS[i]}-${freq}`);
    const open = px[i - 1], close = px[i];
    const n = Math.floor(390 / step);
    let noise = 0;
    for (let k = 1; k <= n; k++) {
      noise = noise * 0.8 + g.normal() * Math.abs(close) * 0.0012;
      const p = open + ((close - open) * k) / n + (k === n ? 0 : noise);
      // 09:30 ET → UTC: use the NY offset for that date
      const [Y, M, D] = DAYS[i].split("-").map(Number);
      const offsetMin = nyOffsetMinutes(new Date(`${DAYS[i]}T15:00:00Z`)); // UTC − NY, 300 in winter
      const t = new Date(Date.UTC(Y, M - 1, D, 9, 30) + offsetMin * 60_000 + k * step * 60_000);
      out[t.toISOString().slice(0, 16).replace("T", " ")] = { price: +p.toFixed(3) };
    }
  }
  return out;
}
/** Minutes NY is behind UTC on that date (300 in winter, 240 in summer). */
function nyOffsetMinutes(d: Date): number {
  const ny = nyParts(d);
  return ((d.getUTCHours() - ny.h + 24) % 24) * 60 + (d.getUTCMinutes() - ny.m);
}

const NYF = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false });
function nyParts(d: Date) {
  const p = NYF.formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "0";
  return { h: Number(g("hour")) % 24, m: Number(g("minute")), wd: g("weekday") };
}

const VENUES = [
  { mic: "XNYS", venue: "NYSE", venue_type: "exchange", w: 0.28 },
  { mic: "ARCX", venue: "NYSE Arca", venue_type: "exchange", w: 0.12 },
  { mic: "XNAS", venue: "Nasdaq", venue_type: "exchange", w: 0.1 },
  { mic: "BATS", venue: "Cboe BZX", venue_type: "exchange", w: 0.07 },
  { mic: "EDGX", venue: "Cboe EDGX", venue_type: "exchange", w: 0.05 },
  { mic: "IEXG", venue: "IEX", venue_type: "exchange", w: 0.03 },
  { mic: null, venue: "FINRA TRF Carteret", venue_type: "trf", trf: "FINRA/NYSE TRF", trf_mic: "XADF", w: 0.22 },
  { mic: null, venue: "FINRA TRF Chicago", venue_type: "trf", trf: "FINRA/Nasdaq TRF Chicago", trf_mic: "XADF", w: 0.13 },
];
function mockTrades(id: string, px: number[], start: string, limit: number): TradeRow[] {
  const g = rngFor("t-" + id + start);
  const last = px[px.length - 1];
  const day = start.slice(0, 10);
  const t0 = new Date(day + "T14:30:00Z").getTime();
  const n = Math.min(limit, id.includes("-") ? 220 : 2500);
  const out: TradeRow[] = [];
  for (let k = 0; k < n; k++) {
    let u = g.r(), v = VENUES[0];
    for (const x of VENUES) { if (u < x.w) { v = x; break; } u -= x.w; }
    const ts = new Date(t0 + Math.round((k / n) * 390 * 60_000 + g.r() * 30_000)).toISOString();
    out.push({
      ts, participant_ts: ts, price: +(last * (1 + g.normal() * 0.002)).toFixed(2),
      size: v.venue_type === "trf" && g.r() < 0.2 ? 100 * (5 + Math.floor(g.r() * 50)) : 100 * (1 + Math.floor(g.r() * 5)),
      exchange: VENUES.indexOf(v) + 1, mic: v.mic, venue: v.venue, venue_type: v.venue_type,
      trf_id: v.venue_type === "trf" ? 201 + VENUES.indexOf(v) : null, trf: (v as { trf?: string }).trf ?? null, trf_mic: (v as { trf_mic?: string }).trf_mic ?? null,
      conditions: g.r() < 0.1 ? [0, 37] : [0], id: `${k}`, tape: 1,
    });
  }
  return out;
}

/** Non-FinKit macro series (rates, CDS) used only in mock mode; see lib/benchmarks. */
export function mockMacro() {
  const F = factors();
  return DAYS.map((d, i) => ({ date: d, ust2y: +(F.rate10y[i] - 0.35 + (F.sofr[i] - 4.5) * 0.4).toFixed(3), ust10y: F.rate10y[i], ust30y: +(F.rate10y[i] + 0.3).toFixed(3), sofr: F.sofr[i], ig_oas: +(F.cds5y[i] * 1.3).toFixed(1), bbb_oas: +(F.cds5y[i] * 1.6).toFixed(1), bb_oas: +(F.cds5y[i] * 2.9).toFixed(1), hy_oas: +(F.cds5y[i] * 4.6 + 20).toFixed(1) }));
}
