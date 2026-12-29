"use client";
import type { ReactNode } from "react";
import type { ParsedNote } from "@/lib/finkit/notes";
import type { ApiError } from "@/lib/client/api";

export function Panel({ title, sub, right, children, className = "", dense = false }: { title?: ReactNode; sub?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; dense?: boolean }) {
  return (
    <section className={`rounded-md border border-ink-700 bg-ink-850 ${className}`}>
      {(title || right) && (
        <header className="flex items-center justify-between gap-3 border-b border-ink-700 px-3 py-2">
          <div className="min-w-0">
            <h2 className="truncate text-xs font-semibold uppercase tracking-wider text-fg">{title}</h2>
            {sub && <p className="truncate text-2xs text-fg-muted">{sub}</p>}
          </div>
          {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
        </header>
      )}
      <div className={dense ? "" : "p-3"}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, sub, toneClass = "text-fg" }: { label: string; value: ReactNode; sub?: ReactNode; toneClass?: string }) {
  return (
    <div className="min-w-0 rounded border border-ink-700 bg-ink-900 px-3 py-2">
      <div className="truncate text-2xs uppercase tracking-wider text-fg-muted">{label}</div>
      <div className={`num mt-0.5 truncate text-lg font-semibold ${toneClass}`}>{value}</div>
      {sub && <div className="truncate text-2xs text-fg-dim">{sub}</div>}
    </div>
  );
}

const BADGE: Record<string, string> = {
  neutral: "border-ink-600 text-fg-muted",
  accent: "border-accent/50 text-accent",
  up: "border-up/50 text-up",
  down: "border-down/50 text-down",
  warn: "border-warn/50 text-warn",
};
export function Badge({ children, tone = "neutral", title }: { children: ReactNode; tone?: keyof typeof BADGE; title?: string }) {
  return <span title={title} className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-px text-2xs font-medium ${BADGE[tone]}`}>{children}</span>;
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return <div className="flex items-center gap-2 p-4 text-xs text-fg-muted"><span className="h-2 w-2 animate-pulse rounded-full bg-accent" />{label}…</div>;
}

export function ErrorBox({ error }: { error: ApiError | null }) {
  if (!error) return null;
  return (
    <div className="rounded border border-down/40 bg-down/10 p-3 text-xs text-down">
      <div className="font-semibold">⚠ {error.kind}</div>
      <div className="mt-1 text-fg">{error.userMessage}</div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="p-4 text-xs text-fg-muted">ⓘ {children}</div>;
}

/** FinKit `notes` + module caveats. Never hide a partial result. */
export function Caveats({ notes = [], items = [], title = "Data caveats" }: { notes?: ParsedNote[]; items?: ReactNode[]; title?: string }) {
  if (!notes.length && !items.length) return null;
  return (
    <details className="rounded border border-warn/30 bg-warn/5 text-2xs text-fg-muted" open={notes.some((n) => n.kind === "missing")}>
      <summary className="cursor-pointer select-none px-2 py-1 font-semibold text-warn">⚠ {title} ({notes.length + items.length})</summary>
      <ul className="space-y-0.5 px-4 pb-2">
        {notes.map((n, i) => (<li key={"n" + i}><span className="text-warn">[{n.kind}]</span> {n.text}</li>))}
        {items.map((x, i) => (<li key={"c" + i}>{x}</li>))}
      </ul>
    </details>
  );
}

export function FilterBar({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-end gap-3 rounded-md border border-ink-700 bg-ink-900 px-3 py-2">{children}</div>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-0.5">
      <span className="text-2xs uppercase tracking-wider text-fg-dim">{label}</span>
      {children}
    </label>
  );
}

export function Select<T extends string>({ value, onChange, options, className = "" }: { value: T; onChange: (v: T) => void; options: readonly (T | { value: T; label: string })[]; className?: string }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as T)} className={`h-7 rounded border border-ink-600 bg-ink-800 px-2 text-xs text-fg outline-none focus:border-accent ${className}`}>
      {options.map((o) => { const v = typeof o === "string" ? o : o.value; const l = typeof o === "string" ? o : o.label; return <option key={v} value={v}>{l}</option>; })}
    </select>
  );
}

export function NumberInput({ value, onChange, step = 1, min, max, className = "w-20" }: { value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; className?: string }) {
  return <input type="number" value={value} step={step} min={min} max={max} onChange={(e) => onChange(Number(e.target.value))} className={`num h-7 rounded border border-ink-600 bg-ink-800 px-2 text-xs text-fg outline-none focus:border-accent ${className}`} />;
}

export function TextInput({ value, onChange, placeholder, className = "w-48" }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  return <input value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={`h-7 rounded border border-ink-600 bg-ink-800 px-2 text-xs text-fg outline-none placeholder:text-fg-dim focus:border-accent ${className}`} />;
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div className="inline-flex h-7 overflow-hidden rounded border border-ink-600">
      {options.map((o) => (
        <button key={o.value} onClick={() => onChange(o.value)} className={`px-2 text-xs ${value === o.value ? "bg-accent-soft text-accent" : "bg-ink-800 text-fg-muted hover:text-fg"}`}>{o.label}</button>
      ))}
    </div>
  );
}

export function Grid({ children, cols = "md:grid-cols-4" }: { children: ReactNode; cols?: string }) {
  return <div className={`grid grid-cols-2 gap-2 ${cols}`}>{children}</div>;
}

export function Drawer({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50" onClick={onClose}>
      <aside className="h-full w-full max-w-2xl overflow-y-auto border-l border-ink-600 bg-ink-900 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-ink-700 bg-ink-900 px-4 py-3">
          <div className="text-sm font-semibold">{title}</div>
          <button onClick={onClose} className="rounded border border-ink-600 px-2 py-0.5 text-xs text-fg-muted hover:text-fg">Close ✕</button>
        </header>
        <div className="space-y-3 p-4">{children}</div>
      </aside>
    </div>
  );
}

export function SourceTag({ source }: { source?: string }) {
  if (!source) return null;
  return <Badge tone={source === "live" ? "up" : "warn"}>{source === "live" ? "LIVE FinKit" : "MOCK data"}</Badge>;
}
