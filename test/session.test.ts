/**
 * sessionCore — what "where I left off" is, and how it degrades. The cases that
 * matter are the ones where the world moved on between quit and launch: files
 * deleted, a stored value from another version, a hand-edited state.json.
 */
import { describe, expect, it } from "vitest";
import {
  captureSession,
  modeSnapshotOf,
  isEmptySession,
  parseSession,
  parseWindowBounds,
  planRestore,
  isEmptyPlan,
  pruneSession,
  resolveWindowBounds,
  sessionFileCount,
  SESSION_TAB_CAP,
  SESSION_VERSION,
  type SessionCloudRef,
  type SessionState,
} from "../app/main/services/sessionCore";

const snapshot = (files: (string | undefined)[], activeFile?: string) => ({ files, activeFile });
const base = { terminal: false, chat: false } as const;

describe("modeSnapshotOf", () => {
  const ref = (name: string) => ({ provider: "gdrive", accountId: "acct", itemId: `id-${name}`, name });

  it("collects files in tab order, the focused file, and cloud origins by path", () => {
    const files = new Map([["t1", "/a.stp"], ["t2", "/cache/b.mdpa"]]);
    const snap = modeSnapshotOf({
      tabIds: ["t1", "t2", "t3"],
      activeTabId: "t2",
      currentFileOf: (id) => files.get(id),
      pendingOf: () => undefined,
      cloudRefFor: (file) => (file.includes("cache") ? ref("b.mdpa") : undefined),
    });
    expect(snap.files).toEqual(["/a.stp", "/cache/b.mdpa", undefined]);
    expect(snap.activeFile).toBe("/cache/b.mdpa");
    expect(snap.cloud).toEqual({ "/cache/b.mdpa": ref("b.mdpa") });
  });

  it("a still-downloading pending tab keeps its saved path and ref while blank", () => {
    const pending = { path: "/cache/pending.mdpa", ref: { ...ref("pending.mdpa"), parentId: "folder-1" } };
    const snap = modeSnapshotOf({
      tabIds: ["t1"],
      activeTabId: "t1",
      currentFileOf: () => undefined,
      pendingOf: () => pending,
      cloudRefFor: () => undefined,
    });
    expect(snap.files).toEqual(["/cache/pending.mdpa"]);
    expect(snap.activeFile).toBe("/cache/pending.mdpa");
    expect(snap.cloud).toEqual({ "/cache/pending.mdpa": pending.ref });
  });

  it("carries parentId only when present, and no active file without an active tab", () => {
    const withParent = modeSnapshotOf({
      tabIds: ["t1"], activeTabId: undefined,
      currentFileOf: () => "/x.mdpa",
      pendingOf: () => undefined,
      cloudRefFor: () => ({ ...ref("x.mdpa"), parentId: "p1" }),
    });
    expect(withParent.activeFile).toBeUndefined();
    expect(withParent.cloud).toEqual({ "/x.mdpa": { ...ref("x.mdpa"), parentId: "p1" } });
    const without = modeSnapshotOf({
      tabIds: ["t1"], activeTabId: "t1",
      currentFileOf: () => "/x.mdpa",
      pendingOf: () => undefined,
      cloudRefFor: () => ref("x.mdpa"),
    });
    expect(without.cloud).toEqual({ "/x.mdpa": ref("x.mdpa") });
    expect(without.cloud?.["/x.mdpa"]).not.toHaveProperty("parentId");
  });
});

describe("captureSession", () => {
  it("keeps tab order and the focused document per mode", () => {
    const state = captureSession({
      cad: snapshot(["/a.stp", "/b.stp"], "/b.stp"),
      mesh: snapshot(["/m.mdpa"], "/m.mdpa"),
      screen: "cad",
      ...base,
    });
    expect(state.cad).toEqual({ files: ["/a.stp", "/b.stp"], activeFile: "/b.stp" });
    expect(state.mesh.activeFile).toBe("/m.mdpa");
    expect(state.screen).toBe("cad");
    expect(state.version).toBe(SESSION_VERSION);
  });

  it("drops blank tabs, so empty tabs do not accumulate across launches", () => {
    const state = captureSession({
      cad: snapshot([undefined, "/a.stp", undefined], "/a.stp"),
      mesh: snapshot([undefined], undefined),
      screen: "cad",
      ...base,
    });
    expect(state.cad.files).toEqual(["/a.stp"]);
    expect(state.mesh.files).toEqual([]);
    expect(state.mesh.activeFile).toBeNull();
  });

  it("nulls activeFile when the focused tab was blank", () => {
    const state = captureSession({
      cad: snapshot(["/a.stp", undefined], undefined),
      mesh: snapshot([], undefined),
      screen: "cad",
      ...base,
    });
    expect(state.cad.activeFile).toBeNull();
  });

  it("degrades the editor screen to home at capture time", () => {
    // The editor's buffer is EditorService-owned and unpersisted, so restoring
    // that screen would land on an empty editor.
    const state = captureSession({
      cad: snapshot(["/a.stp"], "/a.stp"),
      mesh: snapshot([], undefined),
      screen: "editor",
      ...base,
    });
    expect(state.screen).toBe("home");
  });

  it("caps how many documents a launch will reopen", () => {
    const many = Array.from({ length: SESSION_TAB_CAP + 4 }, (_, i) => `/f${i}.stp`);
    const state = captureSession({
      cad: snapshot(many, many[0]),
      mesh: snapshot([], undefined),
      screen: "cad",
      ...base,
    });
    expect(state.cad.files).toHaveLength(SESSION_TAB_CAP);
  });

  it("records panel visibility", () => {
    const state = captureSession({
      cad: snapshot([], undefined),
      mesh: snapshot([], undefined),
      screen: "home",
      terminal: true,
      chat: true,
    });
    expect(state).toMatchObject({ terminal: true, chat: true });
  });

  it("records jobs/study visibility and validated window bounds (roadmap item 13)", () => {
    const state = captureSession({
      cad: snapshot([], undefined),
      mesh: snapshot([], undefined),
      screen: "home",
      terminal: false,
      chat: false,
      jobs: true,
      study: false,
      window: { x: 10.4, y: 20.6, width: 1400, height: 900, maximized: true },
    });
    expect(state.jobs).toBe(true);
    expect(state.study).toBe(false);
    expect(state.window).toEqual({ x: 10, y: 21, width: 1400, height: 900, maximized: true });
    const bad = captureSession({
      cad: snapshot([], undefined), mesh: snapshot([], undefined), screen: "home",
      terminal: false, chat: false, window: { x: 0, y: 0, width: 100, height: 100 },
    });
    expect(bad.window).toBeUndefined();
    // And they round-trip through parseSession.
    expect(parseSession(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });
});

describe("window bounds", () => {
  const primary = { x: 0, y: 0, width: 1920, height: 1040 };
  const second = { x: 1920, y: 0, width: 1280, height: 1024 };

  it("keeps a window whose centre is on a connected display, clamped to it", () => {
    expect(parseWindowBounds({ x: 2000, y: 100, width: 1400, height: 900 })).toEqual({ x: 2000, y: 100, width: 1400, height: 900 });
    expect(resolveWindowBounds({ x: 2000, y: 100, width: 1400, height: 900 }, [primary, second]))
      .toEqual({ x: 1920 + Math.max(0, 1280 - 1400), y: 100, width: 1280, height: 900 });
  });

  it("fits an off-screen window back onto the primary display", () => {
    expect(resolveWindowBounds({ x: 5000, y: 5000, width: 1400, height: 900 }, [primary, second]))
      .toEqual({ x: 1920 - 1400, y: 1040 - 900, width: 1400, height: 900 });
  });

  it("drops malformed stored bounds", () => {
    expect(parseWindowBounds(null)).toBeUndefined();
    expect(parseWindowBounds({ x: 0, y: 0, width: 400, height: 900 })).toBeUndefined();
    expect(parseWindowBounds({ x: "0", y: 0, width: 1400, height: 900 })).toBeUndefined();
    expect(parseWindowBounds({ x: 0, y: 0, width: 1400, height: 900, maximized: false })).toEqual({ x: 0, y: 0, width: 1400, height: 900 });
  });
});

describe("parseSession", () => {
  it("round-trips a captured session through JSON", () => {
    const state = captureSession({
      cad: snapshot(["/a.stp"], "/a.stp"),
      mesh: snapshot(["/m.mdpa"], "/m.mdpa"),
      screen: "mesh",
      terminal: true,
      chat: false,
    });
    expect(parseSession(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });

  it("ignores a value from a different (or missing) version", () => {
    const state = captureSession({
      cad: snapshot(["/a.stp"], "/a.stp"),
      mesh: snapshot([], undefined),
      screen: "cad",
      ...base,
    });
    expect(parseSession({ ...state, version: SESSION_VERSION + 1 })).toBeUndefined();
    expect(parseSession({ ...state, version: undefined })).toBeUndefined();
  });

  it("ignores garbage rather than throwing the launch away", () => {
    expect(parseSession(undefined)).toBeUndefined();
    expect(parseSession("nonsense")).toBeUndefined();
    expect(parseSession([])).toBeUndefined();
  });

  it("repairs a partially damaged value", () => {
    const parsed = parseSession({
      version: SESSION_VERSION,
      cad: { files: ["/a.stp", 42, "", null], activeFile: "/gone.stp" },
      mesh: "not an object",
      screen: "editor",
      terminal: "yes",
    });
    expect(parsed).toEqual({
      version: SESSION_VERSION,
      cad: { files: ["/a.stp"], activeFile: null },
      mesh: { files: [], activeFile: null },
      screen: "home",
      terminal: false,
      chat: false,
    });
  });
});

describe("pruneSession", () => {
  const state = (): SessionState =>
    captureSession({
      cad: snapshot(["/gone.stp", "/here.stp"], "/gone.stp"),
      mesh: snapshot(["/m.mdpa"], "/m.mdpa"),
      screen: "cad",
      ...base,
    });
  const exists = (p: string) => p !== "/gone.stp";

  it("drops vanished files and nulls a focus that pointed at one", () => {
    const pruned = pruneSession(state(), exists);
    expect(pruned.cad.files).toEqual(["/here.stp"]);
    expect(pruned.cad.activeFile).toBeNull();
    expect(pruned.mesh.files).toEqual(["/m.mdpa"]);
  });

  it("falls back to home when the stored screen's mode lost every document", () => {
    const empty = captureSession({
      cad: snapshot(["/gone.stp"], "/gone.stp"),
      mesh: snapshot([], undefined),
      screen: "cad",
      ...base,
    });
    expect(pruneSession(empty, exists).screen).toBe("home");
  });

  it("keeps the screen when that mode still has something to show", () => {
    expect(pruneSession(state(), exists).screen).toBe("cad");
  });

  it("counts what was lost, so a short restore can be explained", () => {
    const before = state();
    expect(sessionFileCount(before) - sessionFileCount(pruneSession(before, exists))).toBe(1);
  });
});

describe("isEmptySession", () => {
  it("is true only when neither mode has a document", () => {
    const none = captureSession({
      cad: snapshot([undefined], undefined),
      mesh: snapshot([], undefined),
      screen: "home",
      terminal: true,
      chat: true,
    });
    expect(isEmptySession(none)).toBe(true);
    expect(
      isEmptySession(
        captureSession({ cad: snapshot(["/a.stp"], "/a.stp"), mesh: snapshot([], undefined), screen: "cad", ...base })
      )
    ).toBe(false);
  });
});

describe("cloud refs in the session", () => {
  const ref = (itemId: string): SessionCloudRef => ({ provider: "dropbox", accountId: "acc", itemId, name: `${itemId}.mdpa`, parentId: "root" });
  const cache = "/cache/dropbox";

  it("captures refs only for open documents, and only when there are any", () => {
    const state = captureSession({
      cad: snapshot([]),
      mesh: { files: [`${cache}/a/a.mdpa`, "/plain.mdpa"], activeFile: undefined, cloud: { [`${cache}/a/a.mdpa`]: ref("a"), "/not-open.mdpa": ref("z") } },
      screen: "mesh",
      ...base,
    });
    expect(state.mesh.cloud).toEqual({ [`${cache}/a/a.mdpa`]: ref("a") });
    expect(state.cad).toEqual({ files: [], activeFile: null }); // no `cloud` key at all
    expect("cloud" in state.cad).toBe(false);
  });

  it("round-trips through parseSession", () => {
    const state = captureSession({ cad: snapshot([]), mesh: { files: [`${cache}/a/a.mdpa`], activeFile: `${cache}/a/a.mdpa`, cloud: { [`${cache}/a/a.mdpa`]: ref("a") } }, screen: "mesh", ...base });
    expect(parseSession(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });

  it("parses an older session that has no cloud field, unchanged", () => {
    const old = { version: SESSION_VERSION, cad: { files: ["/a.stp"], activeFile: "/a.stp" }, mesh: { files: [], activeFile: null }, screen: "cad", terminal: false, chat: false };
    expect(parseSession(old)?.cad).toEqual({ files: ["/a.stp"], activeFile: "/a.stp" });
  });

  it("drops malformed, unknown-provider and orphaned refs", () => {
    const parsed = parseSession({
      version: SESSION_VERSION,
      cad: {
        files: ["/a", "/b", "/c"],
        activeFile: null,
        cloud: {
          "/a": { provider: "dropbox", accountId: "x", itemId: "i", name: "a" },
          "/b": { provider: "ftp", accountId: "x", itemId: "i", name: "b" }, // not a provider we know
          "/c": { provider: "dropbox", accountId: "x", name: "c" }, // no itemId
          "/gone": { provider: "dropbox", accountId: "x", itemId: "i", name: "g" }, // not an open file
        },
      },
      mesh: { files: [], activeFile: null },
      screen: "cad",
      terminal: false,
      chat: false,
    });
    expect(Object.keys(parsed!.cad.cloud ?? {})).toEqual(["/a"]);
  });

  it("ignores a cloud field that is not an object", () => {
    for (const cloud of ["x", 3, null, [], true]) {
      const parsed = parseSession({ version: SESSION_VERSION, cad: { files: ["/a"], activeFile: null, cloud }, mesh: {}, screen: "home", terminal: false, chat: false });
      expect(parsed?.cad.cloud).toBeUndefined();
    }
  });
});

describe("planRestore", () => {
  const ref = (itemId: string): SessionCloudRef => ({ provider: "gdrive", accountId: "acc", itemId, name: `${itemId}.vtk` });
  const state = (over: Partial<SessionState["mesh"]>, screen: SessionState["screen"] = "mesh"): SessionState => ({
    version: SESSION_VERSION,
    cad: { files: [], activeFile: null },
    mesh: { files: [], activeFile: null, ...over },
    screen,
    ...base,
  });

  it("keeps present files, pends evicted cloud ones in their saved slot, drops the rest", () => {
    const plan = planRestore(
      state({ files: ["/here.vtk", "/cache/a.vtk", "/lost.vtk", "/cache/b.vtk"], activeFile: "/cache/b.vtk", cloud: { "/cache/a.vtk": ref("a"), "/cache/b.vtk": ref("b") } }),
      (p) => p === "/here.vtk"
    );
    expect(plan.mesh.slots).toEqual([{ path: "/here.vtk" }, { path: "/cache/a.vtk", ref: ref("a") }, { path: "/cache/b.vtk", ref: ref("b") }]);
    expect(plan.mesh.activeFile).toBe("/cache/b.vtk"); // a pending slot can be the focused one
    expect(plan.missing).toBe(1); // only /lost.vtk — pending cloud slots are expected to come back
  });

  it("a cloud file that is still cached is an ordinary slot, not a pending one", () => {
    const plan = planRestore(state({ files: ["/cache/a.vtk"], cloud: { "/cache/a.vtk": ref("a") } }), () => true);
    expect(plan.mesh.slots).toEqual([{ path: "/cache/a.vtk" }]);
  });

  it("stays on the mode screen when only pending slots remain", () => {
    const plan = planRestore(state({ files: ["/cache/a.vtk"], cloud: { "/cache/a.vtk": ref("a") } }), () => false);
    expect(plan.screen).toBe("mesh");
    expect(isEmptyPlan(plan)).toBe(false);
  });

  it("falls back to home when nothing in the screen's mode survives, as pruneSession does", () => {
    const plan = planRestore(state({ files: ["/lost.vtk"] }), () => false);
    expect(plan.screen).toBe("home");
    expect(plan.missing).toBe(1);
    expect(isEmptyPlan(plan)).toBe(true);
  });

  it("drops the focused path when it is dropped", () => {
    const plan = planRestore(state({ files: ["/keep.vtk", "/lost.vtk"], activeFile: "/lost.vtk" }), (p) => p === "/keep.vtk");
    expect(plan.mesh.activeFile).toBeNull();
  });

  it("agrees with pruneSession on a session with no cloud refs", () => {
    const s = state({ files: ["/a", "/b"], activeFile: "/b" });
    const exists = (p: string) => p === "/b";
    expect(planRestore(s, exists).mesh.slots.map((x) => x.path)).toEqual(pruneSession(s, exists).mesh.files);
  });
});

describe("session panel sizes (roadmap item 13 splitters)", () => {
  it("round-trips through capture and parse, and drops unusable values", () => {
    const state = captureSession({
      cad: snapshot([]), mesh: snapshot([]), screen: "home", ...base,
      panels: { terminalHeight: 400, sidebarWidth: 480 },
    });
    expect(state.panels).toEqual({ terminalHeight: 400, sidebarWidth: 480 });
    expect(parseSession(state)?.panels).toEqual({ terminalHeight: 400, sidebarWidth: 480 });
    const broken = captureSession({
      cad: snapshot([]), mesh: snapshot([]), screen: "home", ...base,
      panels: { terminalHeight: -5, sidebarWidth: 99999 },
    });
    expect(broken.panels).toBeUndefined();
    const plan = planRestore(state, () => true);
    expect(plan.panels).toEqual({ terminalHeight: 400, sidebarWidth: 480 });
  });
});

describe("split pair session round-trip", () => {
  it("captures the pair by path, parses it back, and plans it only when both documents restore", () => {
    const files = new Map([["t1", "/a.stp"], ["t2", "/b.stp"], ["t3", "/c.stp"]]);
    const snap = modeSnapshotOf({
      tabIds: ["t1", "t2", "t3"],
      activeTabId: "t2",
      currentFileOf: (id) => files.get(id),
      pendingOf: () => undefined,
      cloudRefFor: () => undefined,
      splitTabIds: ["t1", "t2"],
    });
    expect(snap.splitFiles).toEqual(["/a.stp", "/b.stp"]);
    const state = captureSession({ cad: snap, mesh: snapshot([]), screen: "cad", ...base });
    expect(state.cad.split).toEqual(["/a.stp", "/b.stp"]);

    const parsed = parseSession(JSON.parse(JSON.stringify(state)));
    expect(parsed?.cad.split).toEqual(["/a.stp", "/b.stp"]);
    const plan = planRestore(parsed!, (f) => f !== "/b.stp");
    expect(plan.cad.split).toBeUndefined();
    const full = planRestore(parsed!, () => true);
    expect(full.cad.split).toEqual(["/a.stp", "/b.stp"]);
  });

  it("drops a malformed or out-of-list split on parse", () => {
    const raw = {
      version: SESSION_VERSION, screen: "cad", terminal: false, chat: false,
      cad: { files: ["/a.stp"], activeFile: "/a.stp", split: ["/a.stp", "/gone.stp"] },
      mesh: { files: [], activeFile: null },
    };
    expect(parseSession(raw)?.cad.split).toBeUndefined();
    const dup = { ...raw, cad: { files: ["/a.stp"], activeFile: "/a.stp", split: ["/a.stp", "/a.stp"] } };
    expect(parseSession(dup)?.cad.split).toBeUndefined();
  });
});
