import { describe, expect, it } from "vitest";
import { macroSummaries, meshPresetSummaries, stampedSummaries } from "../app/main/services/cadLibrarySummaries";
import type { ScriptLibrary } from "../cad/src/scriptLibrary";
import type { MeshPreset } from "../cad/src/meshPresets";

describe("stampedSummaries", () => {
  it("stamps bundled rows readOnly, owned rows not, sorted by name; owned shadows bundled", () => {
    const merged = {
      zeta: { name: "zeta" },
      alpha: { name: "alpha" },
      mid: { name: "mid" },
    };
    const out = stampedSummaries(merged, new Set(["mid"]));
    expect(out.map((e) => [e.name, e.readOnly])).toEqual([["alpha", true], ["mid", false], ["zeta", true]]);
  });
});

describe("macroSummaries", () => {
  it("maps descriptions (null when absent) and script parameters", () => {
    const merged: ScriptLibrary = {
      bore: { name: "bore", description: "Drill it", script: { variables: [{ name: "d", expr: "10" }, { bad: true }] } },
      plain: { name: "plain", script: {} },
    };
    const out = macroSummaries(merged, new Set(["plain"]));
    expect(out).toEqual([
      { name: "bore", description: "Drill it", parameters: [{ name: "d", expr: "10" }], readOnly: true },
      { name: "plain", description: null, parameters: [], readOnly: false },
    ]);
  });
});

describe("meshPresetSummaries", () => {
  it("carries unit/engine and stamps bundled rows readOnly", () => {
    const entry = (name: string): MeshPreset => ({ name, unit: "mm", engine: "gmsh", options: {} }) as MeshPreset;
    const out = meshPresetSummaries({ coarse: entry("coarse"), mine: { ...entry("mine"), description: "d", unit: "m" } }, new Set(["mine"]));
    expect(out).toEqual([
      { name: "coarse", description: null, unit: "mm", engine: "gmsh", readOnly: true },
      { name: "mine", description: "d", unit: "m", engine: "gmsh", readOnly: false },
    ]);
  });
});
