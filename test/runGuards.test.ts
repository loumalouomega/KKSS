import { describe, expect, it } from "vitest";
import { divergenceFired, monitorSegments, parseGuards, plateauFired, wallClockFired } from "../app/main/services/workflows/runGuards";

describe("parseGuards", () => {
  it("accepts each guard alone and together", () => {
    expect(parseGuards({ wallClockSeconds: 60 })).toEqual({ wallClockSeconds: 60 });
    expect(parseGuards({ divergence: { factor: 5, windowSteps: 3 } })).toEqual({ divergence: { factor: 5, windowSteps: 3 } });
    expect(parseGuards({ plateau: { tolerance: 0.5, windowFrames: 4 } })).toEqual({ plateau: { tolerance: 0.5, windowFrames: 4 } });
  });
  it("refuses missing, misshapen and out-of-range guards", () => {
    for (const bad of [undefined, null, 5, "hold", {}, { wallClockSeconds: 0 }, { wallClockSeconds: -1 },
      { divergence: { factor: 1, windowSteps: 3 } }, { divergence: { factor: 2, windowSteps: 1 } },
      { plateau: { tolerance: 0, windowFrames: 3 } }, { plateau: { tolerance: 1, windowFrames: 1 } },
      { divergence: "x" }, { plateau: [1] }]) {
      expect(() => parseGuards(bad), JSON.stringify(bad)).toThrow();
    }
  });
});

describe("wallClockFired", () => {
  it("fires once the limit elapses, not before", () => {
    expect(wallClockFired(0, 59_999, 60)).toBe(false);
    expect(wallClockFired(0, 60_000, 60)).toBe(true);
    expect(wallClockFired(1_000, 2_000, 3600)).toBe(false);
  });
});

describe("monitorSegments", () => {
  it("starts a new segment when the step counter goes backwards", () => {
    const samples = [{ iteration: 1 }, { iteration: 2 }, { iteration: 3 }, { iteration: 1 }, { iteration: 2 }];
    expect(monitorSegments(samples).map(s => s.map(r => r.iteration))).toEqual([[1, 2, 3], [1, 2]]);
  });
});

describe("divergenceFired", () => {
  const tail = (residuals: number[], start = 1) => residuals.map((residual, i) => ({ iteration: start + i, residual }));
  it("fires on growth past the factor across the window", () => {
    const fire = divergenceFired(tail([1, 2, 30]), { factor: 5, windowSteps: 3 });
    expect(fire?.kind).toBe("divergence");
    expect(fire!.detail).toMatch(/step 1 to step 3/);
  });
  it("does not fire on a flat or falling residual, or with too few finite samples", () => {
    expect(divergenceFired(tail([1, 1.5, 2]), { factor: 5, windowSteps: 3 })).toBeUndefined();
    expect(divergenceFired(tail([30, 2, 1]), { factor: 5, windowSteps: 3 })).toBeUndefined();
    expect(divergenceFired(tail([1, 30]), { factor: 5, windowSteps: 3 })).toBeUndefined();
    expect(divergenceFired([{ iteration: 1 }, { iteration: 2 }, { iteration: 3 }], { factor: 5, windowSteps: 3 })).toBeUndefined();
    expect(divergenceFired([{ iteration: 1, residual: NaN }, { iteration: 2, residual: 1 }, { iteration: 3, residual: 30 }], { factor: 5, windowSteps: 3 })).toBeUndefined();
  });
  it("only judges the latest monotone segment", () => {
    // A restart: an early blow-up must not condemn the new segment, and a new
    // blow-up is judged on its own window.
    expect(divergenceFired([...tail([1, 100], 1), ...tail([1, 2, 3], 1)], { factor: 5, windowSteps: 3 })).toBeUndefined();
    expect(divergenceFired([...tail([1, 2, 3], 1), ...tail([1, 2, 30], 1)], { factor: 5, windowSteps: 3 })?.kind).toBe("divergence");
  });
  it("treats a zero start that leaves zero as growth", () => {
    expect(divergenceFired(tail([0, 0, 0.5]), { factor: 5, windowSteps: 3 })?.kind).toBe("divergence");
    expect(divergenceFired(tail([0, 0, 0]), { factor: 5, windowSteps: 3 })).toBeUndefined();
  });
});

describe("plateauFired", () => {
  it("fires only when every monitor settled within tolerance over the window", () => {
    expect(plateauFired([[10, 10.1, 10.05], [5, 5.05, 4.98]], { tolerance: 0.5, windowFrames: 3 })?.kind).toBe("plateau");
    expect(plateauFired([[10, 10.1, 10.05], [5, 5.05, 6.5]], { tolerance: 0.5, windowFrames: 3 })).toBeUndefined();
  });
  it("ignores older frames and vetoes on thin or gap-only data", () => {
    expect(plateauFired([[0, 50, 10.0, 10.05, 10.02]], { tolerance: 0.5, windowFrames: 3 })?.kind).toBe("plateau");
    expect(plateauFired([[10.0, null, null]], { tolerance: 0.5, windowFrames: 3 })).toBeUndefined();
    expect(plateauFired([[10.0]], { tolerance: 0.5, windowFrames: 3 })).toBeUndefined();
    expect(plateauFired([], { tolerance: 0.5, windowFrames: 3 })).toBeUndefined();
    expect(plateauFired([[]], { tolerance: 0.5, windowFrames: 3 })).toBeUndefined();
  });
  it("treats a zero tolerance as never settled unless bit-identical", () => {
    expect(plateauFired([[7, 7, 7]], { tolerance: 1e-300, windowFrames: 3 })?.kind).toBe("plateau");
  });
});
