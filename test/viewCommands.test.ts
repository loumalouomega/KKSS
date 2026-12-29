import { describe, expect, it } from "vitest";
import { filterPresentationCommands, isCadPresentationCommand, isMeshPresentationCommand, type ViewCommandEntry } from "../app/main/services/viewCommands";
import { buildCommandCatalogue, resolveEmbedderCommandInvocation } from "../mesh-host/src/parser/embedderContract";

const entry = (over: Partial<ViewCommandEntry>): ViewCommandEntry => ({
  id: "x", title: "X", category: "view", available: true, ...over,
});

describe("presentation filter", () => {
  it("mesh: only the view category, minus the commands that write", () => {
    expect(isMeshPresentationCommand(entry({ id: "reset", category: "view" }))).toBe(true);
    expect(isMeshPresentationCommand(entry({ id: "refine", category: "operation" }))).toBe(false);
    expect(isMeshPresentationCommand(entry({ id: "save", category: "file" }))).toBe(false);
    expect(isMeshPresentationCommand(entry({ id: "undo", category: "history" }))).toBe(false);
    for (const id of ["screenshot", "viewTemplate", "theme"])
      expect(isMeshPresentationCommand(entry({ id, category: "view" })), id).toBe(false);
  });
  it("cad: presentation groups pass, authoring groups do not", () => {
    for (const g of ["Panels", "Toolbar", "View controls", "Selection", "View", "Select", "Measure", "Help"])
      expect(isCadPresentationCommand(entry({ category: g })), g).toBe(true);
    for (const g of ["Edit", "File", "Advanced", "Markup", "Ribbon", "More", "⋯"])
      expect(isCadPresentationCommand(entry({ category: g })), g).toBe(false);
  });
  it("filterPresentationCommands applies the mode's rule", () => {
    const entries = [entry({ id: "reset", category: "view" }), entry({ id: "grid", category: "view" })];
    expect(filterPresentationCommands("mesh", entries).map(e => e.id)).toEqual(["reset", "grid"]);
    expect(filterPresentationCommands("cad", entries)).toEqual([]);
  });
});

describe("mesh embedder contract (the resolver MeshHost sends through)", () => {
  it("catalogues view commands as presentation and operations as not", () => {
    const catalogue = buildCommandCatalogue({ hasModel: true, canUndo: true, canRedo: false, hasHistory: true, isBusy: false }, {});
    const byId = new Map(catalogue.map(e => [e.id, e]));
    expect(isMeshPresentationCommand(byId.get("reset")!)).toBe(true);
    expect(isMeshPresentationCommand(byId.get("refine")!)).toBe(false);
    expect(filterPresentationCommands("mesh", catalogue as ViewCommandEntry[]).length).toBeGreaterThan(10);
  });
  it("resolves presentation ids to view/ui actions and operations to op actions", () => {
    const reset = resolveEmbedderCommandInvocation("reset", {}, {});
    expect(reset.ok).toBe(true);
    // "reset" is a ui-action command; the host accepts view and ui kinds alike.
    if (reset.ok && "action" in reset) expect(["view", "ui"]).toContain(reset.action.kind);
    const refine = resolveEmbedderCommandInvocation("refine", { levels: 1 }, {});
    expect(refine.ok).toBe(true);
    if (refine.ok && "action" in refine) expect(refine.action.kind).toBe("op");
    const bogus = resolveEmbedderCommandInvocation("noSuchCommand", {}, {});
    expect(bogus.ok).toBe(false);
  });
});
