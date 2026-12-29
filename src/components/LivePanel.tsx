"use client";
import { useState } from "react";
import { useStream } from "@/lib/client/api";
import { Badge } from "./ui";

export interface LeaseInfo { channel?: string; granted?: string[]; rejected?: string[]; evicted?: unknown[] }

/** Generic live-stream status strip with lease (budget) results. */
export function useLive(owner: string, subs: Partial<Record<"quotes" | "trades" | "imbalance", string[]>>, enabled: boolean, onEvent: (m: Record<string, unknown>) => void) {
  const [status, setStatus] = useState<string>("idle");
  const [leases, setLeases] = useState<LeaseInfo[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  useStream(owner, subs, (m) => {
    if (m.type === "lease") setLeases((l) => [...l.filter((x) => x.channel !== m.channel), m as LeaseInfo]);
    else if (m.type === "status") setStatus(`${m.status}${m.reason ? ` (${m.reason})` : ""}`);
    else if (m.type === "error") setErrors((e) => [...e.slice(-4), `${m.error}${m.fatal ? " (stopped)" : ""}`]);
    else if (m.type !== "keepalive" && m.type !== "budget") onEvent(m);
  }, enabled);
  return { status, leases, errors };
}

export function LiveStrip({ status, leases, errors }: { status: string; leases: LeaseInfo[]; errors: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-2xs text-fg-muted">
      <Badge tone={status.startsWith("authenticated") ? "up" : status === "idle" ? "neutral" : "warn"}>stream: {status}</Badge>
      {leases.map((l) => (
        <span key={l.channel}>{l.channel}: <span className="text-fg">{l.granted?.length ?? 0}</span> granted{l.rejected?.length ? <span className="text-down">, {l.rejected.length} over budget</span> : null}{l.evicted?.length ? <span className="text-warn">, {l.evicted.length} evicted</span> : null}</span>
      ))}
      {errors.map((e, i) => <Badge key={i} tone="down">{e}</Badge>)}
    </div>
  );
}
