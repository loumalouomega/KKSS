import { flowChange, settledNote } from "../app/main/services/workflows/transientStart";
import { describe, expect, it } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { startDrift } from "../app/main/services/workflows/project";
import { fileRevision } from "../app/main/services/workflows/project";
import { buildChecklist } from "../app/main/services/workflows/checklist";
import type { Study } from "../app/main/services/workflows/contracts";
import { transientFromSteady } from "../app/main/services/workflows/transientStart";

const steady = { problemtypeId: "convectionDiffusion", values: { problem: { solverType: "stationary" } }, assignments: [{ conditionId: "parts", smpPath: "Solid", values: {} }, { conditionId: "initialTemperature", smpPath: "Solid", values: { value: 20 } }] };

it("starts every part from the steady temperatures, or says why not", () => {
  const made = transientFromSteady(steady as never, "../../a/solve/r.vtk", 2, 10) as any;
  expect(made.values.problem).toMatchObject({ solverType: "transient", timeStep: 2, endTime: 10 });
  expect(made.assignments.filter((a: any) => a.conditionId === "initialTemperature")).toEqual([{ conditionId: "initialTemperature", smpPath: "Solid", values: { value: { fieldSource: { file: "../../a/solve/r.vtk", field: "TEMPERATURE", match: "same" } } } }]);
  expect(() => transientFromSteady({ problemtypeId: "structural" }, "f", 1, 1)).toThrow(/heat/);
  expect(() => transientFromSteady(made, "f", 1, 1)).toThrow(/stationary/);
  expect(() => transientFromSteady(steady as never, "f", 0, 1)).toThrow(/time step/);
});

it("says when the steady result a study starts from is no longer the current one", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "kkss-start-"));
  try {
    await fs.writeFile(path.join(root, "r.vtk"), "first");
    const result = { kind: "project" as const, path: "r.vtk", revision: await fileRevision(path.join(root, "r.vtk")) };
    const source = { id: "s", name: "Bar", runs: [{ id: "a", state: "succeeded" }] } as never as Study;
    const study = { startsFrom: { studyId: "s", runId: "a", result } } as never as Study;
    expect(await startDrift(root, study, [source])).toBeUndefined();
    // A failed run of the steady study replaces nothing.
    source.runs.push({ id: "b", state: "failed" } as never);
    expect(await startDrift(root, study, [source])).toBeUndefined();
    source.runs.push({ id: "c", state: "succeeded" } as never);
    expect(await startDrift(root, study, [source])).toContain('"Bar" was solved again');
    source.runs.length = 1;
    await fs.writeFile(path.join(root, "r.vtk"), "second");
    expect(await startDrift(root, study, [source])).toContain("changed or is gone");
    expect(await startDrift(root, study, [])).toContain("is gone");
    expect(buildChecklist({ geometry: "ready", mesh: "ready", case: "stale" }, undefined, "Solved again.").steps.find(s => s.id === "case")).toMatchObject({ state: "redo", why: "Solved again." });
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

describe("whether a flow had settled", () => {
  const vtk = (u: number) => `POINTS 2 float\nFIELD FieldData 1\nVELOCITY 3 2  float\n${u} 0 0\n2 0 0\n`;
  it("measures the largest change against the largest speed and says so", () => {
    expect(flowChange(vtk(1), vtk(1.5))).toBeCloseTo(0.25);
    expect(settledNote(flowChange(vtk(1), vtk(1.5)))).toContain("had not settled");
    expect(settledNote(flowChange(vtk(1), vtk(1.001)))).not.toContain("had not settled");
    expect(flowChange("no velocity", vtk(1))).toBeUndefined();
  });
});
