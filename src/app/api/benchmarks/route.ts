import { NextResponse } from "next/server";
import { getSource } from "@/lib/finkit/source";
import { resolveBenchmarks } from "@/lib/server/benchmarks";
import { errorResponse } from "@/lib/server/respond";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const src = getSource();
    return NextResponse.json({ ...(await resolveBenchmarks(src)), source: src.mode });
  } catch (e) { return errorResponse(e); }
}
