/**
 * Platform configuration. Benchmarks are given as SEARCH QUERIES, never as ids:
 * they are resolved through /v1/assets/search at runtime (FinKit rule: never guess an id).
 */
export interface BenchmarkSpec { query: string; role: "pref_etf" | "equity" | "rates" | "credit"; label: string }

export const BENCHMARKS: { live: BenchmarkSpec[]; mock: BenchmarkSpec[] } = {
  live: [
    { query: "PFF", role: "pref_etf", label: "iShares Preferred & Income" },
    { query: "PGX", role: "pref_etf", label: "Invesco Preferred" },
    { query: "PFFD", role: "pref_etf", label: "Global X US Preferred" },
    { query: "FPE", role: "pref_etf", label: "First Trust Preferred (active)" },
    { query: "SPY", role: "equity", label: "S&P 500" },
    { query: "TLT", role: "rates", label: "20+Y Treasury" },
    { query: "HYG", role: "credit", label: "US High Yield" },
    { query: "LQD", role: "credit", label: "US IG Corporate" },
  ],
  mock: [
    { query: "PFDX", role: "pref_etf", label: "Broad US Preferred (demo)" },
    { query: "PGIX", role: "pref_etf", label: "Preferred Income (demo)" },
    { query: "FPAX", role: "pref_etf", label: "Active Preferred (demo)" },
    { query: "BRDX", role: "equity", label: "US Total Market (demo)" },
    { query: "LTRX", role: "rates", label: "20+Y Treasury (demo)" },
    { query: "HYBX", role: "credit", label: "US High Yield (demo)" },
  ],
};

/** Per-asset coupon-structure overrides when the name is ambiguous. */
export const COUPON_OVERRIDES: Record<string, "fixed" | "floating" | "fixed_to_float"> = {};

/** Default history windows (days) per analysis. */
export const LOOKBACK = { pairs: 252, zWindow: 120, risk: 756, auctions: 120, flows: 90 } as const;

/** Stream priorities when the ticker budget is contested (higher wins). */
export const STREAM_PRIORITY: Record<string, number> = { microstructure: 30, auctions: 20, "yield-monitor-auction": 22, "yield-monitor": 15, "relative-value": 10, overview: 0 };
