import { describe, expect, it } from "vitest";
import { estimateRunTime, runShape, runTimeLine, sweepTimeLine } from "../app/main/services/workflows/runTime";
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

describe("mesh size calibration", () => {
  const base = [run(1000, 10), run(2000, 20), run(4000, 40)];
  const predict = (history: Run[], n = 16000) => {
    const result = estimateRunTime(history, "m", settings(), n, 2);
    if (!result.available) throw Error(result.reason);
    return result;
  };

  it("holds out every repeat at the largest size and reports an underestimated solve", () => {
    const runs = [...base, run(8000, 160), run(8000, 140), run(8000, 1, { machine: "other" })];
    const result = predict(runs);
    expect(predict([...runs].reverse())).toEqual(result);
    expect(result.sizeCheck).toMatchObject({ elements: 8000, runs: 2, medianSecondsPerStep: 150, outcome: "slower" });
    expect(result.sizeCheck?.highSecondsPerStep).toBeCloseTo(100);
    expect(result.otherComputerRuns).toBe(1);
    expect(runTimeLine(result)).toContain("8000-element mesh ran slower");
    expect(sweepTimeLine([predict(base), result])).toContain("1 row as rough");
    expect(predict(runs, 8000).sizeCheck).toBeUndefined();
  });

  it("widens only the missed side and leaves the central fit intact", () => {
    for (const [actual, direction] of [[120, "slower"], [50, "faster"]] as const) {
      const result = predict([...base, run(8000, actual)]);
      const check = result.sizeCheck!;
      expect(check.outcome).toBe(direction);
      // A linear log fit has symmetric multiplicative bounds. For these
      // data the fitted center also exceeds the steepest-step floor when faster.
      if (direction === "faster") {
        expect(result.lowSeconds).toBeCloseTo(result.seconds ** 2 / result.highSeconds * actual / 64);
      } else {
        expect(result.highSeconds).toBeCloseTo(actual * (actual / 40) * (result.seconds / result.lowSeconds) * actual / 100);
      }
    }
  });

  it("checks a held-out end-loaded Kratos cantilever from three coarser solves", () => {
    const runs = [run(3810, 0.5665), run(10762, 1.0422), run(19766, 3.4695)];
    const result = predict(runs, 37912);
    expect(result.lowSeconds).toBeLessThan(7.7428);
    expect(result.highSeconds).toBeGreaterThan(7.7428);
    expect(result.sizeCheck).toBeUndefined();
    const far = predict([run(3810, 0.5665), run(10762, 1.0422), run(16500, 3.1795)], 37912);
    expect(far.extrapolated).toBe(true);
    expect(runTimeLine(far)).toContain("treat it as rough");
    expect(far.lowSeconds).toBeLessThan(7.7428);
    expect(far.highSeconds).toBeGreaterThan(7.7428);
    const next = predict([...runs, run(37912, 7.7428)], 80000);
    expect(next.sizeCheck?.outcome).toBe("within");
    expect(runTimeLine(next)).not.toContain("widened");
  });

  it("skips a check without comparable smaller sizes and refuses overflowing projections", () => {
    expect(predict([run(1000, 1), run(1000, 2), run(1000, 3), run(8000, 20)]).sizeCheck).toBeUndefined();
    const extreme = [run(100, 0.001), run(120, 1), run(144, 1e9)];
    expect(estimateRunTime(extreme, "m", settings(), 1e12, 2).available).toBe(false);
  });

  it("distinguishes structural modes and normalizes nonlinear ramps by load step", () => {
    const ramp = (loadSteps: number) => settings({ solverType: "static", analysisType: "non_linear", loadSteps });
    const linear = settings({ solverType: "static", analysisType: "linear", loadSteps: 10 });
    const history = [2, 4, 8].map(n => run(1000, n * 3, { settings: ramp(n) }));
    history.push(run(1000, 800, { settings: linear }));
    const result = estimateRunTime(history, "m", ramp(10), 1000, 2);
    expect(result.runs).toBe(3);
    expect(result.available && result.seconds).toBeCloseTo(30);
    expect(runShape(linear).steps).toBe(1);
    expect(estimateRunTime(history, "m", linear, 1000, 2).available).toBe(false);
  });
});
