/** Turn FinKit `notes` into structured, displayable caveats. */
export interface ParsedNote {
  text: string;
  assetIds: string[];
  kind: "missing" | "wrong_type" | "temporary" | "limit" | "plan" | "info";
}

const ID_RE = /[A-Z0-9.\-^]+:[A-Z0-9_]+/g;

export function parseNotes(notes: string | undefined | null): ParsedNote[] {
  if (!notes) return [];
  return notes
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((text) => {
      const lower = text.toLowerCase();
      const kind: ParsedNote["kind"] = lower.includes("no data") || lower.includes("not served") || lower.includes("no report")
        ? "missing"
        : lower.includes("only for") ? "wrong_type"
        : lower.includes("temporary") ? "temporary"
        : lower.includes("hit limit") ? "limit"
        : lower.includes("plan") ? "plan"
        : "info";
      return { text, assetIds: text.match(ID_RE) ?? [], kind };
    });
}

/** Which requested ids are absent from a results object (the silent-partial trap). */
export function missingIds(requested: string[], results: unknown): string[] {
  if (!results || typeof results !== "object") return requested;
  const keys = new Set(Object.keys(results as object).map((k) => k.split("@")[0]));
  return requested.filter((id) => !keys.has(id));
}
