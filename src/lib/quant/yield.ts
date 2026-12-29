/**
 * Current and stripped yield.
 *  current yield  = annual payout / price
 *  stripped yield = annual payout / (price − dividend accrued since the last ex-date)
 * Accrual is linear in calendar time between the last ex-date and the next one, so
 * the stripped price does not jump on the ex-date the way the quoted price does.
 */
export const PERIODS_PER_YEAR: Record<string, number> = { Weekly: 52, Monthly: 12, Quarterly: 4, "Semi-Annual": 2, Annual: 1 };
const DAY = 864e5;
const ms = (t: string) => new Date(t.length > 10 ? t.replace(" ", "T") + (t.length === 16 ? ":00Z" : "") : t + "T00:00:00Z").getTime();

export interface AccrualInput {
  /** Point in time: "YYYY-MM-DD" or "YYYY-MM-DD HH:MM" (UTC) or ISO. */ t: string;
  /** Past ex-dates with amounts, any order. */ dividends: { date: string; amount: number }[];
  /** Payment per period on the coupon basis (annual / periods). */ periodic: number;
  periodsPerYear: number;
  /** Next scheduled ex-date if known (screener next_ex_date). */ nextEx?: string | null;
  /** Use the last paid amount as the accruing payment instead of `periodic`. */ usePaid?: boolean;
}
export interface Accrual { accrued: number; lastEx: string | null; nextEx: string | null; fraction: number }

export function accruedDividend(a: AccrualInput): Accrual {
  const none = { accrued: NaN, lastEx: null, nextEx: null, fraction: NaN };
  if (!(a.periodsPerYear > 0)) return none;
  const now = ms(a.t);
  const periodMs = (365 / a.periodsPerYear) * DAY;
  const ds = [...a.dividends].sort((x, y) => x.date.localeCompare(y.date));
  const past = ds.filter((d) => ms(d.date) <= now);
  const last = past.at(-1);
  let nextMs = ds.find((d) => ms(d.date) > now)?.date;
  let next = nextMs ? ms(nextMs) : a.nextEx && ms(a.nextEx) > now ? ms(a.nextEx) : NaN;
  let lastT = last ? ms(last.date) : NaN;
  if (!Number.isFinite(next) && Number.isFinite(lastT)) { next = lastT + periodMs; while (next <= now) next += periodMs; }
  if (!Number.isFinite(lastT) && Number.isFinite(next)) lastT = next - periodMs;
  if (!Number.isFinite(lastT) || !Number.isFinite(next) || next <= lastT) return none;
  // a stale last ex-date (missed payments in the feed) would overstate accrual: cap the gap at one period
  if (now - lastT > periodMs * 1.5) lastT = next - periodMs;
  const fraction = Math.min(1, Math.max(0, (now - lastT) / (next - lastT)));
  const pay = a.usePaid && last ? last.amount : a.periodic;
  return { accrued: pay * fraction, lastEx: new Date(lastT).toISOString().slice(0, 10), nextEx: new Date(next).toISOString().slice(0, 10), fraction };
}

export const currentYield = (annual: number, price: number) => (annual > 0 && price > 0 ? (annual / price) * 100 : NaN);
export function strippedYield(annual: number, price: number, accrued: number): number {
  const sp = price - accrued;
  return annual > 0 && sp > 0 && Number.isFinite(accrued) ? (annual / sp) * 100 : NaN;
}

/** Payments per year: from the stated frequency, else inferred from the median gap between ex-dates. */
export function periodsPerYear(frequency: string | null | undefined, dividends: { date: string }[]): number {
  if (frequency === "Suspended" || frequency === "Deferred") return NaN;
  if (frequency && PERIODS_PER_YEAR[frequency]) return PERIODS_PER_YEAR[frequency];
  const ds = dividends.map((d) => ms(d.date)).sort((a, b) => a - b);
  if (ds.length < 2) return NaN;
  const gaps = ds.slice(1).map((t, i) => (t - ds[i]) / DAY).sort((a, b) => a - b);
  const med = gaps[Math.floor(gaps.length / 2)];
  const cands = [52, 12, 4, 2, 1];
  return cands.reduce((best, c) => (Math.abs(365 / c - med) < Math.abs(365 / best - med) ? c : best), 4);
}
