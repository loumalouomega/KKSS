/**
 * Bundled-library summary stamping shared by the macros and mesh-presets
 * lists (roadmap item 36): a caller-owned entry shadows a bundled starter
 * of the same name — the merged row is theirs (deletable), never the
 * read-only starter — and rows sort by name. Pure: cadHost supplies the
 * merged libraries (cad's starterMacros/preset mergers) and the owned keys.
 */
import type { MacroSummary, MeshPresetSummary } from "../../../cad/src/protocol";
import { scriptParameters, type ScriptLibrary } from "../../../cad/src/scriptLibrary";
import type { MeshPreset } from "../../../cad/src/meshPresets";

/** Stamp readOnly (bundled rows) and sort by name — the shared half. */
export function stampedSummaries<T extends { name: string }>(
  merged: Record<string, T>,
  ownedKeys: ReadonlySet<string>,
): Array<T & { readOnly: boolean }> {
  return Object.values(merged)
    .map((entry) => ({ ...entry, readOnly: !ownedKeys.has(entry.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function macroSummaries(merged: ScriptLibrary, ownedKeys: ReadonlySet<string>): MacroSummary[] {
  return stampedSummaries(merged, ownedKeys).map((entry) => ({
    name: entry.name,
    description: entry.description ?? null,
    parameters: scriptParameters(entry.script),
    readOnly: entry.readOnly,
  }));
}

export function meshPresetSummaries(merged: Record<string, MeshPreset>, ownedKeys: ReadonlySet<string>): MeshPresetSummary[] {
  return stampedSummaries(merged, ownedKeys).map((entry) => ({
    name: entry.name,
    description: entry.description ?? null,
    unit: entry.unit,
    engine: entry.engine,
    readOnly: entry.readOnly,
  }));
}
