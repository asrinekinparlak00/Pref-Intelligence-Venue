/**
 * Full-universe crawler for the preferred and CEF screeners.
 * The screeners cap at 50 rows and have no offset, so we partition the space with
 * filters (exchange x frequency/category, then numeric ranges) and recursively split
 * any bucket that comes back full. Rows are de-duplicated by asset_id.
 * Rows whose split field is null cannot be reached by a range filter; a final
 * pass without the range filter recovers them when that bucket is small enough,
 * otherwise the gap is reported in `caveats`.
 */
import "server-only";
import { CEF_CATEGORIES, PREFERRED_EXCHANGES, PREFERRED_FREQUENCIES } from "./enums";
import type { FinKitSource } from "./client";
import type { CefRow, PreferredRow } from "./types";

const LIMIT = 50;
type F = Record<string, unknown>;

export interface CrawlResult<T> { rows: T[]; calls: number; caveats: string[]; crawledAt: string; notes: string[] }

async function crawl<T extends { asset_id: string }>(
  src: FinKitSource,
  path: "/v1/screen/preferreds" | "/v1/screen/cefs",
  seeds: F[][],
  rangeField: string,
  range: [number, number],
  sortBy: string,
): Promise<CrawlResult<T>> {
  const seen = new Map<string, T>();
  const caveats: string[] = [];
  const notes: string[] = [];
  let calls = 0;

  const run = async (filters: F[]) => {
    calls++;
    const env = await src.call(path, { filters, limit: LIMIT, sort_by: sortBy, sort_desc: false } as never);
    if (env.notes) notes.push(env.notes.trim());
    const rows = (env.results as T[]) ?? [];
    rows.forEach((r) => seen.set(r.asset_id, r));
    return rows;
  };

  const split = async (base: F[], lo: number, hi: number, depth: number): Promise<void> => {
    const rows = await run([...base, { field: rangeField, min: lo, max: hi }]);
    if (rows.length < LIMIT) return;
    if (depth > 12 || hi - lo < 1e-3) {
      caveats.push(`Bucket ${JSON.stringify(base)} ${rangeField}∈[${lo},${hi}] still full after ${depth} splits; some rows may be missing.`);
      return;
    }
    const mid = (lo + hi) / 2;
    await split(base, lo, mid, depth + 1);
    await split(base, mid + 1e-6, hi, depth + 1);
  };

  for (const base of seeds) {
    const first = await run(base);
    if (first.length < LIMIT) continue; // whole bucket fits, nulls included
    await split(base, range[0], range[1], 0);
    // rows with a null range field are unreachable once we split on it
    caveats.push(`Bucket ${JSON.stringify(base)} needed splitting on ${rangeField}; rows with null ${rangeField} in it may be missing.`);
  }
  return { rows: [...seen.values()], calls, caveats, crawledAt: new Date().toISOString(), notes };
}

export function crawlPreferreds(src: FinKitSource) {
  const seeds: F[][] = [];
  for (const ex of PREFERRED_EXCHANGES) for (const fr of PREFERRED_FREQUENCIES)
    seeds.push([{ field: "exchange", value: ex }, { field: "frequency", value: fr }]);
  return crawl<PreferredRow>(src, "/v1/screen/preferreds", seeds, "current_yield", [0, 100], "current_yield");
}

export function crawlCefs(src: FinKitSource) {
  const seeds: F[][] = CEF_CATEGORIES.map((c) => [{ field: "category", value: c }]);
  return crawl<CefRow>(src, "/v1/screen/cefs", seeds, "discount", [-100, 100], "discount");
}

// ---- process cache (survives across requests; refresh on demand) ---------
const TTL_MS = 6 * 60 * 60 * 1000;
const store = new Map<string, { at: number; data: CrawlResult<unknown>; pending?: Promise<CrawlResult<unknown>> }>();

export async function cachedUniverse<T>(key: "preferreds" | "cefs", src: FinKitSource, force = false): Promise<CrawlResult<T>> {
  const cacheKey = `${src.mode}:${key}`;
  const hit = store.get(cacheKey);
  if (hit && !force && Date.now() - hit.at < TTL_MS) return hit.data as CrawlResult<T>;
  if (hit?.pending) return hit.pending as Promise<CrawlResult<T>>;
  const pending = (key === "preferreds" ? crawlPreferreds(src) : crawlCefs(src)) as Promise<CrawlResult<unknown>>;
  store.set(cacheKey, { at: hit?.at ?? 0, data: hit?.data ?? { rows: [], calls: 0, caveats: [], crawledAt: "", notes: [] }, pending });
  try {
    const data = await pending;
    store.set(cacheKey, { at: Date.now(), data });
    return data as CrawlResult<T>;
  } catch (e) {
    store.delete(cacheKey);
    throw e;
  }
}
