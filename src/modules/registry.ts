/**
 * Module registry: the ONLY place a module is declared. To add a module:
 *   1. create src/modules/<id>/View.tsx (default export, client component)
 *   2. add an entry here and one line in ./views.tsx
 * Levels encode the top-down flow: macro → indices → relative value → microstructure.
 */
export type Level = 0 | 1 | 2 | 3;
export const LEVELS: Record<Level, { label: string; hint: string }> = {
  0: { label: "L0 · Market & Macro", hint: "Benchmarks, rates, credit, preferred ETF flows" },
  1: { label: "L1 · Universe & Indices", hint: "Full universe, sector / rating / coupon indices" },
  2: { label: "L2 · Relative Value & Issuer", hint: "Pairs, capital structure, CEF leverage" },
  3: { label: "L3 · Microstructure", hint: "Auctions, spreads, venues" },
};

export interface ModuleDef {
  id: string;
  title: string;
  short: string;
  level: Level;
  description: string;
  endpoints: string[];
  traderPlan?: boolean;
  /** Uses the live stream and therefore the shared ticker budget. */
  usesBudget?: boolean;
}

export const MODULES: ModuleDef[] = [
  { id: "overview", title: "Market Overview", short: "Overview", level: 0, description: "Benchmark ETFs, rates and credit context, preferred ETF flow pressure and universe breadth.", endpoints: ["/v1/assets/search", "/v1/prices/historical", "/v1/etfs/flows"] },
  { id: "universe", title: "Preferred Universe", short: "Universe", level: 1, description: "Every listed preferred (crawled past the 50-row screener cap), with CEF-issued preferreds tagged, filters and drill-down.", endpoints: ["/v1/screen/preferreds", "/v1/assets/profile"] },
  { id: "indices", title: "Custom Indices & Credit Tracking", short: "Indices", level: 1, description: "Sector, IG/HY, Fixed / Floating / Fixed-to-Float and broad indices; equal vs face-size weight; ETF exposure & flow overlays; CDS/rates.", endpoints: ["/v1/prices/historical", "/v1/assets/exposure", "/v1/etfs/flows", "/v1/etfs/allocation", "/v1/etfs/holdings"] },
  { id: "yield-monitor", title: "Yield Monitor", short: "Yield Monitor", level: 2, description: "Pick any preferreds and compare their current and stripped yields on one chart, intraday or daily, with a latest-yield table and spreads to a base ticker.", endpoints: ["/v1/prices/historical", "/v1/corporate-actions/dividends", "/v1/screen/preferreds"], usesBudget: true },
  { id: "relative-value", title: "Yield & Relative-Value Pairs", short: "Rel. Value", level: 2, description: "Yield spreads, z-scores, rolling percentiles, call/ex-date context and rich/cheap signals across comparable structures.", endpoints: ["/v1/screen/preferreds", "/v1/assets/profile", "/v1/corporate-actions/dividends", "/v1/prices/historical"] },
  { id: "capital-structure", title: "Common vs Preferred: Capital Structure & Tail Risk", short: "Cap. Structure", level: 2, description: "OAS / yield pickup, Cornish-Fisher MVaR, Modified Sharpe, drawdowns and after-tax yield across the issuer's layers.", endpoints: ["/v1/prices/historical", "/v1/corporate-actions/dividends", "/v1/stocks/stats"] },
  { id: "cef-coverage", title: "CEF Preferreds: Asset Coverage & Call Risk", short: "CEF Prefs", level: 2, description: "Preferreds issued by closed-end funds, each against its fund's 1940 Act 200% preferred / 300% debt asset coverage, cushion, stress tests, distribution cuts and call/redemption risk.", endpoints: ["/v1/screen/cefs", "/v1/cefs/holdings", "/v1/prices/historical", "/v1/corporate-actions/dividends"] },
  { id: "auctions", title: "Auction & Rebalancing Discrepancy", short: "Auctions", level: 3, description: "Open/close imbalances ranked by severity and reversion, with ETF flows, adds/drops and effective-date context.", endpoints: ["/v1/auctions/imbalance", "/v1/etfs/flows", "/v1/etfs/changes", "/v1/etfs/holdings"], traderPlan: true, usesBudget: true },
  { id: "microstructure", title: "Spread Trading & Venue Microstructure", short: "Microstructure", level: 3, description: "Historical bid-ask distributions, intraday buckets, carry-forward staleness, venue / TRF flow and live spread alerts.", endpoints: ["/v1/quotes/historical", "/v1/trades/historical"], traderPlan: true, usesBudget: true },
];

export const moduleById = (id: string) => MODULES.find((m) => m.id === id);
