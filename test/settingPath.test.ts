import { describe, expect, it } from "vitest";
import { SETTING_PATH, settingSlot } from "../app/main/services/workflows/settingPath";
import { settingPaths } from "../app/renderer/home/sweepInput";

const settings = { values: { problem: { endTime: 1 } }, assignments: [{ values: { value: 10 } }] };

describe("setting paths", () => {
  it("reaches a load inside a list, and offers it as a suggestion", () => {
    const slot = settingSlot(settings, "assignments.0.values.value")!;
    expect(slot.holder[slot.key]).toBe(10);
    expect(SETTING_PATH.test("assignments.0.values.value")).toBe(true);
    expect(settingPaths(settings)).toContain("assignments.0.values.value");
  });
  it("creates nothing and refuses what is not there", () => {
    for (const path of ["assignments.1.values.value", "assignments.length", "values.nope", "__proto__.x", "values.constructor"]) expect(settingSlot(settings, path), path).toBeUndefined();
  });
});
