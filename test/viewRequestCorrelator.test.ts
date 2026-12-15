import { describe, expect, it } from "vitest";
import { ViewRequestCorrelator } from "../app/main/services/viewRequestCorrelator";

describe("ViewRequestCorrelator", () => {
  it("mints sequential prefixed ids", () => {
    const c = new ViewRequestCorrelator("kkss-view");
    expect(c.nextId()).toBe("kkss-view-1");
    expect(c.nextId()).toBe("kkss-view-2");
  });

  it("resolves the awaited request when settled by id", async () => {
    const c = new ViewRequestCorrelator("kkss-view");
    const id = c.nextId();
    const reply = c.await<{ ok: boolean }>(id, 1000, "timed out");
    expect(c.settle(id, { ok: true })).toBe(true);
    await expect(reply).resolves.toEqual({ ok: true });
    expect(c.pendingCount).toBe(0);
  });

  it("settle returns false for unknown, missing or already-settled ids", async () => {
    const c = new ViewRequestCorrelator("kkss-view");
    expect(c.settle(undefined, 1)).toBe(false);
    expect(c.settle("kkss-view-99", 1)).toBe(false);
    const id = c.nextId();
    const reply = c.await<number>(id, 1000, "timed out");
    expect(c.settle(id, 7)).toBe(true);
    expect(c.settle(id, 8)).toBe(false);
    await expect(reply).resolves.toBe(7);
  });

  it("times out with the given message and forgets the request", async () => {
    const c = new ViewRequestCorrelator("kkss-view");
    const id = c.nextId();
    await expect(c.await(id, 20, "The CAD view did not answer in time.")).rejects.toThrow("The CAD view did not answer in time.");
    expect(c.pendingCount).toBe(0);
    expect(c.settle(id, 1)).toBe(false);
  });

  it("supports no-timeout waits settled or rejected by id (pending exports)", async () => {
    const c = new ViewRequestCorrelator("kkss-export");
    const id = c.nextId();
    expect(id).toBe("kkss-export-1");
    const reply = c.await<{ data: string }>(id, null, "");
    expect(c.settle(id, { data: "x" })).toBe(true);
    await expect(reply).resolves.toEqual({ data: "x" });

    const id2 = c.nextId();
    const failing = c.await(id2, null, "");
    const rejected = expect(failing).rejects.toThrow("viewer said no");
    expect(c.reject(id2, new Error("viewer said no"))).toBe(true);
    expect(c.reject(id2, new Error("again"))).toBe(false);
    await rejected;
    expect(c.pendingCount).toBe(0);
  });

  it("rejectAll rejects every pending request and clears timers", async () => {
    const c = new ViewRequestCorrelator("kkss-view");
    const a = c.await(c.nextId(), 60_000, "timed out");
    const b = c.await(c.nextId(), 60_000, "timed out");
    const aRejected = expect(a).rejects.toThrow("Document closed");
    const bRejected = expect(b).rejects.toThrow("Document closed");
    c.rejectAll(new Error("Document closed"));
    await aRejected;
    await bRejected;
    expect(c.pendingCount).toBe(0);
  });
});
