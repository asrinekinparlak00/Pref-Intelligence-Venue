import { NextResponse } from "next/server";
import { hub } from "@/lib/finkit/hub";
export const dynamic = "force-dynamic";
export function GET() {
  const s = hub.budget.snapshot();
  const owners: Record<string, number> = {};
  s.leases.forEach((l) => (owners[l.owner] = (owners[l.owner] ?? 0) + 1));
  return NextResponse.json({ limit: s.limit, used: s.used, owners, uncapped: hub.uncappedCount() });
}
