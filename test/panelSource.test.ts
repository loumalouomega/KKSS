import { describe, expect, it, vi } from "vitest";
import { panelSource, requireComparableMeshFormat } from "../app/main/services/cadConfigState";
import { routeFile } from "../cad/src/fileRouter";

describe("panelSource", () => {
  it("hands a 3MF to the panels as the meshio++ STL boundary", async () => {
    const convert = vi.fn(async () => new Uint8Array([2]));
    const source = panelSource(routeFile("/w/part.3mf")!, "/w/part.3mf", async () => new Uint8Array([1]), convert);
    expect(requireComparableMeshFormat(source.route, "a check", "no")).toBe("stl");
    expect(await source.read()).toEqual(new Uint8Array([2]));
    expect(convert).toHaveBeenCalledWith(new Uint8Array([1]), "3mf", "part.3mf", []);
  });
  it("reads every other format as it is", async () => {
    const convert = vi.fn(async () => new Uint8Array([2]));
    const route = routeFile("/w/part.obj")!;
    const source = panelSource(route, "/w/part.obj", async () => new Uint8Array([1]), convert);
    expect(source.route).toBe(route);
    expect(await source.read()).toEqual(new Uint8Array([1]));
    expect(convert).not.toHaveBeenCalled();
  });
});
