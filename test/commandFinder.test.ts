import { describe, expect, it } from "vitest";
import { commandMatches } from "../app/shared/commandMatches";

const rows = [
  { label: "Mesh motion quality", description: "Results" },
  { label: "Quality", description: "Inspect › Check" },
  { label: "Face normals", description: "Inspect › Check" },
];

describe("command finder", () => {
  it("ranks an exact command first and retains indices across tabs", () => {
    expect(commandMatches(rows, " QUALITY ")).toEqual([1, 0]);
    expect(commandMatches(rows, "inspect normals")).toEqual([2]);
  });

  it("keeps the original order when cleared and returns no unrelated results", () => {
    expect(commandMatches(rows, "")).toEqual([0, 1, 2]);
    expect(commandMatches(rows, "Fillet")).toEqual([]);
  });
});
