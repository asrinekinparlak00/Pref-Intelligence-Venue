/**
 * Simplified OAS for a callable fixed-coupon preferred.
 *
 * Model: recombining binomial short-rate lattice, lognormal (BDT-style) around a
 * FLAT benchmark rate with volatility σ; no curve calibration. The issuer calls at
 * par (or `callPrice`) on/after the first call date whenever continuation value > call
 * price. Perpetuals are truncated at `horizonYears` with terminal value = par.
 * OAS = constant spread added to every node so model price = market price.
 * Z-spread = same, but with the call ignored → optionCost = Z − OAS.
 *
 * This is an approximation for comparing names on one basis, not a dealer OAS.
 */
export interface OasInputs {
  price: number; par: number; couponPct: number; freq: number;
  yearsToCall: number;        // ≤ 0 → callable now
  yearsToMaturity: number | null; // null = perpetual
  benchmarkRatePct: number;   // flat, e.g. 10y UST or swap
  volPct: number;             // short-rate lognormal vol, e.g. 20
  horizonYears?: number;      // truncation for perpetuals (default 30)
  callPrice?: number;
}

function lattice(inp: OasInputs, spread: number, callable: boolean): number {
  const T = Math.min(inp.yearsToMaturity ?? Infinity, inp.horizonYears ?? 30);
  const steps = Math.max(1, Math.round(T * inp.freq));
  const dt = 1 / inp.freq;
  const r0 = inp.benchmarkRatePct / 100;
  const sig = inp.volPct / 100;
  const cpn = (inp.couponPct / 100) * inp.par * dt;
  const callAt = Math.max(0, Math.ceil(inp.yearsToCall * inp.freq));
  const K = inp.callPrice ?? inp.par;
  let v = new Array(steps + 1).fill(inp.par + cpn);
  for (let i = steps - 1; i >= 0; i--) {
    const nv = new Array(i + 1);
    for (let j = 0; j <= i; j++) {
      // drift-adjusted so E[r] ≈ r0
      const r = r0 * Math.exp(sig * (2 * j - i) * Math.sqrt(dt) - 0.5 * sig * sig * i * dt);
      const cont = (0.5 * v[j] + 0.5 * v[j + 1]) * Math.exp(-(r + spread) * dt);
      let val = cont;
      if (callable && i >= callAt && i > 0) val = Math.min(cont, K);
      nv[j] = val + (i > 0 ? cpn : 0);
    }
    v = nv;
  }
  return v[0];
}

function solve(f: (s: number) => number, target: number): number | null {
  let lo = -0.05, hi = 0.5;
  const flo = f(lo) - target, fhi = f(hi) - target;
  if (flo * fhi > 0) return null;
  for (let k = 0; k < 80; k++) {
    const m = (lo + hi) / 2;
    if ((f(m) - target) * flo > 0) lo = m; else hi = m;
  }
  return (lo + hi) / 2;
}

export function oas(inp: OasInputs) {
  const o = solve((s) => lattice(inp, s, true), inp.price);
  const z = solve((s) => lattice(inp, s, false), inp.price);
  return {
    oasBp: o === null ? null : o * 1e4,
    zSpreadBp: z === null ? null : z * 1e4,
    optionCostBp: o !== null && z !== null ? (z - o) * 1e4 : null,
  };
}
