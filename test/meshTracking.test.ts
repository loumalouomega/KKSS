import { describe, expect, it } from "vitest";
import { compareRecords, type MeshRecord } from "../tools/meshTracking/compare.mjs";
import baseline from "../tools/meshTracking/baseline.json";

const base = baseline as MeshRecord;

describe("mesh tracking comparison", () => {
  it("is silent for identical records", () => {
    expect(compareRecords(base, structuredClone(base))).toEqual([]);
  });
  it("names the model and numbers that moved, and counts a failure or a missing row", () => {
    const current = structuredClone(base);
    current.rows[0]!.elements! += 10;
    current.rows[1] = { id: current.rows[1]!.id, error: "no mesh" };
    current.rows.pop();
    const lines = compareRecords(base, current);
    expect(lines.join("\n")).toContain(`${base.rows[0]!.id}: elements ${base.rows[0]!.elements} → ${current.rows[0]!.elements}`);
    expect(lines.join("\n")).toContain("FAILED to mesh");
    expect(lines.join("\n")).toContain("missing from this run");
  });
  it("never compares timings from different machines", () => {
    const current = structuredClone(base);
    for (const row of current.rows) if (row.ms) row.ms *= 100;
    expect(compareRecords(base, { ...current, machine: "elsewhere" })).toEqual([]);
    expect(compareRecords(base, current).join("\n")).toContain("meshing time");
  });
});
