import { describe, expect, it } from "vitest";
import { cycleTabIndex, nearestPresetIndex, steppedPresetIndex, tabIndexAt } from "../app/main/services/tabCycle";

describe("cycleTabIndex", () => {
  it("steps forward and wraps at the end", () => {
    expect(cycleTabIndex(0, 1, 3)).toBe(1);
    expect(cycleTabIndex(2, 1, 3)).toBe(0);
  });

  it("steps backward and wraps at the start", () => {
    expect(cycleTabIndex(1, -1, 3)).toBe(0);
    expect(cycleTabIndex(0, -1, 3)).toBe(2);
  });

  it("refuses with fewer than two tabs or an unknown active index", () => {
    expect(cycleTabIndex(0, 1, 1)).toBeUndefined();
    expect(cycleTabIndex(0, 1, 0)).toBeUndefined();
    expect(cycleTabIndex(-1, 1, 3)).toBeUndefined();
    expect(cycleTabIndex(3, 1, 3)).toBeUndefined();
  });
});

describe("tabIndexAt", () => {
  it("accepts in-range integers only", () => {
    expect(tabIndexAt(0, 3)).toBe(0);
    expect(tabIndexAt(2, 3)).toBe(2);
    expect(tabIndexAt(3, 3)).toBeUndefined();
    expect(tabIndexAt(-1, 3)).toBeUndefined();
    expect(tabIndexAt(0, 0)).toBeUndefined();
  });
});

describe("zoom preset stepping", () => {
  const presets = [0.75, 0.9, 1, 1.1, 1.25, 1.5];

  it("nearest wins, first on ties", () => {
    expect(nearestPresetIndex(presets, 1)).toBe(2);
    expect(nearestPresetIndex(presets, 1.04)).toBe(2);
    expect(nearestPresetIndex(presets, 1.06)).toBe(3);
    expect(nearestPresetIndex(presets, 0.5)).toBe(0);
    expect(nearestPresetIndex(presets, 2)).toBe(5);
    // Exact midpoint between 1 and 1.1: first (1) wins the tie.
    expect(nearestPresetIndex(presets, 1.05)).toBe(2);
  });

  it("steps from the nearest preset and clamps at the ends", () => {
    expect(steppedPresetIndex(presets, 1, 1)).toBe(3);
    expect(steppedPresetIndex(presets, 1, -1)).toBe(1);
    expect(steppedPresetIndex(presets, 1.5, 1)).toBe(5);
    expect(steppedPresetIndex(presets, 0.75, -1)).toBe(0);
    // A clamped live value between presets steps from its nearest neighbour
    // (1.2 is nearest to 1.25 at index 4).
    expect(steppedPresetIndex(presets, 1.2, 1)).toBe(5);
    expect(steppedPresetIndex(presets, 1.2, -1)).toBe(3);
  });
});
