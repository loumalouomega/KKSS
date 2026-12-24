import { describe, expect, it } from "vitest";
import { settingPaths, steppablePaths, sweepPreview, sweepBounds, sweepRows } from "../app/renderer/home/sweepInput";

const raw = (...rows: [string, string][]) => JSON.stringify(rows.map(([name, values]) => ({ name, values })));

describe("sweep table input", () => {
  it("reads numbers, words and expressions, skipping empty rows", () => {
    expect(sweepRows(raw(["a.b", "1, 2.5"], ["", ""], ["law", "x, true"]), 4)).toEqual([{ name: "a.b", values: [1, 2.5] }, { name: "law", values: ["x", true] }]);
  });
  it("refuses a half-filled row, too many rows and bad bounds", () => {
    expect(() => sweepRows(raw(["a.b", ""]), 4)).toThrow(/1–50/);
    expect(() => sweepRows(raw(), 4)).toThrow(/1–4/);
    expect(sweepBounds(raw(["a.b", "0, 1"]))).toEqual([{ path: "a.b", min: 0, max: 1 }]);
    expect(() => sweepBounds(raw(["a.b", "1, 0"]))).toThrow(/lowest/);
  });
  it("suggests nested single values, list items by number", () => {
    expect(settingPaths({ problemtypeId: "x", values: { problem: { timeStep: 1, list: [1] } } })).toEqual(["values.problem.timeStep", "values.problem.list.0"]);
  });
});

it("offers only non-zero numbers to step, Young's modulus first", () => {
  expect(steppablePaths({ values: { a: 1, b: 0, c: "x" }, materials: [{ values: { YOUNG_MODULUS: 2 } }] })).toEqual(["materials.0.values.YOUNG_MODULUS", "values.a"]);
});

it("lists the rows while the table is edited, and says why it cannot", () => {
  const raw = (values: string) => JSON.stringify([{ name: "a", values }, { name: "b", values: "1, 2" }]);
  expect(sweepPreview(raw("3, 4"), { mode: "grid", count: 10, seed: 1 }).split("\n")).toEqual(["4 runs:", "1. a=3, b=1", "2. a=3, b=2", "3. a=4, b=1", "4. a=4, b=2"]);
  expect(sweepPreview(raw("3, 4, 5"), { mode: "paired", count: 10, seed: 1 })).toMatch(/equal length/);
  expect(sweepPreview(raw(""), { mode: "grid", count: 10, seed: 1 })).toMatch(/name and 1–50 values/);
});
