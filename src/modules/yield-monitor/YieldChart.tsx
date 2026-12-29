"use client";
/**
 * Multi-ticker yield chart in the style of a trading terminal pane:
 * shared right-hand axis, crosshair with every ticker's value, last-value tags on the axis.
 */
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface SeriesDef { key: string; label: string; color: string }

function LastTag({ viewBox, value, color }: { viewBox?: { x: number; y: number; width: number }; value: string; color: string }) {
  if (!viewBox) return null;
  const x = viewBox.x + viewBox.width + 2;
  const y = viewBox.y;
  return (
    <g>
      <rect x={x} y={y - 9} width={50} height={18} rx={3} fill={color} />
      <text x={x + 25} y={y + 4} textAnchor="middle" fontSize={11} fontWeight={600} fill="#07090d">{value}</text>
    </g>
  );
}

export function YieldChart({ rows, series, height = 420, yFmt, xFmt, unit }: {
  rows: Record<string, unknown>[]; series: SeriesDef[]; height?: number; yFmt: (v: number) => string; xFmt: (x: string) => string; unit: string;
}) {
  if (!rows.length) return <div className="p-6 text-xs text-fg-muted">ⓘ No observations for these tickers in this window.</div>;
  const last: Record<string, number | null> = {};
  for (const s of series) {
    for (let i = rows.length - 1; i >= 0; i--) { const v = rows[i][s.key]; if (typeof v === "number") { last[s.key] = v; break; } }
  }
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={rows} margin={{ top: 10, right: 58, bottom: 0, left: 4 }}>
        <CartesianGrid stroke="#1e2632" strokeDasharray="2 4" />
        <XAxis dataKey="t" stroke="#3a4657" tick={{ fill: "#8b97a8", fontSize: 10 }} tickLine={false} minTickGap={60} tickFormatter={xFmt} />
        <YAxis orientation="right" stroke="#3a4657" tick={{ fill: "#8b97a8", fontSize: 10 }} tickLine={false} width={46} domain={["auto", "auto"]} tickFormatter={yFmt} />
        <Tooltip
          cursor={{ stroke: "#8b97a8", strokeDasharray: "4 4" }}
          content={({ active, payload, label }) => {
            if (!active || !payload?.length) return null;
            const items = [...payload].filter((p) => typeof p.value === "number").sort((a, b) => (b.value as number) - (a.value as number));
            return (
              <div className="rounded border border-ink-600 bg-ink-950/95 px-2 py-1.5 text-2xs shadow-xl">
                <div className="mb-1 text-fg-muted">{xFmt(String(label))}</div>
                {items.map((p) => (
                  <div key={String(p.dataKey)} className="flex items-center justify-between gap-4">
                    <span className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-3" style={{ background: p.color }} />{p.name}</span>
                    <span className="num font-semibold text-fg">{yFmt(p.value as number)}{unit}</span>
                  </div>
                ))}
              </div>
            );
          }}
        />
        {series.map((s) => (
          <Line key={s.key} type="linear" dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
        ))}
        {series.map((s) => last[s.key] !== undefined && last[s.key] !== null && (
          <ReferenceLine key={"l" + s.key} y={last[s.key]!} stroke={s.color} strokeOpacity={0.35} strokeDasharray="2 3" ifOverflow="extendDomain"
            label={<LastTag value={yFmt(last[s.key]!)} color={s.color} />} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
