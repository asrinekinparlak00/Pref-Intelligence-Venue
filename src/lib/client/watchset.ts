"use client";
import { useMemo } from "react";
import { useMode, usePreferredUniverse } from "./universe";
import { useWatchlist } from "./watchlist";

/**
 * The ticker set a budget-limited module works on: the user's watchlist if set,
 * otherwise the largest listed preferreds, always capped at the account limit.
 */
export function useBudgetedSet(cap?: number) {
  const { tickerLimit } = useMode();
  const limit = Math.min(cap ?? tickerLimit, tickerLimit);
  const wl = useWatchlist(tickerLimit);
  const uni = usePreferredUniverse();
  return useMemo(() => {
    if (wl.list.length) return { ids: wl.list.slice(0, limit), from: "watchlist" as const, limit, loading: false };
    const listed = (uni.data?.rows ?? []).filter((r) => r.exchange !== "OTC" && r.exchange !== "OTCBB");
    const ids = [...listed].sort((a, b) => (b.size ?? 0) - (a.size ?? 0)).slice(0, limit).map((r) => r.asset_id);
    return { ids, from: "largest listed" as const, limit, loading: uni.loading };
  }, [wl.list, uni.data, uni.loading, limit]);
}
