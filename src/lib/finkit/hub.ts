/**
 * StreamHub: ONE upstream FinKit connection shared by every browser tab/module.
 * Browser clients attach over Server-Sent Events (/api/stream). Subscriptions are
 * reference-counted and leased from the shared TickerBudget, counting each
 * (channel, asset) pair, which is exactly how FinKit counts its 100 per connection.
 * In mock mode a synthetic generator emits events with the same shapes.
 */
import "server-only";
import type { StreamChannel } from "./enums";
import type { StreamEvent } from "./types";
import { TickerBudget } from "./budget";
import { FinKitStream, type StreamStatus } from "./stream";
import { getSource, tickerLimit } from "./source";
import { seriesFor } from "./mock/market";
import { rngFor } from "./mock/rng";
import { tape } from "./tape";
import { cachedUniverse } from "./universe";
import { nyMinutes } from "../time";

type Lease = { type: "lease"; channel: StreamChannel; granted: string[]; rejected: string[]; evicted: { owner: string; key: string }[] };
type Msg = StreamEvent | StreamStatus | Lease | { type: "budget"; limit: number; used: number; owners: Record<string, number>; uncapped: number };
type Client = { id: string; owner: string; priority: number; send: (m: Msg) => void; keys: Set<string>; wants: Map<StreamChannel, Set<string>> };

const key = (c: StreamChannel, a: string) => `${c}|${a}`;

class StreamHub {
  budget = new TickerBudget(tickerLimit());
  private clients = new Map<string, Client>();
  private refs = new Map<string, Set<string>>(); // sub key -> client ids
  private upstream: FinKitStream | null = null;
  private mockTimer: ReturnType<typeof setInterval> | null = null;
  private seq = 0;
  private mockInd = new Map<string, number>();
  /**
   * FinKit does not count these asset types against the 100-subscription cap
   * (authenticated frame: limits.uncapped_asset_types, seen live as ["cef", "preferred"]).
   * They are streamed outside the ticker budget.
   */
  private uncappedTypes = new Set<string>(["cef", "preferred"]);
  private typeOf = new Map<string, "preferred" | "cef">();
  private typesLoading: Promise<void> | null = null;
  private uncappedKeys = new Set<string>();

  /** Load preferred / CEF ids from the cached universe crawl (does not block subscribing). */
  loadTypes(): Promise<void> {
    this.typesLoading ??= (async () => {
      const src = getSource();
      const [p, c] = await Promise.allSettled([cachedUniverse<{ asset_id: string }>("preferreds", src), cachedUniverse<{ asset_id: string }>("cefs", src)]);
      if (p.status === "fulfilled") p.value.rows.forEach((r) => this.typeOf.set(r.asset_id, "preferred"));
      if (c.status === "fulfilled") c.value.rows.forEach((r) => this.typeOf.set(r.asset_id, "cef"));
      if (p.status === "rejected" || c.status === "rejected") this.typesLoading = null; // retry next time
      this.reclassify();
    })();
    return this.typesLoading;
  }
  /**
   * The universe crawl can take ~20 s on a cold server, longer than the stream route waits.
   * Tabs that attached before it finished had preferreds leased from (or refused by) the
   * 100 budget. Once the types are known: hand those leases back and grant what was refused.
   */
  private reclassify() {
    let changed = false;
    for (const c of this.clients.values()) {
      for (const k of c.keys) {
        if (this.isUncapped(k.split("|")[1]) && !this.uncappedKeys.has(k)) {
          this.budget.release(c.owner, [k]); this.uncappedKeys.add(k); changed = true;
        }
      }
    }
    for (const c of this.clients.values()) {
      for (const [ch, want] of c.wants) {
        const missing = [...want].filter((a) => !c.keys.has(key(ch, a)));
        if (missing.length) { this.subscribe(c.id, ch, missing); changed = true; }
        if (changed) {
          const granted = [...want].filter((a) => c.keys.has(key(ch, a)));
          c.send({ type: "lease", channel: ch, granted, rejected: [...want].filter((a) => !c.keys.has(key(ch, a))), evicted: [] });
        }
      }
    }
    if (changed) this.broadcastBudget();
  }
  isUncapped(assetId: string): boolean {
    const t = this.typeOf.get(assetId);
    return !!t && this.uncappedTypes.has(t);
  }
  uncappedCount(): number { return new Set([...this.uncappedKeys].map((k) => k.split("|")[1])).size; }

  private ensureUpstream() {
    const src = getSource();
    if (src.mode === "live") {
      if (this.upstream) return;
      this.upstream = new FinKitStream(
        process.env.FINKIT_STREAM_URL ?? "wss://api.finkit.app/finkit-stream/v1/stream",
        process.env.FINKIT_API_KEY ?? "",
        this.budget.limit,
        (a) => this.isUncapped(a),
      );
      this.upstream.on((ev) => {
        // keep the uncapped list in step with what the server says
        if (ev.type === "status" && ev.status === "authenticated") {
          const u = (ev.detail as { uncapped_asset_types?: string[] } | undefined)?.uncapped_asset_types;
          if (Array.isArray(u)) this.uncappedTypes = new Set(u);
        }
        this.dispatch(ev);
      });
      this.upstream.connect();
    } else if (!this.mockTimer) {
      this.dispatch({ type: "status", status: "authenticated", detail: { mode: "mock", subscriptions: this.budget.limit } });
      this.mockTimer = setInterval(() => this.mockTick(), 400);
    }
  }

  attach(owner: string, priority: number, send: Client["send"]): string {
    void this.loadTypes();
    const id = `${owner}-${++this.seq}`;
    this.clients.set(id, { id, owner, priority, send, keys: new Set(), wants: new Map() });
    this.ensureUpstream();
    this.broadcastBudget();
    return id;
  }

  detach(clientId: string) {
    const c = this.clients.get(clientId);
    if (!c) return;
    for (const k of c.keys) this.unref(c, k);
    this.clients.delete(clientId);
    this.broadcastBudget();
  }

  subscribe(clientId: string, channel: StreamChannel, assetIds: string[]) {
    const c = this.clients.get(clientId);
    if (!c) return { granted: [], rejected: assetIds, evicted: [] };
    const want = c.wants.get(channel) ?? new Set<string>();
    assetIds.forEach((a) => want.add(a)); c.wants.set(channel, want);
    const free = assetIds.filter((a) => this.isUncapped(a));
    const capped = assetIds.filter((a) => !this.isUncapped(a));
    const res = this.budget.request(c.owner, capped.map((a) => key(channel, a)), c.priority);
    for (const a of free) { const k = key(channel, a); res.granted.push(k); this.uncappedKeys.add(k); }
    for (const ev of res.evicted) this.forceDrop(ev.assetId, ev.owner);
    const fresh: string[] = [];
    for (const k of res.granted) {
      const set = this.refs.get(k) ?? new Set();
      if (set.size === 0) fresh.push(k.split("|")[1]);
      set.add(c.id); this.refs.set(k, set); c.keys.add(k);
    }
    if (fresh.length && this.upstream) this.upstream.subscribe(channel, fresh);
    this.broadcastBudget();
    return {
      granted: res.granted.map((k) => k.split("|")[1]),
      rejected: res.rejected.map((k) => k.split("|")[1]),
      evicted: res.evicted.map((l) => ({ owner: l.owner, key: l.assetId })),
    };
  }

  private unref(c: Client, k: string) {
    const set = this.refs.get(k);
    set?.delete(c.id);
    c.keys.delete(k);
    this.budget.release(c.owner, [k]);
    if (!set || set.size === 0) {
      this.refs.delete(k);
      this.uncappedKeys.delete(k);
      const [ch, a] = k.split("|");
      this.upstream?.unsubscribe(ch as StreamChannel, [a]);
    }
  }

  private forceDrop(k: string, owner: string) {
    for (const c of this.clients.values()) if (c.owner === owner && c.keys.has(k)) {
      this.unref(c, k);
      c.send({ type: "status", status: "evicted", reason: `${k} evicted by a higher-priority module (ticker budget ${this.budget.limit})` });
    }
  }

  private dispatch(ev: StreamEvent | StreamStatus) {
    if (ev.type === "imbalance") tape.record(ev);
    if ("asset_id" in ev && ev.asset_id) {
      const ch: StreamChannel = ev.type === "trade" ? "trades" : ev.type === "quote" ? "quotes" : "imbalance";
      const set = this.refs.get(key(ch, ev.asset_id));
      set?.forEach((id) => this.clients.get(id)?.send(ev));
    } else {
      this.clients.forEach((c) => c.send(ev));
    }
  }

  private broadcastBudget() {
    const owners: Record<string, number> = {};
    for (const l of this.budget.snapshot().leases) owners[l.owner] = (owners[l.owner] ?? 0) + 1;
    const m = { type: "budget" as const, limit: this.budget.limit, used: this.budget.used(), owners, uncapped: this.uncappedCount() };
    this.clients.forEach((c) => c.send(m));
  }

  private mockTick() {
    const now = new Date();
    for (const k of this.refs.keys()) {
      const [ch, a] = k.split("|");
      const s = seriesFor(a);
      if (!s) continue;
      const g = rngFor(k + now.getTime());
      const last = s.price[s.price.length - 1] * (1 + g.normal() * 0.001);
      if (ch === "quotes" && g.r() < 0.8) {
        const sp = Math.max(0.01, +(last * (a.includes("-") ? 0.0018 : 0.0006) * (0.5 + g.r() * (g.r() < 0.06 ? 6 : 1.2))).toFixed(2));
        const bid = +(last - sp / 2).toFixed(2), ask = +(bid + sp).toFixed(2);
        this.dispatch({ type: "quote", asset_id: a, ts: now.toISOString(), bid, ask, bid_size: 300, ask_size: 200, mid: +((bid + ask) / 2).toFixed(4), spread: +(ask - bid).toFixed(2), bid_venue: "NYSE", ask_venue: "NYSE Arca", bid_mic: "XNYS", ask_mic: "ARCX" });
      } else if (ch === "trades" && g.r() < 0.5) {
        const trf = g.r() < 0.35;
        this.dispatch({ type: "trade", asset_id: a, ts: now.toISOString(), price: +last.toFixed(2), size: 100 * (1 + Math.floor(g.r() * 8)), exchange: trf ? 4 : 10, mic: trf ? null : "XNYS", venue: trf ? "FINRA TRF Carteret" : "NYSE", venue_type: trf ? "trf" : "exchange", trf_id: trf ? 201 : null, trf: trf ? "FINRA/NYSE TRF" : null, trf_mic: trf ? "XADF" : null, conditions: [0], id: String(this.seq++), tape: 1 });
      } else if (ch === "imbalance" && g.r() < 0.3) {
        // Indicative clearing price random-walks around the last price; side follows the drift,
        // so the build-up chart looks like a real auction forming. Morning → open, afternoon → close.
        const open = nyMinutes(now) < 12 * 60;
        const prev = this.mockInd.get(k) ?? last * (1 + (g.r() - 0.5) * 0.01);
        const ind = +(prev + (last - prev) * 0.05 + g.normal() * last * 0.0008).toFixed(3);
        this.mockInd.set(k, ind);
        const side = ind > last ? "buy" : ind < last ? "sell" : "none";
        this.dispatch({ type: "imbalance", asset_id: a, ts: now.toISOString(), auction: open ? "open" : "close", auction_time: open ? "09:30" : "16:00", imbalance_shares: Math.round(Math.abs(ind - last) / last * 4e6), side, matched_shares: g.r() < 0.05 ? 0 : Math.round(1500 + g.r() * 6000), clearing_price: ind, venue: "NYSE", mic: "XNYS" });
      }
    }
  }
}

const g = globalThis as unknown as { __finkitHub?: StreamHub };
export const hub = (g.__finkitHub ??= new StreamHub());
