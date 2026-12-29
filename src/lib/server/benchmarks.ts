import "server-only";
import { BENCHMARKS, type BenchmarkSpec } from "@/config/universe";
import type { FinKitSource } from "../finkit/client";
import type { SearchResult } from "../finkit/types";

export interface ResolvedBenchmark extends BenchmarkSpec { asset_id: string | null; name?: string; candidates: string[] }
const cache = new Map<string, ResolvedBenchmark[]>();

/** Resolve benchmark queries in ONE batched search; prefer exact US ETF symbol match. */
export async function resolveBenchmarks(src: FinKitSource): Promise<{ items: ResolvedBenchmark[]; notes?: string }> {
  if (cache.has(src.mode)) return { items: cache.get(src.mode)! };
  const specs = BENCHMARKS[src.mode];
  const env = await src.call("/v1/assets/search", { queries: specs.map((s) => s.query) });
  const results = env.results as SearchResult[];
  const items = specs.map((s, i) => {
    const ms = results[i]?.matches ?? [];
    const US = ["NYSE", "NASDAQ", "AMEX", "CBOE", "BATS", "ARCA"];
    const best = ms.find((m) => m.asset_id.split(":")[0] === s.query && US.includes(m.exchange)) ?? ms.find((m) => m.asset_id.split(":")[0] === s.query) ?? null;
    return { ...s, asset_id: best?.asset_id ?? null, name: best?.name, candidates: ms.map((m) => m.asset_id) };
  });
  cache.set(src.mode, items);
  return { items, notes: env.notes };
}
