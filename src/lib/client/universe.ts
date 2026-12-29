"use client";
/** Shared, enriched universe (preferreds + CEFs) for every module. */
import { createContext, useContext } from "react";
import type { CefRow, PreferredRow } from "../finkit/types";
import { couponStructure, creditTier, ratingNotch, type CouponStructure, type CreditTier } from "../quant/credit";
import { COUPON_OVERRIDES } from "@/config/universe";
import { api, useLoad } from "./api";

export interface PrefX extends PreferredRow {
  coupon: CouponStructure; tier: CreditTier; notch: number | null;
  /** Issued by a closed-end fund (issuer found in the CEF universe, or "Fund" in the name). */ cef_pref?: boolean;
  /** The issuing fund's asset id when it is in the CEF universe. */ cef_issuer?: string | null;
}
export interface UniverseResp<T> { rows: T[]; calls: number; caveats: string[]; crawledAt: string; notes: string[]; source: "live" | "mock" }

export function enrichPrefs(rows: PreferredRow[]): PrefX[] {
  return rows.map((r) => ({
    ...r,
    coupon: couponStructure(r, COUPON_OVERRIDES, r.asset_id),
    tier: creditTier(r.sp_rating, r.moodys_rating),
    notch: ratingNotch(r.sp_rating, r.moodys_rating),
  }));
}

export function usePreferredUniverse() {
  return useLoad(() => api<UniverseResp<PreferredRow>>("/api/universe?kind=preferreds").then((d) => ({ ...d, rows: enrichPrefs(d.rows) })), []);
}
export function useCefUniverse() {
  return useLoad(() => api<UniverseResp<CefRow>>("/api/universe?kind=cefs"), []);
}

export interface Benchmark { query: string; role: string; label: string; asset_id: string | null; name?: string }
export function useBenchmarks() {
  return useLoad(() => api<{ items: Benchmark[]; notes?: string; source: string }>("/api/benchmarks"), []);
}

export const ModeContext = createContext<{ mode: "live" | "mock" | "unknown"; tickerLimit: number }>({ mode: "unknown", tickerLimit: 100 });
export const useMode = () => useContext(ModeContext);
