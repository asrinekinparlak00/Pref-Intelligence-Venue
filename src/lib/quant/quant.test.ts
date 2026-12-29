import { describe, expect, it } from "vitest";
import { excessKurtosis, mean, normInv, percentileRank, quantile, skewness, std, summarize } from "./stats";
import { cornishFisherZ, maxDrawdown, modifiedSharpe, simpleReturns, tailRisk } from "./risk";
import { assetCoverage, callRiskScore } from "./coverage";
import { couponStructure, creditTier, yieldToCall } from "./credit";
import { oas } from "./oas";
import { buildIndex, indexYieldSeries } from "./indices";
import { halfLife, pairStats } from "./pairs";
import { afterTaxYield } from "./tax";
import { TickerBudget } from "../finkit/budget";
import { imbalanceMetrics } from "./auctions";
import { validateRequest } from "../finkit/schemas";
import { MockFinKitSource } from "../finkit/mock/source";
import { rngFor } from "../finkit/mock/rng";

describe("stats", () => {
  it("basic moments", () => {
    const xs = [1, 2, 3, 4, 5];
    expect(mean(xs)).toBe(3);
    expect(std(xs)).toBeCloseTo(1.5811, 4);
    expect(skewness(xs)).toBeCloseTo(0, 10);
    expect(excessKurtosis(xs)).toBeCloseTo(-1.2, 4);
    expect(quantile(xs, 0.25)).toBe(2);
    expect(percentileRank(xs, 3)).toBe(50);
    expect(summarize([1, 2, 3, 4, 100]).outliers).toBe(1);
  });
  it("normInv", () => {
    expect(normInv(0.975)).toBeCloseTo(1.959964, 5);
    expect(normInv(0.05)).toBeCloseTo(-1.644854, 5);
  });
});

describe("risk", () => {
  it("Cornish-Fisher reduces to Gaussian when S=K=0", () => {
    expect(cornishFisherZ(0.95, 0, 0)).toBeCloseTo(-1.644854, 5);
  });
  it("negative skew and fat tails increase MVaR above Gaussian VaR", () => {
    expect(cornishFisherZ(0.99, -1, 3)).toBeLessThan(normInv(0.01));
    const g = rngFor("cf-test");
    const r = Array.from({ length: 1500 }, () => g.fat(0.03, 3, -0.6) * 0.01);
    const t = tailRisk(r, 0.99);
    expect(t.cfWarning).toBeNull();
    expect(t.skew).toBeLessThan(0);
    expect(t.modifiedVaR).toBeGreaterThan(t.gaussianVaR);
    expect(Number.isFinite(modifiedSharpe(r))).toBe(true);
  });
  it("flags CF outside its domain", () => {
    const r = Array.from({ length: 500 }, (_, i) => (i % 50 === 0 ? -0.08 : 0.002 * Math.sin(i)));
    expect(tailRisk(r, 0.99).cfWarning).not.toBeNull();
  });
  it("drawdown", () => {
    expect(maxDrawdown([100, 120, 90, 130]).mdd).toBeCloseTo(0.25, 6);
    expect(simpleReturns([100, 110])[0]).toBeCloseTo(0.1, 10);
  });
});

describe("1940 Act coverage", () => {
  it("computes ratios and cushions", () => {
    // TA 150, other liab 0, debt 30, pref 20 → net 150; debt cov 500%, pref cov 300%
    const c = assetCoverage({ totalAssets: 150, otherLiabilities: 0, seniorDebt: 30, preferredLiquidation: 20 });
    expect(c.coverageDebt).toBeCloseTo(5, 8);
    expect(c.coveragePref).toBeCloseTo(3, 8);
    // pref breach when TA = 100 → cushion 50/150
    expect(c.cushionPref).toBeCloseTo(50 / 150, 8);
    expect(c.cushionDebt).toBeCloseTo(60 / 150, 8);
    expect(c.bindingTest).toBe("preferred");
  });
  it("flags breach", () => {
    const c = assetCoverage({ totalAssets: 80, otherLiabilities: 0, seniorDebt: 30, preferredLiquidation: 20 });
    expect(c.status).toBe("breach");
    expect(callRiskScore({ cushion: c.bindingCushion, discountPct: -12, zScore1y: -2.5, uniiPerShare: -0.1, distributionRateNav: 12, isTerm: false, leveragePct: 40 }).level).toBe("high");
  });
});

describe("credit & pricing", () => {
  it("tiers", () => {
    expect(creditTier("BBB-", null)).toBe("IG");
    expect(creditTier("BB+", "Baa3")).toBe("HY");
    expect(creditTier(null, "NR")).toBe("NR");
  });
  it("coupon structure inferred from name", () => {
    expect(couponStructure({ name: "X 5.875% Fixed-to-Floating Rate Non-Cumulative" })).toBe("fixed_to_float");
    expect(couponStructure({ name: "X Floating Rate Series E" })).toBe("floating");
    expect(couponStructure({ name: "X 4.375% Non-Cumulative Preferred" })).toBe("fixed");
  });
  it("YTC at par equals coupon", () => {
    expect(yieldToCall(25, 6, 25, "2031-01-01", "2026-01-01")!).toBeCloseTo(6, 2);
  });
  it("OAS: callable spread below Z-spread; option cost ≥ 0", () => {
    const r = oas({ price: 25.4, par: 25, couponPct: 7, freq: 4, yearsToCall: 1, yearsToMaturity: null, benchmarkRatePct: 4.2, volPct: 20 });
    expect(r.oasBp).not.toBeNull();
    expect(r.zSpreadBp!).toBeGreaterThan(r.oasBp!);
    expect(r.optionCostBp!).toBeGreaterThan(0);
  });
});

describe("index, pairs, tax", () => {
  it("equal vs size weighting", () => {
    const a = { id: "A", size: 3, prices: { d1: 100, d2: 110 } };
    const b = { id: "B", size: 1, prices: { d1: 100, d2: 100 } };
    expect(buildIndex([a, b], "equal").level[1]).toBeCloseTo(105, 8);
    expect(buildIndex([a, b], "size").level[1]).toBeCloseTo(107.5, 8);
    // mv weights by shares × previous price
    const am = { ...a, shares: 1 }, bm = { ...b, shares: 1 };
    const pa0 = Object.values(a.prices)[0], pb0 = Object.values(b.prices)[0];
    const pa1 = Object.values(a.prices)[1], pb1 = Object.values(b.prices)[1];
    expect(buildIndex([am, bm], "mv").level[1]).toBeCloseTo(100 * (pa1 + pb1) / (pa0 + pb0), 8);
  });
  it("mean-reverting spread has finite half-life and signal", () => {
    let s = 0; const a: number[] = [], b: number[] = [];
    for (let i = 0; i < 300; i++) { s = s * 0.9 + Math.sin(i * 1.7) * 0.1; a.push(6 + s); b.push(6); }
    a[299] = 6.6;
    const st = pairStats({ dates: a.map((_, i) => String(i)), a, b }, "yield_diff", 120, 2);
    expect(halfLife(st.spread)).not.toBeNull();
    expect(st.signal).toBe("cheap");
  });
  it("after-tax", () => {
    expect(afterTaxYield(6, 1, { ordinaryRatePct: 37, qdiRatePct: 20, niitPct: 3.8, stateRatePct: 0 })).toBeCloseTo(6 * (1 - 0.238), 8);
  });
});

describe("ticker budget", () => {
  it("never exceeds limit; higher priority evicts lowest", () => {
    const b = new TickerBudget(3);
    b.request("a", ["X", "Y", "Z"], 1);
    const r = b.request("b", ["W"], 0);
    expect(r.rejected).toEqual(["W"]);
    const r2 = b.request("c", ["V"], 5);
    expect(r2.granted).toEqual(["V"]);
    expect(r2.evicted.length).toBe(1);
    expect(b.used()).toBe(3);
    // shared ticker counts once
    b.request("d", ["V"], 0);
    expect(b.used()).toBe(3);
  });
});

describe("auctions", () => {
  it("unpaired sessions excluded from reversion", () => {
    const rows = [
      { date: "2026-01-02", session: "close", imbalance_shares: 5000, matched_shares: 0, clearing_price: null, side: "buy" as const },
      { date: "2026-01-05", session: "close", imbalance_shares: 5000, matched_shares: 1000, clearing_price: 25, side: "buy" as const },
    ];
    const m = imbalanceMetrics("X:NYSE", rows, { "2026-01-02": 25, "2026-01-05": 25, "2026-01-06": 24.9 }, 10000);
    expect(m.unpairedSessions).toBe(1);
    expect(m.reversion.n).toBe(1);
    expect(m.reversion.hitRate).toBe(1);
  });
});

describe("FinKit contracts", () => {
  it("rejects unknown keys and invalid enums locally", () => {
    expect(() => validateRequest("/v1/assets/profile", { asset_idz: ["A:NYSE"] })).toThrow();
    expect(() => validateRequest("/v1/screen/cefs", { filters: [{ field: "category", value: "munis" }] })).toThrow();
    expect(() => validateRequest("/v1/screen/preferreds", { filters: [], sort_by: "exchange" })).toThrow();
    expect(() => validateRequest("/v1/quotes/historical", { queries: [{ asset_id: "A:NYSE", start: "2026-01-01T00:00:00Z", frequency: "2min" }] })).toThrow();
    expect(validateRequest("/v1/screen/preferreds", { filters: [{ field: "current_yield", min: 8 }, { field: "exchange", value: ["NYSE", "NASDAQ"] }], limit: 10 })).toBeTruthy();
  });
  it("mock source mirrors envelope and notes", async () => {
    const m = new MockFinKitSource();
    const r = await m.call("/v1/assets/profile", { asset_ids: ["ATLB-L:NYSE", "BOGUS:NYSE"] });
    expect(Object.keys(r.results as object)).toContain("ATLB-L:NYSE");
    expect(r.notes).toContain("BOGUS:NYSE");
    const f = await m.call("/v1/etfs/flows", { queries: [{ asset_id: "PFDX:NASDAQ" }] });
    const flows = (f.results as Record<string, { flows: { missing?: boolean; flow: number | null }[] }>)["PFDX:NASDAQ"].flows;
    expect(flows.some((x) => x.missing && x.flow === null)).toBe(true);
    expect(flows.some((x) => x.flow === 0)).toBe(true);
  });
});

describe("index yield", () => {
  const mk = (id: string, p: number, annual: number, shares: number, size: number) => ({ id, prices: { "2026-01-02": p }, annual, shares, size });
  const cons = [mk("a", 25, 1.5, 100, 2500), mk("b", 20, 1.0, 300, 7500), mk("c", 25, 2.0, 100, 2500)];
  it("equal = mean of yields", () => expect(indexYieldSeries(cons, "equal")["2026-01-02"]).toBeCloseTo((6 + 5 + 8) / 3, 8));
  it("mv = aggregate basket yield", () => expect(indexYieldSeries(cons, "mv")["2026-01-02"]).toBeCloseTo((150 + 300 + 200) / (2500 + 6000 + 2500) * 100, 8));
});

describe("ytw and float terms", async () => {
  const { yieldToWorst, parseFloatTerms } = await import("./credit");
  it("ytw is the lower of call and current yield", () => {
    expect(yieldToWorst(26, 6, 25, "2027-06-01", "2026-12-01")).toBeLessThan(6 * 25 / 26);
    expect(yieldToWorst(22, 6, 25, "2027-06-01", "2026-12-01")).toBeCloseTo(6 * 25 / 22, 6);
    expect(yieldToWorst(25.5, 6, 25, "2025-01-01", "2026-12-01")).toBeLessThan(6 * 25 / 25.5);
  });
  it("parses floating spreads", () => {
    expect(parseFloatTerms("Atlas Bancorp, Floating Rate (3M SOFR + 0.50%) Series E")).toEqual({ index: "3M SOFR", spreadBp: 50 });
    expect(parseFloatTerms("Bank, Floating 3-mo LIBOR + 0.65 Dep Shares")?.spreadBp).toBe(65);
    expect(parseFloatTerms("Fixed 5.25% Series H")).toBeNull();
  });
});

describe("flow-implied demand", async () => {
  const { flowImpliedDemand } = await import("./auctions");
  it("sums flow × weight over covered ETFs", () => {
    const r = flowImpliedDemand([{ etf: "A", weightPct: 1 }, { etf: "B", weightPct: 0.5 }, { etf: "C", weightPct: 2 }], { A: 1e8, B: -2e8 });
    expect(r.usd).toBeCloseTo(1e6 - 1e6, 6);
    expect(r.covered).toBe(2);
    expect(r.etfs).toBe(3);
  });
});

describe("distribution cuts", async () => {
  const { distributionCuts, callRiskScore } = await import("./coverage");
  const rows = [
    { date: "2026-01-15", amount: 0.10 }, { date: "2026-02-15", amount: 0.10 }, { date: "2026-03-15", amount: 0.09 },
    { date: "2026-04-15", amount: 0.09 }, { date: "2026-05-15", amount: 0.25 }, { date: "2026-06-15", amount: 0.09 }, { date: "2026-07-15", amount: 0.095 },
  ];
  it("finds the cut, ignores the special, sees the raise", () => {
    const d = distributionCuts(rows, "2026-12-01");
    expect(d.cuts).toHaveLength(1);
    expect(d.cuts[0].pct).toBeCloseTo(-10, 6);
    expect(d.specials).toHaveLength(1);
    expect(d.raises).toHaveLength(1);
    expect(d.count12m).toBe(1);
  });
  it("adds cut points to the risk score", () => {
    const base = { cushion: null, discountPct: null, zScore1y: null, uniiPerShare: null, distributionRateNav: null, isTerm: false, leveragePct: null };
    expect(callRiskScore({ ...base, cuts: { count12m: 1, lastPct: -10, lastDate: "2026-03-15" } }).score).toBeGreaterThan(callRiskScore(base).score);
  });
});
