import { describe, expect, it } from "vitest";
import { runAutoCreateMidSurfaceParts } from "../app/main/services/cadLoaders";

describe("pipe tee Parts in the CAD host", () => {
  const run = async (existing: number) => {
    const applied: Array<{ name: string; surfaces: string[] }> = [];
    const statuses: string[] = [];
    await runAutoCreateMidSurfaceParts({
      tailLength: () => 0,
      currentPartsCount: () => existing,
      readPartsOnDisk: async () => [],
      applyParts: async (parts) => { applied.push(...parts); },
      postStatus: (text) => statuses.push(text),
    }, { fact: undefined, tee: [{ name: "Tee wall", surfaces: ["face-1"] }, { name: "Tee bore", surfaces: ["face-2"] }] });
    return { applied, statuses };
  };

  it("creates the named Parts, without a thickness", async () => {
    const { applied, statuses } = await run(0);
    expect(applied.map((p) => [p.name, p.surfaces])).toEqual([["Tee wall", ["face-1"]], ["Tee bore", ["face-2"]]]);
    expect(applied[0]).not.toHaveProperty("thicknessMm");
    expect(statuses[0]).toMatch(/2 Parts/);
  });

  it("leaves an authored Part list alone", async () => {
    expect((await run(1)).applied).toEqual([]);
  });
});
