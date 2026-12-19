import { describe, expect, it } from "vitest";
import {
  evaluateBenchmarkCard,
  benchmarkCardTool,
  type BenchmarkCardOptions,
} from "../app/main/services/workflows/benchmarkCard";

const card = {
  id: "cantilever-1", starter: "cantilever", title: "Cantilever tip deflection",
  solver: { name: "Kratos", version: "10.4.3" },
  reference: {
    value: 1.0, unit: "mm", calculation: "FL^3/(3EI)",
    samplingRule: "max |DISPLACEMENT| at named point tip, final step", location: "tip",
    inputs: { load: 100, length: 1 }, tolerances: { relativePercent: 2, absolute: 0.005 },
  },
};
const build = { solverName: "Kratos", solverVersion: "10.4.3", appVersion: "3.9.0", platform: "linux-x64", revision: "abc" };

const baseOptions: BenchmarkCardOptions = {
  cards: [card, { ...card, id: "thermal-1", starter: "thermal-slab", title: undefined }],
  replays: [
    { id: "r1", cardId: "cantilever-1", reproducedBy: "Alice", build, inputs: { load: 100, length: 1 }, observed: { value: 1.01, unit: "mm", location: "tip", rawResults: [{ path: "results/beam.vtk", revision: "sha1" }] } },
    { id: "r2", cardId: "cantilever-1", reproducedBy: "Bob", build, inputs: { load: 200, length: 1 }, observed: { value: 1.0, unit: "mm", location: "tip", rawResults: [{ path: "results/load200.vtk" }] } },
    { id: "r3", cardId: "cantilever-1", reproducedBy: "Carol", build, inputs: { load: 100, length: 1 }, observed: { value: 1.05, unit: "mm", location: "tip", rawResults: [{ path: "results/bad.vtk", revision: "sha2" }] } },
    { id: "r4", cardId: "cantilever-1", reproducedBy: "Dave", build, inputs: { load: 100, length: 1 }, observed: { value: null, unit: "mm", location: "tip" } },
    { id: "r5", cardId: "cantilever-1", reproducedBy: "Eve", build, inputs: { load: 100, length: 1 }, observed: { value: 1.0, unit: "mm", location: "base", rawResults: [{ path: "results/base.vtk" }] } },
    { id: "r6", cardId: "cantilever-1", reproducedBy: "Frank", build, inputs: { load: 100, length: 1 }, observed: { value: 1.0, unit: "kPa", location: "tip", rawResults: [{ path: "results/wrong-unit.vtk" }] } },
    { id: "r7", cardId: "cantilever-1", reproducedBy: "Grace", build: { ...build, solverVersion: "10.4.2" }, inputs: { load: 100, length: 1 }, observed: { value: 1.0, unit: "mm", location: "tip", rawResults: [{ path: "results/old-build.vtk" }] } },
    { id: "r8", cardId: "cantilever-1", reproducedBy: "Heidi", build, inputs: { load: 100, length: 1 }, observed: { value: 0.001, unit: "m", location: "tip", rawResults: [{ path: "results/si.vtk", revision: "sha3" }] } },
  ],
};

describe("benchmark cards with independent replay", () => {
  it("checks solver/build, load-case invalidation, named point, units, tolerances, raw results and accepted reproductions", () => {
    const report = evaluateBenchmarkCard(baseOptions);
    expect(report.version).toBe(1);
    expect(report.summary).toEqual({
      cardCount: 2, replayCount: 8, reproducedCards: 1, failedCards: 0, unreproducedCards: 1,
      passedReplays: 2, failedReplays: 6,
      statusCounts: { passed: 2, failed: 1, "missing-observation": 1, "location-mismatch": 1, "invalid-load-case": 1, "solver-version-mismatch": 1, "unit-mismatch": 1 },
    });
    const check = (id: string) => report.checks.find(row => row.replayId === id);
    expect(check("r1")).toMatchObject({
      cardId: "cantilever-1", reproducedBy: "Alice", build, solverMatches: true, inputsMatch: true,
      inputDifferences: [], locationMatches: true, unitCompatible: true,
      unitConversion: { from: "mm", to: "mm", factor: 1 }, observedValue: 1.01, observedConvertedValue: 1.01,
      observedUnit: "mm", referenceValue: 1, referenceUnit: "mm", difference: 0.01, absoluteDifference: 0.01,
      relativeDifferencePercent: 1, withinRelativeTolerance: true, withinAbsoluteTolerance: false,
      withinTolerance: true, tolerances: { relativePercent: 2, absolute: 0.005 }, status: "passed", passed: true,
      reasons: [], rawResults: [{ path: "results/beam.vtk", revision: "sha1" }], rawResultSummary: "results/beam.vtk@sha1",
    });
    expect(check("r2")).toMatchObject({
      solverMatches: true, inputsMatch: false,
      inputDifferences: [{ key: "load", reference: 100, replay: 200 }], locationMatches: true, unitCompatible: true,
      status: "invalid-load-case", passed: false,
      reasons: ['Input "load" changed from 100 to 200; the reference comparison for the old load case is no longer valid.'],
      rawResults: [{ path: "results/load200.vtk", revision: null }], rawResultSummary: "results/load200.vtk",
    });
    expect(check("r3")).toMatchObject({
      status: "failed", passed: false, difference: 0.05, absoluteDifference: 0.05, relativeDifferencePercent: 5,
      withinRelativeTolerance: false, withinAbsoluteTolerance: false, withinTolerance: false,
      reasons: ['Observed value 1.05 mm differs from reference 1 mm at "tip" (relative 5% > 2%; absolute 0.05 > 0.005).'],
      rawResults: [{ path: "results/bad.vtk", revision: "sha2" }],
    });
    expect(check("r4")).toMatchObject({
      status: "missing-observation", passed: false, observedValue: null, observedConvertedValue: null,
      difference: null, absoluteDifference: null, relativeDifferencePercent: null, withinTolerance: null,
      reasons: ['Missing observation at named point "tip" for card "cantilever-1".'],
      rawResults: [], rawResultSummary: "unavailable (no rawResults supplied)",
    });
    expect(check("r5")).toMatchObject({
      status: "location-mismatch", locationMatches: false, passed: false,
      reasons: ['Named point/location mismatch: reference sampling location "tip" vs observed "base".'],
      rawResults: [{ path: "results/base.vtk", revision: null }],
    });
    expect(check("r6")).toMatchObject({
      status: "unit-mismatch", unitCompatible: false, unitConversion: null, observedConvertedValue: null, passed: false,
      reasons: ['Observed unit "kPa" (pressure) cannot be converted to reference unit "mm" (length).'],
    });
    expect(check("r7")).toMatchObject({
      status: "solver-version-mismatch", solverMatches: false, passed: false,
      reasons: ['Build solver "Kratos 10.4.2" does not match the card\'s pinned solver "Kratos 10.4.3".'],
    });
    expect(check("r8")).toMatchObject({
      status: "passed", passed: true, unitConversion: { from: "m", to: "mm", factor: 1000 },
      observedValue: 0.001, observedConvertedValue: 1, difference: 0, absoluteDifference: 0,
      relativeDifferencePercent: 0, withinRelativeTolerance: true, withinAbsoluteTolerance: true, withinTolerance: true,
    });

    const cantilever = report.cards[0];
    expect(cantilever).toMatchObject({
      id: "cantilever-1", starter: "cantilever", title: "Cantilever tip deflection",
      solver: { name: "Kratos", version: "10.4.3" }, status: "reproduced",
      replayIds: ["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8"],
      passedReplayIds: ["r1", "r8"],
      failedOrInvalidReplayIds: ["r2", "r3", "r5", "r6", "r7"],
      missingObservationReplayIds: ["r4"],
    });
    expect(cantilever.reference).toEqual({
      value: 1, unit: "mm", calculation: "FL^3/(3EI)",
      samplingRule: "max |DISPLACEMENT| at named point tip, final step", location: "tip",
      inputs: { load: 100, length: 1 }, tolerances: { relativePercent: 2, absolute: 0.005 },
    });
    expect(cantilever.reproductions).toEqual([
      { replayId: "r1", reproducedBy: "Alice", build, observedValue: 1.01, observedUnit: "mm", referenceValue: 1, referenceUnit: "mm", rawResults: [{ path: "results/beam.vtk", revision: "sha1" }] },
      { replayId: "r8", reproducedBy: "Heidi", build, observedValue: 1, observedUnit: "mm", referenceValue: 1, referenceUnit: "mm", rawResults: [{ path: "results/si.vtk", revision: "sha3" }] },
    ]);
    expect(report.cards[1]).toMatchObject({ id: "thermal-1", status: "not-reproduced", replayIds: [], reproductions: [] });
    expect(report.cards[1].findings).toEqual(['Card "thermal-1" (thermal-slab) has no replay records; not yet reproduced.']);

    expect(report.findings).toContain('Card "cantilever-1" replay "r1" reproduced by Alice on Kratos 10.4.3, app 3.9.0, linux-x64, rev abc: observed 1.01 mm at "tip" within tolerance; raw results: results/beam.vtk@sha1.');
    expect(report.findings).toContain('Card "cantilever-1" replay "r2" (Bob on Kratos 10.4.3, app 3.9.0, linux-x64, rev abc) invalid-load-case: Input "load" changed from 100 to 200; the reference comparison for the old load case is no longer valid. Raw results: results/load200.vtk.');
    expect(report.findings).toContain('Card "cantilever-1" replay "r3" (Carol on Kratos 10.4.3, app 3.9.0, linux-x64, rev abc) failed: Observed value 1.05 mm differs from reference 1 mm at "tip" (relative 5% > 2%; absolute 0.05 > 0.005). Raw results: results/bad.vtk@sha2.');
    expect(report.findings).toContain('Card "cantilever-1" replay "r4" (Dave on Kratos 10.4.3, app 3.9.0, linux-x64, rev abc) missing-observation: Missing observation at named point "tip" for card "cantilever-1". Raw results: unavailable (no rawResults supplied).');
    expect(report.formula).toMatch(/Check status priority: solver-version-mismatch → invalid-load-case → location-mismatch → unit-mismatch → missing-observation → failed\/passed/);
    expect(report.assumptions.join(" ")).toMatch(/Replay inputs must match the card reference inputs key-for-key/);
    expect(report.exclusions.join(" ")).toMatch(/No simulation, starter execution, build detection/);
  });

  it("handles changed-load-only failures, absolute-only zero reference, added/missing inputs and conversions", () => {
    const changed = evaluateBenchmarkCard({ cards: [card], replays: [baseOptions.replays[1]] });
    expect(changed.cards[0]).toMatchObject({ status: "failed-checks", passedReplayIds: [], failedOrInvalidReplayIds: ["r2"], reproductions: [] });
    expect(changed.summary).toMatchObject({ cardCount: 1, replayCount: 1, reproducedCards: 0, failedCards: 1, unreproducedCards: 0, passedReplays: 0, failedReplays: 1 });

    const zeroCard = {
      ...card, id: "zero-ref",
      reference: { ...card.reference, value: 0, unit: "m", inputs: { a: 1 }, tolerances: { absolute: 0.01 } },
    };
    const zero = evaluateBenchmarkCard({
      cards: [zeroCard],
      replays: [{
        id: "z1", cardId: "zero-ref", reproducedBy: "Zoe", build, inputs: { a: 1 }, observed: { value: 5, unit: "mm", location: "tip", rawResults: [{ path: "z.vtk" }] },
      }],
    });
    expect(zero.checks[0]).toMatchObject({
      status: "passed", unitConversion: { from: "mm", to: "m", factor: 0.001 },
      observedConvertedValue: 0.005, difference: 0.005, absoluteDifference: 0.005,
      relativeDifferencePercent: null, withinRelativeTolerance: null, withinAbsoluteTolerance: true, withinTolerance: true,
    });

    const failZero = evaluateBenchmarkCard({
      cards: [{ ...zeroCard, reference: { ...zeroCard.reference, tolerances: { relativePercent: 2, absolute: 0.01 } } }],
      replays: [{
        id: "z2", cardId: "zero-ref", reproducedBy: "Zoe", build, inputs: { a: 1, extra: 2 }, observed: { value: 0, unit: "m", location: "tip" },
      }],
    });
    expect(failZero.checks[0].inputDifferences).toEqual([{ key: "extra", reference: null, replay: 2 }]);
    expect(failZero.checks[0]).toMatchObject({ status: "invalid-load-case", passed: false, rawResultSummary: "unavailable (no rawResults supplied)" });
    expect(failZero.checks[0].reasons).toEqual(['Replay adds input "extra" (2) not declared by the card reference.']);
    expect(failZero.checks[0].withinTolerance).toBe(true);

    const zeroRelativeFail = evaluateBenchmarkCard({
      cards: [{ ...zeroCard, reference: { ...zeroCard.reference, tolerances: { relativePercent: 2 } } }],
      replays: [{ id: "z3", cardId: "zero-ref", reproducedBy: "Zoe", build, inputs: { a: 1 }, observed: { value: 0, unit: "m", location: "tip", rawResults: [{ path: "z3.vtk" }] } }],
    });
    expect(zeroRelativeFail.checks[0]).toMatchObject({
      status: "failed", passed: false, relativeDifferencePercent: null, withinRelativeTolerance: false,
      withinAbsoluteTolerance: null, withinTolerance: false,
    });
    expect(zeroRelativeFail.checks[0].reasons[0]).toMatch(/relative difference undefined \(reference value 0\); absolute tolerance not set/);

    const missingInput = evaluateBenchmarkCard({
      cards: [card],
      replays: [{
        id: "m1", cardId: "cantilever-1", reproducedBy: "Mo", build, inputs: { load: 100 }, observed: { value: 1, unit: "mm", location: "tip" },
      }],
    });
    expect(missingInput.checks[0].inputDifferences).toEqual([{ key: "length", reference: 1, replay: null }]);
    expect(missingInput.checks[0].reasons).toEqual(['Replay is missing card input "length" (reference 1).']);
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid = baseOptions;
    expect(() => evaluateBenchmarkCard(null as never)).toThrow(/must be an object/);
    expect(() => evaluateBenchmarkCard({ ...valid, cards: [] })).toThrow(/at least one card/);
    expect(() => evaluateBenchmarkCard({ ...valid, cards: [card, card] })).toThrow(/Duplicate card id/);
    expect(() => evaluateBenchmarkCard({ ...valid, cards: [{ ...card, starter: "" }] })).toThrow(/starter/);
    expect(() => evaluateBenchmarkCard({ ...valid, cards: [{ ...card, title: "" }] })).toThrow(/title/);
    expect(() => evaluateBenchmarkCard({ ...valid, cards: [{ ...card, solver: null as never }] })).toThrow(/solver must be an object/);
    expect(() => evaluateBenchmarkCard({ ...valid, cards: [{ ...card, solver: { name: "", version: "1" } }] })).toThrow(/solver.name/);
    expect(() => evaluateBenchmarkCard({ ...valid, cards: [{ ...card, solver: { name: "x", version: "" } }] })).toThrow(/solver.version/);
    expect(() => evaluateBenchmarkCard({ ...valid, cards: [{ ...card, reference: null as never }] })).toThrow(/reference must be an object/);
    expect(() => evaluateBenchmarkCard({ ...valid, cards: [{ ...card, reference: { ...card.reference, value: Number.NaN } }] })).toThrow(/reference.value/);
    expect(() => evaluateBenchmarkCard({ ...valid, cards: [{ ...card, reference: { ...card.reference, unit: "psi" } }] })).toThrow(/unsupported unit "psi"/);
    expect(() => evaluateBenchmarkCard({ ...valid, cards: [{ ...card, reference: { ...card.reference, calculation: "" } }] })).toThrow(/calculation/);
    expect(() => evaluateBenchmarkCard({ ...valid, cards: [{ ...card, reference: { ...card.reference, samplingRule: "" } }] })).toThrow(/samplingRule/);
    expect(() => evaluateBenchmarkCard({ ...valid, cards: [{ ...card, reference: { ...card.reference, location: "" } }] })).toThrow(/location/);
    expect(() => evaluateBenchmarkCard({ ...valid, cards: [{ ...card, reference: { ...card.reference, inputs: {} } }] })).toThrow(/at least one input/);
    expect(() => evaluateBenchmarkCard({ ...valid, cards: [{ ...card, reference: { ...card.reference, inputs: { load: Number.NaN } } }] })).toThrow(/finite number/);
    expect(() => evaluateBenchmarkCard({ ...valid, cards: [{ ...card, reference: { ...card.reference, tolerances: {} } }] })).toThrow(/requires relativePercent and\/or absolute/);
    expect(() => evaluateBenchmarkCard({ ...valid, cards: [{ ...card, reference: { ...card.reference, tolerances: { relativePercent: -1 } } }] })).toThrow(/relativePercent/);
    expect(() => evaluateBenchmarkCard({ ...valid, cards: [{ ...card, reference: { ...card.reference, tolerances: { absolute: -1 } } }] })).toThrow(/absolute/);
    expect(() => evaluateBenchmarkCard({ ...valid, replays: {} as never })).toThrow(/replays must be an array/);
    expect(() => evaluateBenchmarkCard({ ...valid, replays: [{ ...baseOptions.replays[0], cardId: "missing" }] })).toThrow(/unknown card "missing"/);
    expect(() => evaluateBenchmarkCard({ ...valid, replays: [baseOptions.replays[0], { ...baseOptions.replays[1], id: "r1" }] })).toThrow(/Duplicate replay id/);
    expect(() => evaluateBenchmarkCard({ ...valid, replays: [{ ...baseOptions.replays[0], reproducedBy: "" }] })).toThrow(/reproducedBy/);
    expect(() => evaluateBenchmarkCard({ ...valid, replays: [{ ...baseOptions.replays[0], build: { ...build, solverName: "" } }] })).toThrow(/build.solverName/);
    expect(() => evaluateBenchmarkCard({ ...valid, replays: [{ ...baseOptions.replays[0], build: { ...build, appVersion: "" } }] })).toThrow(/appVersion/);
    expect(() => evaluateBenchmarkCard({ ...valid, replays: [{ ...baseOptions.replays[0], inputs: {} }] })).toThrow(/at least one input/);
    expect(() => evaluateBenchmarkCard({ ...valid, replays: [{ ...baseOptions.replays[0], observed: null as never }] })).toThrow(/observed must be an object/);
    expect(() => evaluateBenchmarkCard({ ...valid, replays: [{ ...baseOptions.replays[0], observed: { ...baseOptions.replays[0].observed, value: "1" as never } }] })).toThrow(/value must be a finite number or null/);
    expect(() => evaluateBenchmarkCard({ ...valid, replays: [{ ...baseOptions.replays[0], observed: { ...baseOptions.replays[0].observed, unit: "" } }] })).toThrow(/observed.unit/);
    expect(() => evaluateBenchmarkCard({ ...valid, replays: [{ ...baseOptions.replays[0], observed: { ...baseOptions.replays[0].observed, location: "" } }] })).toThrow(/observed.location/);
    expect(() => evaluateBenchmarkCard({ ...valid, replays: [{ ...baseOptions.replays[0], observed: { ...baseOptions.replays[0].observed, rawResults: {} as never } }] })).toThrow(/rawResults must be an array/);
    expect(() => evaluateBenchmarkCard({ ...valid, replays: [{ ...baseOptions.replays[0], observed: { ...baseOptions.replays[0].observed, rawResults: [{ path: "" }] } }] })).toThrow(/path/);
    expect(() => evaluateBenchmarkCard({ ...valid, replays: [{ ...baseOptions.replays[0], observed: { ...baseOptions.replays[0].observed, rawResults: [{ path: "a", revision: "" }] } }] })).toThrow(/revision/);
    expect(() => evaluateBenchmarkCard({ ...valid, replays: [{ ...baseOptions.replays[0], observed: { ...baseOptions.replays[0].observed, rawResults: [{ path: "a" }, { path: "a" }] } }] })).toThrow(/repeats path/);

    const tool = benchmarkCardTool();
    expect(tool.name).toBe("app__run_benchmark_card_check");
    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as { cards: Array<{ status: string }> };
    expect(output.cards[0].status).toBe("reproduced");
  });
});
