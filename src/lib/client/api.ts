"use client";
/** Browser-side access to the server proxy. Small cache + in-flight de-duplication. */
import { useEffect, useRef, useState } from "react";
import type { EndpointPath, RequestOf } from "../finkit/schemas";
import type { Envelope } from "../finkit/types";
import { parseNotes, type ParsedNote } from "../finkit/notes";

export interface ApiError { kind: string; userMessage: string; status: number }
export type FkResponse<T> = Envelope<T> & { source: "live" | "mock" };

const cache = new Map<string, { at: number; data: unknown }>();
const inflight = new Map<string, Promise<unknown>>();
const TTL = 5 * 60_000;

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const key = url + (init?.body ?? "");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.data as T;
  if (inflight.has(key)) return inflight.get(key) as Promise<T>;
  const p = (async () => {
    const res = await fetch(url, init);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw { kind: json.kind ?? "error", userMessage: json.userMessage ?? `HTTP ${res.status}`, status: res.status } as ApiError;
    cache.set(key, { at: Date.now(), data: json });
    return json as T;
  })();
  inflight.set(key, p);
  try { return await p; } finally { inflight.delete(key); }
}

export function fk<P extends EndpointPath, T = unknown>(path: P, body: RequestOf<P>): Promise<FkResponse<T>> {
  return getJson<FkResponse<T>>(`/api/finkit${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}
export const api = <T,>(url: string) => getJson<T>(url);

export interface Loadable<T> { data: T | null; error: ApiError | null; loading: boolean; notes: ParsedNote[]; source?: "live" | "mock" }

/** Generic loader hook. `deps` controls refetch; pass null fn to skip. */
export function useLoad<T>(fn: (() => Promise<T>) | null, deps: unknown[]): Loadable<T> {
  const [state, setState] = useState<Loadable<T>>({ data: null, error: null, loading: !!fn, notes: [] });
  const seq = useRef(0);
  useEffect(() => {
    if (!fn) { setState({ data: null, error: null, loading: false, notes: [] }); return; }
    const my = ++seq.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    fn().then(
      (data) => {
        if (my !== seq.current) return;
        const d = data as unknown as { notes?: string | string[]; source?: "live" | "mock" };
        const raw = Array.isArray(d?.notes) ? d.notes.join("\n") : d?.notes;
        setState({ data, error: null, loading: false, notes: parseNotes(raw), source: d?.source });
      },
      (error: ApiError) => my === seq.current && setState({ data: null, error, loading: false, notes: [] }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

export const useFk = <P extends EndpointPath, T = unknown>(path: P, body: RequestOf<P> | null) =>
  useLoad<FkResponse<T>>(body ? () => fk<P, T>(path, body) : null, [path, JSON.stringify(body)]);

/** Subscribe to the server stream relay. Returns latest messages via callback. */
export function useStream(owner: string, subs: Partial<Record<"quotes" | "trades" | "imbalance", string[]>>, onMsg: (m: Record<string, unknown>) => void, enabled = true) {
  const cb = useRef(onMsg);
  cb.current = onMsg;
  const key = JSON.stringify(subs);
  useEffect(() => {
    if (!enabled) return;
    const qs = new URLSearchParams({ owner });
    for (const [ch, ids] of Object.entries(subs)) if (ids?.length) qs.set(ch, ids.join(","));
    const es = new EventSource(`/api/stream?${qs}`);
    es.onmessage = (e) => { try { cb.current(JSON.parse(e.data)); } catch {} };
    return () => es.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, key, enabled]);
}

/** Shift an ISO date by n days. */
export function daysAgo(n: number, from = new Date()): string {
  const d = new Date(from);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}
