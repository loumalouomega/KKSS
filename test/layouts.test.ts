import { describe, expect, it } from "vitest";
import { applyLayout, BUILTIN_LAYOUTS, captureLayout, readLayout, type LayoutPanel } from "../app/main/services/layouts";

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
