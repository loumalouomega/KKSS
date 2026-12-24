import { describe, expect, it } from "vitest";
import { recordUncertainty, uncertaintyLines } from "../app/main/services/workflows/studyUncertainty";
import type { Study } from "../app/main/services/workflows/contracts";

const study = () => ({ id: "s", name: "S", source: { kind: "project", path: "a", revision: "r" }, meshing: {}, caseSettings: { x: 1 }, runs: [] }) as unknown as Study;
const input = {
  inputs: [{ name: "p", distribution: "uniform", min: 0, max: 1 }], outputs: ["y"], design: { method: "latinHypercube", samples: 4, seed: 1 },
  observations: [1, 2, 3, 4].map((v, sampleIndex) => ({ sampleIndex, outputs: { y: v } })),
  limits: [{ output: "y", limit: 2.5 }],
};

describe("uncertainty kept on a study", () => {
  it("states the chance until the study's inputs change", () => {
    const s = study();
    expect(uncertaintyLines(s)).toBeUndefined();
    recordUncertainty(s, input);
    expect(uncertaintyLines(s)?.[0]).toContain("2 of 4");
    s.caseSettings = { x: 2 };
    expect(uncertaintyLines(s)).toBeUndefined();
    recordUncertainty(s, null);
    expect(s.uncertainty).toBeUndefined();
  });
  it("refuses a record with nothing to report", () => {
    expect(() => recordUncertainty(study(), { ...input, limits: [] })).toThrow(/limit/);
  });
});
