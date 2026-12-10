import { describe, expect, it } from "vitest";
import { appMenu, editMenu, historyMenuItems, historyRoute, windowMenu, type EditMenuHistoryState, type MenuTemplateItem } from "../app/main/services/editMenu";
import { unexplainedDisabledItems, type MenuNode } from "../app/main/services/menuAvailability";

const deps = (calls: string[] = []) => ({
  history: (k: "undo" | "redo") => void calls.push(k),
  state: (): EditMenuHistoryState => ({ route: "native", canUndo: true, canRedo: true }),
});
const items = (m: MenuTemplateItem) => m.submenu ?? [];

describe("history routing", () => {
  it("gives a focused text field or the editor the native command", () => {
    expect(historyRoute({ screen: "mesh", editableFocused: true })).toBe("native");
    expect(historyRoute({ screen: "cad", editableFocused: true })).toBe("native");
    expect(historyRoute({ screen: "editor", editableFocused: false })).toBe("native");
    expect(historyRoute({ screen: "home", editableFocused: false })).toBe("native");
  });
  it("sends each viewer tab to its own history", () => {
    expect(historyRoute({ screen: "mesh", editableFocused: false })).toBe("mesh");
    expect(historyRoute({ screen: "cad", editableFocused: false })).toBe("cad");
  });
});

describe("Edit menu", () => {
  it("carries the clipboard roles and Undo/Redo with the standard accelerators", () => {
    const sub = items(editMenu(deps()));
    expect(sub.filter((i) => i.role).map((i) => i.role)).toEqual(["cut", "copy", "paste", "selectAll"]);
    const [undo, redo] = sub;
    expect(undo.accelerator).toBe("CmdOrCtrl+Z");
    expect(redo.accelerator).toBe("CmdOrCtrl+Shift+Z");
  });
  it("calls the history callback with the right kind", () => {
    const calls: string[] = [];
    const [undo, redo] = items(editMenu(deps(calls)));
    undo.click?.();
    redo.click?.();
    expect(calls).toEqual(["undo", "redo"]);
  });
  it("leaves Undo/Redo enabled and every item explained", () => {
    const menu = editMenu(deps());
    const [undo, redo] = items(menu);
    expect(undo.enabled).not.toBe(false);
    expect(redo.enabled).not.toBe(false);
    expect(unexplainedDisabledItems([menu as MenuNode])).toEqual([]);
  });
});

describe("dynamic Undo/Redo from the focused viewer's history report", () => {
  it("names the operation a Post-Processing tab would undo", () => {
    const [undo, redo] = historyMenuItems(
      { route: "mesh", canUndo: true, canRedo: false, undoLabel: "Translate" },
      () => {}
    );
    expect(undo.label).toBe("Undo Translate");
    expect(redo.label).toBe("Redo (nothing to redo)");
    expect(undo.enabled).toBe(true);
    expect(redo.enabled).toBe(false);
  });

  it("carries the redo label once a direction is available again", () => {
    const [undo, redo] = historyMenuItems(
      { route: "mesh", canUndo: false, canRedo: true, redoLabel: "Smooth" },
      () => {}
    );
    expect(undo.label).toBe("Undo (nothing to undo)");
    expect(redo.label).toBe("Redo Smooth");
    expect(undo.enabled).toBe(false);
    expect(redo.enabled).toBe(true);
  });

  it("explains a disabled item and stays enabled when there is something to undo", () => {
    const [undo] = historyMenuItems({ route: "mesh", canUndo: false, canRedo: true }, () => {});
    expect(undo.label).toBe("Undo (nothing to undo)");
    expect(undo.enabled).toBe(false);
    // The acceptance sweep's rule: every disabled item carries its reason.
    expect(unexplainedDisabledItems([undo as MenuNode], ["Edit"])).toEqual([]);
  });

  it("falls back to plain labels when the report carries none", () => {
    const [undo, redo] = historyMenuItems({ route: "mesh", canUndo: true, canRedo: true }, () => {});
    expect(undo.label).toBe("Undo");
    expect(redo.label).toBe("Redo");
    expect(undo.enabled).toBe(true);
    expect(redo.enabled).toBe(true);
  });

  it("keeps the native and CAD routes plain and enabled", () => {
    for (const route of ["native", "cad"] as const) {
      const [undo, redo] = historyMenuItems({ route, canUndo: false, canRedo: false }, () => {});
      expect(undo.label).toBe("Undo");
      expect(redo.label).toBe("Redo");
      expect(undo.enabled).not.toBe(false);
      expect(redo.enabled).not.toBe(false);
      // No `enabled` key at all — the items never disable outside a mesh tab.
      expect("enabled" in undo).toBe(false);
      expect("enabled" in redo).toBe(false);
    }
  });

  it("routes every click through the shared history callback", () => {
    const calls: string[] = [];
    const [undo, redo] = historyMenuItems({ route: "mesh", canUndo: true, canRedo: true }, (k) => void calls.push(k));
    undo.click?.();
    redo.click?.();
    expect(calls).toEqual(["undo", "redo"]);
  });

  it("keeps the standard accelerators in every state", () => {
    const [undo, redo] = historyMenuItems({ route: "mesh", canUndo: true, canRedo: true }, () => {});
    expect(undo.accelerator).toBe("CmdOrCtrl+Z");
    expect(redo.accelerator).toBe("CmdOrCtrl+Shift+Z");
  });

  it("renders an explained, disabled mesh state through the whole Edit menu", () => {
    const menu = editMenu({
      history: () => {},
      state: () => ({ route: "mesh", canUndo: false, canRedo: false }),
    });
    const [undo, redo] = items(menu);
    expect(undo.enabled).toBe(false);
    expect(redo.enabled).toBe(false);
    expect(unexplainedDisabledItems([menu as MenuNode])).toEqual([]);
  });
});

describe("Window and application menus", () => {
  it("has Bring All to Front only on macOS", () => {
    const roles = (p: string) => items(windowMenu(p)).map((i) => i.role);
    expect(roles("darwin")).toContain("front");
    expect(roles("linux")).not.toContain("front");
    expect(roles("win32")).toEqual(["minimize", "zoom", "close"]);
  });
  it("adds an application menu on macOS and none elsewhere", () => {
    expect(appMenu("linux", "KKSS", () => {})).toBeUndefined();
    expect(appMenu("win32", "KKSS", () => {})).toBeUndefined();
    const mac = appMenu("darwin", "KKSS", () => {});
    expect(mac?.label).toBe("KKSS");
    expect(items(mac!).map((i) => i.role).filter(Boolean)).toEqual(["services", "hide", "hideOthers", "unhide", "quit"]);
  });
  it("routes About through the callback", () => {
    let called = 0;
    items(appMenu("darwin", "KKSS", () => void called++)!)[0].click?.();
    expect(called).toBe(1);
  });
});
