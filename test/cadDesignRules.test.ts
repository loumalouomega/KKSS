/** Design rules and exploded views in KKSS's own CAD host: kernel inputs, the sidecar, and ids that follow an edit. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

vi.mock("electron", () => ({ app: { getPath: () => os.tmpdir(), isPackaged: false }, dialog: {}, shell: {}, BrowserWindow: class {}, ipcMain: { on: () => undefined } }));

import { documentRules, openStored, rebindWithStored, type DocumentRulesDeps, type StoredDeps } from "../app/main/services/cadDesignRules";
import { applyScadOverrides } from "../app/main/services/cadScadOverrides";
import { readPartsFile, writeParts } from "../app/main/cadSidecars";
import { runRebindPartsOnChange } from "../app/main/services/cadLoaders";
import type { DesignRule } from "../cad/src/designRules";
import type { ExplodedView } from "../cad/src/explodedViews";
import { resolveEditOps } from "../cad/src/editVariables";
import type { HostToWebview, Part } from "../cad/src/protocol";

let dir = "";
beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), "kkss-rules-")); });

const light: DesignRule = { name: "light", quantity: "mass", max: 50 };
const gap: DesignRule = { name: "gap", quantity: "distance", a: { id: "face-3" }, b: { id: "face-9" }, min: 0.2 };
const bar: Part = { id: "p1", name: "Bar", color: "#888888", volumes: ["solid-0"], surfaces: [], lines: [], points: [], density: 7.85 };
const box = { op: "addBox", center: [0, 0, 0], size: [10, 10, 60] } as never;
const settle = () => new Promise((r) => setTimeout(r, 5));

function open(over: Partial<DocumentRulesDeps> = {}) {
  const posts: HostToWebview[] = [], calls: { ops: unknown[]; rules: DesignRule[]; parts: Part[] }[] = [];
  const toast = { report: vi.fn(), done: vi.fn(), onCancel: vi.fn() };
  const ops = [{ op: "addBox", center: [0, 0, 0], size: [10, 10, 60], exprs: { "size[2]": "L" } }] as never;
  const rules = documentRules({
    brep: true,
    replayedWith: async (values) => resolveEditOps(ops, values),
    state: () => ({
      ops, bakedThrough: 0, planes: [], parts: [bar],
      variables: [{ name: "L", expr: "60", value: 60, tol: { plus: 1, minus: 1 } }] as never, config: { configurations: [], activeConfiguration: undefined } as never,
    }),
    read: async () => ({ bytes: new Uint8Array(), format: "step" }),
    measure: async (_bytes, _format, ops, asked, parts) => {
      calls.push({ ops, rules: asked, parts });
      const length = (ops[0] as unknown as { size: number[] }).size[2]!;
      return { readings: asked.map(() => ({ value: (length * 100 * 7.85) / 1000 })), skipped: [], counts: { solids: 1, faces: 6, edges: 12 }, ms: 1 };
    },
    save: async () => undefined,
    progress: () => toast as never,
    post: (m) => void posts.push(m),
    ...over,
  });
  return { rules, posts, calls, toast };
}

describe("design rules of an open document", () => {
  it("measures the edited model with its Parts and answers the panel", async () => {
    const { rules, posts, calls } = open();
    rules.adopt([light]);
    await settle();
    expect(calls[0]).toMatchObject({ ops: [{ size: [10, 10, 60] }], rules: [light], parts: [bar] });
    expect(posts.at(-1)).toMatchObject({ type: "designRulesResult", results: [{ name: "light", status: "met", value: expect.closeTo(47.1, 6) }] });
  });

  it("rebuilds the model with toleranced variables, and closes its progress toast", async () => {
    const { rules, posts, calls, toast } = open();
    await rules.analyse({ type: "toleranceRequest", requestId: "t1", rule: light, limited: true });
    const lengths = calls.map((c) => (c.ops[0] as { size: number[] }).size[2]!);
    expect(Math.min(...lengths)).toBeCloseTo(59, 9);
    expect(Math.max(...lengths)).toBeCloseTo(61, 9);
    expect(posts.at(-1)).toMatchObject({ type: "toleranceResult", requestId: "t1", report: { worst: { min: expect.closeTo(46.315, 6), max: expect.closeTo(47.885, 6) } } });
    expect(toast.done).toHaveBeenCalledOnce();
  });

  it("says that a mesh has no faces to measure", async () => {
    const { rules, posts, calls } = open({ brep: false });
    rules.adopt([gap]);
    await settle();
    expect(calls).toEqual([]);
    expect(JSON.stringify(posts.at(-1))).toMatch(/exact surfaces/);
  });
});

describe("rules in the Parts sidecar", () => {
  it("keeps the rules, poses and joints that a Parts write does not name", async () => {
    const model = path.join(dir, "case.step");
    await writeParts(model, [bar], [{ name: "open", pose: { Bar: { translate: [1, 0, 0] } }, partIds: { Bar: "p1" } }] as never, undefined, [light]);
    await writeParts(model, [{ ...bar, name: "Rod" }]);
    expect(await readPartsFile(model)).toMatchObject({ parts: [{ name: "Rod" }], poses: [{ name: "open" }], rules: [light] });
    await writeParts(model, [bar], undefined, undefined, []);
    expect(await readPartsFile(model)).toMatchObject({ poses: [{ name: "open" }], rules: [] });
  });
});

describe("rules that follow an edit", () => {
  const swap = (parts: Part[]): Part[] => parts.map((p) => ({ ...p, surfaces: p.surfaces.map((id) => (id === "face-3" ? "face-5" : id)) }));

  it("moves the measured faces with the edit and saves them, without showing them as Parts", async () => {
    const { rules } = open(), save = vi.fn(async () => undefined);
    rules.adopt([gap]);
    const result = await rebindWithStored(rules, undefined, [bar], async (all) => { expect(all.length).toBeGreaterThan(1); return { parts: swap(all), moved: 1 }; }, save);
    expect(result).toEqual({ parts: [bar], moved: 1 });
    expect(rules.rules).toEqual([{ ...gap, a: { id: "face-5" } }]);
    expect(save).toHaveBeenCalledOnce();
  });

  it("leaves a document without rules alone", async () => {
    const save = vi.fn(async () => undefined), rebind = vi.fn(async (parts: Part[]) => ({ parts }));
    expect(await rebindWithStored(undefined, undefined, [bar], rebind, save)).toEqual({ parts: [bar] });
    expect(rebind).toHaveBeenCalledWith([bar]);
    expect(save).not.toHaveBeenCalled();
  });

  it("matches ids after an edit when only rules name them", async () => {
    const args = { previousOps: [], newOps: [box], bakedThrough: 0 };
    for (const hasRules of [false, true]) {
      const rebind = vi.fn(async () => ({ parts: [], annotations: [], layers: [], warnings: [], changed: false }));
      await runRebindPartsOnChange({
        readOcctSource: async () => ({ bytes: new Uint8Array(), format: "step" }), rebind, resolveSelectors: async () => ({ parts: [], warnings: [] }),
        currentState: () => ({ parts: [], annotations: [], layers: [], layersNextId: 0, hasRules }), applyRebind: async () => undefined, postStatus: () => undefined, postError: () => undefined,
      } as never, args as never).catch(() => undefined);
      expect(rebind).toHaveBeenCalledTimes(hasRules ? 1 : 0);
    }
  });
});

describe("exploded views of an open document", () => {
  const apart: ExplodedView = { name: "Service", steps: [{ move: [{ id: "solid-1" }], direction: [0, 0, 1], distance: 5 }] };
  const plane = { id: "plane-1", name: "Lid", origin: [0, 0, 4], normal: [0, 0, 1] };
  const opened = (over: Partial<StoredDeps> = {}) => {
    const posts: HostToWebview[] = [], asked: unknown[][] = [], save = vi.fn(async () => undefined);
    const answer = { ways: [], blocked: [], overlapping: [], steps: [], stuck: [], units: [], warnings: [] };
    const [rules, assembly] = openStored({
      brep: true, runtimePath: "/runtime", save, replayedWith: async () => ({ ops: [] }), progress: () => ({}) as never, post: (m) => void posts.push(m),
      state: () => ({ ops: [box, { ...(box as object), center: [20, 0, 0] } as never], variables: [], config: { configurations: [], activeConfiguration: null, configSuppressed: [] } as never, bakedThrough: 1, planes: [plane] as never, parts: [bar] }),
      read: async () => ({ bytes: new Uint8Array([7]), format: "step" }),
      kernel: {
        measureRules: async () => ({ readings: [{ value: 1 }], skipped: [], counts: { solids: 1, faces: 6, edges: 12 }, ms: 1 }),
        checkPartRemoval: async (...a: unknown[]) => { asked.push(a); return answer; }, planAssemblySteps: async (...a: unknown[]) => { asked.push(a); return answer; },
      } as never,
      ...over,
    }, { parts: [bar], poses: [], joints: [], rules: [light], explodedViews: [apart] });
    return { rules, assembly, posts, asked, save };
  };

  it("hands the stored views over and asks the kernel about the edits that are not in the file yet", async () => {
    const { rules, assembly, posts, asked } = opened();
    expect(rules.rules).toEqual([light]);
    expect(posts).toContainEqual({ type: "explodedViews", views: [apart] });
    await assembly.removal({ type: "removalRequest", requestId: "1", part: "Bar" });
    await assembly.plan({ type: "disassemblyRequest", requestId: "2", allowance: 0.1 });
    expect(asked).toEqual([
      ["/runtime", new Uint8Array([7]), "step", [expect.objectContaining({ center: [20, 0, 0] })], [{ id: "p1", name: "Bar", solids: ["solid-0"] }], "p1", {}],
      ["/runtime", new Uint8Array([7]), "step", [expect.objectContaining({ center: [20, 0, 0] })], [{ id: "p1", name: "Bar", solids: ["solid-0"] }], { allowance: 0.1 }],
    ]);
    expect(posts.slice(-2).map((p) => p.type)).toEqual(["removalResult", "disassemblyResult"]);
  });

  it("says that a mesh cannot be taken apart", async () => {
    const { assembly, posts, asked } = opened({ brep: false });
    await assembly.plan({ type: "disassemblyRequest", requestId: "1" });
    expect(asked).toEqual([]);
    expect(posts.at(-1)).toMatchObject({ type: "assemblyError", requestId: "1", message: expect.stringMatching(/solids/) });
  });

  it("follows renumbered solids with no Part and no rule on them, and saves", async () => {
    const { assembly, save } = opened(), none = vi.fn(async () => undefined);
    const to2 = async (all: Part[]) => ({ parts: all.map((p) => ({ ...p, volumes: p.volumes.map((id) => (id === "solid-1" ? "solid-2" : id)) })) });
    expect(await rebindWithStored(undefined, assembly, [], to2, none)).toEqual({ parts: [] });
    expect(assembly.views[0]!.steps[0]!.move).toEqual([{ id: "solid-2" }]);
    expect(none).toHaveBeenCalledOnce();
    await assembly.change([]);
    expect(save).toHaveBeenCalledOnce();
  });

  it("keeps the views that a Parts write does not name", async () => {
    const model = path.join(dir, "case.step");
    await writeParts(model, [bar], undefined, undefined, [light], [apart]);
    await writeParts(model, [{ ...bar, name: "Rod" }]);
    expect(await readPartsFile(model)).toMatchObject({ parts: [{ name: "Rod" }], rules: [light], explodedViews: [apart] });
    await writeParts(model, [bar], undefined, undefined, undefined, []);
    expect(await readPartsFile(model)).toMatchObject({ rules: [light], explodedViews: [] });
  });
});

describe("OpenSCAD parameters", () => {
  it("saves, reports and reloads, and warns that ids may have moved", async () => {
    const model = path.join(dir, "case.scad"), posts: HostToWebview[] = [], reload = vi.fn(), set = vi.fn(), write = vi.fn(async () => undefined);
    await fs.writeFile(model, "width = 10;\ncube(width);\n");
    const deps = { write, set, reload, hasEntityIds: () => true, post: (m: HostToWebview) => void posts.push(m) };
    await applyScadOverrides(model, { width: 20, nothing: 1 } as never, deps);
    expect(write).toHaveBeenCalledWith(model, { width: 20 });
    expect(set).toHaveBeenCalledWith({ width: 20 });
    expect(reload).toHaveBeenCalledOnce();
    expect(posts[0]).toEqual({ type: "scadOverrides", overrides: { width: 20 } });
    expect(posts.slice(1).map((p) => (p as { text: string }).text).join("\n")).toMatch(/nothing[\s\S]*ids may have shifted/);
    await applyScadOverrides(model, {}, { ...deps, write: async () => { throw new Error("disk full"); } });
    await applyScadOverrides(path.join(dir, "gone.scad"), {}, deps);
    expect(posts.slice(-2)).toMatchObject([{ type: "error", message: "Could not save Customizer overrides: disk full" }, { type: "error", message: expect.stringMatching(/^Could not apply Customizer overrides/) }]);
    expect(reload).toHaveBeenCalledOnce();
  });
});
