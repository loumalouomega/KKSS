import { describe, expect, it } from "vitest";
import { captureViewers, restoreViewers, applyLayout, BUILTIN_LAYOUTS, captureLayout, readLayout, type LayoutPanel } from "../app/main/services/layouts";

const controls = (open: LayoutPanel[]) => {
  const state = new Set(open), log: string[] = [];
  let sizes: unknown;
  return {
    log, state, sizes: () => sizes,
    isOpen: (p: LayoutPanel) => state.has(p),
    toggle: (p: LayoutPanel) => { log.push(`${state.has(p) ? "close" : "open"} ${p}`); if (!state.delete(p)) state.add(p); },
    setSizes: (s: unknown) => { sizes = s; },
  };
};

describe("workspace layouts", () => {
  it("closes before it opens and keeps what already matches", () => {
    const c = controls(["chat", "study"]);
    applyLayout(BUILTIN_LAYOUTS.review, c);
    expect(c.log).toEqual(["close chat", "open jobs"]);
    expect([...c.state].sort()).toEqual(["jobs", "study"]);
  });
  it("round-trips a capture and holds only panels and sizes", () => {
    const layout = captureLayout(p => p === "terminal", { terminalHeight: 300, sidebarWidth: 500 });
    expect(Object.keys(layout).sort()).toEqual(["open", "sidebarWidth", "terminalHeight"]);
    expect(readLayout({ prepare: layout }, "prepare")).toEqual({ layout, damaged: false });
  });
  it("falls back to the built-in layout and says when a saved one was ignored", () => {
    expect(readLayout(undefined, "review")).toEqual({ layout: BUILTIN_LAYOUTS.review, damaged: false });
    expect(readLayout({ review: { open: { terminal: "yes" } } }, "review")).toEqual({ layout: BUILTIN_LAYOUTS.review, damaged: true });
    expect(readLayout("junk", "prepare").damaged).toBe(true);
    expect(readLayout({ prepare: { open: BUILTIN_LAYOUTS.prepare.open, sidebarWidth: -4 } }, "prepare").layout).toEqual(BUILTIN_LAYOUTS.prepare);
  });
});

it("saves and restores only the viewers' pinned section and ribbon keys", async () => {
  const storage: Record<string, string> = { "viewer.panels.sidebar.pin": "layers", "viewer.ribbon.mesh.favorites": "[\"a\"]", "viewer.ribbon.cad.order": "[]", "chat.draft": "/home/x/secret" };
  const page = { executeJavaScript: async (code: string) => new Function("localStorage", `return ${code}`)(new Proxy(storage, {
    get: (target, key) => key === "setItem" ? (k: string, v: string) => { target[k] = v; } : key === "removeItem" ? (k: string) => { delete target[k]; } : target[key as string],
  })) };
  const saved = await captureViewers(page);
  expect(Object.keys(saved)).toEqual(["viewer.panels.sidebar.pin", "viewer.ribbon.cad.order", "viewer.ribbon.mesh.favorites"]);
  storage["viewer.panels.sidebar.pin"] = "fields";
  storage["viewer.ribbon.mesh.hidden"] = "[\"b\"]";
  await restoreViewers(page, saved);
  expect(storage["viewer.panels.sidebar.pin"]).toBe("layers");
  expect(storage["viewer.ribbon.mesh.hidden"]).toBeUndefined();
  expect(storage["chat.draft"]).toBe("/home/x/secret");
});
