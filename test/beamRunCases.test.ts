import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { loadCombinationsTool, type LoadCombinationsReport } from "../app/main/services/workflows/loadCombinations";

const dir = mkdtempSync(join(tmpdir(), "beam-runs-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A cantilever of two elements along X: P at the tip (node 3), fixed at node 1. */
function run(name: string, P: number, { L = 2, form = "CrLinearBeamElement", steps = 1 } = {}): string {
  const EI = 1e6, tip = (x: number): number => (P * x * x * (3 * L - x)) / (6 * EI);
  const header = { version: 1, dimension: 2, form, sections: [{ name: "Beam", design: null }] };
  const frames = Array.from({ length: steps }, (_, k) => {
    const f = (k + 1) / steps;
    const node = (id: number, x: number): object => ({ id, x: [x, 0, 0], u: [0, f * tip(x), 0], r: [0, 0, 0] });
    return {
      step: k + 1, time: k + 1,
      members: [0, 1].map((e) => ({
        element: e + 1, property: 1, source: "Kratos", nodes: [node(e + 1, (e * L) / 2), node(e + 2, ((e + 1) * L) / 2)],
        samples: [0.25, 0.5, 0.75].map((t) => { const x = ((e + t) * L) / 2; return { x: [x, 0, 0], values: [0, f * P, f * P * (L - x)] }; }),
      })),
    };
  });
  const path = join(dir, `${name}.jsonl`);
  writeFileSync(path, [header, ...frames].map((v) => JSON.stringify(v)).join("\n"));
  return path;
}
const evaluate = (args: object): Promise<LoadCombinationsReport> => loadCombinationsTool().invoke(args as Record<string, unknown>) as Promise<LoadCombinationsReport>;
const responses = [{ id: "tip", node: 3, displacement: "y" }, { id: "clamp", element: 1, force: "Mz", at: 0 }, { id: "shear", element: 2, force: "Vy" }];

describe("load cases read from beam runs", () => {
  it("adds factored runs and compares them with the run of the factored loads", async () => {
    const report = await evaluate({
      responses,
      cases: [{ id: "G", actionType: "permanent", run: { path: run("g", 1000, { steps: 3 }) } }, { id: "Q", actionType: "variable", run: { path: run("q", -400) } }],
      combinations: [{ id: "ULS", factors: { G: 1.35, Q: 1.5 } }, { id: "G only", factors: { G: 1 } }],
      directSolves: [{ combinationId: "ULS", run: { path: run("uls", 1.35 * 1000 - 1.5 * 400) } }],
    });
    const P = 750, by = Object.fromEntries(report.combinations[0].responses.map((r) => [r.id, r]));
    // The clamp is beyond the last station of its element, so its moment is continued to the end.
    expect(by.clamp).toMatchObject({ value: expect.closeTo(P * 2, 6), unit: "N·m" });
    expect(by.shear).toMatchObject({ value: expect.closeTo(P, 6), unit: "N" });
    expect(by.tip).toMatchObject({ value: expect.closeTo((P * 8) / 3e6, 12), unit: "m" });
    expect(report.combinations[0].directSolve).toMatchObject({ status: "compared", withinTolerance: true });
    expect(report.envelopes.find((e) => e.responseId === "tip")!.max!.combinationId).toBe("G only");
  });

  it("reads one step when asked, and refuses a step that does not exist", async () => {
    const path = run("steps", 900, { steps: 3 }), at = (frame: number): Promise<LoadCombinationsReport> =>
      evaluate({ responses: [responses[2]], cases: [{ id: "G", actionType: "permanent", run: { path, frame } }], combinations: [{ id: "c", factors: { G: 1 } }] });
    expect((await at(1)).combinations[0].responses[0].value).toBeCloseTo(300, 9);
    await expect(at(4)).rejects.toThrow(/step 4 does not exist; the run has 3/);
  });

  it("does not add runs of different models or of large displacements", async () => {
    const cases = (path: string): object[] => [{ id: "G", actionType: "permanent", run: { path: run("one", 1000) } }, { id: "Q", actionType: "variable", run: { path } }];
    const combinations = [{ id: "c", factors: { G: 1, Q: 1 } }];
    const longer = await evaluate({ responses, cases: cases(run("longer", 500, { L: 2.1 })), combinations });
    expect(longer.combinations[0].status).toBe("incompatible-stiffness");
    const bent = await evaluate({ responses, cases: cases(run("bent", 500, { form: "NonLinearTimoshenkoBeamElement" })), combinations });
    expect(bent.combinations[0].requiresDedicatedSolve).toBe(true);
  });

  it("names the response or case that cannot be read", async () => {
    const path = run("bad", 1000), one = (extra: object): Promise<unknown> => evaluate({ cases: [{ id: "G", actionType: "permanent", run: { path } }], combinations: [{ factors: { G: 1 } }], ...extra });
    await expect(one({})).rejects.toThrow(/need responses/);
    await expect(one({ responses: [{ id: "a", node: 9, displacement: "y" }] })).rejects.toThrow(/"a": node 9 is not on a beam/);
    await expect(one({ responses: [{ id: "a", element: 9, force: "N" }] })).rejects.toThrow(/element 9 is not a beam/);
    await expect(one({ responses: [{ id: "a", element: 1, force: "My" }] })).rejects.toThrow(/element and force \(N, Vy, Mz\)/);
    await expect(one({ responses, cases: [{ id: "G", actionType: "permanent", run: { path }, responses: [{ id: "x", value: 1 }] }] })).rejects.toThrow(/not both/);
    await expect(one({ responses, cases: [{ id: "G", actionType: "permanent", run: { path: join(dir, "none.jsonl") } }] })).rejects.toThrow(/none\.jsonl/);
    await expect(one({ responses, cases: [{ id: "G", actionType: "permanent", stiffnessRevision: "r", responses: [{ id: "x", value: 1 }] }] })).rejects.toThrow(/no case has a run/);
  });
});
