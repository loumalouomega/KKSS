import { describe, expect, it } from "vitest";
import {
  activateTab, closeTabFromRegistry, createTabRegistryState, findTabIn, isTabVisible, mintTab, moveTabInRegistry,
  type TabRegistryState,
} from "../app/main/services/tabRegistry";

interface FakeTab {
  id: string;
}

function fresh(): TabRegistryState<FakeTab, "cad" | "mesh"> {
  return createTabRegistryState<FakeTab, "cad" | "mesh">(["cad", "mesh"]);
}

describe("tab registry", () => {
  it("mints monotonic per-mode ids and appends in creation order", () => {
    const state = fresh();
    const a = mintTab(state, "cad", (id) => ({ id }));
    const b = mintTab(state, "mesh", (id) => ({ id }));
    const c = mintTab(state, "cad", (id) => ({ id }));
    expect([a.id, b.id, c.id]).toEqual(["cad-1", "mesh-2", "cad-3"]);
    expect(state.tabs.cad.map((t) => t.id)).toEqual(["cad-1", "cad-3"]);
    expect(state.tabs.mesh.map((t) => t.id)).toEqual(["mesh-2"]);
    // Minting does not activate.
    expect(state.active.cad).toBeUndefined();
    expect(state.active.mesh).toBeUndefined();
  });

  it("ids are never reused after a close", () => {
    const state = fresh();
    const a = mintTab(state, "cad", (id) => ({ id }));
    closeTabFromRegistry(state, "cad", a.id);
    const b = mintTab(state, "cad", (id) => ({ id }));
    expect(b.id).toBe("cad-2");
  });

  it("closing the active tab leaves the mode with no active tab (no sibling auto-activation)", () => {
    const state = fresh();
    const a = mintTab(state, "cad", (id) => ({ id }));
    const b = mintTab(state, "cad", (id) => ({ id }));
    activateTab(state, "cad", a.id);
    const closed = closeTabFromRegistry(state, "cad", a.id);
    expect(closed?.wasActive).toBe(true);
    expect(closed?.tab.id).toBe("cad-1");
    expect(state.active.cad).toBeUndefined();
    expect(state.tabs.cad.map((t) => t.id)).toEqual([b.id]);
  });

  it("closing a background tab keeps the active tab; unknown ids are no-ops", () => {
    const state = fresh();
    const a = mintTab(state, "cad", (id) => ({ id }));
    const b = mintTab(state, "cad", (id) => ({ id }));
    activateTab(state, "cad", b.id);
    const closed = closeTabFromRegistry(state, "cad", a.id);
    expect(closed?.wasActive).toBe(false);
    expect(state.active.cad).toBe(b.id);
    expect(closeTabFromRegistry(state, "cad", "cad-99")).toBeUndefined();
    expect(state.tabs.cad).toHaveLength(1);
  });

  it("activateTab rejects unknown ids and cross-mode ids", () => {
    const state = fresh();
    const a = mintTab(state, "cad", (id) => ({ id }));
    expect(activateTab(state, "mesh", a.id)).toBe(false);
    expect(state.active.mesh).toBeUndefined();
    expect(activateTab(state, "cad", "cad-99")).toBe(false);
    expect(activateTab(state, "cad", a.id)).toBe(true);
    expect(state.active.cad).toBe(a.id);
  });

  it("findTabIn scopes by mode", () => {
    const state = fresh();
    const a = mintTab(state, "cad", (id) => ({ id }));
    expect(findTabIn(state, "cad", a.id)).toBe(a);
    expect(findTabIn(state, "mesh", a.id)).toBeUndefined();
  });

  it("visibility: only the active tab of the mode on screen", () => {
    expect(isTabVisible("cad", "cad", "cad-1", "cad-1")).toBe(true);
    expect(isTabVisible("cad", "cad", "cad-2", "cad-1")).toBe(false);
    expect(isTabVisible("mesh", "cad", "cad-1", "cad-1")).toBe(false);
    expect(isTabVisible("home", "cad", "cad-1", "cad-1")).toBe(false);
    expect(isTabVisible("editor", "mesh", "mesh-1", "mesh-1")).toBe(false);
    expect(isTabVisible("cad", "cad", "cad-1", undefined)).toBe(false);
  });
});

describe("moveTabInRegistry (drag-to-reorder)", () => {
  it("moves a tab to its final index, clamps, and ignores unknowns", () => {
    const state = fresh();
    const a = mintTab(state, "cad", (id) => ({ id }));
    const b = mintTab(state, "cad", (id) => ({ id }));
    const c = mintTab(state, "cad", (id) => ({ id }));
    expect(moveTabInRegistry(state, "cad", a.id, 2)).toBe(true);
    expect(state.tabs.cad.map((t) => t.id)).toEqual([b.id, c.id, a.id]);
    expect(moveTabInRegistry(state, "cad", a.id, 99)).toBe(true);
    expect(state.tabs.cad.map((t) => t.id)).toEqual([b.id, c.id, a.id]);
    expect(moveTabInRegistry(state, "cad", c.id, -5)).toBe(true);
    expect(state.tabs.cad.map((t) => t.id)).toEqual([c.id, b.id, a.id]);
    expect(moveTabInRegistry(state, "cad", "cad-404", 0)).toBe(false);
    expect(moveTabInRegistry(state, "cad", b.id, Number.NaN)).toBe(false);
    activateTab(state, "cad", b.id);
    moveTabInRegistry(state, "cad", b.id, 0);
    expect(state.active.cad).toBe(b.id);
  });
});
