import { describe, expect, it } from "vitest";
import { runVariableSweep } from "../app/main/services/cadVariableSweep";
import type { FileRoute } from "../cad/src/fileRouter";

const route = { strategy: "occt", format: "step" } as FileRoute;
const deps = (over: Partial<Parameters<typeof runVariableSweep>[0]> = {}) => ({
  readOcctSource: async () => ({ bytes: new Uint8Array(1), format: "step" }),
  variables: () => [{ name: "w", expr: "2" }] as never,
  tailOps: () => [],
  computeVolume: async () => 8,
  isCancelled: () => false,
  ...over,
});

describe("variable sweep", () => {
  it("refuses a non-B-rep source", async () => {
    await expect(runVariableSweep(deps(), { route: { strategy: "meshio" } as FileRoute, points: [] })).rejects.toThrow(/B-rep/);
  });
  it("evaluates every point and records a failing one as an error row", async () => {
    let n = 0;
    const out = await runVariableSweep(deps({ computeVolume: async () => { if (++n === 2) throw new Error("boom"); return n; } }), {
      route,
      points: [{ index: 0, overrides: { w: 1 } }, { index: 1, overrides: { w: 2 } }],
    });
    expect(out.cancelled).toBe(false);
    expect(out.rows.map((r) => r.volume ?? r.error)).toEqual([1, "boom"]);
  });
  it("stops on cancellation, keeping completed rows, and caps at 32 points", async () => {
    let calls = 0;
    const out = await runVariableSweep(deps({ isCancelled: () => calls >= 1, computeVolume: async () => { calls++; return 1; } }), {
      route,
      points: [{ index: 0, overrides: {} }, { index: 1, overrides: {} }],
    });
    expect(out.cancelled).toBe(true);
    expect(out.rows).toHaveLength(1);
    const many = await runVariableSweep(deps(), { route, points: Array.from({ length: 40 }, (_, index) => ({ index, overrides: {} })) });
    expect(many.rows).toHaveLength(32);
  });
});
