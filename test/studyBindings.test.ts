import { describe, expect, it } from "vitest";
import type { Study } from "../app/main/services/workflows/contracts";
import {
  bindingStaleness,
  detectBindingCycle,
  resolveQuantityBinding,
  validateNumericSettingsPath,
  type QuantityBinding,
} from "../app/main/services/workflows/quantityBindings";

function makeStudy(id: string, opts: Partial<Study> = {}): Study {
  return {
    id,
    name: `Study ${id}`,
    source: { kind: "project", path: `${id}.step`, revision: "rev-s" },
    meshing: {},
    caseSettings: { problemtypeId: "structural", values: { refTemp: 293.15, label: "steel" } },
    runs: [],
    ...opts,
  };
}

describe("quantityBindings", () => {
  it("validates numeric caseSettings paths and refuses non-numeric or missing paths", () => {
    const settings = { values: { refTemp: 300, label: "steel" } };
    expect(validateNumericSettingsPath(settings, "values.refTemp")).toEqual({ ok: true, current: 300 });
    expect(validateNumericSettingsPath(settings, "values.label").ok).toBe(false);
    expect(validateNumericSettingsPath(settings, "values.missing").ok).toBe(false);
  });

  it("detects binding cycles including self-bindings and multi-hop loops", () => {
    const a = makeStudy("A");
    const b = makeStudy("B", {
      quantityBindings: [
        {
          targetPath: "values.refTemp",
          sourceStudyId: "A",
          quantity: { field: "TEMPERATURE", kind: "Nodal", component: "scalar", region: "Wall", time: 1, reduction: "mean", unit: "K" },
        },
      ],
    });
    expect(detectBindingCycle([a, b], "A", "A")).toEqual(["A", "A"]);
    expect(detectBindingCycle([a, b], "A", "B")).toEqual(["A", "B", "A"]);
    expect(detectBindingCycle([a, b], "C", "B")).toBeNull();
  });

  it("resolves saved scalar quantities with unitFactor and refuses missing values or incompatible units", () => {
    const binding: QuantityBinding = {
      targetPath: "values.refTemp",
      sourceStudyId: "A",
      quantity: { field: "TEMPERATURE", kind: "Nodal", component: "scalar", region: "Wall", time: 1, reduction: "mean", unit: "C" },
      unitFactor: 1,
      targetUnit: "C",
      resolvedSourceRevision: "rev-1",
    };

    const studyNoRun = makeStudy("A");
    expect(resolveQuantityBinding([studyNoRun], binding).state).toBe("missing");

    const studyWithRun = makeStudy("A", {
      runs: [
        {
          id: "run-1",
          studyId: "A",
          sourceRevision: "rev-s",
          meshRevision: "rev-m",
          settings: {},
          directory: ".kkss/runs/run-1",
          state: "succeeded",
          artifacts: [],
          evidence: {
            version: 1,
            runId: "run-1",
            findings: [],
            mesh: {},
            convergence: { adapter: "thermal", state: "converged", samples: [] },
            quantities: [
              {
                field: "TEMPERATURE",
                kind: "Nodal",
                component: "scalar",
                region: "Wall",
                time: 1,
                reduction: "mean",
                unit: "C",
                value: 85,
                runId: "run-1",
                source: { kind: "project", path: "res.vtu", revision: "rev-1" },
              },
            ],
          },
        },
      ],
    });

    const resolved = resolveQuantityBinding([studyWithRun], { ...binding, unitFactor: 2 });
    expect(resolved).toEqual({
      state: "resolved",
      value: 170,
      sourceRevision: "rev-1",
      runId: "run-1",
      sourceStudyName: "Study A",
    });

    // Incompatible unit without unitFactor is refused
    const badUnits = resolveQuantityBinding([studyWithRun], {
      ...binding,
      unitFactor: undefined,
      targetUnit: "K",
    });
    expect(badUnits.state).toBe("missing");

    // Staleness when source result revision changes
    const studyB = makeStudy("B", { quantityBindings: [binding] });
    expect(bindingStaleness([studyWithRun, studyB], studyB).stale).toBe(false);
    studyWithRun.runs[0]!.evidence!.quantities[0]!.source.revision = "rev-2";
    const stale = bindingStaleness([studyWithRun, studyB], studyB);
    expect(stale.stale).toBe(true);
    expect(stale.reasons[0]).toContain('study "Study A"');
  });
});
