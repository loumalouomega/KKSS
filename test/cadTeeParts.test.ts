import { describe, expect, it } from "vitest";
import type { EditOp } from "../cad/src/editOps";
import { runAutoCreateMidSurfaceParts } from "../app/main/services/cadLoaders";

const tee: EditOp = { op: "addPipeTee", start: [0, 0, 0], end: [60, 0, 0], branchEnd: [30, 0, 25], radius: 10, thickness: 2, branchRadius: 7, branchThickness: 1.5, junction: "sharp" };
const network: EditOp = { op: "pipeNetwork", names: ["A", "B"], positions: [[0, 0, 0], [100, 0, 0]], runs: [["A", "B"]], diameter: 20, thickness: 2, create: "pipe" };

describe("pipe Parts in the CAD host", () => {
  const run = async (existing: number, op: EditOp = tee) => {
    const applied: Array<{ name: string; surfaces: string[] }> = [];
    const statuses: string[] = [];
    await runAutoCreateMidSurfaceParts({
      tailLength: () => 0,
      currentPartsCount: () => existing,
      readPartsOnDisk: async () => [],
      applyParts: async (parts) => { applied.push(...parts); },
      postStatus: (text) => statuses.push(text),
    }, { fact: undefined, pipes: { op, specs: [{ name: "Tee wall", surfaces: ["face-1"] }, { name: "Tee bore", surfaces: ["face-2"] }] } });
    return { applied, statuses };
  };

  it("creates the named Parts, without a thickness", async () => {
    const { applied, statuses } = await run(0);
    expect(applied.map((p) => [p.name, p.surfaces])).toEqual([["Tee wall", ["face-1"]], ["Tee bore", ["face-2"]]]);
    expect(applied[0]).not.toHaveProperty("thicknessMm");
    expect(statuses[0]).toMatch(/2 Parts/);
  });

  it("says which kind of pipes they belong to", async () => {
    expect((await run(0)).statuses).toEqual([expect.stringContaining("pipe tee")]);
    expect((await run(0, network)).statuses).toEqual([expect.stringContaining("pipe network")]);
  });

  it("keeps the solids and the hexahedra of divided pipes", async () => {
    const meshStructured = { divisions: 3, bySize: true as const }, applied: unknown[] = [];
    await runAutoCreateMidSurfaceParts({
      tailLength: () => 0, currentPartsCount: () => 0, readPartsOnDisk: async () => [], postStatus: () => undefined,
      applyParts: async (parts) => { applied.push(...parts); },
    }, { fact: undefined, pipes: { op: network, specs: [{ name: "Fluid", surfaces: [], volumes: ["solid-0", "solid-1"], meshStructured }] } });
    expect(applied).toEqual([expect.objectContaining({ name: "Fluid", volumes: ["solid-0", "solid-1"], surfaces: [], meshStructured })]);
  });

  it("leaves an authored Part list alone", async () => {
    expect((await run(1)).applied).toEqual([]);
  });
});
