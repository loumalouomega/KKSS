import { describe, expect, it, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import {
  readAnnotations, readEdits, readIntentParts, readLayers, readMeshOptions, readParts, readPartsFile, readPlanes,
  readScadOverrides, readViewState, writeAnnotations, writeEdits, writeLayers,
  writeMeshOptions, writeParts, writePlanes, writeScadOverrides, writeViewState,
} from "../app/main/cadSidecars";
import { DEFAULT_MESH_OPTIONS } from "../cad/src/meshOptions";

// cadHost's sidecar stores, extracted verbatim (roadmap item 36, first seam):
// tolerant reads (missing = empty/default) and atomic round-trips per sidecar.
describe("cadSidecars", () => {
  let dir: string;
  let model: string;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "kkss-sidecars-"));
    model = path.join(dir, "beam.step");
    await fs.writeFile(model, "geometry");
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("reads a FreeCAD file's own set-up until it has Parts", async () => {
    const file = path.join(dir, "a.FCStd");
    await fs.copyFile(path.join(__dirname, "../cad/examples/FreeCAD/fem-setup.FCStd"), file);
    const kinds = Object.fromEntries((await readIntentParts(file)).map((p) => [p.name, [p.role, p.condition?.kind]]));
    expect(kinds).toMatchObject({ Clamped_edge_face: ["fixed", "fixed support"], Pin_in_hole: [undefined, "contact"], Pull: ["loaded", "force"] });
    await writeParts(file, [{ name: "Mine", color: "#ff0000", volumes: [], surfaces: [], lines: [], points: [], role: "inlet" }]);
    expect(await readIntentParts(file)).toEqual([{ name: "Mine", role: "inlet" }]);
    expect(await readIntentParts(model)).toEqual([]);
  });

  it("reads the groups of an XAO file until it has Parts", async () => {
    const file = path.join(dir, "a.xao");
    await fs.copyFile(path.join(__dirname, "../cad/examples/XAO/blocks.xao"), file);
    expect((await readIntentParts(file)).map((p) => p.name)).toEqual(["Corner", "Two edges", "Fixed end", "Interface & co", "Bore", "Long block"]);
    await writeParts(file, [{ name: "Mine", color: "#ff0000", volumes: [], surfaces: [], lines: [], points: [], role: "fixed" }]);
    expect(await readIntentParts(file)).toEqual([{ name: "Mine", role: "fixed" }]);
  });

  it("reads empty defaults for every sidecar when nothing is on disk", async () => {
    expect(await readParts(model)).toEqual([]);
    expect(await readLayers(model)).toEqual({ layers: [], nextId: 0 });
    expect(await readEdits(model)).toMatchObject({ ops: [], variables: [], bakedThrough: 0 });
    expect(await readAnnotations(model)).toEqual([]);
    expect(await readViewState(model)).toBeNull();
    expect(await readPlanes(model)).toEqual([]);
    expect(await readScadOverrides(model)).toEqual({});
    expect(await readMeshOptions(model)).toEqual(DEFAULT_MESH_OPTIONS);
  });

  it("round-trips parts, layers, annotations, view state, planes, scad overrides and mesh options", async () => {
    const parts = [{ name: "Solid", color: "#ff0000", volumes: ["solid-0"], surfaces: [], lines: [], points: [] }];
    await writeParts(model, parts as never);
    expect(await readParts(model)).toEqual(parts);

    await writeLayers(model, [{ id: "layer-1", name: "Skin", visible: true, locked: false, color: "#00ff00", volumes: [], surfaces: [], lines: [], points: [] } as never], 2);
    const layers = await readLayers(model);
    expect(layers.nextId).toBe(2);
    expect(layers.layers.map((l) => l.name)).toEqual(["Skin"]);

    const annotations = [{ id: "ann-1", tool: "note", text: "check this", anchorPoint: [0, 0, 0], linePoints: [], volumes: [], surfaces: ["face-1"], lines: [], points: [] }];
    await writeAnnotations(model, annotations as never);
    expect(await readAnnotations(model)).toEqual(annotations);

    const view = { viewDirection: [0, 0, 1], cameraUp: [0, 1, 0], orthographic: false, displayMode: "shaded", clip: null };
    await writeViewState(model, view as never);
    expect(await readViewState(model)).toMatchObject(view);

    const planes = [{ id: "p1", name: "Mid", point: [0, 0, 0], normal: [0, 0, 1] }];
    await writePlanes(model, planes as never);
    expect(await readPlanes(model)).toMatchObject(planes);

    await writeScadOverrides(model, { size: 42 });
    expect(await readScadOverrides(model)).toEqual({ size: 42 });

    await writeMeshOptions(model, { ...DEFAULT_MESH_OPTIONS, sizeMax: 2.5 });
    expect((await readMeshOptions(model)).sizeMax).toBe(2.5);
  });

  it("keeps configurations and sketch constraints on disk when writeEdits omits them", async () => {
    await writeEdits(model, [{ op: "addPoint", position: [1, 2, 3] } as never], [], 0, { configurations: [{ name: "Fine", overrides: { size: "2" } }], activeConfiguration: "Fine" }, [{ kind: "fixed", at: { op: 0, at: "start" } }]);
    const first = await readEdits(model);
    expect(first.configurations?.map((c) => c.name)).toEqual(["Fine"]);
    expect(first.sketchConstraints).toEqual([{ kind: "fixed", at: { op: 0, at: "start" } }]);
    // A caller that predates both fields must not drop either (editsStore rule).
    await writeEdits(model, [{ op: "addPoint", position: [1, 2, 3] } as never], [], 0);
    const second = await readEdits(model);
    expect(second.configurations?.map((c) => c.name)).toEqual(["Fine"]);
    expect(second.sketchConstraints).toEqual([{ kind: "fixed", at: { op: 0, at: "start" } }]);
    // Explicit empty clears constraints but keeps configurations untouched by omission rule symmetry:
    await writeEdits(model, [], [], 0, undefined, []);
    const third = await readEdits(model);
    expect(third.sketchConstraints).toBeUndefined();
    expect(third.configurations?.map((c) => c.name)).toEqual(["Fine"]);
  });

  it("preserves named poses and checking-only joints across a Parts-only write", async () => {
    const parts = [{ id: "p1", name: "Body", color: "#ff0000", volumes: ["solid-0"], surfaces: [], lines: [], points: [] }];
    const poses = [{ name: "open", pose: { Body: { translate: [1, 0, 0] } }, partIds: { Body: "p1" } }];
    const joints = [{ name: "hinge", type: "revolute", part: "Body", partId: "p1", axisPoint: [0, 0, 0], axisDir: [0, 0, 1], min: 0, max: 90 }];
    await writeParts(model, parts as never, poses as never, joints as never);
    expect(await readPartsFile(model)).toEqual({ parts, poses, joints, rules: [], explodedViews: [] });
    expect(await readParts(model)).toEqual(parts);
    // A Parts-panel write omitting poses/joints (provider writeParts rule) keeps them.
    await writeParts(model, [{ ...parts[0], name: "Frame" }] as never);
    expect(await readPartsFile(model)).toMatchObject({ poses, joints, parts: [{ id: "p1", name: "Frame" }] });
    await writeParts(model, parts as never, [], []);
    expect(await readPartsFile(model)).toEqual({ parts, poses: [], joints: [], rules: [], explodedViews: [] });
  });

  it("tolerates corrupt sidecar text as empty, never throws", async () => {
    await fs.writeFile(`${model}.parts.json`, "{not json");
    expect(await readParts(model)).toEqual([]);
    await fs.writeFile(`${model}.edits.json`, "garbage");
    expect(await readEdits(model)).toMatchObject({ ops: [] });
  });
});
