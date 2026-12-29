/**
 * Rates & credit spreads are NOT FinKit data. Mock mode: synthetic series.
 * Live mode: FRED (UST curve, SOFR, ICE BofA OAS) via src/lib/server/macro-provider.ts.
 */
import { NextResponse } from "next/server";
import { getSource } from "@/lib/finkit/source";
import { mockMacro } from "@/lib/finkit/mock/source";
import { liveMacro } from "@/lib/server/macro-provider";
export const dynamic = "force-dynamic";
export async function GET() {
  const src = getSource();
  if (src.mode === "mock") return NextResponse.json({ available: true, synthetic: true, series: mockMacro(), source: "mock" });
  const live = await liveMacro();
  return NextResponse.json(live);
}
