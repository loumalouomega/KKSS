import { describe, expect, it } from "vitest";
import { applyChange, breakdown, settingChanges } from "../app/main/services/workflows/differenceBreakdown";

const settings = (load: number, modulus: number) => ({ assignments: [{ values: { value: load } }], materials: [{ values: { E: modulus } }] });

describe("difference breakdown", () => {
  it("shows the combined effect on its own line: twice the load and twice the stiffness", () => {
    const changes = settingChanges(settings(1, 1), settings(2, 2));
    expect(changes.map(c => c.label)).toEqual(["assignments.0.values.value", "materials.0.values.E"]);
    expect(applyChange(settings(1, 1), changes[0]!)).toEqual(settings(2, 1));
    const result = breakdown(1, 1, [{ label: "load", value: 2 }, { label: "stiffness", value: 0.5 }]);
    expect([result.totalPercent, result.changes[0]!.percent, result.changes[1]!.percent, result.combinedPercent]).toEqual([0, 100, -50, -50]);
  });
  it("leaves a missing step empty and then states no combined effect", () => {
    const result = breakdown(1, 1, [{ label: "load", value: 2 }, { label: "stiffness", value: null, reason: "did not solve" }]);
    expect(result.changes[1]).toMatchObject({ percent: null, reason: "did not solve" });
    expect(result.combinedPercent).toBeNull();
    expect(breakdown(0, 1, []).totalPercent).toBeNull();
  });
  it("treats lists of different length as one change and refuses unsafe paths", () => {
    expect(settingChanges({ a: [1] }, { a: [1, 2] })).toHaveLength(1);
    expect(() => applyChange({}, { path: ["__proto__"], label: "x", from: 1, to: 2 })).toThrow(/Unsafe/);
  });
});
