import { describe, expect, it, vi } from "vitest";
vi.mock("electron", () => ({
  Menu: { getApplicationMenu: () => undefined },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  BrowserWindow: class {},
}));
vi.mock("../app/main/services/quickPick", () => ({ showQuickPick: vi.fn(async () => undefined) }));
import { dispatchPaletteAction, type PaletteDeps } from "../app/main/services/palette";

function fakeDeps(): PaletteDeps & Record<string, ReturnType<typeof vi.fn>> {
  return {
    mainWindow: vi.fn(() => undefined),
    settings: vi.fn(() => []),
    openSettingsAt: vi.fn(),
    tabs: vi.fn(() => []),
    activateTab: vi.fn(),
    recents: vi.fn(() => []),
    openFile: vi.fn(),
    examples: vi.fn(() => []),
    openExample: vi.fn(),
    openManual: vi.fn(),
  } as PaletteDeps & Record<string, ReturnType<typeof vi.fn>>;
}

describe("dispatchPaletteAction", () => {
  it("routes every action kind to its dep", () => {
    const deps = fakeDeps();
    const menuClick = vi.fn();
    dispatchPaletteAction({ kind: "menu", path: ["View", "Toggle Jobs"] }, deps, menuClick);
    expect(menuClick).toHaveBeenCalledWith(["View", "Toggle Jobs"]);
    dispatchPaletteAction({ kind: "settings", entryId: "general.language" }, deps, menuClick);
    expect(deps.openSettingsAt).toHaveBeenCalledWith("general.language");
    dispatchPaletteAction({ kind: "tab", mode: "mesh", tabId: "t7" }, deps, menuClick);
    expect(deps.activateTab).toHaveBeenCalledWith("mesh", "t7");
    dispatchPaletteAction({ kind: "recent", fsPath: "/tmp/a.step" }, deps, menuClick);
    expect(deps.openFile).toHaveBeenCalledWith("/tmp/a.step");
    dispatchPaletteAction({ kind: "example", id: "eigen" }, deps, menuClick);
    expect(deps.openExample).toHaveBeenCalledWith("eigen");
    dispatchPaletteAction({ kind: "manual", path: "guide/eigen.html" }, deps, menuClick);
    expect(deps.openManual).toHaveBeenCalledWith("guide/eigen.html");
  });
  it("swallows a throwing dep instead of propagating into the palette caller", () => {
    const deps = fakeDeps();
    (deps.openFile as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => { throw new Error("boom"); });
    expect(() => dispatchPaletteAction({ kind: "recent", fsPath: "/x" }, deps, vi.fn())).not.toThrow();
  });
});
