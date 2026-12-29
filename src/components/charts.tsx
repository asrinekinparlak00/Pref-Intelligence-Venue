"use client";
/**
 * Chart wrappers (Recharts). One y-axis per chart (never dual axis), fixed categorical
 * order (validated dark palette), crosshair tooltip, legend for ≥2 series.
 */
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ReferenceArea, ReferenceLine,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

export const SERIES = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
export const STATUS = { good: "#0aac23", warning: "#fbb315", serious: "#f18a59", critical: "#eb6263" };
const AXIS = { stroke: "#3a4657", tick: { fill: "#8b97a8", fontSize: 10 }, tickLine: false };
const GRID = <CartesianGrid stroke="#1e2632" strokeDasharray="0" vertical={false} />;
const TT = {
  contentStyle: { background: "#0b0f15", border: "1px solid #2a3442", fontSize: 11, borderRadius: 4 },
  labelStyle: { color: "#d7dee8" }, itemStyle: { padding: 0 },
  cursor: { stroke: "#5d6878", strokeWidth: 1 },
};

export interface LineSpec { key: string; label: string; color?: string; dashed?: boolean; width?: number }
export interface RefLine { y: number; label: string; color?: string }

export function TimeChart({ data, lines, height = 240, yFmt = (v: number) => v.toFixed(2), refLines = [], band, xKey = "date", yDomain }: {
  data: Record<string, unknown>[]; lines: LineSpec[]; height?: number; yFmt?: (v: number) => string;
  refLines?: RefLine[]; band?: { y1: number; y2: number; label?: string }; xKey?: string; yDomain?: [number | "auto", number | "auto"];
}) {
  if (!data.length) return <div className="p-4 text-xs text-fg-muted">ⓘ No observations in this window.</div>;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        {GRID}
        <XAxis dataKey={xKey} {...AXIS} minTickGap={40} />
        <YAxis {...AXIS} width={52} tickFormatter={yFmt} domain={yDomain ?? ["auto", "auto"]} />
        <Tooltip {...TT} formatter={(v: unknown) => (typeof v === "number" ? yFmt(v) : String(v))} />
        {lines.length > 1 && <Legend wrapperStyle={{ fontSize: 10, color: "#8b97a8" }} iconType="plainline" />}
        {band && <ReferenceArea y1={band.y1} y2={band.y2} fill="#4ea1ff" fillOpacity={0.06} stroke="none" />}
        {refLines.map((r) => <ReferenceLine key={r.label} y={r.y} stroke={r.color ?? "#5d6878"} strokeDasharray="4 3" label={{ value: r.label, fill: "#8b97a8", fontSize: 9, position: "insideTopRight" }} />)}
        {lines.map((l, i) => (
          <Line key={l.key} type="monotone" dataKey={l.key} name={l.label} stroke={l.color ?? SERIES[i % SERIES.length]} strokeWidth={l.width ?? 2} strokeDasharray={l.dashed ? "5 4" : undefined} dot={false} isAnimationActive={false} connectNulls />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function AreaTime({ data, dataKey, label, height = 160, yFmt = (v: number) => v.toFixed(2), color = SERIES[0] }: { data: Record<string, unknown>[]; dataKey: string; label: string; height?: number; yFmt?: (v: number) => string; color?: string }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        {GRID}
        <XAxis dataKey="date" {...AXIS} minTickGap={40} />
        <YAxis {...AXIS} width={52} tickFormatter={yFmt} />
        <Tooltip {...TT} formatter={(v: unknown) => (typeof v === "number" ? yFmt(v) : String(v))} />
        <Area type="monotone" dataKey={dataKey} name={label} stroke={color} fill={color} fillOpacity={0.15} strokeWidth={2} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function Bars({ data, xKey, bars, height = 220, yFmt = (v: number) => v.toFixed(2), signColor = false, layout = "horizontal", refLines = [] }: {
  data: Record<string, unknown>[]; xKey: string; bars: LineSpec[]; height?: number; yFmt?: (v: number) => string;
  signColor?: boolean; layout?: "horizontal" | "vertical"; refLines?: RefLine[];
}) {
  const vertical = layout === "vertical";
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout={vertical ? "vertical" : "horizontal"} margin={{ top: 8, right: 12, bottom: 0, left: vertical ? 8 : 0 }} barGap={2} barCategoryGap="18%">
        {GRID}
        {vertical ? (<>
          <XAxis type="number" {...AXIS} tickFormatter={yFmt} />
          <YAxis type="category" dataKey={xKey} {...AXIS} width={110} />
        </>) : (<>
          <XAxis dataKey={xKey} {...AXIS} minTickGap={8} />
          <YAxis {...AXIS} width={52} tickFormatter={yFmt} />
        </>)}
        <Tooltip {...TT} cursor={{ fill: "#1e2632" }} formatter={(v: unknown) => (typeof v === "number" ? yFmt(v) : String(v))} />
        {bars.length > 1 && <Legend wrapperStyle={{ fontSize: 10, color: "#8b97a8" }} />}
        {refLines.map((r) => vertical
          ? <ReferenceLine key={r.label} x={r.y} stroke={r.color ?? "#5d6878"} strokeDasharray="4 3" label={{ value: r.label, fill: "#8b97a8", fontSize: 9, position: "top" }} />
          : <ReferenceLine key={r.label} y={r.y} stroke={r.color ?? "#5d6878"} strokeDasharray="4 3" label={{ value: r.label, fill: "#8b97a8", fontSize: 9, position: "insideTopRight" }} />)}
        {bars.map((b, i) => (
          <Bar key={b.key} dataKey={b.key} name={b.label} fill={b.color ?? SERIES[i % SERIES.length]} radius={vertical ? [0, 4, 4, 0] : [4, 4, 0, 0]} isAnimationActive={false}>
            {signColor && data.map((d, j) => <Cell key={j} fill={(d[b.key] as number) >= 0 ? STATUS.good : STATUS.critical} />)}
          </Bar>
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Histogram from raw values. */
export function Histogram({ values, bins = 30, height = 200, xFmt = (v: number) => v.toFixed(1), markers = [] }: { values: number[]; bins?: number; height?: number; xFmt?: (v: number) => string; markers?: RefLine[] }) {
  const v = values.filter(Number.isFinite);
  if (!v.length) return <div className="p-4 text-xs text-fg-muted">ⓘ No observations.</div>;
  const lo = Math.min(...v), hi = Math.max(...v);
  const w = (hi - lo) / bins || 1;
  const counts = Array.from({ length: bins }, (_, i) => ({ x: lo + w * (i + 0.5), n: 0 }));
  v.forEach((x) => counts[Math.min(bins - 1, Math.floor((x - lo) / w))].n++);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={counts} margin={{ top: 8, right: 12, bottom: 0, left: 0 }} barCategoryGap={1}>
        {GRID}
        <XAxis dataKey="x" type="number" domain={[lo, hi]} {...AXIS} tickFormatter={xFmt} />
        <YAxis {...AXIS} width={36} allowDecimals={false} />
        <Tooltip {...TT} cursor={{ fill: "#1e2632" }} labelFormatter={(x) => `≈ ${xFmt(Number(x))}`} formatter={(n) => [String(n), "count"]} />
        {markers.map((m) => <ReferenceLine key={m.label} x={m.y} stroke={m.color ?? "#d7dee8"} strokeDasharray="4 3" label={{ value: m.label, fill: "#8b97a8", fontSize: 9, position: "top" }} />)}
        <Bar dataKey="n" fill={SERIES[0]} radius={[2, 2, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
