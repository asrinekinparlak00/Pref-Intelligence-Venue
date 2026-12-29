"use client";
/**
 * Shared watchlist (localStorage). This is what budget-limited modules (auctions,
 * microstructure) pull for. Capped at the account ticker limit; the full universe
 * stays browsable without limit.
 */
import { useCallback, useEffect, useState } from "react";

const KEY = "piv.watchlist.v1";
const EVT = "piv-watchlist";

function read(): string[] {
  if (typeof window === "undefined") return [];
  try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; }
}

export function useWatchlist(limit = 100) {
  const [list, setList] = useState<string[]>([]);
  useEffect(() => {
    setList(read());
    const on = () => setList(read());
    window.addEventListener(EVT, on);
    window.addEventListener("storage", on);
    return () => { window.removeEventListener(EVT, on); window.removeEventListener("storage", on); };
  }, []);
  const save = useCallback((xs: string[]) => {
    const v = [...new Set(xs)].slice(0, limit);
    localStorage.setItem(KEY, JSON.stringify(v));
    window.dispatchEvent(new Event(EVT));
  }, [limit]);
  return {
    list,
    full: list.length >= limit,
    has: (id: string) => list.includes(id),
    add: (ids: string[]) => { const cur = read(); const room = limit - cur.length; save([...cur, ...ids.filter((i) => !cur.includes(i)).slice(0, Math.max(0, room))]); return Math.max(0, ids.filter((i) => !cur.includes(i)).length - Math.max(0, room)); },
    remove: (id: string) => save(read().filter((x) => x !== id)),
    set: save,
    clear: () => save([]),
  };
}
