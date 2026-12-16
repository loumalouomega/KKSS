import { describe, expect, it } from "vitest";
import { editMenuStateOf, editSurface, historyFingerprintOf, screenSurface, surfaceOnScreen, type MeshHistoryLike, type ScreenState, type SurfaceRef } from "../app/main/services/editSurface";

const state = (over: Partial<ScreenState> = {}): ScreenState => ({
  screen: "mesh",
  activeTabId: (mode) => (mode === "mesh" ? "mesh-1" : "cad-1"),
  visible: { terminal: false, chat: false, study: false, jobs: false },
  ...over,
});
const meshTab: SurfaceRef = { kind: "tab", mode: "mesh", tabId: "mesh-1" };

describe("Edit menu surface", () => {
  it("keeps the focus report while it names a visible surface", () => {
    expect(editSurface({ kind: "chat" }, state({ visible: { terminal: false, chat: true, study: false, jobs: false } }))).toEqual({ kind: "chat" });
    expect(editSurface(meshTab, state())).toEqual(meshTab);
    expect(surfaceOnScreen({ kind: "terminal" }, state({ visible: { terminal: true, chat: false, study: false, jobs: false } }))).toBe(true);
    expect(surfaceOnScreen({ kind: "terminal" }, state())).toBe(false);
  });

  it("ignores shell and tab strip: always visible, but never the document's undo", () => {
    expect(editSurface({ kind: "shell" }, state())).toEqual(meshTab);
    expect(editSurface({ kind: "tabs" }, state())).toEqual(meshTab);
    expect(editSurface({ kind: "shell" }, state({ screen: "cad" }))).toEqual({ kind: "tab", mode: "cad", tabId: "cad-1" });
    expect(editSurface({ kind: "tabs" }, state({ screen: "cad" }))).toEqual({ kind: "tab", mode: "cad", tabId: "cad-1" });
    // On a screen with no tabs the shell is the honest answer.
    expect(editSurface({ kind: "shell" }, state({ activeTabId: () => undefined }))).toEqual({ kind: "shell" });
    expect(surfaceOnScreen({ kind: "tabs" }, state())).toBe(true);
    expect(surfaceOnScreen({ kind: "tabs" }, state({ screen: "home" }))).toBe(false);
  });

  it("falls back to the screen when the report is stale", () => {
    const hiddenHome: SurfaceRef = { kind: "home" };
    expect(editSurface(hiddenHome, state())).toEqual(meshTab);
    // A screen switch to CAD leaves the mesh tab's report behind.
    expect(editSurface(meshTab, state({ screen: "cad" }))).toEqual({ kind: "tab", mode: "cad", tabId: "cad-1" });
    // A sibling tab that is no longer active.
    expect(editSurface({ kind: "tab", mode: "mesh", tabId: "mesh-2" }, state())).toEqual(meshTab);
  });

  it("describes the screen itself when no report ever arrived", () => {
    expect(editSurface(undefined, state())).toEqual(meshTab);
    expect(editSurface(undefined, state({ screen: "editor" }))).toEqual({ kind: "editor" });
    expect(editSurface(undefined, state({ screen: "home" }))).toEqual({ kind: "home" });
    expect(screenSurface(state({ screen: "home" }))).toEqual({ kind: "home" });
  });
});

describe("editMenuStateOf", () => {
  const noHistory = () => undefined;
  const meshHistory = (h: MeshHistoryLike) => () => h;

  it("routes a focused mesh tab's history (labels only when present)", () => {
    const s = editMenuStateOf(meshTab, state(), meshHistory({ editable: false, canUndo: true, canRedo: false, undoLabel: "Trim" }));
    expect(s).toEqual({ route: "mesh", canUndo: true, canRedo: false, undoLabel: "Trim" });
    expect(historyFingerprintOf(s)).toBe(JSON.stringify({ route: "mesh", canUndo: true, canRedo: false, undoLabel: "Trim" }));
  });

  it("text-editing in a mesh tab and missing history both fall back to native", () => {
    expect(editMenuStateOf(meshTab, state(), meshHistory({ editable: true, canUndo: false, canRedo: false })))
      .toEqual({ route: "native", canUndo: true, canRedo: true });
    expect(editMenuStateOf(meshTab, state(), noHistory)).toEqual({ route: "native", canUndo: true, canRedo: true });
  });

  it("cad tabs stay enabled; other surfaces are native", () => {
    expect(editMenuStateOf({ kind: "tab", mode: "cad", tabId: "cad-1" }, state({ screen: "cad" }), noHistory))
      .toEqual({ route: "cad", canUndo: true, canRedo: true });
    expect(editMenuStateOf(undefined, state({ screen: "home" }), noHistory)).toEqual({ route: "native", canUndo: true, canRedo: true });
    expect(editMenuStateOf({ kind: "editor" }, state({ screen: "editor" }), noHistory)).toEqual({ route: "native", canUndo: true, canRedo: true });
  });
});
