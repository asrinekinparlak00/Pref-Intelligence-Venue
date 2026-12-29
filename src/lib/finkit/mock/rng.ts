/** Deterministic PRNG so mock data is stable across reloads and tests. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
export function rngFor(key: string) {
  const r = mulberry32(hashSeed(key));
  const normal = () => {
    let u = 0, v = 0;
    while (u === 0) u = r();
    while (v === 0) v = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  /** Fat-tailed shock: normal mixed with occasional jumps (gives skew/kurtosis for MVaR). */
  const fat = (jumpP = 0.02, jumpScale = 4, skew = -0.6) => {
    const z = normal();
    if (r() < jumpP) return z * jumpScale + skew * jumpScale;
    return z - (jumpP * skew * jumpScale) / (1 - jumpP); // zero-mean overall
  };
  return { r, normal, fat, pick: <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)] };
}

/** US business days (weekends only; holidays ignored in mock). */
export function businessDays(start: string, end: string): string[] {
  const out: string[] = [];
  const d = new Date(start + "T00:00:00Z");
  const e = new Date(end + "T00:00:00Z");
  while (d <= e) {
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}
