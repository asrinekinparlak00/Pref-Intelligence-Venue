/** New York calendar helpers (auctions and sessions are scheduled in US Eastern). */
const NYD = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });
const NYT = new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
/** "YYYY-MM-DD" in New York. */
export const nyDate = (d: Date | string | number = new Date()) => NYD.format(new Date(d));
/** "HH:MM:SS" in New York. */
export const nyTime = (d: Date | string | number = new Date()) => NYT.format(new Date(d));
/** Minutes since NY midnight. */
export function nyMinutes(d: Date | string | number = new Date()): number {
  const [h, m] = nyTime(d).split(":").map(Number);
  return (h % 24) * 60 + m;
}
