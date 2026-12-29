/** Picks live vs mock once per process. Server-only. */
import "server-only";
import { LiveFinKitSource, type FinKitSource } from "./client";
import { MockFinKitSource } from "./mock/source";

let _src: FinKitSource | null = null;
let _reason = "";

/**
 * Public demo: synthetic data only, whatever key is configured, so visitors can never
 * spend the owner's FinKit quota. On by PIV_DEMO=1, and by default on Vercel
 * (set PIV_ALLOW_LIVE=1 there to opt out on a private deployment).
 */
export function isDemo(): boolean {
  if (process.env.PIV_DEMO === "1") return true;
  return !!process.env.VERCEL && process.env.PIV_ALLOW_LIVE !== "1";
}

export function getSource(): FinKitSource {
  if (_src) return _src;
  const mode = (process.env.FINKIT_MODE ?? "auto").toLowerCase();
  const key = process.env.FINKIT_API_KEY?.trim();
  if (isDemo() || mode === "mock" || (!key && mode !== "live")) {
    _reason = isDemo() ? "public demo (synthetic data only)" : mode === "mock" ? "FINKIT_MODE=mock" : "no FINKIT_API_KEY set";
    _src = new MockFinKitSource();
  } else {
    _src = new LiveFinKitSource({
      apiKey: key ?? "",
      baseUrl: process.env.FINKIT_BASE_URL ?? "https://api.finkit.app/finkit-data-api",
    });
    _reason = "FINKIT_API_KEY present";
  }
  return _src;
}

export function sourceInfo() {
  const s = getSource();
  return { mode: s.mode, reason: _reason, tickerLimit: tickerLimit(), demo: isDemo() };
}

export function tickerLimit(): number {
  const n = Number(process.env.FINKIT_TICKER_LIMIT ?? 100);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 100;
}
