import { NextResponse } from "next/server";
import { tape } from "@/lib/finkit/tape";
import { nyDate } from "@/lib/time";
export const dynamic = "force-dynamic";

/** GET ?ids=A,B&date=YYYY-MM-DD → recorded indicative auction events (today by default). No ids → recorded dates. */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const ids = (u.searchParams.get("ids") ?? "").split(",").filter(Boolean).slice(0, 100);
  const date = u.searchParams.get("date") ?? nyDate();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
  if (!ids.length) return NextResponse.json({ dates: await tape.dates() });
  const r = await tape.get(date, ids);
  return NextResponse.json({ date, ...r });
}
