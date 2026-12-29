/**
 * Typed response shapes for the FinKit endpoints this platform uses.
 * Field names mirror finkit/financial_data/reference/endpoints/*.md exactly.
 * UNITS are written next to each field because they differ by endpoint.
 */
import type {
  CefCategory, CefDistributionFrequency, CefExchange, EtfChangeReason, ImbalanceSide,
  PreferredConvertible, PreferredExchange, PreferredFrequency, PreferredSecurityType,
  Sector, Industry, AuctionType,
} from "./enums";

/** `TICKER:EXCHANGE`, only ever obtained from /v1/assets/search or a screener. */
export type AssetId = string;
export type ISODate = string; // YYYY-MM-DD
export type ISOTime = string; // UTC with ms

export interface Envelope<T> {
  results: T;
  /** Partial-result explanation. Always surface it. */
  notes?: string;
  coverage?: Coverage;
  count?: number;
}

export interface Coverage {
  history_start?: string;
  history?: string;
  delay?: string;
  session?: string;
  frequencies?: Record<string, { max_span: string; max_limit: number; default_limit: number }>;
  [k: string]: unknown;
}

// ---- discovery -----------------------------------------------------------
export interface SearchMatch {
  asset_id: AssetId; name: string; asset_type: string; exchange: string;
  currency: string; description?: string; matched?: "cusip" | "isin" | "figi";
}
export interface SearchResult { query: string; matches: SearchMatch[] }

export interface ProfileBase {
  asset_id: AssetId; symbol: string; exchange: string; name: string; asset_type: string;
  country: string | null; listing_currency: string; size: number | null; description?: string;
  cusip?: string; isin?: string; figi?: string;
}
export type PreferredProfile = ProfileBase & Partial<Omit<PreferredRow, keyof ProfileBase>> & { asset_type: "preferred" };
export type CefProfile = ProfileBase & Partial<Omit<CefRow, keyof ProfileBase>> & { asset_type: "cef" };
export interface StockProfile extends ProfileBase { asset_type: "stock"; sector?: Sector; industry?: Industry; reporting_currency?: string }
export type Profile = ProfileBase & Record<string, unknown>;

// ---- screeners -----------------------------------------------------------
/** /v1/screen/preferreds row. Yields are PERCENTS (6.625 = 6.625%). par_value and size are USD. */
export interface PreferredRow {
  name: string; symbol: string; asset_id: AssetId; issuer_asset_id: AssetId | null;
  par_value: number | null; nominal_yield: number | null; current_yield: number | null;
  frequency: PreferredFrequency | null; ipo_date: ISODate | null; call_date: ISODate | null;
  maturity_date: ISODate | null; next_ex_date: ISODate | null;
  security_type: PreferredSecurityType | null; convertible: PreferredConvertible | null;
  cumulative: boolean | null; us_issuer: boolean | null; offering_shares: number | null;
  moodys_rating: string | null; sp_rating: string | null; exchange: PreferredExchange;
  country: string | null; listing_currency: string; size: number | null;
  sector: Sector | null; industry: Industry | null;
}

/** /v1/screen/cefs row. discount, distribution rates, expense, leverage are PERCENTS (-8 = 8% discount). */
export interface CefRow {
  name: string; symbol: string; asset_id: AssetId; exchange: CefExchange; country: string | null;
  category: CefCategory | null; strategy: string | null; sponsor: string | null;
  distribution_frequency: CefDistributionFrequency | null;
  is_leveraged: boolean | null; is_managed_distribution: boolean | null; is_term: boolean | null;
  discount: number | null; nav: number | null; price?: number | null;
  distribution_rate_price: number | null; distribution_rate_nav: number | null;
  distribution_amount: number | null; current_distribution: number | null;
  expense_ratio: number | null; leverage_ratio: number | null; aum_usd: number | null;
  unii_per_share: number | null; z_score_1y: number | null; size: number | null;
  nav_as_of: ISODate | null; distribution_date: ISODate | null; inception_date: ISODate | null;
}

// ---- market data ---------------------------------------------------------
export interface PriceBar {
  price: number; open?: number; high?: number; low?: number; volume?: number; vwap?: number;
  /** CEF daily only. */ nav?: number | null;
  /** CEF daily only. PERCENT vs NAV, negative = discount. Not dividend-scaled. */ discount?: number | null;
}
/** asset_id -> "YYYY-MM-DD" (or "YYYY-MM-DD HH:MM" UTC intraday) -> bar */
export type PriceHistory = Record<AssetId, Record<string, PriceBar>>;

export interface QuoteRow {
  /** Bucket end (non-tick frequencies only). */ bar_ts?: ISOTime;
  /** When this NBBO actually printed. ts << bar_ts means carry-forward on a quiet name. */ ts: ISOTime;
  participant_ts?: ISOTime;
  bid: number | null; bid_size: number | null; bid_exchange?: number; bid_mic?: string; bid_venue?: string;
  ask: number | null; ask_size: number | null; ask_exchange?: number; ask_mic?: string; ask_venue?: string;
  mid: number | null; spread: number | null;
  conditions?: number[]; indicators?: number[]; sequence?: number; tape?: number;
}

export type VenueType = "exchange" | "trf" | string;
export interface TradeRow {
  ts: ISOTime; participant_ts?: ISOTime; trf_ts?: ISOTime | null;
  price: number; size: number; exchange: number; mic: string | null; venue: string | null;
  venue_type: VenueType; trf_id: number | null; trf: string | null; trf_mic: string | null;
  conditions: number[]; id: string; tape: number; sequence?: number;
}

/** Final print of each auction session. matched_shares === 0 → auction did not pair. */
export interface ImbalanceRow {
  date: ISODate; session: "open" | "close" | string;
  imbalance_shares: number; matched_shares: number; clearing_price: number | null; side: ImbalanceSide;
}

// ---- funds ---------------------------------------------------------------
export interface FlowDay {
  date: ISODate;
  /** USD; positive = inflow. 0 is a REAL zero. */ flow: number | null;
  nav: number | null; shares_outstanding: number | null;
  /** Unpublished trading day: values null, never treat as 0. */ missing?: boolean;
}
export interface FlowResult {
  start_date: ISODate; end_date: ISODate; days: number; missing_days: number;
  total_flow: number; flows: FlowDay[];
}

export interface EtfHolding {
  rank: number; ticker: string | null; name: string; weight_pct: number; shares: number | null;
  market_value: number | null; asset_class?: string; security_type?: string; exchange?: string;
  country?: string; currency?: string; isin?: string; cusip?: string; figi?: string; sedol?: string;
  asset_id?: AssetId;
}
export interface EtfHoldingsResult {
  effective_date?: ISODate; processed_date?: ISODate; holdings_count: number;
  weight_sum_pct: number; holdings: EtfHolding[]; snapshot?: "latest_only";
}

export interface EtfChangeRow extends EtfHolding {
  reason: EtfChangeReason | null; reason_date?: ISODate; reason_detail?: string;
}
export interface EtfChangesResult {
  start: { effective_date: ISODate; processed_date: ISODate; holdings_count: number };
  end: { effective_date: ISODate; processed_date: ISODate; holdings_count: number };
  added_count: number; dropped_count: number;
  added: EtfChangeRow[]; dropped: EtfChangeRow[];
  identifier_changes: { from: Partial<EtfHolding>; to: Partial<EtfHolding> }[];
}

export interface ExposureHolder {
  holder: string; asset_id?: AssetId; name?: string; shares: number; weight_pct: number;
  value_usd: number; aum_usd?: number; effective_date?: ISODate;
}
export interface ExposureResult { as_of: ISODate; currency: "USD"; count: number; holders: ExposureHolder[] }

export interface EtfAllocationResult {
  holdings?: EtfHolding[]; sectors?: Record<string, number>; regions?: Record<string, number>;
}

export interface CefHolding {
  ticker: string | null; name?: string; cusip?: string; isin?: string; asset_id?: AssetId;
  shares: number | null; value_usd: number;
  /** Percent of NAV; can sum >100 under leverage. */ weight_pct: number;
  asset_category?: string; debt?: Record<string, unknown>; derivative?: Record<string, unknown>;
}
export interface CefHoldingsResult {
  asset_id: AssetId; form: "NPORT-P"; ticker: string; cik?: string;
  as_of: ISODate; filed: ISODate; net_assets: number; total_assets?: number; total_liabilities?: number;
  /** Bank borrowings due within one year (live NPORT field). */ bank_borrow_1y?: number;
  accession?: string; fiscal_year_end?: ISODate; holdings_count?: number;
  borrowings?: number; preferred_liquidation?: number; holdings: CefHolding[];
}

export interface DividendRow {
  /** Ex-date. */ date: ISODate;
  /** Per payment, split-adjusted, asset currency. */ amount: number;
  /** Annualised TTM yield, PERCENT. Null on preferreds without coverage. */ yield: number | null;
  record_date?: ISODate; pay_date?: ISODate;
}

/** /v1/stocks/stats: percentages are PERCENTS here (27.62 = 27.62%), monetary in asset currency. */
export interface StockStats {
  currency?: string; market_cap?: number; pe_ratio?: number; dividend_yield?: number | null;
  payout_ratio?: number | null; gross_margin?: number; operating_margin?: number; net_margin?: number;
  roa?: number; roe?: number; beta?: number; [k: string]: unknown;
}

// ---- stream --------------------------------------------------------------
export interface StreamTrade extends TradeRow { type: "trade"; asset_id: AssetId }
export interface StreamQuote extends QuoteRow { type: "quote"; asset_id: AssetId }
export interface StreamImbalance {
  type: "imbalance"; asset_id: AssetId; ts: ISOTime; auction: AuctionType; auction_time: string;
  imbalance_shares: number; side: ImbalanceSide; matched_shares: number; clearing_price: number | null;
  exchange?: number; mic?: string; venue?: string; sequence?: number;
}
export type StreamEvent = StreamTrade | StreamQuote | StreamImbalance;
