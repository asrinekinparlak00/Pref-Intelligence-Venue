/**
 * FinKit HTTP adapter (server-side only: the key never reaches the browser).
 *  - POST + JSON with locally validated, exact allowed keys
 *  - Accept-Encoding: gzip (avoids the 32 MB empty-500)
 *  - 401 / 402 / 503 classified and never retried; one retry on a JSON 500 or network blip
 *  - `notes` preserved on every 200
 */
import "server-only";
import { classify, FinKitError } from "./errors";
import { validateRequest, type EndpointPath, type RequestOf } from "./schemas";
import type { Envelope } from "./types";

export interface FinKitSource {
  readonly mode: "live" | "mock";
  call<P extends EndpointPath>(path: P, body: RequestOf<P>): Promise<Envelope<unknown>>;
}

export interface LiveConfig {
  apiKey: string;
  baseUrl: string;
  timeoutMs?: number;
}

export class LiveFinKitSource implements FinKitSource {
  readonly mode = "live" as const;
  constructor(private cfg: LiveConfig) {
    if (!cfg.apiKey?.startsWith("fk_")) throw new FinKitError("no_key", 0, "FINKIT_API_KEY missing or malformed");
  }

  async call<P extends EndpointPath>(path: P, body: RequestOf<P>): Promise<Envelope<unknown>> {
    const validated = validateRequest(path, body);
    let attempt = 0;
    for (;;) {
      try {
        return await this.once(path, validated);
      } catch (e) {
        const err = e instanceof FinKitError ? e : new FinKitError("network", 0, String(e));
        if (err.retryable && attempt === 0) {
          attempt++;
          await new Promise((r) => setTimeout(r, 750));
          continue;
        }
        throw err;
      }
    }
  }

  private async once(path: string, body: unknown): Promise<Envelope<unknown>> {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), this.cfg.timeoutMs ?? 60_000);
    try {
      const res = await fetch(this.cfg.baseUrl.replace(/\/$/, "") + path, {
        method: "POST",
        headers: {
          "x-api-key": this.cfg.apiKey,
          "content-type": "application/json",
          "accept-encoding": "gzip",
        },
        body: JSON.stringify(body),
        signal: ctrl.signal,
        cache: "no-store",
      });
      const text = await res.text();
      let json: unknown = undefined;
      if (text) {
        try { json = JSON.parse(text); } catch { json = { error: "unparseable_body" }; }
      }
      if (!res.ok) throw classify(res.status, json);
      return json as Envelope<unknown>;
    } finally {
      clearTimeout(t);
    }
  }
}
