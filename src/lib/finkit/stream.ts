/**
 * FinKit WebSocket stream client (server-side; the key is sent as a header).
 *  - ≤100 asset ids per subscribe frame, ≤ budget.limit subscriptions total
 *  - reconnect with backoff on any close; resubscribe (server does not remember)
 *  - proactive reconnect on `status: reconnect` (55-minute session limit)
 *  - stop (no retry) on 4401 / 4402 / 4403 / 1013; surface 4429 and slow_consumer
 */
import "server-only";
import WebSocket from "ws";
import type { StreamChannel } from "./enums";
import type { StreamEvent } from "./types";
import { chunk } from "./budget";

export type StreamStatus =
  | { type: "status"; status: string; reason?: string; detail?: unknown }
  | { type: "error"; error: string; fatal: boolean; code?: number }
  | { type: "subscribed"; channel: StreamChannel; asset_ids: string[]; notes?: string };

type Listener = (ev: StreamEvent | StreamStatus) => void;

const FATAL: Record<number, string> = {
  4401: "invalid_api_key", 4402: "subscription_required", 4403: "plan_required", 1013: "auth_unavailable",
};

export class FinKitStream {
  private ws: WebSocket | null = null;
  private subs = new Map<StreamChannel, Set<string>>();
  private listeners = new Set<Listener>();
  private backoff = 1000;
  private stopped = false;
  private fatal: string | null = null;

  /**
   * @param maxSubs  cap on subscriptions that count against the plan (100)
   * @param isUncapped  asset ids the server does not count (limits.uncapped_asset_types: preferreds, CEFs)
   * @param maxUncapped  safety ceiling for uncapped subscriptions
   */
  constructor(private url: string, private apiKey: string, private maxSubs = 100, private isUncapped: (assetId: string) => boolean = () => false, private maxUncapped = 1000) {}

  on(l: Listener) { this.listeners.add(l); return () => this.listeners.delete(l); }
  private emit(ev: StreamEvent | StreamStatus) { this.listeners.forEach((l) => l(ev)); }
  totalSubs() { let n = 0; this.subs.forEach((s) => s.forEach((a) => { if (!this.isUncapped(a)) n++; })); return n; }
  uncappedSubs() { let n = 0; this.subs.forEach((s) => s.forEach((a) => { if (this.isUncapped(a)) n++; })); return n; }

  connect() {
    if (this.fatal || this.stopped) return;
    const ws = new WebSocket(this.url, { headers: { "x-api-key": this.apiKey } });
    this.ws = ws;
    ws.on("open", () => { this.backoff = 1000; });
    ws.on("message", (buf) => {
      let msg: Record<string, unknown>;
      try { msg = JSON.parse(buf.toString()); } catch { return; }
      if (msg.type === "status" && msg.status === "authenticated") {
        this.emit({ type: "status", status: "authenticated", detail: msg.limits });
        this.resubscribe();
      } else if (msg.type === "status" && msg.status === "reconnect") {
        this.emit({ type: "status", status: "reconnecting", reason: String(msg.reason ?? "session_limit") });
        ws.close(1000);
      } else if (msg.type === "error") {
        const err = String(msg.error);
        this.emit({ type: "error", error: err, fatal: Object.values(FATAL).includes(err) });
      } else {
        this.emit(msg as unknown as StreamEvent | StreamStatus);
      }
    });
    ws.on("close", (code, reason) => {
      const r = reason.toString();
      if (FATAL[code]) {
        this.fatal = FATAL[code];
        this.emit({ type: "error", error: this.fatal, fatal: true, code });
        return;
      }
      if (code === 4429) this.emit({ type: "error", error: "too_many_connections (max 3 per account)", fatal: false, code });
      if (r.includes("slow_consumer")) this.emit({ type: "error", error: "slow_consumer: subscribe to fewer assets", fatal: false, code });
      if (this.stopped) return;
      const wait = Math.min(30_000, this.backoff);
      this.backoff *= 2;
      this.emit({ type: "status", status: "disconnected", reason: `code ${code}; retry in ${wait} ms` });
      setTimeout(() => this.connect(), wait);
    });
    ws.on("error", () => { /* close handler does the work */ });
  }

  private send(obj: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
  }

  private resubscribe() {
    this.subs.forEach((ids, channel) => {
      for (const part of chunk([...ids], 100)) this.send({ action: "subscribe", channel, asset_ids: part });
    });
  }

  /** Adds subscriptions, refusing any that would breach maxSubs. Returns what was rejected. */
  subscribe(channel: StreamChannel, assetIds: string[]): string[] {
    const set = this.subs.get(channel) ?? new Set<string>();
    const fresh = assetIds.filter((a) => !set.has(a));
    let room = this.maxSubs - this.totalSubs(), roomU = this.maxUncapped - this.uncappedSubs();
    const ok = fresh.filter((a) => (this.isUncapped(a) ? roomU-- > 0 : room-- > 0));
    const refused = fresh.filter((a) => !ok.includes(a));
    ok.forEach((a) => set.add(a));
    this.subs.set(channel, set);
    for (const part of chunk(ok, 100)) this.send({ action: "subscribe", channel, asset_ids: part });
    return refused;
  }

  unsubscribe(channel: StreamChannel, assetIds?: string[]) {
    const set = this.subs.get(channel);
    if (!set) return;
    if (!assetIds) { this.subs.delete(channel); this.send({ action: "unsubscribe", channel }); return; }
    assetIds.forEach((a) => set.delete(a));
    for (const part of chunk(assetIds, 100)) this.send({ action: "unsubscribe", channel, asset_ids: part });
  }

  close() { this.stopped = true; this.ws?.close(1000); }
}
