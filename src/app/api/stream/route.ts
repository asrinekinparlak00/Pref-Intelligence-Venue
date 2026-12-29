/**
 * SSE bridge to the shared StreamHub.
 * GET /api/stream?owner=microstructure&quotes=A:NYSE,B:NYSE&trades=...&imbalance=...
 */
import { hub } from "@/lib/finkit/hub";
import { STREAM_CHANNELS, type StreamChannel } from "@/lib/finkit/enums";
import { STREAM_PRIORITY } from "@/config/universe";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Serverless hosts cap function time; the browser's EventSource reconnects on its own when the host closes it.
export const maxDuration = 300;

export async function GET(req: Request) {
  const url = new URL(req.url);
  // know which ids are preferreds / CEFs (not counted by FinKit) before leasing; bounded wait
  await Promise.race([hub.loadTypes(), new Promise((r) => setTimeout(r, 3000))]);
  const owner = (url.searchParams.get("owner") ?? "anon").slice(0, 40);
  const enc = new TextEncoder();
  let clientId = "";
  const stream = new ReadableStream({
    start(controller) {
      const send = (m: unknown) => {
        try { controller.enqueue(enc.encode(`data: ${JSON.stringify(m)}\n\n`)); } catch { /* closed */ }
      };
      clientId = hub.attach(owner, STREAM_PRIORITY[owner] ?? 0, send);
      for (const ch of STREAM_CHANNELS) {
        const ids = (url.searchParams.get(ch) ?? "").split(",").map((s) => s.trim()).filter(Boolean);
        if (ids.length) {
          const res = hub.subscribe(clientId, ch as StreamChannel, ids);
          send({ type: "lease", channel: ch, ...res });
        }
      }
      const ka = setInterval(() => send({ type: "keepalive", ts: new Date().toISOString() }), 15000);
      req.signal.addEventListener("abort", () => { clearInterval(ka); hub.detach(clientId); try { controller.close(); } catch {} });
    },
    cancel() { hub.detach(clientId); },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", connection: "keep-alive" } });
}
