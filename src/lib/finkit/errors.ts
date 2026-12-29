/**
 * FinKit error taxonomy. 401 / 402 / 503 are different problems with different fixes
 * (docs: concepts/errors.md) and are NEVER retried.
 */
export type FinKitErrorKind =
  | "invalid_api_key"          // 401: ask for a new key
  | "subscription_required"    // 402: subscription lapsed, re-keying will not help
  | "plan_required"            // 402: route needs Trader plan
  | "auth_unavailable"         // 503: key never checked
  | "temporarily_unavailable"  // 503: backend sick, request was fine
  | "bad_request"              // 400
  | "unknown_route"            // 404
  | "size_cap"                 // empty 500: >32 MB body
  | "server_error"             // 500 {"error":"something_went_wrong"} (one retry allowed)
  | "network"
  | "no_key";

export class FinKitError extends Error {
  constructor(
    public kind: FinKitErrorKind,
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
  }
  get retryable() {
    return this.kind === "server_error" || this.kind === "network";
  }
  /** One plain sentence for the UI. */
  get userMessage(): string {
    switch (this.kind) {
      case "invalid_api_key": return "FinKit rejected the API key (401). Create a new key at finkit.app and set FINKIT_API_KEY.";
      case "subscription_required": return "The FinKit subscription is not active (402). A new key will not fix this; check the account page.";
      case "plan_required": return "This route needs the FinKit Trader plan (402 plan_required). Switch plans at finkit.app.";
      case "auth_unavailable": return "FinKit could not check the key (503 auth_unavailable). The service is unhealthy; try later.";
      case "temporarily_unavailable": return "FinKit backend is temporarily unavailable (503). The request was valid.";
      case "size_cap": return "Response exceeded FinKit's 32 MB cap. Ask for fewer names or a shorter window.";
      case "no_key": return "FINKIT_API_KEY is not set; running on mock data.";
      default: return this.message;
    }
  }
}

export function classify(status: number, body: unknown): FinKitError {
  const err = (body && typeof body === "object" && "error" in body ? String((body as { error: unknown }).error) : "") as string;
  if (status === 401) return new FinKitError("invalid_api_key", status, err || "invalid_api_key", body);
  if (status === 402) return new FinKitError(err === "plan_required" ? "plan_required" : "subscription_required", status, err, body);
  if (status === 503) return new FinKitError(err === "auth_unavailable" ? "auth_unavailable" : "temporarily_unavailable", status, err, body);
  if (status === 400) return new FinKitError("bad_request", status, `400 ${err}: ${JSON.stringify(body)}`, body);
  if (status === 404) return new FinKitError("unknown_route", status, err || "unknown_route", body);
  if (status === 500 && !err) return new FinKitError("size_cap", status, "empty 500 (32 MB cap)", body);
  return new FinKitError("server_error", status, err || `HTTP ${status}`, body);
}
