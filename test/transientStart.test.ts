import { expect, it } from "vitest";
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
