/** After-tax yield (US federal, configurable). Rates are percents. */
export interface TaxInputs {
  ordinaryRatePct: number;    // marginal ordinary income rate
  qdiRatePct: number;         // qualified dividend rate (0/15/20)
  niitPct: number;            // net investment income tax (3.8) when applicable
  stateRatePct: number;
}
export const DEFAULT_TAX: TaxInputs = { ordinaryRatePct: 35, qdiRatePct: 15, niitPct: 3.8, stateRatePct: 0 };

/**
 * qdiShare: fraction of the payout that is qualified (1 for most bank/insurer preferreds,
 * 0 for ETDs/baby bonds (interest), REIT preferreds (mostly ordinary), trust preferreds).
 */
export function afterTaxYield(grossYieldPct: number, qdiShare: number, t: TaxInputs): number {
  const q = Math.min(1, Math.max(0, qdiShare));
  const rate = q * (t.qdiRatePct + t.niitPct + t.stateRatePct) + (1 - q) * (t.ordinaryRatePct + t.niitPct + t.stateRatePct);
  return grossYieldPct * (1 - rate / 100);
}
/** Gross yield an ordinary-income instrument needs to match an after-tax yield. */
export const taxEquivalentOrdinary = (afterTaxPct: number, t: TaxInputs) => afterTaxPct / (1 - (t.ordinaryRatePct + t.niitPct + t.stateRatePct) / 100);

/** Heuristic QDI eligibility from security type / sector; editable in UI. */
export function defaultQdiShare(securityType: string | null, sector: string | null, frequency?: string | null): number {
  if (frequency === "QDI") return 1;
  if (securityType === "ETD" || securityType === "Trust" || securityType === "3rd-Party Trust") return 0;
  if (sector === "real_estate") return 0.1;
  return 1;
}
