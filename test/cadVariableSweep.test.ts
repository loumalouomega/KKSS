import { describe, expect, it } from "vitest";
import { answerVariablesRequest, runVariableRange, runVariableSweep } from "../app/main/services/cadVariableSweep";
import { resolveEditOps } from "../cad/src/editVariables";
import type { FileRoute } from "../cad/src/fileRouter";

const route = { strategy: "occt", format: "step" } as FileRoute;
const deps = (over: Partial<Parameters<typeof runVariableSweep>[0]> = {}) => ({
  readOcctSource: async () => ({ bytes: new Uint8Array(1), format: "step" }),
  variables: () => [{ name: "w", expr: "2" }] as never,
  replayedWith: async () => ({ ops: [], issues: [] }),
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
  it("asks for the model of each point, and a sketch that cannot follow fails only its own row", async () => {
    const asked: unknown[] = [];
    const out = await runVariableSweep(deps({
      replayedWith: async (v) => { asked.push(v); if (v.w === 9) throw new Error("The sketch of edit 2 could not follow."); return { ops: [{ op: "addSphere", center: [0, 0, 0], radius: v.w! }], issues: [] }; },
      computeVolume: async (_bytes, _format, ops) => (ops[0] as { radius: number }).radius,
    }), { route, points: [{ index: 0, overrides: { w: 9 } }, { index: 1, overrides: { w: 3 } }] });
    expect(asked).toEqual([{ w: 9 }, { w: 3 }]);
    expect(out.rows).toMatchObject([{ error: "The sketch of edit 2 could not follow." }, { volume: 3 }]);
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

describe("runVariableRange", () => {
  const model = (solids: number) => ({
    opOutcomes: [],
    groups: Array.from({ length: solids }, (_, i) => ({ id: `solid-${i}`, faces: [] })),
    edges: [],
    points: [],
  });
  const range = (over: Partial<Parameters<typeof runVariableRange>[0]> = {}) => ({
    readOcctSource: async () => ({ bytes: new Uint8Array(), format: "step" }),
    variables: () => [{ name: "L", expr: "10", value: 10 }],
    replayedWith: async (v: Record<string, number>) => resolveEditOps([{ op: "translate", targets: ["solid-0"], vec: [10, 0, 0], exprs: { "vec[0]": "L" } } as never], v),
    parts: () => [],
    loadBRep: async (_bytes: Uint8Array, _format: string, ops: unknown[]) => model((ops[0] as { vec: number[] }).vec[0] > 14 ? 2 : 1),
    ...over,
  });

  it("rebuilds with the overridden value and reports why an end fails", async () => {
    const out = await runVariableRange(range(), { route: { strategy: "occt" } as FileRoute, variable: "L" });
    expect(out.current).toBe(10);
    expect(out.upper.reason).toBe("the number of solids changes from 1 to 2");
    expect(out.lower.failsAt).toBeUndefined();
  });

  it("refuses a mesh source and an unknown variable", async () => {
    await expect(runVariableRange(range(), { route: { strategy: "meshio" } as FileRoute, variable: "L" })).rejects.toThrow(/B-rep/);
    await expect(runVariableRange(range(), { route: { strategy: "occt" } as FileRoute, variable: "Q" })).rejects.toThrow(/Unknown variable/);
  });
});

describe("answerVariablesRequest", () => {
  it("posts a sweep result, clears its cancellation, and posts errors by request kind", async () => {
    const posted: Array<{ type: string }> = [];
    const cancelled = new Set(["s1"]);
    const all = {
      ...deps(),
      parts: () => [],
      loadBRep: async () => { throw new Error("kernel"); },
      route: { strategy: "occt" } as FileRoute,
      cancelled,
      post: (m: { type: string }) => posted.push(m),
    } as unknown as Parameters<typeof answerVariablesRequest>[1];
    await answerVariablesRequest({ type: "variableSweepRequest", requestId: "s1", axisName: "L", points: [{ index: 0, overrides: {} }] }, all);
    await answerVariablesRequest({ type: "variableRangeRequest", requestId: "r1", variable: "L" }, all);
    expect(posted.map((m) => m.type)).toEqual(["variableSweepResult", "variableRangeError"]);
    expect(cancelled.size).toBe(0);
  });
});
