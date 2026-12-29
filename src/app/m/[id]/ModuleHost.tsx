"use client";
import { VIEWS } from "@/modules/views";
import { moduleById } from "@/modules/registry";

export function ModuleHost({ id }: { id: string }) {
  const View = VIEWS[id];
  const m = moduleById(id)!;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-base font-semibold">{m.title}</h1>
          <p className="text-xs text-fg-muted">{m.description}</p>
        </div>
        <div className="flex flex-wrap gap-1">{m.endpoints.map((e) => <code key={e} className="rounded bg-ink-800 px-1 text-[10px] text-fg-dim">{e}</code>)}</div>
      </div>
      {View ? <View /> : <div className="text-xs text-fg-muted">Module view not registered.</div>}
    </div>
  );
}
