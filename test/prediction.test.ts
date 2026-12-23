import { describe, expect, it } from "vitest";
import { parsePrediction, reviewPrediction, type StudyPrediction } from "../app/main/services/workflows/prediction";
import type { Quantity } from "../app/main/services/workflows/contracts";

const quantity = (value: number | null, unit = "m"): Quantity => ({
  field: "DISPLACEMENT", kind: "Nodal", component: "magnitude", region: "tip", time: 1, reduction: "max", unit, value,
  runId: "r", source: { path: "a", revision: "b" } as Quantity["source"],
});
const prediction = (unit: string, low = 0.015, high = 0.02): StudyPrediction => ({
  ...parsePrediction({ field: "DISPLACEMENT", component: "magnitude", low, high, unit, reason: "PL3/3EI" }),
  author: "user", writtenAt: 1, writtenAfterResult: false,
});

describe("written prediction", () => {
  it("compares after converting units", () => {
    const result = reviewPrediction(prediction("mm"), [quantity(1.75e-5)]);
    expect(result).toMatchObject({ status: "within" });
    expect(result.ratio).toBeCloseTo(1, 6);
    expect(result.detail).toContain("converted");
  });
  it("points out a factor of 1000 when the numbers were entered in metres", () => {
    const result = reviewPrediction(prediction("m"), [quantity(1.75e-5)]);
    expect(result.status).toBe("outside");
    expect(result.detail).toContain("factor of 1/1000");
  });
  it("is not assessed without a matching quantity, value or comparable unit", () => {
    expect(reviewPrediction(prediction("mm"), []).status).toBe("not-assessed");
    expect(reviewPrediction(prediction("mm"), [quantity(null)]).status).toBe("not-assessed");
    expect(reviewPrediction(prediction("mm"), [quantity(1, "Pa")]).status).toBe("not-assessed");
  });
  it("needs a reason and a finite, ordered range", () => {
    expect(() => parsePrediction({ field: "a", component: "b", value: 1, unit: "m" })).toThrow(/reason/);
    expect(() => parsePrediction({ field: "a", component: "b", low: 2, high: 1, unit: "m", reason: "r" })).toThrow(/above high/);
    expect(parsePrediction({ field: "a", component: "b", value: 3, unit: "m", reason: "r" })).toMatchObject({ low: 3, high: 3 });
  });
});
