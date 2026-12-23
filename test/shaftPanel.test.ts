import { describe, expect, it } from "vitest";
import { momentSvg, parsePairs } from "../app/renderer/home/shaftPanel";

describe("shaft panel", () => {
  it("reads pairs with spaces, semicolons or x, and names a bad line", () => {
    expect(parsePairs("1 0,05\n\n2;3\n4x5")).toEqual([[1, 0.05], [2, 3], [4, 5]]);
    expect(() => parsePairs("1 2 3")).toThrow(/1 2 3/);
  });
  it("draws the moment as a triangle peaking at mid span, without inline styles", () => {
    const svg = momentSvg([{ x: 0, moment: 0 }, { x: 0.5, moment: 250 }, { x: 1, moment: 0 }], 1);
    expect(svg).toContain('points="10.00,60.00 160.00,15.00 310.00,60.00"');
    expect(svg).not.toContain("style=");
  });
});
