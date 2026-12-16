import { describe, expect, it } from "vitest";
import { aggregateMemory, sample } from "../tools/perf/core.mjs";

describe("perf core", () => {
  it("aggregates app metrics by process type, tolerating junk rows", () => {
    expect(aggregateMemory([
      { type: "Browser", memory: { workingSetSize: 200_000 } },
      { type: "Tab", memory: { workingSetSize: 90_000 } },
      { type: "Tab", memory: { workingSetSize: 140_000 } },
      { type: "Utility", memory: { workingSetSize: 50_000 } },
      { type: "Utility", memory: { workingSetSize: 30_000 } },
      { type: "GPU", memory: { workingSetSize: 999_000 } },
      { type: "Tab" },
      null,
    ] as never)).toEqual({ main: 200_000, tab: 140_000, utility: 80_000 });
    expect(aggregateMemory(undefined)).toEqual({ main: 0, tab: 0, utility: 0 });
  });

  it("samples by marker type distinct from the sample kind", () => {
    const events = [
      { event: "open", file: "/x/as1_pe.stp", type: "geometry", ms: 1234 },
      { event: "open", file: "/x/other.stp", type: "geometry", ms: 5 },
    ];
    expect(sample(events, "assembly", "/x/as1_pe.stp", 0, "geometry")).toBe(1234);
    expect(() => sample(events, "assembly", "/x/as1_pe.stp", 0)).toThrow(/Expected one/);
  });
});
