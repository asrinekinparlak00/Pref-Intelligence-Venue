import { NextResponse } from "next/server";
import { getSource } from "@/lib/finkit/source";
import { cachedUniverse } from "@/lib/finkit/universe";
import { errorResponse } from "@/lib/server/respond";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const kind = url.searchParams.get("kind") === "cefs" ? "cefs" : "preferreds";
  try {
    const src = getSource();
    const data = await cachedUniverse(kind, src, url.searchParams.get("refresh") === "1");
    if (kind === "cefs") return NextResponse.json({ ...data, kind, source: src.mode });
    // Tag preferreds issued by a closed-end fund: issuer is in the CEF universe, or the name says "Fund"
    // and the issuer is not a linked common. The CEF list itself is only used for this cross-reference.
    const cefs = await cachedUniverse<{ asset_id: string; symbol: string }>("cefs", src).catch(() => null);
    const cefIds = new Set((cefs?.rows ?? []).map((c) => c.asset_id));
    const cefSyms = new Set((cefs?.rows ?? []).map((c) => c.symbol));
    const rows = (data.rows as { issuer_asset_id: string | null; symbol: string; name: string }[]).map((r) => {
      const root = r.symbol.split("-")[0];
      const fund = (r.issuer_asset_id && cefIds.has(r.issuer_asset_id)) ? r.issuer_asset_id
        : cefSyms.has(root) ? (cefs!.rows.find((c) => c.symbol === root)?.asset_id ?? null) : null;
      return { ...r, cef_issuer: fund, cef_pref: !!fund || /\bfund\b/i.test(r.name) };
    });
    return NextResponse.json({ ...data, rows, kind, source: src.mode, cefCrossRef: !!cefs });
  } catch (e) {
    return errorResponse(e);
  }
}
