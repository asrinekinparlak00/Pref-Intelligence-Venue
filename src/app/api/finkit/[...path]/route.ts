/**
 * Generic FinKit proxy. The browser never sees the key. Every body is validated
 * against the endpoint's strict schema before anything goes upstream.
 * The Trader-plan imbalance route is capped at the account's ticker limit per call.
 */
import { NextResponse } from "next/server";
import { ENDPOINT_PATHS, type EndpointPath, validateRequest } from "@/lib/finkit/schemas";
import { getSource, tickerLimit } from "@/lib/finkit/source";
import { errorResponse } from "@/lib/server/respond";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const p = ("/" + path.join("/")) as EndpointPath;
  if (!ENDPOINT_PATHS.includes(p)) return NextResponse.json({ error: "unknown_route", kind: "unknown_route", userMessage: `${p} is not an allowed FinKit route` }, { status: 404 });
  try {
    const body = validateRequest(p, await req.json());
    if (p === "/v1/auctions/imbalance") {
      const ids = (body as { asset_ids: string[] }).asset_ids;
      const lim = tickerLimit();
      if (ids.length > lim)
        return NextResponse.json({ error: "ticker_budget", kind: "bad_request", userMessage: `Imbalance pull of ${ids.length} tickers exceeds the account limit of ${lim}. Narrow the watchlist.` }, { status: 400 });
    }
    const src = getSource();
    const env = await src.call(p, body as never);
    return NextResponse.json({ ...env, source: src.mode });
  } catch (e) {
    return errorResponse(e);
  }
}
