/**
 * SYNTHETIC demo universe. Tickers and issuers are invented on purpose so mock
 * numbers can never be mistaken for a real security. Live mode replaces all of
 * this with the crawled FinKit universe.
 */
import type { CefCategory, PreferredFrequency, Sector, Industry } from "../enums";
import type { CefRow, PreferredRow } from "../types";
import { rngFor } from "./rng";

/**
 * Last day of synthetic history. Tests pin it (deterministic numbers); a running app rolls it
 * to the latest weekday so a long-lived demo always has "recent" data. PIV_MOCK_AS_OF overrides.
 */
function lastWeekday(d = new Date()): string {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  while (x.getUTCDay() === 0 || x.getUTCDay() === 6) x.setUTCDate(x.getUTCDate() - 1);
  return x.toISOString().slice(0, 10);
}
export const MOCK_AS_OF = process.env.PIV_MOCK_AS_OF ?? (process.env.VITEST ? "2026-12-16" : lastWeekday());
export const MOCK_HISTORY_START = (() => { const x = new Date(`${MOCK_AS_OF}T00:00:00Z`); x.setUTCFullYear(x.getUTCFullYear() - 3); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); })();

export interface MockIssuer {
  ticker: string; exchange: "NYSE" | "NASDAQ"; name: string; sector: Sector; industry: Industry;
  sp: string; moodys: string; vol: number; divYield: number; price: number; mcapUsd: number;
}

export const MOCK_ISSUERS: MockIssuer[] = [
  { ticker: "ATLB", exchange: "NYSE", name: "Atlas Bancorp", sector: "financial_services", industry: "banks_diversified" as Industry, sp: "BBB", moodys: "Baa2", vol: 0.26, divYield: 2.6, price: 48.2, mcapUsd: 310e9 },
  { ticker: "MERF", exchange: "NYSE", name: "Meridian Financial Group", sector: "financial_services", industry: "banks_diversified" as Industry, sp: "BBB+", moodys: "Baa1", vol: 0.24, divYield: 2.2, price: 212.4, mcapUsd: 560e9 },
  { ticker: "HRBK", exchange: "NYSE", name: "Harbor Regional Bank", sector: "financial_services", industry: "banks_regional" as Industry, sp: "BB+", moodys: "Ba1", vol: 0.34, divYield: 3.9, price: 21.7, mcapUsd: 18e9 },
  { ticker: "SNTL", exchange: "NYSE", name: "Sentinel Life & Annuity", sector: "financial_services", industry: "insurance_life", sp: "BBB-", moodys: "Baa3", vol: 0.29, divYield: 3.1, price: 77.9, mcapUsd: 42e9 },
  { ticker: "KSTL", exchange: "NYSE", name: "Keystone Re Holdings", sector: "financial_services", industry: "insurance_reinsurance" as Industry, sp: "BBB", moodys: "Baa2", vol: 0.27, divYield: 1.8, price: 132.0, mcapUsd: 21e9 },
  { ticker: "PRVU", exchange: "NYSE", name: "Prairie Valley Utilities", sector: "utilities", industry: "utilities_regulated_electric" as Industry, sp: "BBB", moodys: "Baa2", vol: 0.19, divYield: 4.1, price: 64.3, mcapUsd: 54e9 },
  { ticker: "CSTG", exchange: "NYSE", name: "Coastline Gas & Power", sector: "utilities", industry: "utilities_diversified" as Industry, sp: "BBB-", moodys: "Baa3", vol: 0.21, divYield: 4.6, price: 38.8, mcapUsd: 23e9 },
  { ticker: "MDRT", exchange: "NYSE", name: "Midrange Realty Trust", sector: "real_estate", industry: "reit_diversified" as Industry, sp: "BB", moodys: "Ba2", vol: 0.31, divYield: 6.8, price: 17.4, mcapUsd: 4.1e9 },
  { ticker: "SLVR", exchange: "NYSE", name: "Silverline Mortgage REIT", sector: "real_estate", industry: "reit_mortgage" as Industry, sp: "NR", moodys: "NR", vol: 0.38, divYield: 11.9, price: 9.6, mcapUsd: 2.2e9 },
  { ticker: "NVTL", exchange: "NASDAQ", name: "Novatel Communications", sector: "communication_services", industry: "telecom_services" as Industry, sp: "BB-", moodys: "Ba3", vol: 0.36, divYield: 5.2, price: 15.9, mcapUsd: 11e9 },
  { ticker: "TRMN", exchange: "NYSE", name: "Terminal Shipping Partners", sector: "industrials", industry: "marine_shipping" as Industry, sp: "B+", moodys: "B1", vol: 0.44, divYield: 7.5, price: 12.3, mcapUsd: 1.4e9 },
  { ticker: "GRDN", exchange: "NYSE", name: "Garden State Capital", sector: "financial_services", industry: "capital_markets" as Industry, sp: "BBB-", moodys: "Baa3", vol: 0.32, divYield: 2.9, price: 56.1, mcapUsd: 36e9 },
  { ticker: "PNXE", exchange: "NYSE", name: "Phoenix Midstream Energy", sector: "energy", industry: "oil_gas_midstream" as Industry, sp: "BB+", moodys: "Ba1", vol: 0.33, divYield: 6.1, price: 27.8, mcapUsd: 19e9 },
  { ticker: "ARGO", exchange: "NASDAQ", name: "Argonaut BDC Capital", sector: "financial_services", industry: "asset_management" as Industry, sp: "BBB-", moodys: "Baa3", vol: 0.25, divYield: 9.4, price: 19.2, mcapUsd: 3.6e9 },
];

type Coupon = "fixed" | "floating" | "fixed_to_float";
interface PrefSpec { suffix: string; coupon: Coupon; rate: number; callYear: number; type?: "Traditional" | "ETD" | "Trust"; freq?: PreferredFrequency; maturity?: string; size: number; cumulative?: boolean }

const PREF_SPECS: Record<string, PrefSpec[]> = {
  ATLB: [
    { suffix: "L", coupon: "fixed", rate: 7.25, callYear: 2013, size: 6.9e9, cumulative: false },
    { suffix: "K", coupon: "fixed", rate: 4.375, callYear: 2026, size: 1.1e9 },
    { suffix: "M", coupon: "fixed", rate: 4.125, callYear: 2026, size: 0.9e9 },
    { suffix: "Q", coupon: "fixed_to_float", rate: 5.875, callYear: 2028, size: 1.5e9 },
    { suffix: "E", coupon: "floating", rate: 4.0, callYear: 2011, size: 0.32e9 },
  ],
  MERF: [
    { suffix: "C", coupon: "fixed", rate: 4.55, callYear: 2026, size: 1.8e9 },
    { suffix: "D", coupon: "fixed", rate: 4.2, callYear: 2027, size: 1.5e9 },
    { suffix: "J", coupon: "fixed_to_float", rate: 6.0, callYear: 2029, size: 1.2e9 },
  ],
  HRBK: [
    { suffix: "A", coupon: "fixed_to_float", rate: 6.375, callYear: 2025, size: 0.5e9 },
    { suffix: "B", coupon: "fixed", rate: 5.7, callYear: 2027, size: 0.35e9 },
  ],
  SNTL: [
    { suffix: "A", coupon: "fixed", rate: 5.625, callYear: 2025, size: 0.6e9, type: "ETD", maturity: "2058-03-15", cumulative: true },
    { suffix: "B", coupon: "fixed", rate: 4.7, callYear: 2027, size: 0.45e9 },
  ],
  KSTL: [
    { suffix: "A", coupon: "fixed", rate: 5.125, callYear: 2026, size: 0.4e9 },
    { suffix: "B", coupon: "fixed_to_float", rate: 6.85, callYear: 2030, size: 0.3e9 },
  ],
  PRVU: [
    { suffix: "A", coupon: "fixed", rate: 5.0, callYear: 2027, size: 0.8e9, type: "ETD", maturity: "2079-06-01", cumulative: true },
    { suffix: "B", coupon: "fixed", rate: 4.5, callYear: 2028, size: 0.6e9, type: "ETD", maturity: "2080-09-01", cumulative: true },
  ],
  CSTG: [
    { suffix: "A", coupon: "fixed_to_float", rate: 5.65, callYear: 2027, size: 0.35e9, cumulative: true },
  ],
  MDRT: [
    { suffix: "C", coupon: "fixed", rate: 6.5, callYear: 2024, size: 0.2e9, cumulative: true },
    { suffix: "D", coupon: "fixed", rate: 6.125, callYear: 2026, size: 0.15e9, cumulative: true },
  ],
  SLVR: [
    { suffix: "A", coupon: "fixed_to_float", rate: 7.75, callYear: 2024, size: 0.16e9, cumulative: true },
    { suffix: "B", coupon: "floating", rate: 8.9, callYear: 2023, size: 0.12e9, cumulative: true },
    { suffix: "C", coupon: "fixed", rate: 7.0, callYear: 2027, size: 0.1e9, cumulative: true },
  ],
  NVTL: [
    { suffix: "A", coupon: "fixed", rate: 6.75, callYear: 2028, size: 0.5e9, type: "ETD", maturity: "2066-10-01", cumulative: true },
  ],
  TRMN: [
    { suffix: "A", coupon: "fixed", rate: 8.75, callYear: 2025, size: 0.09e9, cumulative: true },
    { suffix: "B", coupon: "fixed_to_float", rate: 8.2, callYear: 2027, size: 0.07e9, cumulative: true },
  ],
  GRDN: [
    { suffix: "A", coupon: "fixed_to_float", rate: 5.85, callYear: 2027, size: 0.75e9 },
    { suffix: "D", coupon: "fixed", rate: 4.25, callYear: 2026, size: 0.6e9 },
  ],
  PNXE: [
    { suffix: "C", coupon: "fixed_to_float", rate: 7.375, callYear: 2026, size: 0.45e9, cumulative: true },
    { suffix: "E", coupon: "fixed", rate: 7.6, callYear: 2028, size: 0.3e9, cumulative: true },
  ],
  ARGO: [
    { suffix: "A", coupon: "fixed", rate: 6.0, callYear: 2026, size: 0.11e9, type: "ETD", maturity: "2031-04-30", cumulative: true },
  ],
};

const SP_SCALE = ["AAA", "AA+", "AA", "AA-", "A+", "A", "A-", "BBB+", "BBB", "BBB-", "BB+", "BB", "BB-", "B+", "B", "B-", "CCC+", "CCC", "CCC-", "CC", "C", "D"];
const MD_SCALE = ["Aaa", "Aa1", "Aa2", "Aa3", "A1", "A2", "A3", "Baa1", "Baa2", "Baa3", "Ba1", "Ba2", "Ba3", "B1", "B2", "B3", "Caa1", "Caa2", "Caa3", "Ca", "C", "C"];
function notch(r: string, n: number, agency: "sp" | "moodys") {
  const scale = agency === "sp" ? SP_SCALE : MD_SCALE;
  const i = scale.indexOf(r);
  return i < 0 ? r : scale[Math.min(scale.length - 1, i + n)];
}

function couponLabel(c: Coupon, rate: number) {
  if (c === "fixed") return `${rate}% Fixed Rate`;
  if (c === "floating") return `Floating Rate (3M SOFR + ${(rate - 3.5).toFixed(2)}%)`;
  return `${rate}% Fixed-to-Floating Rate`;
}

export interface MockPreferred extends PreferredRow { _coupon: Coupon; _issuer: MockIssuer; _beta: number }

export const MOCK_PREFERREDS: MockPreferred[] = MOCK_ISSUERS.flatMap((iss) =>
  (PREF_SPECS[iss.ticker] ?? []).map((s) => {
    const g = rngFor("pref-" + iss.ticker + s.suffix);
    const par = 25;
    const rateSens = s.coupon === "floating" ? 0.15 : s.coupon === "fixed_to_float" ? 0.55 : 1.0;
    // price relative to par: lower coupons trade lower (rates up since issuance), weaker credit trades lower
    const creditDrag = /^B/.test(iss.sp) && !/^BBB/.test(iss.sp) ? 1.6 : iss.sp === "NR" ? 2.2 : 0;
    const price = Math.max(12, par * (s.rate / (6.1 + creditDrag * 0.6) ) * (0.96 + g.r() * 0.06) * (rateSens < 1 ? 1.08 : 1));
    const px = Math.min(par * 1.04, price);
    const isTrust = s.type === "Trust";
    const row: MockPreferred = {
      name: `${iss.name}, ${couponLabel(s.coupon, s.rate)} ${s.type === "ETD" ? "Notes" : "Non-Cumulative Preferred Stock"}, Series ${s.suffix}`.replace(
        "Non-Cumulative", s.cumulative ? "Cumulative" : "Non-Cumulative"),
      symbol: `${iss.ticker}-${s.suffix}`,
      asset_id: `${iss.ticker}-${s.suffix}:${iss.exchange === "NASDAQ" ? "NASDAQ" : "NYSE"}`,
      issuer_asset_id: `${iss.ticker}:${iss.exchange}`,
      par_value: par,
      nominal_yield: s.rate,
      current_yield: +(s.rate * par / px).toFixed(3),
      frequency: s.type === "ETD" ? "Quarterly" : g.r() < 0.15 ? "QDI" : "Quarterly",
      ipo_date: `${s.callYear - 5}-0${1 + Math.floor(g.r() * 8)}-15`,
      call_date: `${s.callYear}-0${1 + Math.floor(g.r() * 8)}-15`,
      maturity_date: s.maturity ?? null,
      next_ex_date: `2027-0${1 + Math.floor(g.r() * 2)}-${10 + Math.floor(g.r() * 15)}`,
      security_type: isTrust ? "Trust" : s.type ?? "Traditional",
      convertible: "No",
      cumulative: s.cumulative ?? false,
      us_issuer: true,
      offering_shares: Math.round(s.size / par),
      moodys_rating: iss.moodys === "NR" ? "NR" : notch(iss.moodys, s.type === "ETD" ? 1 : 2, "moodys"),
      sp_rating: iss.sp === "NR" ? "NR" : notch(iss.sp, s.type === "ETD" ? 1 : 2, "sp"),
      exchange: iss.exchange === "NASDAQ" ? "NASDAQ" : "NYSE",
      country: "US",
      listing_currency: "USD",
      size: s.size,
      sector: iss.sector,
      industry: iss.industry,
      _coupon: s.coupon,
      _issuer: iss,
      _beta: rateSens,
    };
    return row;
  }),
);

// ---- CEFs ----------------------------------------------------------------
export interface MockCef extends CefRow {
  _debtPct: number; // share of leverage that is debt (rest is preferred)
  _totalAssets: number; _debt: number; _pref: number; _netAssets: number;
}
const CEF_SPECS: [string, string, CefCategory, number, number, number, string][] = [
  // ticker, name, category, leverage %, discount %, dist rate % (price), sponsor
  ["PFDI", "Northgate Preferred & Income Fund", "preferreds", 37.5, -6.2, 8.9, "Northgate"],
  ["PIFX", "Keel Preferred Securities Income", "preferreds", 31.0, -3.1, 7.8, "Keel Advisors"],
  ["HYOP", "Summit High Yield Opportunities", "high_yield", 28.0, -11.4, 11.2, "Summit"],
  ["MUNQ", "Bayline Quality Municipal Fund", "municipal", 39.0, -12.8, 5.1, "Bayline"],
  ["MUCA", "Bayline California Muni Income", "municipal_ca", 41.5, -10.2, 4.6, "Bayline"],
  ["UTLX", "Crescent Utility & Infrastructure", "sector_equity", 22.0, 1.8, 7.0, "Crescent"],
  ["SNRL", "Ridgeway Senior Loan Fund", "senior_loans", 33.0, -8.7, 11.6, "Ridgeway"],
  ["MSIX", "Fairlane Multi-Sector Income", "multi_sector", 26.0, 4.5, 12.4, "Fairlane"],
  ["CVTX", "Arcadia Convertible & Income", "convertibles", 34.0, -9.9, 10.3, "Arcadia"],
  ["RENX", "Tidewater Real Estate Income", "real_estate", 24.0, -14.1, 8.1, "Tidewater"],
  ["CCOV", "Granite Covered Call Equity", "covered_call", 0, -7.3, 8.6, "Granite"],
  ["LDUR", "Pinecrest Limited Duration Income", "limited_duration", 29.0, -9.0, 9.4, "Pinecrest"],
  ["MLPX", "Prairie MLP & Energy Infrastructure", "mlp", 44.0, -16.5, 9.9, "Prairie"],
  ["GINC", "Westwind Global Income Fund", "global_income", 27.0, -12.0, 9.1, "Westwind"],
];

export const MOCK_CEFS: MockCef[] = CEF_SPECS.map(([t, name, cat, lev, disc, dr, sponsor]) => {
  const g = rngFor("cef-" + t);
  const nav = +(8 + g.r() * 14).toFixed(2);
  const price = +(nav * (1 + disc / 100)).toFixed(2);
  const netAssets = (0.4 + g.r() * 2.2) * 1e9;
  const totalAssets = netAssets / (1 - lev / 100 * 0.999 || 1);
  const leverage = totalAssets - netAssets;
  const debtPct = cat.startsWith("municipal") ? 0.15 : cat === "preferreds" ? 0.85 : 0.6 + g.r() * 0.3;
  // stress a couple of funds closer to the 300% / 200% lines
  const debt = leverage * debtPct;
  const pref = leverage - debt;
  const dist = +(price * dr / 100 / 12).toFixed(4);
  return {
    name, symbol: t, asset_id: `${t}:NYSE`, exchange: "NYSE", country: "US", category: cat,
    strategy: null, sponsor, distribution_frequency: "Monthly",
    is_leveraged: lev > 0, is_managed_distribution: g.r() < 0.4, is_term: g.r() < 0.25,
    discount: disc, nav, price, distribution_rate_price: dr, distribution_rate_nav: +(dr * (1 + disc / 100)).toFixed(2),
    distribution_amount: dist, current_distribution: dist,
    expense_ratio: +(0.9 + g.r() * 1.4).toFixed(2), leverage_ratio: lev, aum_usd: netAssets,
    unii_per_share: +((g.r() - 0.55) * 0.3).toFixed(3), z_score_1y: +((g.r() - 0.5) * 4).toFixed(2),
    size: netAssets * (1 + disc / 100),
    nav_as_of: MOCK_AS_OF, distribution_date: "2026-12-12", inception_date: `${1995 + Math.floor(g.r() * 25)}-06-30`,
    _debtPct: debtPct, _totalAssets: totalAssets, _debt: debt, _pref: pref, _netAssets: netAssets,
  };
});

export const MOCK_ETFS = [
  { ticker: "PFDX", exchange: "NASDAQ", name: "Broad US Preferred Securities ETF (demo)", aum: 14.2e9, categories: ["fixed_income"] },
  { ticker: "PGIX", exchange: "AMEX", name: "Preferred Income Index ETF (demo)", aum: 4.6e9, categories: ["fixed_income"] },
  { ticker: "FPAX", exchange: "AMEX", name: "Active Preferred & Income ETF (demo)", aum: 1.9e9, categories: ["fixed_income", "actively_managed"] },
  { ticker: "BRDX", exchange: "AMEX", name: "US Total Market ETF (demo benchmark)", aum: 410e9, categories: ["market_cap"] },
  { ticker: "LTRX", exchange: "NASDAQ", name: "20+ Year Treasury ETF (demo benchmark)", aum: 52e9, categories: ["fixed_income"] },
  { ticker: "HYBX", exchange: "AMEX", name: "High Yield Corporate Bond ETF (demo benchmark)", aum: 16e9, categories: ["fixed_income"] },
] as const;
export const etfId = (e: (typeof MOCK_ETFS)[number]) => `${e.ticker}:${e.exchange}`;

// ---- CEF-issued preferreds (term and perpetual preferreds of leveraged funds) ----
const CEF_PREF_SPECS: [string, string, number, string | null, string][] = [
  // fund ticker, series, coupon %, maturity (term preferreds), Moody's
  ["PFDI", "A", 5.375, "2029-06-30", "Aa2"],
  ["PFDI", "B", 6.25, null, "Aa2"],
  ["HYOP", "A", 6.75, "2028-12-31", "A1"],
  ["MSIX", "C", 7.0, "2030-03-31", "A2"],
  ["CVTX", "A", 5.875, null, "Aa3"],
  ["RENX", "B", 6.5, "2029-09-30", "A1"],
  ["MLPX", "A", 7.25, "2028-06-30", "A3"],
];
for (const [t, series, rate, mat, md] of CEF_PREF_SPECS) {
  const fund = MOCK_CEFS.find((c) => c.symbol === t)!;
  const g = rngFor("cefpref-" + t + series);
  const px = +(25 * (0.93 + g.r() * 0.09)).toFixed(2);
  const size = Math.round((40 + g.r() * 110) * 1e6);
  const pseudo: MockIssuer = { ticker: t, exchange: "NYSE", name: fund.name, sector: "financial_services" as Sector, industry: "asset_management" as Industry, sp: "NR", moodys: md, vol: 0.12, divYield: 0, price: 0, mcapUsd: 0 };
  MOCK_PREFERREDS.push({
    name: `${fund.name}, ${rate}% Series ${series} ${mat ? `Term Preferred Shares due ${mat.slice(0, 4)}` : "Cumulative Preferred Shares"}`,
    symbol: `${t}-${series}`, asset_id: `${t}-${series}:NYSE`, issuer_asset_id: fund.asset_id,
    par_value: 25, nominal_yield: rate, current_yield: +(rate * 25 / px).toFixed(3), frequency: "Monthly",
    ipo_date: "2021-03-15", call_date: mat ? `${Number(mat.slice(0, 4)) - 2}${mat.slice(4)}` : "2026-03-15", maturity_date: mat, next_ex_date: "2027-01-14",
    security_type: "Traditional", convertible: "No", cumulative: true, us_issuer: true, offering_shares: Math.round(size / 25),
    moodys_rating: md, sp_rating: "NR", exchange: "NYSE", country: "US", listing_currency: "USD", size,
    sector: "financial_services" as Sector, industry: "asset_management" as Industry,
    _coupon: "fixed", _issuer: pseudo, _beta: 0.6,
  });
}
