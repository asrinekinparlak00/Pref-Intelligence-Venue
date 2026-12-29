"use client";
import { useMemo, useState, type ReactNode } from "react";

export interface Col<T> {
  key: string;
  label: ReactNode;
  value?: (r: T) => number | string | null | undefined;
  render?: (r: T) => ReactNode;
  align?: "left" | "right" | "center";
  title?: string;
  width?: string;
}

export function DataTable<T>({ rows, cols, rowKey, onRowClick, initialSort, maxHeight = "60vh", selectedKey, empty = "No rows." }: {
  rows: T[]; cols: Col<T>[]; rowKey: (r: T) => string; onRowClick?: (r: T) => void;
  initialSort?: { key: string; desc?: boolean }; maxHeight?: string; selectedKey?: string | null; empty?: string;
}) {
  const [sort, setSort] = useState(initialSort ?? null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const c = cols.find((x) => x.key === sort.key);
    if (!c?.value) return rows;
    const get = c.value;
    return [...rows].sort((a, b) => {
      const x = get(a), y = get(b);
      if (x === null || x === undefined || (typeof x === "number" && !Number.isFinite(x))) return 1;
      if (y === null || y === undefined || (typeof y === "number" && !Number.isFinite(y))) return -1;
      const r = x < y ? -1 : x > y ? 1 : 0;
      return sort.desc ? -r : r;
    });
  }, [rows, cols, sort]);

  return (
    <div className="overflow-auto" style={{ maxHeight }}>
      <table className="w-full border-collapse text-xs">
        <thead className="sticky top-0 z-[1] bg-ink-800">
          <tr>
            {cols.map((c) => (
              <th key={c.key} title={c.title} style={{ width: c.width }}
                onClick={() => c.value && setSort((s) => (s?.key === c.key ? { key: c.key, desc: !s.desc } : { key: c.key, desc: true }))}
                className={`select-none whitespace-nowrap border-b border-ink-600 px-2 py-1.5 text-2xs font-semibold uppercase tracking-wider text-fg-muted ${c.value ? "cursor-pointer hover:text-fg" : ""} ${c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left"}`}>
                {c.label}{sort?.key === c.key ? (sort.desc ? " ▼" : " ▲") : ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.length === 0 && (<tr><td colSpan={cols.length} className="px-2 py-4 text-center text-fg-muted">{empty}</td></tr>)}
          {sorted.map((r) => {
            const k = rowKey(r);
            return (
              <tr key={k} onClick={onRowClick ? () => onRowClick(r) : undefined}
                className={`border-b border-ink-800 ${onRowClick ? "cursor-pointer hover:bg-ink-800" : ""} ${selectedKey === k ? "bg-accent-soft/40" : ""}`}>
                {cols.map((c) => (
                  <td key={c.key} className={`num whitespace-nowrap px-2 py-1 ${c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left"}`}>
                    {c.render ? c.render(r) : String(c.value?.(r) ?? "—")}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
