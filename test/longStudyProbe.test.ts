import { describe, expect, it } from "vitest";
import { judgeProbe, judgeProbeGroup } from "../app/main/services/workflows/longStudyProbe";

describe("long study probe", () => {
  it("separates ready, noisy, rough, flat and unknown", () => {
    const of = (...v: [number | null, number | null, number | null, number | null]) => judgeProbe("q", ...v).verdict;
    expect(of(10, 10.001, 11, 12.1)).toBe("looks-ready");
    expect(of(10, 10.5, 11, 12)).toBe("noisy");
    expect(of(10, 10, 11, 15)).toBe("not-smooth");
    expect(of(10, 10, 10, 10)).toBe("no-effect");
    expect(of(10, null, 11, 12)).toBe("not-judged");
  });
  it("refuses before the probes exist", () => {
    expect(() => judgeProbeGroup([], [], "s")).toThrow(/probe runs/);
  });
});

describe("probe rows", () => {
  const study = { name: "S", caseSettings: { values: { load: 100 } } } as never;
  it("repeats, then steps once and twice without touching the study", async () => {
    const { probeRows } = await import("../app/main/services/workflows/longStudyProbe");
    const rows = probeRows(study, "values.load", 0.1);
    expect(rows.map(r => (r.settings as { values: { load: number } }).values.load)).toEqual([100, 110.00000000000001, 120]);
    expect((study as { caseSettings: { values: { load: number } } }).caseSettings.values.load).toBe(100);
    expect(() => probeRows(study, "values.nothing", 0.1)).toThrow(/non-zero number/);
  });
});
