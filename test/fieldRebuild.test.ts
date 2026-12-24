import { describe, expect, it } from "vitest";
import { rebuildField } from "../app/main/services/workflows/fieldRebuild";

const a = [1, 2, 3, 4, 5], b = [5, 4, 3, 2, 0];
const mix = (s: number, t: number) => a.map((v, i) => s * v + t * b[i]!);

describe("field from a few sensors", () => {
  it("recovers a left-out mix of the runs from two readings", () => {
    const truth = mix(0.3, 0.7);
    const out = rebuildField([mix(1, 0), mix(0, 1), mix(1, 1)], [{ node: 0, value: truth[0]! }, { node: 4, value: truth[4]! }]);
    expect(out.patterns).toBe(2);
    out.field.forEach((v, i) => expect(v).toBeCloseTo(truth[i]!));
    expect(out.misfit).toBeLessThan(1e-12);
    expect(out.outside).toEqual([]);
  });
  it("does not count rounding in the files as a pattern", () => {
    const rounded = (s: number) => a.map(v => Number((s * v / 3).toPrecision(8)));
    expect(rebuildField([rounded(1), rounded(2), rounded(7)], [{ node: 4, value: 5 }]).patterns).toBe(1);
  });
  it("flags a reading outside the runs and shows a misfit", () => {
    const out = rebuildField([a, b], [{ node: 0, value: 100 }, { node: 2, value: 3 }, { node: 4, value: 0 }]);
    expect(out.outside).toEqual([0]);
    expect(out.misfit).toBeGreaterThan(0.1);
  });
  it("refuses too few or uninformative sensors", () => {
    expect(() => rebuildField([a, b], [{ node: 0, value: 1 }])).toThrow(/at least 2 sensors/);
    expect(() => rebuildField([a, b.map((v, i) => i < 2 ? a[i]! : v)], [{ node: 0, value: 1 }, { node: 1, value: 2 }])).toThrow(/Move one/);
    expect(() => rebuildField([a, b], [{ node: 9, value: 1 }, { node: 1, value: 2 }])).toThrow(/node of the mesh/);
  });
});
