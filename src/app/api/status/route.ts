import { NextResponse } from "next/server";
import { sourceInfo } from "@/lib/finkit/source";
export const dynamic = "force-dynamic";
export function GET() {
  return NextResponse.json(sourceInfo());
}
