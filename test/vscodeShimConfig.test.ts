/**
 * The shim's workspace.getConfiguration, served from the settings registry:
 * a mapped key reads the stateStore, anything else returns the caller's
 * default — exactly what the unmodified mesh providers were written against.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: {}, dialog: {}, shell: {} }));
vi.mock("../app/main/services/dialogs", () => ({}));
vi.mock("../app/main/services/quickPick", () => ({}));
vi.mock("../app/main/services/notifications", () => ({}));
vi.mock("../app/main/services/watcher", () => ({}));
vi.mock("../app/main/services/staticReport", () => ({
  createStaticReportPanel: vi.fn(() => ({ webview: { html: "" } })),
}));
vi.mock("../app/main/services/plotPanel", () => ({
  createPlotPanel: vi.fn(() => ({ webview: { html: "plot workspace" } })),
  createSheetFormPanel: vi.fn(() => ({ webview: { html: "sheet form" } })),
}));

const store: Record<string, unknown> = {};
const listeners = new Set<(key: string, value: unknown) => void>();
vi.mock("../app/main/services/stateStore", () => ({
  stateStore: {
    get: <T,>(key: string, d?: T) => (key in store ? (store[key] as T) : d),
    update: async (key: string, value: unknown) => {
      if (value === undefined) delete store[key];
      else store[key] = value;
      for (const l of listeners) l(key, value);
    },
    onDidChange: (l: (key: string, value: unknown) => void) => {
      listeners.add(l);
      return { dispose: () => listeners.delete(l) };
    },
  },
}));

const { workspace, window, commands, ViewColumn, Uri, __configureVscodeShim } = await import("../app/main/vscodeShim");

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
});

describe("workspace.getConfiguration", () => {
  it("returns the caller's default when nothing is stored", () => {
    const kratos = workspace.getConfiguration("kratos");
    expect(kratos.get("pythonPath", "")).toBe("");
    expect(kratos.get("problemtypes.extraPaths", [".kratos/problemtypes"])).toEqual([".kratos/problemtypes"]);
    expect(kratos.get("run.stopOnWindowClose", true)).toBe(true);
  });

  it("serves stored registry values, including dotted sections", () => {
    store["kratos.pythonPath"] = "/opt/py/bin/python";
    store["kratos.extraEnv"] = { OMP_NUM_THREADS: "4" };
    store["kratos.flowgraph.splitOrientation"] = "vertical";
    store["kratos.run.stopOnWindowClose"] = false;
    expect(workspace.getConfiguration("kratos").get("pythonPath", "")).toBe("/opt/py/bin/python");
    expect(workspace.getConfiguration("kratos").get("extraEnv", {})).toEqual({ OMP_NUM_THREADS: "4" });
    expect(workspace.getConfiguration("kratos.flowgraph").get("splitOrientation", "horizontal")).toBe("vertical");
    expect(workspace.getConfiguration("kratos").get("run.stopOnWindowClose", true)).toBe(false);
  });

  it("parses the summary threshold the old menu stored as a string, keeping 0", () => {
    store.meshSummaryThresholdMb = "80";
    expect(workspace.getConfiguration("kratos").get("preview.summaryThresholdMb", 250)).toBe(80);
    store.meshSummaryThresholdMb = 0;
    expect(workspace.getConfiguration("kratos").get("preview.summaryThresholdMb", 250)).toBe(0);
  });

  it("falls back on an invalid stored value", () => {
    store["kratos.flowgraph.splitOrientation"] = "diagonal";
    expect(workspace.getConfiguration("kratos.flowgraph").get("splitOrientation", "horizontal")).toBe("horizontal");
  });

  it("leaves unmapped keys at their default and serves mapped launch mode", () => {
    expect(workspace.getConfiguration("files").get("autoSave", "off")).toBe("off");
    expect(workspace.getConfiguration("kratos").get("run.launchMode", "output")).toBe("output");
    store["kratos.run.launchMode"] = "terminal";
    expect(workspace.getConfiguration("kratos").get("run.launchMode", "output")).toBe("terminal");
  });

  it("writes through update() and notifies onDidChangeConfiguration", async () => {
    const seen: boolean[] = [];
    const sub = workspace.onDidChangeConfiguration((e) => seen.push(e.affectsConfiguration("kratos")));
    await workspace.getConfiguration("kratos").update("installPath", "/opt/kratos");
    expect(store["kratos.installPath"]).toBe("/opt/kratos");
    expect(seen).toEqual([true]);
    await expect(workspace.getConfiguration("kratos").update("nope", 1)).rejects.toThrow();
    sub.dispose();
  });
});

describe("createTerminal shim", () => {
  it("routes terminal options and methods to the configured embedded-terminal hook", () => {
    const sent: string[] = [];
    const shown: boolean[] = [];
    let disposed = 0;
    const createTerminal = vi.fn((options: unknown) => ({
      name: (options as { name?: string }).name ?? "Terminal",
      show: (preserveFocus?: boolean) => { shown.push(Boolean(preserveFocus)); },
      hide: () => { shown.push(false); },
      sendText: (text: string, addNewLine?: boolean) => { sent.push(`${text}${addNewLine === false ? "" : "\n"}`); },
      dispose: () => { disposed++; },
    }));
    __configureVscodeShim({ openWith: vi.fn(), openTextDocument() {}, openLatestResults() {}, projectRoot: () => undefined, saveMesh: async () => {}, revertMesh: async () => {}, previewMaterialTables() {}, createTerminal });
    const terminal = window.createTerminal({ name: "Kratos: beam", cwd: "/case", env: { A: "1", B: 2 } });
    expect(createTerminal).toHaveBeenCalledWith({ name: "Kratos: beam", cwd: "/case", env: { A: "1" } });
    terminal.show(true);
    terminal.sendText("python3 MainKratos.py");
    expect(shown).toEqual([true]);
    expect(sent).toEqual(["python3 MainKratos.py\n"]);
    terminal.dispose();
    expect(disposed).toBe(1);
    expect(window.createTerminal("plain").name).toBe("plain");
    expect(createTerminal).toHaveBeenLastCalledWith({ name: "plain" });
  });
});

describe("script-free export report panel", () => {
  it("supports only the explicitly script-enabled scientific plot workspace", () => {
    expect(window.createWebviewPanel("kratos.plotBuilder", "Plots", 2, { enableScripts: true })).toEqual({ webview: { html: "plot workspace" } });
    expect(() => window.createWebviewPanel("kratos.plotBuilder", "Plots", 2, { enableScripts: false })).toThrow("unsupported webview panel");
  });
  it("preserves explicit open-beside navigation", async () => {
    const openWith = vi.fn();
    __configureVscodeShim({ openWith, openTextDocument() {}, openLatestResults() {}, projectRoot: () => undefined, saveMesh: async () => {}, revertMesh: async () => {}, previewMaterialTables() {} });
    await commands.executeCommand("vscode.openWith", Uri.file("/run/result.vtk"), "kratos.vtkPreview", ViewColumn.Beside);
    expect(openWith).toHaveBeenCalledWith("/run/result.vtk", "kratos.vtkPreview", true);
  });
  it("routes mesh 5.15.0's material table preview to its hook", async () => {
    const previewMaterialTables = vi.fn();
    __configureVscodeShim({ openWith: vi.fn(), openTextDocument() {}, openLatestResults() {}, projectRoot: () => undefined, saveMesh: async () => {}, revertMesh: async () => {}, previewMaterialTables });
    const request = { read: { tables: [] }, label: "Materials.json" };
    await commands.executeCommand("kratos.materials.previewTables", request);
    expect(previewMaterialTables).toHaveBeenCalledWith(request);
  });
  it("routes mesh 5.41.0's revert command to its hook", async () => {
    const revertMesh = vi.fn();
    __configureVscodeShim({ openWith: vi.fn(), openTextDocument() {}, openLatestResults() {}, projectRoot: () => undefined, saveMesh: async () => {}, revertMesh, previewMaterialTables() {} });
    await commands.executeCommand("workbench.action.files.revert");
    expect(revertMesh).toHaveBeenCalledTimes(1);
  });
  it("supports only the upstream report's explicitly script-disabled panel", () => {
    expect(window.createWebviewPanel("kratos.exportReport", "Export report", 2, { enableScripts: false })).toEqual({ webview: { html: "" } });
    expect(() => window.createWebviewPanel("kratos.exportReport", "Export report", 2, { enableScripts: true })).toThrow("unsupported webview panel");
    expect(() => window.createWebviewPanel("kratos.exportReport", "Export report", 2)).toThrow("unsupported webview panel");
    expect(() => window.createWebviewPanel("kratos.emptyPreview", "Preview", 2, { enableScripts: false })).toThrow("unsupported webview panel");
  });
});
