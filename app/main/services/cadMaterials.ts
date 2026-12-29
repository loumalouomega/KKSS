import type { ProjectMaterial } from "../../../cad/src/protocol";
import { convertQuantity, type MaterialPreset } from "../../../mesh-host/src/problemtype/materialCatalog";
import { discoverMaterialLibrary, DEFAULT_MATERIAL_LIBRARY_PATHS } from "../../../mesh-host/src/problemtype/materialLibrary";

export function cadMaterialRows(presets: MaterialPreset[]): ProjectMaterial[] {
  const ids = new Set<string>();
  const duplicate = new Set<string>();
  for (const p of presets) {
    if (ids.has(p.id)) duplicate.add(p.id);
    ids.add(p.id);
  }
  return presets.map(({ id, name, values, units }) => {
    if (duplicate.has(id)) return { id, name, disabledReason: "Duplicate preset ID" };
    const raw = values.DENSITY;
    if (typeof raw !== "number") return { id, name, disabledReason: "Missing DENSITY" };
    const converted = convertQuantity(raw, units?.DENSITY ?? "kg/m³", "g/cm³");
    if (!converted.ok) return { id, name, disabledReason: converted.reason };
    if (!Number.isFinite(converted.value) || converted.value <= 0)
      return { id, name, disabledReason: "Invalid density" };
    return { id, name, density: Number(converted.value.toPrecision(15)) };
  });
}

export function projectMaterials(root?: string, paths: string[] = [...DEFAULT_MATERIAL_LIBRARY_PATHS]) {
  return root ? cadMaterialRows(discoverMaterialLibrary([root], paths).presets) : [];
}

/** Re-resolve on every call. Project catalogues can change while a chat is open. */
export function resolveCadPreset(args: Record<string, unknown>, rows: () => ProjectMaterial[]) {
  if (args.projectMaterial !== undefined) throw Error("Use material project:<preset-id> in KKSS.");
  if (typeof args.material !== "string" || !args.material.startsWith("project:")) return args;
  const { material, ...other } = args;
  const row = rows().find(r => "project:" + r.id === material);
  if (!row?.density) throw Error(material + " — " + (row?.disabledReason ?? "project preset unavailable"));
  return { ...other, projectMaterial: { id: row.id, name: row.name, density: row.density } };
}
