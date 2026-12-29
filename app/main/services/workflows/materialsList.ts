// The project material catalog as the assistant and archives see it: mesh's
// own discovery (builtins plus the library folders under the explicit
// project root), so every surface lists the same presets with the same
// sources. Glue only — parsing and validation stay in the mesh submodule's
// materialLibrary/materialCatalog modules.
import * as path from 'node:path';
import { discoverMaterialLibrary, presetFilePaths, DEFAULT_MATERIAL_LIBRARY_PATHS } from '../../../../mesh-host/src/problemtype/materialLibrary';
import { BUILTIN_PRESETS, type MaterialPreset } from '../../../../mesh-host/src/problemtype/materialCatalog';

export { DEFAULT_MATERIAL_LIBRARY_PATHS };

function relTo(root: string | undefined, file: string): string {
  if (!root) return file;
  const relative = path.relative(root, file);
  return relative && !relative.startsWith('..') ? relative.split(path.sep).join('/') : file;
}

/** Built-in presets plus the project library under `root`, each row shaped
 *  for display (origin + source citation, library file project-relative). */
export function listMaterials(root: string | undefined, extraPaths: string[]): unknown {
  const library = root
    ? discoverMaterialLibrary([root], extraPaths)
    : { presets: [] as MaterialPreset[], problems: [] as { file: string; message: string }[] };
  const view = (preset: MaterialPreset) => ({
    id: preset.id, name: preset.name, origin: preset.origin, laws: preset.laws, values: preset.values,
    ...(preset.units ? { units: preset.units } : {}),
    ...(preset.reference ? { reference: preset.reference } : {}),
    ...(preset.version ? { version: preset.version } : {}),
    source: preset.source,
    ...(preset.file ? { file: relTo(root, preset.file) } : {}),
  });
  const presets = [...BUILTIN_PRESETS, ...library.presets].map(view);
  return {
    projectRoot: root ?? null,
    libraryPaths: extraPaths,
    count: presets.length,
    presets,
    problems: library.problems.map(p => ({ file: relTo(root, p.file), message: p.message })),
    ...(root ? {} : { note: 'No explicit project folder is set, so only built-in presets are listed. Set one (File ▸ Open Folder…) for the project library to be included.' }),
  };
}

/** Project-relative preset files under the library folders — the set a
 *  project archive carries alongside the referenced study files. Files
 *  outside the root (absolute extraPaths) are not archive members. */
export function presetArchiveFiles(root: string, extraPaths: string[]): string[] {
  const files: string[] = [];
  for (const file of presetFilePaths([root], extraPaths)) {
    const rel = relTo(root, file);
    if (rel !== file) files.push(rel);
  }
  return files;
}
