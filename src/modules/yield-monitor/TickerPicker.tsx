"use client";
import { useMemo, useState } from "react";
import type { PrefX } from "@/lib/client/universe";
import type { CefRow } from "@/lib/finkit/types";

export interface Pickable { asset_id: string; label: string; sub: string; issuer?: string | null }

export function toPickables(prefs: PrefX[], cefs: CefRow[]): Pickable[] {
  return [
    ...prefs.map((p) => ({ asset_id: p.asset_id, label: p.symbol, sub: `${p.cef_pref ? "CEF pref · " : ""}${p.name}`, issuer: p.issuer_asset_id })),
    ...cefs.map((c) => ({ asset_id: c.asset_id, label: c.symbol, sub: `CEF · ${c.name}`, issuer: null })),
  ];
}

/** Search-as-you-type over the full universe; chips for the selection. */
export function TickerPicker({ all, selected, colors, onAdd, onRemove, max }: {
  all: Pickable[]; selected: string[]; colors: Record<string, string>; onAdd: (ids: string[]) => void; onRemove: (id: string) => void; max: number;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase().replace(/[\/\.\s]/g, "-");
    if (!s) return [];
    const norm = (x: string) => x.toLowerCase().replace(/[\/\.\s]/g, "-");
    return all.filter((p) => !selected.includes(p.asset_id) && (norm(p.asset_id).includes(s) || p.sub.toLowerCase().includes(q.trim().toLowerCase()))).slice(0, 12);
  }, [q, all, selected]);
  const byId = useMemo(() => new Map(all.map((p) => [p.asset_id, p])), [all]);
  const full = selected.length >= max;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {selected.map((id) => (
        <span key={id} className="inline-flex items-center gap-1 rounded border border-ink-600 bg-ink-800 px-1.5 py-0.5 text-xs" title={byId.get(id)?.sub}>
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: colors[id] }} />
          <span className="font-semibold">{byId.get(id)?.label ?? id}</span>
          <button onClick={() => onRemove(id)} className="ml-0.5 text-fg-dim hover:text-down">✕</button>
        </span>
      ))}
      <div className="relative">
        <input value={q} disabled={full} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) { onAdd([hits[0].asset_id]); setQ(""); } }}
          placeholder={full ? `max ${max} tickers` : "+ add preferred (e.g. BAC-K, CHSCL, GDV-H)"}
          className="h-7 w-64 rounded border border-ink-600 bg-ink-800 px-2 text-xs text-fg outline-none placeholder:text-fg-dim focus:border-accent disabled:opacity-50" />
        {open && hits.length > 0 && (
          <div className="absolute z-30 mt-1 max-h-80 w-[28rem] overflow-y-auto rounded border border-ink-600 bg-ink-900 shadow-2xl">
            {hits.map((h) => (
              <div key={h.asset_id} className="flex items-center justify-between gap-2 border-b border-ink-800 px-2 py-1 text-xs hover:bg-ink-800">
                <button onMouseDown={(e) => { e.preventDefault(); onAdd([h.asset_id]); setQ(""); }} className="min-w-0 flex-1 text-left">
                  <span className="font-semibold text-accent">{h.asset_id}</span> <span className="truncate text-fg-muted">{h.sub}</span>
                </button>
                {h.issuer && (
                  <button onMouseDown={(e) => { e.preventDefault(); onAdd(all.filter((p) => p.issuer === h.issuer && !selected.includes(p.asset_id)).map((p) => p.asset_id)); setQ(""); }}
                    className="shrink-0 rounded border border-ink-600 px-1 text-2xs text-fg-muted hover:text-fg" title="Add every preferred of this issuer">+ all {h.issuer.split(":")[0]}</button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
