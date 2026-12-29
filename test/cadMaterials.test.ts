import { expect, it } from "vitest";
import { cadMaterialRows, resolveCadPreset, projectMaterials } from "../app/main/services/cadMaterials";
import type { MaterialPreset } from "../mesh-host/src/problemtype/materialCatalog";

it("keeps the picker and CAD assistant in the same project and density units", () => {
  const preset = (id: string, value?: number, unit?: string) =>
    ({ id, name: "Steel", values: { DENSITY: value }, units: { DENSITY: unit } }) as unknown as MaterialPreset;
  const rows = cadMaterialRows([preset("a", 7850), preset("b", 7.8, "kg/L"), preset("c"),
    preset("d", 3, "m"), preset("e", 0), preset("same", 1), preset("same", 2)]);
  expect(rows.map(r => r.density)).toEqual([7.85, 7.8, undefined, undefined, undefined, undefined, undefined]);
  expect(rows.slice(2).every(r => !!r.disabledReason)).toBe(true);
  expect(resolveCadPreset({material:"project:a"}, () => rows)).toEqual({
    projectMaterial: {id:"a", name:"Steel", density:7.85},
  });
  expect(() => resolveCadPreset({material:"project:c"}, () => rows)).toThrow(/DENSITY/);
  expect(() => resolveCadPreset({material:"project:a"}, () => projectMaterials())).toThrow(/unavailable/);
  expect(resolveCadPreset({material:"steel"}, () => rows)).toEqual({ material: "steel" });
});
