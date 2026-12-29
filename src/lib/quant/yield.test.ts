import { describe, expect, it } from "vitest";
import { accruedDividend, currentYield, periodsPerYear, strippedYield } from "./yield";

const divs = [{ date: "2026-09-15", amount: 0.4 }, { date: "2026-06-15", amount: 0.4 }];
describe("stripped yield", () => {
  it("accrues linearly from the last ex-date to the next", () => {
    const a = accruedDividend({ t: "2026-11-01", dividends: divs, periodic: 0.4, periodsPerYear: 4, nextEx: "2026-12-15" });
    expect(a.lastEx).toBe("2026-09-15");
    expect(a.nextEx).toBe("2026-12-15");
    expect(a.fraction).toBeCloseTo(47 / 91, 3);
    expect(a.accrued).toBeCloseTo(0.4 * 47 / 91, 4);
  });
  it("is zero on the ex-date and the price drop does not move stripped yield", () => {
    const before = accruedDividend({ t: "2026-09-14", dividends: divs, periodic: 0.4, periodsPerYear: 4, nextEx: "2026-12-15" });
    const on = accruedDividend({ t: "2026-09-15", dividends: divs, periodic: 0.4, periodsPerYear: 4, nextEx: "2026-12-15" });
    expect(on.accrued).toBe(0);
    const syBefore = strippedYield(1.6, 25.4, before.accrued), syOn = strippedYield(1.6, 25.0, on.accrued);
    expect(Math.abs(syBefore - syOn)).toBeLessThan(0.02);
    expect(currentYield(1.6, 25.0) - currentYield(1.6, 25.4)).toBeGreaterThan(0.09);
  });
  it("rolls the schedule forward when no next ex-date is known", () => {
    const a = accruedDividend({ t: "2027-01-20", dividends: divs, periodic: 0.4, periodsPerYear: 4 });
    expect(a.nextEx! > "2027-01-20").toBe(true);
    expect(a.accrued).toBeGreaterThanOrEqual(0);
    expect(a.accrued).toBeLessThanOrEqual(0.4);
  });
  it("returns NaN for suspended payers", () => {
    expect(accruedDividend({ t: "2026-11-01", dividends: divs, periodic: 0.4, periodsPerYear: NaN }).accrued).toBeNaN();
  });
});

describe("periodsPerYear", () => {
  it("uses the stated frequency, infers otherwise", () => {
    expect(periodsPerYear("Monthly", [])).toBe(12);
    expect(periodsPerYear("QDI", divs)).toBe(4);
    expect(periodsPerYear("Suspended", divs)).toBeNaN();
    expect(periodsPerYear(null, [{ date: "2026-01-15" }])).toBeNaN();
  });
});
