/** File ▸ Export Drawing Sheet… with cad's form, the hexahedra check and the beam export. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

vi.mock("electron", () => ({ app: {}, dialog: {}, shell: {}, BrowserWindow: class {}, ipcMain: { on: () => undefined } }));

import { answerHexReadiness, exportFrameBeams, exportSheet, rebuildBrep, selectedFaces, type SheetDeps, type SheetDocument } from "../app/main/services/cadDrawingSheet";
import { routeFile } from "../cad/src/fileRouter";
import { SVG_VIEWS } from "../cad/src/svgSilhouette";
import type { HostToWebview } from "../cad/src/protocol";
import type { SheetSettingsInput } from "../cad/src/sheetSettings";
import type { DrawingSheetOptions } from "../cad/src/svgSilhouetteHost";

const runtimePath = path.resolve("cad");
let dir = "";
beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), "kkss-sheet-")); });

type Form = Parameters<SheetDeps["askSettings"]>[0];

function setUp(answer: SheetSettingsInput | undefined | ((form: Form) => Promise<SheetSettingsInput | undefined>), document: Partial<SheetDocument> = {}, over: Partial<SheetDeps> = {}) {
  const posts: HostToWebview[] = [], written: string[] = [];
  const seen: { form?: Form; options?: DrawingSheetOptions; source?: unknown } = {};
  const deps: SheetDeps = {
    askSettings: async (form) => { seen.form = form; return typeof answer === "function" ? answer(form) : answer; },
    pickPatFile: async () => undefined,
    askTemplateName: async () => undefined,
    promptSaveAndWrite: async (ext, label, getBytes) => void written.push(`${ext}|${label}|${Buffer.from(await getBytes()).toString("utf8")}`),
    readOcctSource: async (warnings) => { warnings.push("scad-warn"); return { bytes: Buffer.from("S"), format: "step" }; },
    tailOps: () => [],
    gltfBuffers: async () => undefined,
    exportDrawingSheet: async (source, options) => {
      seen.source = source; seen.options = options;
      return { content: "SHEET", warnings: ["sheet-warn"], views: options.views, scaleLabel: "1:2" } as never;
    },
    post: (m) => void posts.push(m),
    ...over,
  };
  const doc: SheetDocument = {
    modelPath: path.join(dir, "case.stp"), route: routeFile("case.stp")!, runtimePath, parts: [], layers: [], annotations: [], selectedFaces: [], explodedViews: [], ...document,
  };
  const of = (type: "status" | "error") => posts.flatMap((p) => (p.type === type ? [(p as { text?: string; message?: string }).text ?? (p as { message: string }).message] : []));
  return { run: () => exportSheet(deps, doc), seen, written, status: () => of("status"), errors: () => of("error") };
}

describe("drawing sheets", () => {
  it("draws four first-angle views with today's date and leaves out what was not asked for", async () => {
    const t = setUp({});
    await t.run();
    expect(t.written).toEqual(["svg|SVG Drawing|SHEET"]);
    expect(t.seen.options).toMatchObject({ format: "svg", projection: "first", title: "case.stp", annotations: [], date: new Date().toISOString().slice(0, 10) });
    expect(t.seen.options!.views.map((v) => v.name)).toEqual(["front", "top", "right", "iso-ftr"]);
    expect(t.seen.options!.views[0]).toMatchObject(SVG_VIEWS.FRONT);
    for (const key of ["layerFilter", "holeCallouts", "holeDimensions", "breaks", "partsList", "cutHatch"]) expect(t.seen.options).not.toHaveProperty(key);
    expect(t.status()).toEqual(["scad-warn", "sheet-warn", "Drawing sheet: 4 views at 1:2"]);
    expect(t.errors()).toEqual([]);
  });

  it("passes sections, breaks, hole dimensions and the parts list on to the kernel", async () => {
    const t = setUp({
      views: ["front", "top"], format: "pdf", paper: "A4", holeCallouts: true, holeDimensions: "chain", partsList: true,
      sections: [{ id: "A", view: "front", origin: [0, 2.5, 0], normal: [0, 1, 0] }], breaks: [{ axis: "x", from: 10, to: 90 }],
    }, { parts: [{ name: "Plate", color: "#fff", volumes: ["solid-0"], surfaces: [], lines: [], points: [] }] as never });
    await t.run();
    expect(t.written).toEqual(["pdf|PDF Drawing|SHEET"]);
    expect(t.seen.options).toMatchObject({
      paper: "A4", holeCallouts: true, sections: [{ id: "A", view: "front", origin: [0, 2.5, 0], normal: [0, 1, 0] }],
      breaks: [{ axis: "x", from: 10, to: 90 }], partsList: [{ name: "Plate", volumes: ["solid-0"] }],
    });
    expect(t.seen.options!.holeDimensions).toMatchObject([{ form: "chain" }]);
  });

  it("offers the layers and draws the checked ones", async () => {
    const layers = [{ id: "layer-1", name: "Walls", color: "#fff", visible: true, locked: false, volumes: ["solid-0"], surfaces: [], lines: [], points: [] }, { id: "layer-2", name: "Bolts", color: "#fff", visible: true, locked: false, volumes: ["solid-1"], surfaces: [], lines: [], points: [] }];
    const t = setUp({ layers: ["layer-2"] }, { layers, selectedFaces: ["face-7"] });
    await t.run();
    expect(t.seen.form).toMatchObject({ defaultTitle: "case.stp", layers: [{ id: "layer-1", name: "Walls" }, { id: "layer-2", name: "Bolts" }], selectedFaces: ["face-7"] });
    expect(t.seen.options!.layerFilter).toMatchObject([{ id: "layer-2" }]);
    const none = setUp({ layers: ["layer-9"] }, { layers });
    await none.run();
    expect(none.errors()).toEqual(["None of the checked layers matched — the sheet would be empty."]);
    expect(none.written).toEqual([]);
    const mesh = setUp({ layers: ["layer-2"] }, { layers, route: routeFile("a.stl")!, selectedFaces: ["face-7"] });
    await mesh.run();
    expect(mesh.errors()[0]).toMatch(/B-rep only/);
    expect(mesh.seen.form).not.toHaveProperty("selectedFaces");
  });

  it("writes nothing when the form is closed, when a setting is wrong or for a source it cannot draw", async () => {
    const closed = setUp(undefined), wrong = setUp({ views: ["sideways"] }), unknown = setUp({}, { route: routeFile("a.vtk")! });
    for (const t of [closed, wrong, unknown]) { await t.run(); expect(t.written).toEqual([]); }
    expect(closed.errors()).toEqual([]);
    expect(wrong.errors()).toHaveLength(1);
    expect(unknown.errors()[0]).toMatch(/Drawing sheet export requires/);
    expect(unknown.seen.form).toBeUndefined();
  });

  it("keeps the last settings, and templates beside the model next to the built-in ones", async () => {
    const t = setUp(async (form) => {
      expect(await form.saveTemplate({ paper: "A3", format: "dxf" })).toBe("shop");
      const listed = await form.templates();
      expect(listed.find((x) => x.name === "shop")).toMatchObject({ paper: "A3", format: "dxf", readOnly: false });
      expect(listed.filter((x) => x.readOnly).length).toBeGreaterThan(0);
      return { paper: "A2" };
    }, {}, { askTemplateName: async () => " shop " });
    await t.run();
    expect(JSON.parse(await fs.readFile(path.join(dir, "cad-preview-sheet-templates.json"), "utf8")).templates).toHaveProperty("shop");
    const again = setUp(async (form) => (expect(await form.saveTemplate({})).toBeUndefined(), undefined));
    await again.run();
    expect(again.seen.form!.initial).toMatchObject({ paper: "A2" });
  });

  it("reads hatch patterns from a file and hatches a cut with them", async () => {
    const pat = path.join(dir, "shop.pat");
    await fs.writeFile(pat, "*ANSI31, iron\n45, 0,0, 0,3.175\n*BAD, no spacing\n45, 0,0, 0,0\n");
    const t = setUp(async (form) => {
      const picked = await form.pickHatchFile();
      expect(picked).toMatchObject({ file: pat, names: ["ANSI31"] });
      expect(picked!.skipped).toHaveLength(1);
      return { hatchPatterns: { file: "shop.pat" }, sections: [{ id: "A", view: "front", origin: [0, 0, 0], normal: [0, 1, 0] }] };
    }, {}, { pickPatFile: async () => pat });
    await t.run();
    expect(t.seen.options!.cutHatch).toBeDefined();
  });

  it("offers the saved exploded views and draws the chosen one", async () => {
    const lid = { id: "p1", name: "Lid", color: "#fff", volumes: ["solid-1"], surfaces: [], lines: [], points: [] };
    const views = [{ name: "Service", steps: [{ move: [{ part: "Lid", partId: "p1" }], direction: [0, 0, 1] as [number, number, number], distance: 40 }] }];
    const t = setUp({ views: ["front", "iso-ftr"], exploded: { "iso-ftr": "Service" } }, { parts: [lid], explodedViews: views });
    await t.run();
    expect(t.seen.form).toMatchObject({ explodedViews: [{ name: "Service", steps: 1 }] });
    expect(t.errors()).toEqual([]);
    expect(JSON.stringify(t.seen.options)).toContain("solid-1");
    const mesh = setUp({}, { route: routeFile("a.stl")!, explodedViews: views });
    await mesh.run();
    expect(mesh.seen.form).not.toHaveProperty("explodedViews");
  });

  it("names the selected faces only when the viewer listed all of them", () => {
    const at = (ids: string[], counts: Record<string, number>) => ({ counts, total: 0, names: [], sample: ids.map((id) => ({ kind: "surface", id })), truncated: false });
    expect(selectedFaces(at(["face-1", "edge-2", "face-3"], { surface: 2, line: 1 }))).toEqual(["face-1", "face-3"]);
    expect(selectedFaces(at(["face-1"], { surface: 30 }))).toEqual([]);
    expect(selectedFaces(undefined)).toEqual([]);
  });
});

describe("hexahedra check, beam export and rebuild", () => {
  it("answers the check with the kernel's report, or says why it cannot", async () => {
    const posts: HostToWebview[] = [];
    const deps = { brep: true, read: async (w: string[]) => { w.push("note"); return { bytes: Buffer.from("S"), format: "step" }; }, check: async () => ({ solids: [] }) as never, post: (m: HostToWebview) => void posts.push(m) };
    await answerHexReadiness("r1", deps);
    await answerHexReadiness("r2", { ...deps, brep: false });
    await answerHexReadiness("r3", { ...deps, check: async () => { throw new Error("kernel"); } });
    expect(posts).toMatchObject([
      { type: "status", text: "note" }, { type: "hexReadinessResult", requestId: "r1", report: { solids: [] } },
      { type: "hexReadinessError", requestId: "r2", message: expect.stringContaining("needs a B-rep source") }, { type: "status", text: "note" }, { type: "hexReadinessError", requestId: "r3", message: "kernel" },
    ]);
  });

  it("suggests a name beside the model and reports a model without frames", async () => {
    const posts: HostToWebview[] = [], asked: string[] = [], model = path.join(dir, "frame.step");
    await fs.writeFile(model, "ISO-10303-21;");
    const deps = { pickPath: async (p: string) => { asked.push(p); return p; }, pipeline: {} as never, runtimePath, post: (m: HostToWebview) => void posts.push(m) };
    await exportFrameBeams(model, deps);
    await exportFrameBeams(model, { ...deps, pickPath: async () => undefined });
    expect(asked).toEqual([path.join(dir, "frame-beams.mdpa")]);
    expect(posts).toEqual([{ type: "error", message: expect.stringMatching(/^Beam export failed: Export requires replayable frame operations/) }]);
  });

  it("rebuilds into a new file, never over the source, and says when the result is not valid", async () => {
    const posts: HostToWebview[] = [], model = path.join(dir, "part.step"), target = path.join(dir, "part-rebuilt.step");
    const report = (valid: boolean) => ({ stepBytes: Buffer.from("NEW"), report: { fit: { valid: true, numFaces: 6, numFacetedFaces: 1, volumeRatio: 1, maxDeviation: 0.001 }, rebuilt: { valid } } }) as never;
    const deps = (valid: boolean, pick?: string) => ({ brep: true, pickPath: async (p: string) => pick ?? p, read: async () => ({ bytes: Buffer.from("S"), format: "step" }), rebuild: async () => report(valid), post: (m: HostToWebview) => void posts.push(m) });
    await rebuildBrep(model, deps(true));
    expect(await fs.readFile(target, "utf8")).toBe("NEW");
    await rebuildBrep(model, deps(false));
    await rebuildBrep(model, deps(true, model));
    await rebuildBrep(model, { ...deps(true), brep: false });
    expect(posts).toMatchObject([
      { type: "status", text: expect.stringContaining("6 faces (1 faceted), volume ratio 1.0000") }, { type: "error", message: expect.stringContaining("failed OpenCASCADE") },
      { type: "error", message: expect.stringContaining("never overwrites") }, { type: "error", message: expect.stringContaining("needs a B-rep source") },
    ]);
  });
});
