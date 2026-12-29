"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { LEVELS, MODULES, type Level } from "@/modules/registry";
import { ModeContext } from "@/lib/client/universe";

interface Status { mode: "live" | "mock"; reason: string; tickerLimit: number; demo?: boolean }
interface Budget { limit: number; used: number; owners: Record<string, number>; uncapped?: number }

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [status, setStatus] = useState<Status | null>(null);
  const [budget, setBudget] = useState<Budget | null>(null);
  useEffect(() => { fetch("/api/status").then((r) => r.json()).then(setStatus).catch(() => {}); }, []);
  useEffect(() => {
    const tick = () => fetch("/api/budget").then((r) => r.json()).then(setBudget).catch(() => {});
    tick();
    const t = setInterval(tick, 4000);
    return () => clearInterval(t);
  }, []);
  const current = MODULES.find((m) => path?.startsWith(`/m/${m.id}`));
  const used = budget?.used ?? 0, limit = budget?.limit ?? status?.tickerLimit ?? 100;
  const pct = Math.min(100, (used / limit) * 100);

  return (
    <ModeContext.Provider value={{ mode: status?.mode ?? "unknown", tickerLimit: limit }}>
      <div className="flex h-screen overflow-hidden">
        <nav className="flex w-60 shrink-0 flex-col border-r border-ink-700 bg-ink-900">
          <Link href="/" className="border-b border-ink-700 px-4 py-3">
            <div className="text-sm font-bold tracking-wide text-fg">PREF INTELLIGENCE</div>
            <div className="text-2xs uppercase tracking-[0.25em] text-accent">Venue</div>
          </Link>
          <div className="flex-1 overflow-y-auto py-2">
            {([0, 1, 2, 3] as Level[]).map((lv) => (
              <div key={lv} className="mb-2">
                <div className="px-4 pb-1 pt-2 text-2xs font-semibold uppercase tracking-wider text-fg-dim" title={LEVELS[lv].hint}>{LEVELS[lv].label}</div>
                {MODULES.filter((m) => m.level === lv).map((m) => {
                  const active = current?.id === m.id;
                  return (
                    <Link key={m.id} href={`/m/${m.id}`} className={`mx-2 flex items-center justify-between rounded px-2 py-1.5 text-xs ${active ? "bg-accent-soft text-accent" : "text-fg-muted hover:bg-ink-800 hover:text-fg"}`}>
                      <span>{m.short}</span>
                      <span className="flex gap-1">
                        {m.traderPlan && <span className="rounded border border-ink-600 px-1 text-[9px] text-fg-dim" title="Needs FinKit Trader plan">T</span>}
                        {m.usesBudget && <span className="rounded border border-ink-600 px-1 text-[9px] text-fg-dim" title="Uses the shared ticker budget">◎</span>}
                      </span>
                    </Link>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="border-t border-ink-700 p-3 text-2xs text-fg-muted">
            <div className="mb-1 flex justify-between" title="Live stream subscriptions that count against FinKit's 100 cap (stocks, ETFs). Preferreds and CEFs are not counted."><span>Ticker budget</span><span className="num">{used} / {limit}</span></div>
            <div className="h-1.5 overflow-hidden rounded bg-ink-700"><div className={`h-full ${pct > 90 ? "bg-down" : pct > 70 ? "bg-warn" : "bg-accent"}`} style={{ width: `${pct}%` }} /></div>
            <div className="mt-1 flex justify-between" title="Preferreds and CEFs streamed outside the cap (FinKit: uncapped_asset_types)"><span>Prefs / CEFs live</span><span className="num">{budget?.uncapped ?? 0} · uncapped</span></div>
            {budget && Object.keys(budget.owners).length > 0 && (
              <div className="mt-1 space-y-0.5">{Object.entries(budget.owners).map(([o, n]) => <div key={o} className="flex justify-between"><span>{o}</span><span className="num">{n}</span></div>)}</div>
            )}
          </div>
        </nav>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-11 shrink-0 items-center justify-between border-b border-ink-700 bg-ink-900 px-4">
            <div className="flex min-w-0 items-center gap-2 text-xs">
              <span className="text-fg-dim">{current ? LEVELS[current.level].label : "Home"}</span>
              {current && <><span className="text-fg-dim">›</span><span className="truncate font-semibold">{current.title}</span></>}
            </div>
            <div className="flex items-center gap-2">
              {status && (
                <span title={status.reason} className={`rounded border px-2 py-0.5 text-2xs font-semibold ${status.mode === "live" ? "border-up/50 text-up" : "border-warn/50 text-warn"}`}>
                  {status.mode === "live" ? "● LIVE · FinKit" : status.demo ? "● PUBLIC DEMO · synthetic data, invented tickers" : "● MOCK · synthetic demo data"}
                </span>
              )}
            </div>
          </header>
          <main className="min-h-0 flex-1 overflow-y-auto bg-ink-950 p-4">{children}</main>
        </div>
      </div>
    </ModeContext.Provider>
  );
}
