/**
 * Ticker budget. The account can only watch a fixed number of tickers at once
 * (default 100, FINKIT_TICKER_LIMIT). Every live-stream subscription and every
 * auction-imbalance pull leases tickers from ONE shared pool, so modules can never
 * jointly exceed the cap. Leases carry a priority; when the pool is full a higher
 * priority request evicts the lowest-priority leases, and the eviction is reported.
 *
 * Pure logic (no I/O) so it runs in the browser store and the server relay alike.
 */
export interface Lease {
  owner: string;      // module id, e.g. "auctions"
  assetId: string;
  priority: number;   // higher wins
  since: number;
}

export interface BudgetResult {
  granted: string[];
  rejected: string[];
  evicted: Lease[];
}

export class TickerBudget {
  private leases: Lease[] = [];
  constructor(public readonly limit = 100) {}

  /** Unique asset ids currently held (one ticker counted once across modules/channels). */
  held(): string[] {
    return [...new Set(this.leases.map((l) => l.assetId))];
  }
  used() { return this.held().length; }
  free() { return this.limit - this.used(); }
  byOwner(owner: string) { return this.leases.filter((l) => l.owner === owner).map((l) => l.assetId); }
  snapshot() { return { limit: this.limit, used: this.used(), leases: [...this.leases] }; }

  request(owner: string, assetIds: string[], priority = 0, allowEvict = true): BudgetResult {
    const granted: string[] = [], rejected: string[] = [], evicted: Lease[] = [];
    for (const id of assetIds) {
      if (this.leases.some((l) => l.owner === owner && l.assetId === id)) { granted.push(id); continue; }
      const alreadyHeld = this.leases.some((l) => l.assetId === id);
      if (alreadyHeld || this.used() < this.limit) {
        this.leases.push({ owner, assetId: id, priority, since: Date.now() });
        granted.push(id);
        continue;
      }
      if (!allowEvict) { rejected.push(id); continue; }
      // find a ticker whose max lease priority is lowest and below ours
      const prioOf = new Map<string, number>();
      for (const l of this.leases) prioOf.set(l.assetId, Math.max(prioOf.get(l.assetId) ?? -Infinity, l.priority));
      const victim = [...prioOf.entries()].sort((a, b) => a[1] - b[1])[0];
      if (!victim || victim[1] >= priority) { rejected.push(id); continue; }
      const gone = this.leases.filter((l) => l.assetId === victim[0]);
      this.leases = this.leases.filter((l) => l.assetId !== victim[0]);
      evicted.push(...gone);
      this.leases.push({ owner, assetId: id, priority, since: Date.now() });
      granted.push(id);
    }
    return { granted, rejected, evicted };
  }

  release(owner: string, assetIds?: string[]) {
    this.leases = this.leases.filter((l) => !(l.owner === owner && (!assetIds || assetIds.includes(l.assetId))));
  }
}

/** Split a list into request-sized chunks (FinKit stream: ≤100 ids per subscribe frame). */
export function chunk<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

/** Rank candidates by a score and keep the top `cap` (used to fit a watchlist inside the budget). */
export function topN<T>(xs: T[], score: (x: T) => number, cap: number): { kept: T[]; dropped: T[] } {
  const sorted = [...xs].sort((a, b) => score(b) - score(a));
  return { kept: sorted.slice(0, cap), dropped: sorted.slice(cap) };
}
