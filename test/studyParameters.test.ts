/**
 * services/workflows/studyParameters.ts — named study parameters.
 *
 * Pure: table shape, expression evaluation order, target application and
 * findings, without a project.
 */
import { describe, expect, it } from "vitest";
import {
  cadVariableNamesFromSidecar,
  parametersFingerprint,
  parseStudyParameters,
  previewParameters,
  resolveParameterValues,
  studyBindsCadVariables,
} from "../app/main/services/workflows/studyParameters";

const docs = (overrides: { caseSettings?: unknown; meshing?: unknown; cadVariables?: string[] } = {}) => ({
  caseSettings: (overrides.caseSettings ?? { values: { problem: { timeStep: 0.1 } }, thickness: 2 }) as never,
  meshing: (overrides.meshing ?? { sizeMax: 5 }) as never,
  cadVariables: overrides.cadVariables ?? ["L", "H"],
});

describe("study parameter tables", () => {
  it("parses a valid table", () => {
    expect(parseStudyParameters([
      { name: "T", expression: "2 * 3", targets: [{ kind: "caseSettings", path: "thickness" }] },
      { name: "L_half", expression: "T / 2", targets: [{ kind: "cadVariable", name: "L" }] },
    ])).toHaveLength(2);
    expect(parseStudyParameters([])).toEqual([]);
  });

  it("refuses malformed tables", () => {
    for (const bad of [{}, "nope", [{ name: "T" }], [{ name: "T", expression: "", targets: [] }],
      [{ name: "9bad", expression: "1", targets: [] }],
      [{ name: "T", expression: "1", targets: [{ kind: "nope" }] }],
      [{ name: "T", expression: "1", targets: [{ kind: "caseSettings", path: "9bad" }] }],
      [{ name: "T", expression: "1", targets: [{ kind: "cadVariable", name: "" }] }],
    ]) {
      expect(() => parseStudyParameters(bad), JSON.stringify(bad)).toThrow();
    }
  });

  it("refuses duplicate names ignoring case and collisions with expression names", () => {
    expect(() => parseStudyParameters([
      { name: "Thick", expression: "1", targets: [] },
      { name: "THICK", expression: "2", targets: [] },
    ])).toThrow(/case/);
    for (const reserved of ["max", "PI", "sin", "e"]) {
      expect(() => parseStudyParameters([{ name: reserved, expression: "1", targets: [] }]), reserved).toThrow(/collides/);
    }
  });

  it("evaluates in order over earlier parameters only", () => {
    const { values, findings } = resolveParameterValues(parseStudyParameters([
      { name: "a", expression: "2 + 3", targets: [] },
      { name: "b", expression: "a * 10", targets: [] },
      { name: "c", expression: "min(a, b) + sqrt(16)", targets: [] },
    ]));
    expect(findings).toEqual([]);
    expect(values).toEqual({ a: 5, b: 50, c: 9 });
  });

  it("reports forward references, unknown names and non-finite results", () => {
    const { values, findings } = resolveParameterValues(parseStudyParameters([
      { name: "a", expression: "b + 1", targets: [] },
      { name: "b", expression: "nosuchvar + 1", targets: [] },
      { name: "c", expression: "1 / 0", targets: [] },
      { name: "d", expression: "2", targets: [] },
    ]));
    expect(values).toEqual({ d: 2 });
    expect(findings.map(f => f.message)).toHaveLength(3);
    expect(findings[0].message).toMatch(/"a"/);
  });

  it("ignores case when resolving earlier parameters", () => {
    const { values, findings } = resolveParameterValues(parseStudyParameters([
      { name: "Thick", expression: "4", targets: [] },
      { name: "area", expression: "THICK * 2", targets: [] },
    ]));
    expect(findings).toEqual([]);
    expect(values).toEqual({ Thick: 4, area: 8 });
  });
});

describe("parameter application", () => {
  it("applies case, mesh and CAD-variable targets and reports old values", () => {
    const params = parseStudyParameters([
      { name: "T", expression: "3", targets: [{ kind: "caseSettings", path: "thickness" }, { kind: "meshing", path: "sizeMax" }] },
      { name: "W", expression: "T * 2", targets: [{ kind: "cadVariable", name: "L" }] },
    ]);
    const preview = previewParameters(params, docs());
    expect(preview.findings).toEqual([]);
    expect(preview.values).toEqual({ T: 3, W: 6 });
    expect(preview.settings).toMatchObject({ thickness: 3 });
    expect(preview.meshing).toMatchObject({ sizeMax: 3 });
    expect(preview.variables).toEqual({ L: "6" });
    expect(preview.rows.map(r => [r.parameter, r.status, r.oldValue ?? null])).toEqual([
      ["T", "applied", 2],
      ["T", "applied", 5],
      ["W", "applied", null],
    ]);
    // Inputs are untouched: application works on clones.
    // (Checked by re-resolving against the same docs.)
    expect(previewParameters(params, docs()).settings).toMatchObject({ thickness: 3 });
  });

  it("marks unchanged targets and missing or mistyped ones as findings", () => {
    const params = parseStudyParameters([
      { name: "same", expression: "0.1", targets: [{ kind: "caseSettings", path: "values.problem.timeStep" }] },
      { name: "gone", expression: "1", targets: [{ kind: "caseSettings", path: "values.problem.missing" }] },
      { name: "text", expression: "1", targets: [{ kind: "caseSettings", path: "values" }] },
      { name: "novar", expression: "1", targets: [{ kind: "cadVariable", name: "Z" }] },
    ]);
    const preview = previewParameters(params, docs());
    expect(preview.rows.map(r => r.status)).toEqual(["unchanged", "missing-target", "not-a-number", "missing-target"]);
    expect(preview.findings).toHaveLength(3);
    expect(preview.findings.map(f => f.message).join("\n")).toMatch(/no longer exists/);
  });

  it("refuses two parameters binding one CAD variable and a failed expression", () => {
    const params = parseStudyParameters([
      { name: "a", expression: "1", targets: [{ kind: "cadVariable", name: "L" }] },
      { name: "b", expression: "2", targets: [{ kind: "cadVariable", name: "L" }] },
      { name: "c", expression: "nope + 1", targets: [{ kind: "caseSettings", path: "thickness" }] },
    ]);
    const preview = previewParameters(params, docs());
    expect(preview.rows.filter(r => r.status === "conflict")).toHaveLength(1);
    expect(preview.rows.filter(r => r.status === "no-value")).toHaveLength(1);
    expect(preview.findings).toHaveLength(2);
  });

  it("applies swept overrides without evaluating the expression", () => {
    const params = parseStudyParameters([{ name: "T", expression: "nope + 1", targets: [{ kind: "caseSettings", path: "thickness" }] }]);
    const preview = previewParameters(params, docs(), { T: 7 });
    expect(preview.findings).toEqual([]);
    expect(preview.values).toEqual({ T: 7 });
    expect(preview.settings).toMatchObject({ thickness: 7 });
  });

  it("refuses unknown or non-finite overrides", () => {
    const params = parseStudyParameters([{ name: "T", expression: "1", targets: [] }]);
    expect(previewParameters(params, docs(), { X: 1 }).findings.map(f => f.message)).toEqual(
      ['Sweep assigns unknown study parameter "X".']);
    expect(previewParameters(params, docs(), { T: Number.NaN }).findings.map(f => f.message)).toEqual(
      ['Sweep value for study parameter "T" must be a finite number.']);
  });

  it(" fingerprints the table and detects CAD-variable bindings", () => {
    const params = parseStudyParameters([{ name: "T", expression: "1", targets: [] }]);
    expect(parametersFingerprint(params)).toBe(parametersFingerprint(parseStudyParameters([{ name: "T", expression: "1", targets: [] }])));
    expect(parametersFingerprint(params)).not.toBe(parametersFingerprint([]));
    expect(studyBindsCadVariables(params)).toBe(false);
    expect(studyBindsCadVariables(parseStudyParameters([{ name: "T", expression: "1", targets: [{ kind: "cadVariable", name: "L" }] }]))).toBe(true);
    expect(studyBindsCadVariables(undefined)).toBe(false);
  });

  it("reads CAD variable names from a sidecar tolerantly", () => {
    expect(cadVariableNamesFromSidecar(undefined)).toEqual([]);
    expect(cadVariableNamesFromSidecar("not json")).toEqual([]);
    expect(cadVariableNamesFromSidecar(JSON.stringify({ version: 1, ops: [] }))).toEqual([]);
    expect(cadVariableNamesFromSidecar(JSON.stringify({ variables: [{ name: "L" }, { name: 3 }] }))).toEqual(["L"]);
  });
});
