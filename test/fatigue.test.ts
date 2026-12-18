import { describe, expect, it } from "vitest";
import {
  assessFatigue,
  cyclesToFailure,
  parseSnCurve,
  parseStressSamples,
  rainflowCount,
  trueStressRange,
} from "../app/main/services/workflows/fatigue";

const sn = [
  { stressRange: 10, cycles: 1000 },
  { stressRange: 20, cycles: 100 },
  { stressRange: 30, cycles: 10 },
];

describe("rainflow counting", () => {
  it("retains full and boundary half cycles with sample indices", () => {
    const cycles = rainflowCount([0, 5, 0, -5, 0]);
    expect(cycles.map(c => [c.range, c.mean, c.count, c.startIndex, c.endIndex])).toEqual([
      [5, 2.5, 0.5, 0, 1],
      [10, 0, 0.5, 1, 3],
      [5, -2.5, 0.5, 3, 4],
    ]);
  });

  it("matches a hand-counted nested spectrum", () => {
    // Turning points -2, 1, -3, 5, -1, 3, -4, 4, -2: only the -1..3 excursion
    // is enclosed by larger ranges on both sides, so it closes as one full range-4 cycle.
    const cycles = rainflowCount([-2, 1, -3, 5, -1, 3, -4, 4, -2]);
    expect(cycles.filter(c => c.count === 1)).toEqual([
      { range: 4, mean: 1, count: 1, startIndex: 4, endIndex: 5 },
    ]);
    expect(cycles.filter(c => c.count === 0.5).map(c => c.range)).toEqual([3, 4, 8, 9, 8, 6]);
    expect(cycles.reduce((sum, c) => sum + c.range * c.count, 0)).toBeCloseTo(23, 12);
  });

  it("counts repeated amplitude cycles as full cycles plus boundary halves, and ignores constant values", () => {
    expect(rainflowCount([10, -10, 10, -10, 10]).map(c => [c.range, c.count])).toEqual([
      [20, 1], [20, 0.5], [20, 0.5],
    ]);
    expect(rainflowCount([4, 4, 4, 4])).toEqual([]);
  });
});

describe("S-N interpolation and mean-stress correction", () => {
  it("interpolates log10(N) against log10(stress range) and refuses extrapolation", () => {
    expect(cyclesToFailure(sn, 10)).toBe(1000);
    expect(cyclesToFailure(sn, 20)).toBe(100);
    // Geometric midpoint in range maps to geometric midpoint in life.
    expect(cyclesToFailure(sn, Math.sqrt(200))).toBeCloseTo(Math.sqrt(1000 * 100), 8);
    expect(cyclesToFailure(sn, 9.999)).toBeUndefined();
    expect(cyclesToFailure(sn, 30.001)).toBeUndefined();
  });

  it("applies Goodman and Gerber to amplitude with an explicit ultimate strength", () => {
    expect(trueStressRange(20, 10, "none")).toBe(20);
    expect(trueStressRange(20, 10, "goodman", 100)).toBeCloseTo(20 / 0.9, 12);
    expect(trueStressRange(20, 10, "gerber", 100)).toBeCloseTo(20 / 0.99, 12);
    expect(trueStressRange(20, 100, "goodman", 100)).toBe(Number.POSITIVE_INFINITY);
    expect(() => trueStressRange(20, 10, "goodman")).toThrow(/ultimateStrength/);
  });

  it("validates S-N curves and timed histories", () => {
    expect(() => parseSnCurve([{ stressRange: 10, cycles: 100 }])).toThrow(/at least two/);
    expect(() => parseSnCurve([{ stressRange: 10, cycles: 100 }, { stressRange: 10, cycles: 10 }])).toThrow(/duplicate/);
    expect(() => parseSnCurve([{ stressRange: 10, cycles: 100 }, { stressRange: 20, cycles: 200 }])).toThrow(/strictly decrease/);
    expect(parseStressSamples([{ time: 0, value: 1 }, { time: 0.5, value: 2 }]).times).toEqual([0, 0.5]);
    expect(() => parseStressSamples([{ time: 0, value: 1 }, { time: 0, value: 2 }])).toThrow(/strictly increasing/);
    expect(() => parseStressSamples([{ time: 0, value: 1 }, { value: 2 }])).toThrow(/every sample supplies time/);
    expect(() => parseStressSamples([1, { value: 2 }])).toThrow(/mixture/);
    expect(() => parseStressSamples([1, Number.NaN])).toThrow(/finite/);
  });
});

describe("fatigue assessment", () => {
  it("reproduces the hand-counted spectrum and compares damage after doubling cycles", () => {
    const once = assessFatigue([10, -10, 10, -10, 10], sn, { unit: "MPa" });
    expect(once).toMatchObject({
      fullCycles: 1, halfCycles: 2, totalCycleCount: 3, complete: true, unit: "MPa",
      meanStressCorrection: "none", interpolation: "log-log",
    });
    // 20 MPa range sits on the S-N point with N=100: one full + two half cycles = 2 equivalent cycles.
    expect(once.damage).toBeCloseTo(2 / 100, 12);
    expect(once.controllingCycles).toHaveLength(3);
    expect(once.controllingCycles[0]).toMatchObject({ range: 20, count: 1, cyclesToFailure: 100, damage: 0.01 });
    const twice = assessFatigue([10, -10, 10, -10, 10, -10, 10, -10, 10], sn, { unit: "MPa" });
    expect(twice.halfCycles).toBe(2);
    expect(twice.fullCycles).toBe(3);
    expect(twice.damage).toBeCloseTo(4 / 100, 12);
    expect(twice.damage! / once.damage!).toBeCloseTo(2, 12);
    expect(once.assumptions.join(" ")).toMatch(/Uniaxial/);
    expect(once.exclusions.join(" ")).toMatch(/No smoothing/);
  });

  it("marks out-of-range amplitudes and withholds total damage instead of extrapolating", () => {
    const result = assessFatigue([0, 40, 0, 15, 0], sn);
    expect(result.complete).toBe(false);
    expect(result.damage).toBeNull();
    expect(result.partialDamage).toBeGreaterThan(0);
    expect(result.outOfRange.map(c => c.range)).toEqual([40, 40]);
    expect(result.outOfRange[0].reason).toMatch(/above the supplied S-N maximum/);
    expect(result.controllingCycles.every(c => c.effectiveRange <= 30)).toBe(true);
    expect(result.findings.join(" ")).toMatch(/out-of-range/);
    const low = assessFatigue([0, 1, 0, 2, 0], sn);
    expect(low.complete).toBe(false);
    expect(low.outOfRange.some(c => /below the supplied S-N minimum/.test(c.reason))).toBe(true);
  });

  it("uses Goodman and Gerber corrections and reports the controlling curve assumptions", () => {
    const base = assessFatigue([20, 0, 20], sn);
    expect(base.fullCycles).toBe(0);
    expect(base.halfCycles).toBe(2);
    expect(base.damage).toBeCloseTo(1 / 100, 12);
    const goodman = assessFatigue([20, 0, 20], sn, { meanStressCorrection: "goodman", ultimateStrength: 100 });
    const gerber = assessFatigue([20, 0, 20], sn, { meanStressCorrection: "gerber", ultimateStrength: 100 });
    const effectiveGoodman = 20 / 0.9;
    const effectiveGerber = 20 / 0.99;
    expect(goodman.damage).toBeCloseTo(1 / cyclesToFailure(sn, effectiveGoodman)!, 12);
    expect(gerber.damage).toBeCloseTo(1 / cyclesToFailure(sn, effectiveGerber)!, 12);
    expect(goodman.damage!).toBeGreaterThan(gerber.damage!);
    expect(gerber.damage!).toBeGreaterThan(base.damage!);
    expect(goodman.assumptions.join(" ")).toMatch(/Goodman/);
    expect(() => assessFatigue([20, 0, 20], sn, { meanStressCorrection: "goodman" })).toThrow(/ultimateStrength/);
    const invalidMean = assessFatigue([20, 0, 20], sn, { meanStressCorrection: "goodman", ultimateStrength: 5 });
    expect(invalidMean.complete).toBe(false);
    expect(invalidMean.outOfRange[0].reason).toMatch(/denominator is non-positive/);
  });

  it("caps returned cycle lists without changing damage and reports a constant history", () => {
    const long = Array.from({ length: 200 }, (_, i) => (i % 2 ? 10 : -10));
    const result = assessFatigue(long, sn, { cycleLimit: 5 });
    expect(result.totalCycleCount).toBeGreaterThan(5);
    expect(result.cycles).toHaveLength(5);
    expect(result.cyclesTruncated).toBe(true);
    expect(result.controllingCycles).toHaveLength(5);
    const constant = assessFatigue([3, 3, 3], sn);
    expect(constant).toMatchObject({ fullCycles: 0, halfCycles: 0, totalCycleCount: 0, damage: 0, complete: true });
    expect(constant.findings.join(" ")).toMatch(/constant/);
  });
});
