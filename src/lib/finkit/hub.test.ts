import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
let release: () => void = () => {};
const gate = new Promise<void>((r) => { release = r; });
vi.mock("./universe", () => ({
  cachedUniverse: async (kind: string) => { await gate; return { rows: kind === "preferreds" ? Array.from({ length: 120 }, (_, i) => ({ asset_id: `P${i}` })) : [] }; },
}));
vi.mock("./source", () => ({ getSource: () => ({ mode: "mock" }), tickerLimit: () => 100 }));
describe("hub cold start", () => {
  it("re-grants preferreds refused before types loaded", async () => {
    const { hub } = await import("./hub");
    const msgs: any[] = [];
    const id = hub.attach("t", 0, (m) => msgs.push(m));
    const ids = Array.from({ length: 120 }, (_, i) => `P${i}`);
    const r = hub.subscribe(id, "quotes", ids);
    expect(r.granted.length).toBe(100); expect(r.rejected.length).toBe(20);
    release(); await hub.loadTypes(); await new Promise((r) => setTimeout(r, 0));
    const lease = msgs.filter((m) => m.type === "lease").pop();
    expect(lease.granted.length).toBe(120); expect(lease.rejected.length).toBe(0);
    expect(hub.budget.used()).toBe(0); expect(hub.uncappedCount()).toBe(120);
    hub.detach(id);
  });
});
