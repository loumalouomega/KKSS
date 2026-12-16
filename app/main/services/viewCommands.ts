/**
 * Which embedder commands the assistant may run (roadmap item 33, pure).
 *
 * `app__view_command` changes presentation only, never a document, so the
 * catalogue it can invoke is filtered here, by construction, before any id
 * reaches a viewer:
 *  - mesh: only the `view` category of its embedder command catalogue
 *    (frame the mesh, standard views, display toggles, clip, explode,
 *    find…), minus the few view commands that write a file or a setting
 *    (`screenshot`, `viewTemplate`, `theme`). Operation/history/file/case
 *    commands — the ones that mutate — are never offered.
 *  - cad: its catalogue groups are panel/dropdown titles, so the filter is
 *    an allowlist of presentation groups (panel reveals, the View/Select/
 *    Measure dropdowns, toolbar and selection controls, Help). File, Edit
 *    (the op commands), Advanced, Markup (annotation authoring), Ribbon and
 *    the overflow menus are not offered.
 * Anything not listed is refused with the reason, whatever the viewer would
 * have done with it.
 */

export type ViewCommandMode = "cad" | "mesh";

export interface ViewCommandEntry {
  id: string;
  title: string;
  category: string;
  available: boolean;
  reason?: string;
  params?: unknown;
  summary?: string;
}

/** Mesh view-category commands that write something, so they stay out. */
export const MESH_VIEW_COMMAND_DENYLIST: ReadonlySet<string> = new Set(["screenshot", "viewTemplate", "theme"]);

export function isMeshPresentationCommand(entry: { id: string; category: string }): boolean {
  return entry.category === "view" && !MESH_VIEW_COMMAND_DENYLIST.has(entry.id);
}

/** Cad catalogue groups that are presentation only (see the header). */
export const CAD_PRESENTATION_GROUPS: ReadonlySet<string> = new Set([
  "Panels", "Toolbar", "View controls", "Selection", "View", "Select", "Measure", "Help",
]);

export function isCadPresentationCommand(entry: { category: string }): boolean {
  return CAD_PRESENTATION_GROUPS.has(entry.category);
}

/** The host-direct framing pseudo-command offered on CAD tabs. */
export const CAD_ZOOM_TO_SELECTION_ID = "zoomToSelection";

export function filterPresentationCommands(mode: ViewCommandMode, entries: readonly ViewCommandEntry[]): ViewCommandEntry[] {
  return entries.filter(e => mode === "mesh" ? isMeshPresentationCommand(e) : isCadPresentationCommand(e));
}
