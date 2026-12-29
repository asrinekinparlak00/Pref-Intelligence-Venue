import Link from "next/link";
import { LEVELS, MODULES, type Level } from "@/modules/registry";

export default function Home() {
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Pref Intelligence Venue</h1>
        <p className="mt-1 max-w-3xl text-xs text-fg-muted">
          Top-down analytics for US preferreds and closed-end funds on FinKit data. Start at market context and drill down to a single ticker&apos;s auction and quote microstructure.
          Each module is independent: open one, change it, or add a new one without touching the others.
        </p>
      </div>
      {([0, 1, 2, 3] as Level[]).map((lv) => (
        <section key={lv}>
          <h2 className="mb-2 text-2xs font-semibold uppercase tracking-wider text-fg-dim">{LEVELS[lv].label} <span className="normal-case tracking-normal text-fg-dim">· {LEVELS[lv].hint}</span></h2>
          <div className="grid gap-3 md:grid-cols-3">
            {MODULES.filter((m) => m.level === lv).map((m) => (
              <Link key={m.id} href={`/m/${m.id}`} className="group rounded-md border border-ink-700 bg-ink-850 p-3 hover:border-accent/60">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-semibold group-hover:text-accent">{m.title}</div>
                  {m.traderPlan && <span className="rounded border border-ink-600 px-1 text-2xs text-fg-dim">Trader plan</span>}
                </div>
                <p className="mt-1 text-xs text-fg-muted">{m.description}</p>
                <div className="mt-2 flex flex-wrap gap-1">{m.endpoints.map((e) => <code key={e} className="rounded bg-ink-800 px-1 text-[10px] text-fg-dim">{e}</code>)}</div>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
