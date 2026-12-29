"use client";
import type { PriceBar, PriceHistory } from "../finkit/types";
import { fk, useLoad, type FkResponse } from "./api";
import type { PriceAdjust } from "../finkit/enums";

export const closes = (h: PriceHistory | undefined, id: string): Record<string, number> =>
  Object.fromEntries(Object.entries(h?.[id] ?? {}).map(([d, b]) => [d.slice(0, 10), b.price]));

export const field = (h: PriceHistory | undefined, id: string, f: keyof PriceBar): Record<string, number> =>
  Object.fromEntries(Object.entries(h?.[id] ?? {}).filter(([, b]) => typeof b[f] === "number").map(([d, b]) => [d.slice(0, 10), b[f] as number]));

/** ONE batched historical-prices call for many ids. */
export function usePrices(ids: string[], start: string, opts: { adjust?: PriceAdjust; nav?: boolean; volume?: boolean } = {}) {
  const key = ids.join(",");
  return useLoad<FkResponse<PriceHistory>>(
    ids.length ? () => fk<"/v1/prices/historical", PriceHistory>("/v1/prices/historical", {
      queries: ids.map((asset_id) => ({ asset_id, start, frequency: "d" as const, adjust: opts.adjust ?? "splits", ...(opts.nav ? { include_nav: true } : {}), ...(opts.volume ? { include_volume: true } : {}) })),
    }) : null,
    [key, start, opts.adjust, opts.nav, opts.volume],
  );
}

/** Merge date-keyed series into chart rows. */
export function toRows(series: Record<string, Record<string, number>>): Record<string, unknown>[] {
  const dates = new Set<string>();
  Object.values(series).forEach((s) => Object.keys(s).forEach((d) => dates.add(d)));
  return [...dates].sort().map((date) => {
    const row: Record<string, unknown> = { date };
    for (const [k, s] of Object.entries(series)) row[k] = s[date] ?? null;
    return row;
  });
}

export function indexTo100(s: Record<string, number>): Record<string, number> {
  const ds = Object.keys(s).sort();
  if (!ds.length) return {};
  const b = s[ds[0]];
  return Object.fromEntries(ds.map((d) => [d, +(s[d] / b * 100).toFixed(3)]));
}

/** Many ids → several batched calls of `size` ids (keeps each response small), merged. */
export function usePricesChunked(ids: string[], start: string, adjust: PriceAdjust = "dividends", size = 50) {
  const key = ids.join(",");
  return useLoad<FkResponse<PriceHistory>>(
    ids.length ? async () => {
      const parts: string[][] = [];
      for (let i = 0; i < ids.length; i += size) parts.push(ids.slice(i, i + size));
      const out = await Promise.all(parts.map((p) => fk<"/v1/prices/historical", PriceHistory>("/v1/prices/historical", { queries: p.map((asset_id) => ({ asset_id, start, frequency: "d" as const, adjust })) })));
      return {
        results: Object.assign({}, ...out.map((o) => o.results)),
        notes: out.map((o) => o.notes ?? "").join(""),
        source: out[0]?.source ?? "mock",
      };
    } : null,
    [key, start, adjust],
  );
}
