import { describe, expect, it, vi } from "vitest";
vi.mock("electron", () => ({
  Menu: { getApplicationMenu: () => undefined },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  BrowserWindow: class {},
}));
vi.mock("../app/main/services/quickPick", () => ({ showQuickPick: vi.fn(async () => undefined) }));
import { dispatchPaletteAction, showPalette, type PaletteDeps } from "../app/main/services/palette";
import { showQuickPick } from "../app/main/services/quickPick";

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
    helpForScreen: vi.fn(() => "guide/getting-started.html#the-home-screen"),
    openHelp: vi.fn(),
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
    const invokeViewer = vi.fn(async () => ({ sent: true }));
    dispatchPaletteAction({ kind: "viewer", commandId: "reset" }, { ...deps, invokeViewerCommand: invokeViewer }, menuClick);
    expect(invokeViewer).toHaveBeenCalledWith("reset");
  });
  it("showPalette lists only allowlisted viewer commands (denylisted/unavailable handled) and dispatches the pick", async () => {
    const deps = fakeDeps();
    const invokeViewer = vi.fn(async () => ({ sent: true }));
    const entry = (id: string, category: string, available = true, reason?: string) =>
      ({ id, title: id, category, available, ...(reason ? { reason } : {}) });
    const catalogue = async () => ({
      mode: "mesh" as const,
      entries: [
        entry("reset", "view"),
        entry("screenshot", "view"),          // denylisted: writes a file
        entry("edges", "view", false, "no mesh loaded"),
        entry("smooth", "operation"),        // mutating: never listed
      ],
    });
    const pickMock = vi.mocked(showQuickPick);
    let offered: { label: string; description?: string; disabled?: boolean; action: unknown }[] = [];
    pickMock.mockImplementationOnce(async (items: unknown) => {
      offered = items as typeof offered;
      return offered.find((i) => (i.action as { commandId?: string }).commandId === "reset");
    });
    await showPalette({ ...deps, viewerCatalogue: catalogue, invokeViewerCommand: invokeViewer });
    const labels = offered.map((i) => i.label);
    expect(labels).toContain("reset");
    expect(labels).not.toContain("screenshot");
    expect(labels).not.toContain("smooth");
    const edges = offered.find((i) => i.label === "edges");
    expect(edges?.disabled).toBe(true);
    expect(edges?.description).toContain("unavailable: no mesh loaded");
    expect(invokeViewer).toHaveBeenCalledWith("reset");
  });
  it("F1 help resolves through showQuickPick's onHelp without closing the pick", async () => {
    const deps = fakeDeps();
    (deps.settings as ReturnType<typeof vi.fn>).mockReturnValue([
      { id: "general.language", label: "Language", category: "General" },
    ]);
    const pickMock = vi.mocked(showQuickPick);
    pickMock.mockImplementationOnce(async (items: unknown, options?: { onHelp?: (item: never) => void }) => {
      const list = items as { label: string; action: { kind: string; entryId?: string; path?: string } }[];
      const settingsItem = list.find((i) => i.action.entryId === "general.language");
      const manualItem = list.find((i) => i.action.path === "guide/file-formats.html");
      options?.onHelp?.(settingsItem as never);
      options?.onHelp?.(manualItem as never);
      return undefined; // then Esc/cancel: help must not have closed anything earlier
    });
    await showPalette(deps);
    expect(deps.openHelp).toHaveBeenCalledWith("guide/configuration.html#general");
    expect(deps.openHelp).toHaveBeenCalledWith("guide/file-formats.html");
  });
  it("showPalette without a viewer catalogue (or a throwing one) still opens", async () => {
    const pickMock = vi.mocked(showQuickPick);
    pickMock.mockResolvedValueOnce(undefined);
    await expect(showPalette(fakeDeps())).resolves.toBeUndefined();
    pickMock.mockResolvedValueOnce(undefined);
    await expect(showPalette({
      ...fakeDeps(),
      viewerCatalogue: async () => { throw new Error("no focused viewer"); },
    })).resolves.toBeUndefined();
  });
  it("swallows a throwing dep instead of propagating into the palette caller", () => {
    const deps = fakeDeps();
    (deps.openFile as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => { throw new Error("boom"); });
    expect(() => dispatchPaletteAction({ kind: "recent", fsPath: "/x" }, deps, vi.fn())).not.toThrow();
  });
  it("viewer invocation failures are contained (async rejection never surfaces synchronously)", async () => {
    const deps = fakeDeps();
    const invokeViewer = vi.fn(async () => { throw new Error("viewer gone"); });
    expect(() =>
      dispatchPaletteAction({ kind: "viewer", commandId: "reset" }, { ...deps, invokeViewerCommand: invokeViewer }, vi.fn())
    ).not.toThrow();
    await Promise.resolve();
  });
});
