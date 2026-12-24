import { describe, expect, it } from "vitest";
import { failureSignature, shrinkCase, type Attempt } from "../app/main/services/workflows/shrinkCase";
import type { Json } from "../app/main/services/workflows/contracts";

const settings = { problemtypeId: "structural", values: { problem: { startTime: 0, endTime: 8, timeStep: 1 } }, assignments: [
  { conditionId: "parts", smpPath: "Solid" }, { conditionId: "surfaceLoad", smpPath: "Top" }, { conditionId: "selfWeight", smpPath: "Solid" }, { conditionId: "displacement", smpPath: "Nowhere" },
] } as unknown as Json;
const broken = (s: any): Attempt => s.assignments.some((a: any) => a.smpPath === "Nowhere")
  ? { failed: true, ...failureSignature(`step 1\nError: There is no sub model part Nowhere at time ${s.values.problem.endTime}\nin /a/b/c.cpp:12`) }
  : { failed: false, signature: "", message: "" };

describe("shrinking a failing case", () => {
  it("keeps only what the same failure needs", async () => {
    const out = await shrinkCase(settings, async s => broken(s), { maxRuns: 30 });
    expect(out.status).toBe("reduced");
    expect(out.removed).toEqual(["surfaceLoad on Top", "selfWeight on Solid", "end time 8 → 4", "end time 4 → 2", "end time 2 → 1"]);
    expect((out.settings as any).assignments.map((a: any) => a.smpPath)).toEqual(["Solid", "Nowhere"]);
    expect((settings as any).assignments).toHaveLength(4);
  });

  it("does not count a different failure", async () => {
    const out = await shrinkCase(settings, async (s: any) => s.assignments.some((a: any) => a.smpPath === "Top") ? broken(s) : { failed: true, ...failureSignature("Error: something else entirely") }, { maxRuns: 30 });
    expect((out.settings as any).assignments.map((a: any) => a.smpPath)).toContain("Top");
    expect(out.steps).toContainEqual({ change: "surfaceLoad on Top", kept: false, result: "different failure" });
  });

  it("reports an unstable or passing case without reducing it, and stops at the run limit", async () => {
    let n = 0;
    expect(await shrinkCase(settings, async () => ({ failed: true, ...failureSignature(n++ ? "Error: b" : "Error: a") }), { maxRuns: 30 })).toMatchObject({ status: "unstable", removed: [], runs: 2 });
    expect(await shrinkCase(settings, async () => ({ failed: false, signature: "", message: "" }), { maxRuns: 30 })).toMatchObject({ status: "does not fail", runs: 1 });
    expect(await shrinkCase(settings, async s => broken(s), { maxRuns: 3 })).toMatchObject({ status: "stopped", runs: 3, removed: ["surfaceLoad on Top"] });
  });

  it("treats numbers and paths as the same failure", () => {
    expect(failureSignature("Error: residual 1.5e-3 at /tmp/x/y.py").signature).toBe(failureSignature("Error: residual 7 at /home/z/w.py").signature);
  });
});
