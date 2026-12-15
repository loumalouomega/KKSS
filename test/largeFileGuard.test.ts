import { describe, expect, it } from "vitest";
import { isOversizedOpen, sizeMbLabel } from "../app/main/services/largeFileGuard";

const MB = 1024 * 1024;

describe("large-file open guard", () => {
  it("flags only files strictly over a positive threshold", () => {
    expect(isOversizedOpen(251 * MB, 250)).toBe(true);
    expect(isOversizedOpen(250 * MB, 250)).toBe(false);
    expect(isOversizedOpen(249 * MB, 250)).toBe(false);
  });

  it("never blocks at threshold 0 (always load in full) or on unmeasurable sizes", () => {
    expect(isOversizedOpen(10_000 * MB, 0)).toBe(false);
    expect(isOversizedOpen(Number.NaN, 250)).toBe(false);
    expect(isOversizedOpen(-1, 250)).toBe(false);
    expect(isOversizedOpen(300 * MB, Number.NaN)).toBe(false);
  });

  it("labels whole megabytes, minimum 1", () => {
    expect(sizeMbLabel(251 * MB)).toBe(251);
    expect(sizeMbLabel(100)).toBe(1);
  });
});
