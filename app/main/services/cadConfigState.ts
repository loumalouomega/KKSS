/**
 * cadHost's configuration/suppression and dirty-state decisions, extracted
 * pure (roadmap item 36): the active-configuration overlay every replay
 * consumes, the save refusal when the active configuration suppresses
 * unsaved ops, and the document-chip dirty predicate. cadHost keeps the
 * session fields and passes them in; semantics identical to the methods
 * these replaced (provider.ts parity — see cadHost's header).
 */
import * as path from "node:path";
import { applySuppression, findConfiguration, type Configuration, type ConfigurationState } from "../../../cad/src/configurations";
import type { EditOp } from "../../../cad/src/editOps";
import { MESH_SAVE_IN_PLACE_FORMATS } from "../../../cad/src/exportTargets";
import type { CadFormat, FileRoute } from "../../../cad/src/fileRouter";

/** Export targets that are B-rep files (the OCCT pipeline's own formats). */
export const BREP_FORMATS: ReadonlySet<CadFormat> = new Set(["step", "iges", "brep"]);

export function configStateOf(configurations: Configuration[], activeConfiguration: string | null): ConfigurationState {
  return { configurations, activeConfiguration };
}

/**
 * The ops every replay consumes: `edits` with the ACTIVE configuration's
 * suppressed indices overlaid (clones carrying `suppressed: true`). `edits`
 * itself — persisted, posted back and rebound — is never touched, so the
 * user's own suppress toggle stays independent of the configuration's
 * (cad 3.38.0, provider.effectiveEdits).
 */
export function effectiveEditsOf(
  edits: EditOp[],
  configurations: Configuration[],
  activeConfiguration: string | null,
): EditOp[] {
  return applySuppression(edits, findConfiguration(configStateOf(configurations, activeConfiguration), activeConfiguration));
}

/**
 * Saving bakes the replayed tail into the source and moves the watermark
 * past every op, so a tail op the active configuration suppresses would
 * vanish from every configuration. Returns the refusal text, or null.
 */
export function configSuppressionSaveRefusalOf(
  edits: EditOp[],
  configurations: Configuration[],
  activeConfiguration: string | null,
  bakedThrough: number,
): string | null {
  const active = findConfiguration(configStateOf(configurations, activeConfiguration), activeConfiguration);
  const hit = (active?.suppressed ?? []).filter((i) => i >= bakedThrough && i < edits.length);
  return hit.length === 0
    ? null
    : `configuration "${active!.name}" suppresses unsaved op(s) ${hit.join(", ")}; saving would bake that suppression into the file for every configuration. Switch to Base (or unsuppress them) first.`;
}

/**
 * Copy-reference relative path (cad 3.16.0): the document's path relative to
 * the explicit project root, only while it really sits inside it; undefined
 * otherwise — a quote then carries the absolute path, never a made-up
 * relative one. The root itself (empty relative) is not inside.
 */
export function relativePathOf(docPath: string, explicitRoot: string | undefined): string | undefined {
  if (!explicitRoot) return undefined;
  const relative = path.relative(explicitRoot, docPath);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return undefined;
  return relative.split(path.sep).join("/");
}

export interface DocumentInfoSyncState {
  serialized: string;
  dirty: boolean;
}

/**
 * The document-info dedup state machine (cadHost.syncDocumentInfo): the chip
 * post is suppressed when the serialized info is unchanged, while a dirty
 * flip is reported (tab dot) regardless — the chip may be unchanged while a
 * reset `dirty` still needs reconciling. The caller updates its stored
 * state from the returned value and posts/hooks in that order.
 */
export function nextDocumentInfoSync(
  prev: DocumentInfoSyncState,
  info: { dirty: boolean },
): { state: DocumentInfoSyncState; dirtyChanged: boolean; post: boolean } {
  const dirtyChanged = info.dirty !== prev.dirty;
  const serialized = JSON.stringify(info);
  return {
    state: { serialized, dirty: info.dirty },
    dirtyChanged,
    post: serialized !== prev.serialized,
  };
}

/**
 * cad's document-dirty predicate (the chip and the tab dot share it): an
 * unbaked tail on a source File ▸ Save can write back — an OCCT B-rep
 * format, or a three-strategy mesh format with a save-in-place form.
 */
export function cadDocumentDirty(route: FileRoute | undefined, editsLength: number, bakedThrough: number): boolean {
  return (
    !!route &&
    editsLength > bakedThrough &&
    ((route.strategy === "occt" && BREP_FORMATS.has(route.format)) ||
      (route.strategy === "three" && MESH_SAVE_IN_PLACE_FORMATS.has(route.format)))
  );
}
