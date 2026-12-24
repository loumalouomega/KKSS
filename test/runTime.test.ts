import { describe, expect, it } from "vitest";
import { estimateRunTime, runShape, runTimeLine } from "../app/main/services/workflows/runTime";
import type { Run } from "../app/main/services/workflows/contracts";

const settings = (extra: Record<string, unknown> = {}) => ({ problemtypeId: "structural", values: { problem: { analysisType: "static", ...extra } } });
const run = (n: number, seconds: number, extra: Partial<Run> = {}): Run => ({
  id: `r${n}${seconds}`, studyId: "s", sourceRevision: "", meshRevision: "", settings: settings(), directory: "", state: "succeeded", artifacts: [],
  startedAt: 1000, finishedAt: 1000 + seconds * 1000, machine: "m", meshElements: n, resources: { requestedThreads: 2 }, ...extra,
});

describe("run time estimate", () => {
  it("follows a power law in the element count and gives a range", () => {
    const estimate = estimateRunTime([run(1000, 10), run(2000, 20), run(4000, 40)], "m", settings(), 8000, 2);
    expect(estimate).toMatchObject({ available: true, runs: 3 });
    if (!estimate.available) return;
    expect(estimate.seconds).toBeCloseTo(80, 5);
    expect(estimate.lowSeconds).toBeCloseTo(64, 5);
    expect(estimate.highSeconds).toBeCloseTo(100, 5);
    expect(runTimeLine(estimate)).toContain("about 80 s");
  });
  it("reaches a real finer solve whose time grows faster than the fitted slope", () => {
    // Measured with Kratos 10.4.3 on the cantilever: the 40765-element solve took 32.0 s.
    const estimate = estimateRunTime([run(5465, 1.271), run(10998, 3.277), run(19322, 8.084)], "m", settings(), 40765, 2);
    if (!estimate.available) throw new Error(estimate.reason);
    expect(estimate.lowSeconds).toBeLessThan(32.023);
    expect(estimate.highSeconds).toBeGreaterThan(32.023);
  });
  it("scales with the number of time steps", () => {
    const transient = (end: number) => ({ problemtypeId: "fluid", values: { problem: { solverType: "transient", endTime: end, timeStep: 0.1 } } });
    const runs = [1000, 2000, 4000].map(n => run(n, n / 100, { settings: transient(1) }));
    const estimate = estimateRunTime(runs, "m", transient(2), 2000, 2);
    expect(estimate.available && estimate.seconds).toBeCloseTo(40, 5);
    expect(runShape(transient(2)).steps).toBe(20);
  });
  it("says why there is no estimate, and never counts other computers", () => {
    const short = estimateRunTime([run(1000, 10), run(2000, 20)], "m", settings(), 4000, 2);
    expect(runTimeLine(short)).toContain("not enough runs (2 of 3");
    const elsewhere = estimateRunTime([1000, 2000, 4000].map(n => run(n, 5, { machine: "other" })), "m", settings(), 4000, 2);
    expect(elsewhere).toMatchObject({ available: false, otherComputerRuns: 3 });
    expect(estimateRunTime([run(1000, 1), run(1010, 1.1), run(1000, 1)], "m", settings(), 50000, 2)).toMatchObject({ available: false });
    expect(estimateRunTime([run(1000, 10), run(2000, 20), run(4000, 40)], "m", settings(), 8000, 4).available).toBe(false);
  });
});
