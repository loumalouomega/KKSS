import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { compareScale, matchSteps, stepFiles, unitFactor } from "../app/main/services/workflows/compareScale";
import { fileRevision, type ProjectStore } from "../app/main/services/workflows/project";

const vtk = (scale: number) => `# vtk DataFile Version 3.0\nt\nASCII\nDATASET UNSTRUCTURED_GRID\nPOINTS 4 float\n0 0 0\n1 0 0\n0 1 0\n0 0 1\nCELLS 1 5\n4 0 1 2 3\nCELL_TYPES 1\n10\nPOINT_DATA 4\nSCALARS S float 1\nLOOKUP_TABLE default\n${[1, 2, 3, 4].map(v => v * scale).join("\n")}\n`;

describe("common color scale", () => {
  let root: string;
  beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), "kkss-scale-")); });
  afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

  async function project(sides: { steps: string[]; scale: number }[]): Promise<ProjectStore> {
    const runs = await Promise.all(sides.map(async (side, i) => ({
      id: `r${i}`, state: "succeeded",
      artifacts: await Promise.all(side.steps.map(async step => {
        const file = path.join(root, `${i}`, `Main_0_${step}.vtk`);
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, vtk(side.scale));
        return { role: "result", ownerId: `r${i}`, reference: { kind: "project", path: path.relative(root, file), revision: await fileRevision(file) } };
      })),
    })));
    return { root, read: async () => ({ studies: [{ id: "s", name: "Plate", runs }] }) } as unknown as ProjectStore;
  }
  const args = (extra: object = {}) => ({ runs: [{ studyId: "s", runId: "r0", unit: "Pa" }, { studyId: "s", runId: "r1", unit: "MPa" }], field: "S", unit: "MPa", ...extra });

  it("gives equivalent stresses in Pa and MPa the same range and opens both", async () => {
    const opened: string[] = [];
    const out = await compareScale(await project([{ steps: ["1", "2"], scale: 1e6 }, { steps: ["1", "2"], scale: 1 }]), { openPair: async (a, b) => { opened.push(a, b); } }, args());
    expect(out.range).toEqual([1, 4]);
    expect(out.runs.map(r => [r.step, r.min, r.max])).toEqual([["2", 1, 4], ["2", 1, 4]]);
    for (const file of opened) {
      const view = JSON.parse(await fs.readFile(file.replace(/\.vtk$/, ".kratosview.json"), "utf8"));
      expect(view.view.panes[0].field.rangeOverride).toEqual([1, 4]);
    }
  });

  it("needs an explicit step match when one run lacks a step", async () => {
    const store = await project([{ steps: ["1", "2"], scale: 1e6 }, { steps: ["1"], scale: 1 }]);
    await expect(compareScale(store, {}, args())).rejects.toThrow("different steps");
    await expect(compareScale(store, {}, args({ steps: ["2", "2"] }))).rejects.toThrow("Run 2 has no step 2");
    expect((await compareScale(store, {}, args({ steps: ["2", "1"] }))).runs.map(r => r.step)).toEqual(["2", "1"]);
  });

  it("refuses incompatible units, partial units and a missing field", async () => {
    const store = await project([{ steps: ["1"], scale: 1 }, { steps: ["1"], scale: 1 }]);
    await expect(compareScale(store, {}, args({ unit: "m" }))).rejects.toThrow("cannot be compared");
    await expect(compareScale(store, {}, args({ unit: undefined }))).rejects.toThrow("or no units");
    await expect(compareScale(store, {}, args({ field: "T" }))).rejects.toThrow("no nodal T");
    expect(() => unitFactor("Pa", "parsec")).toThrow("Unknown unit");
  });

  it("reads the step label of the main model part", () => {
    expect([...stepFiles(["/a/Main_Part_0_2.vtk", "/a/Main_0_2.vtk", "/a/Main_0_10.vtk"])]).toEqual([["2", "/a/Main_0_2.vtk"], ["10", "/a/Main_0_10.vtk"]]);
    expect(matchSteps(["1"], ["1"])).toEqual(["1", "1"]);
  });
});
