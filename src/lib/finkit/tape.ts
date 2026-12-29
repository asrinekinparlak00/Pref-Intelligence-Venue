/**
 * Auction tape: records every live `imbalance` event the hub receives.
 * FinKit's HTTP /v1/auctions/imbalance keeps only the FINAL print of each session,
 * so the indicative build-up into 09:30 / 16:00 exists only on the stream. This keeps
 * it: in memory for today, and appended to .data/auction-tape/<NY date>.jsonl so past
 * build-ups survive restarts. Recording happens only while some page subscribes to
 * `imbalance` for that ticker (the subscription is what costs ticker budget).
 */
import "server-only";
import { appendFile, mkdir, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { StreamImbalance } from "./types";
import { nyDate } from "../time";

export type TapePoint = Pick<StreamImbalance, "ts" | "auction" | "auction_time" | "clearing_price" | "imbalance_shares" | "side" | "matched_shares">;
type Day = Map<string, TapePoint[]>;

// Serverless hosts (Vercel) only allow writes under /tmp; elsewhere keep it beside the app.
const DIR = path.join(process.env.PIV_DATA_DIR ?? (process.env.VERCEL ? "/tmp/piv" : path.join(process.cwd(), ".data")), "auction-tape");
const MAX_PER_ASSET = 5000;

class AuctionTape {
  private days = new Map<string, Day>();
  private dirReady: Promise<unknown> | null = null;
  private diskOk = true;

  record(ev: StreamImbalance) {
    const date = nyDate(ev.ts);
    const day = this.days.get(date) ?? new Map();
    this.days.set(date, day);
    const p: TapePoint = { ts: ev.ts, auction: ev.auction, auction_time: ev.auction_time, clearing_price: ev.clearing_price, imbalance_shares: ev.imbalance_shares, side: ev.side, matched_shares: ev.matched_shares };
    const arr = day.get(ev.asset_id) ?? [];
    if (arr.length < MAX_PER_ASSET) arr.push(p);
    day.set(ev.asset_id, arr);
    // keep only the last 3 days in memory; older days live on disk
    if (this.days.size > 3) this.days.delete([...this.days.keys()].sort()[0]);
    if (this.diskOk) {
      this.dirReady ??= mkdir(DIR, { recursive: true }).catch(() => (this.diskOk = false));
      this.dirReady.then(() => this.diskOk && appendFile(path.join(DIR, `${date}.jsonl`), JSON.stringify({ asset_id: ev.asset_id, ...p }) + "\n").catch(() => (this.diskOk = false)));
    }
  }

  async get(date: string, ids: string[]): Promise<{ events: Record<string, TapePoint[]>; from: "memory" | "disk" | "none" }> {
    const mem = this.days.get(date);
    if (mem) return { events: Object.fromEntries(ids.map((id) => [id, mem.get(id) ?? []])), from: "memory" };
    try {
      const txt = await readFile(path.join(DIR, `${date}.jsonl`), "utf8");
      const out: Record<string, TapePoint[]> = Object.fromEntries(ids.map((id) => [id, []]));
      for (const line of txt.split("\n")) {
        if (!line) continue;
        const { asset_id, ...p } = JSON.parse(line);
        if (out[asset_id]) out[asset_id].push(p);
      }
      return { events: out, from: "disk" };
    } catch { return { events: {}, from: "none" }; }
  }

  async dates(): Promise<string[]> {
    const disk = await readdir(DIR).then((f) => f.filter((x) => x.endsWith(".jsonl")).map((x) => x.slice(0, 10))).catch(() => []);
    return [...new Set([...disk, ...this.days.keys()])].sort().reverse();
  }
}

const g = globalThis as unknown as { __auctionTape?: AuctionTape };
export const tape = (g.__auctionTape ??= new AuctionTape());
