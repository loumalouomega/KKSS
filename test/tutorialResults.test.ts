import { describe, expect, it } from "vitest";
import { groupFrames, parseFrame, sameChecks, seriesFromFrames, workingDirectoryFrom } from "../tools/tutorials/results.mjs";

describe("tutorial results helpers", () => {
  it("parses frame names and groups them by family in step order", () => {
    expect(parseFrame("FluidModelPart_0_12.vtk")).toEqual({ family: "FluidModelPart_0", index: 12 });
    expect(parseFrame("mesh.mdpa")).toBeNull();
    const groups = groupFrames(["A_0_10.vtk", "A_0_2.vtk", "B_0_1.vtu"]);
    expect(groups.get("A_0")!.map((f) => f.index)).toEqual([2, 10]);
    expect([...groups.keys()]).toEqual(["A_0", "B_0"]);
  });

  it("reads the working directory that generate.mjs announces", () => {
    expect(workingDirectoryFrom("noise\nWorking directory: /x/tutorials-abc\nfluid: generated")).toBe("/x/tutorials-abc");
    expect(workingDirectoryFrom("no announcement")).toBeNull();
  });

  it("takes frames for the published record only when the checks of both agree", () => {
    const published = { checks: { drag: 1.5, flux: { measured: 2, maximum: 3 }, added_later: 4 } };
    expect(sameChecks(published, { checks: { drag: 1.5, flux: { measured: 2, maximum: 3 } } })).toBe(true);
    expect(sameChecks(published, { checks: { drag: 1.6, flux: { measured: 2, maximum: 3 } } })).toBe(false);
  });

  it("reads what a plot has to draw from the frames themselves", () => {
    const frame = (speed: number) => `# vtk DataFile Version 4.0\nvtk output\nASCII\nDATASET UNSTRUCTURED_GRID\nPOINTS 3 float\n0 0 0\n2 0 0\n0 2 0\n\nCELLS 2 7\n3 0 1 2\n2 0 1\n\nCELL_TYPES 2\n5\n3\nPOINT_DATA 3\nFIELD FieldData 2\nVELOCITY 3 3  float\n0 0 0\n${speed} 1 0\n0 0 0\nPRESSURE 1 3  float\n5\n${speed}\n7\n`;
    const families = groupFrames(["F_0_5.vtk", "F_0_10.vtk"]);
    const read = (name: string) => frame(name === "F_0_5.vtk" ? 2 : 4);
    const series = (source: object, y: string, factor: number) => seriesFromFrames({
      sources: [{ id: "s", path: "../vtk_output/F_0_5.vtk", ...source }], series: [{ name: "drawn", source: "s", y, transforms: [{ op: "convert", factor }] }],
    }, families, read).get("drawn");
    expect(series({ type: "history", entityId: 2, variable: "PRESSURE" }, "v0", 10)).toEqual([{ x: 1, y: 20 }, { x: 2, y: 40 }]);
    expect(series({ type: "probe", points: [[0, 0, 0], [3, 0, 0]], variable: "VELOCITY", samples: 4, timeStep: 1 }, "v0", 1)).toEqual([{ x: 0, y: 0 }, { x: 1, y: 2 }, { x: 2, y: 4 }]);
    expect(() => series({ type: "monitor" }, "v0", 1)).toThrow(/cannot be read from the frames/);
  });
});
