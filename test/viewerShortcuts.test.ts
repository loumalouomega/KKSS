import { describe, expect, it } from "vitest";
import { cadViewerRows } from "../app/main/services/viewerShortcuts";

describe("cadViewerRows", () => {
  it("lists the CAD viewer's default single-key shortcuts with catalogue labels", () => {
    const rows = cadViewerRows({});
    expect(rows.length).toBeGreaterThanOrEqual(8);
    expect(rows.every((r) => r.group === "CAD Viewer" && r.label.length > 0 && r.accelerator.length > 0)).toBe(true);
    // Stable upstream anchors: the Extrude op key and the measure action key.
    expect(rows).toContainEqual({ group: "CAD Viewer", label: "Extrude", accelerator: "E" });
    expect(rows).toContainEqual({ group: "CAD Viewer", label: "Measure", accelerator: "Q" });
    expect(rows).toContainEqual({ group: "CAD Viewer", label: "Revolve", accelerator: "R" });
    // Keys are unique in the effective table.
    expect(new Set(rows.map((r) => r.accelerator)).size).toBe(rows.length);
  });

  it("honours keymap overrides (unbind and rebind)", () => {
    const unbound = cadViewerRows({ extrude: "" });
    expect(unbound.some((r) => r.label === "Extrude")).toBe(false);
    const rebound = cadViewerRows({ extrude: "9" });
    expect(rebound).toContainEqual({ group: "CAD Viewer", label: "Extrude", accelerator: "9" });
  });

  it("ignores unknown override ids instead of inventing rows", () => {
    const rows = cadViewerRows({ "no-such-command": "Z" });
    expect(rows.some((r) => r.accelerator === "Z")).toBe(false);
  });
});
