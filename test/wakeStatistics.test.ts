import { describe, expect, it } from "vitest";
import { assessWakeStatistics, parseWakeSamples, selectWakeWindow } from "../app/main/services/workflows/wakeStatistics";

function sampled(t0: number, t1: number, dt: number, fn: (t: number) => number) {
  const samples: { time: number; value: number }[] = [];
  const count = Math.round((t1 - t0) / dt);
  for (let i = 0; i <= count; i++) {
    const time = Number((t0 + i * dt).toFixed(10));
    samples.push({ time, value: fn(time) });
  }
  return samples;
}

describe("unsteady wake statistics", () => {
  it("recovers a known signal after excluding a startup transient interval and computes Strouhal and autocorrelation", () => {
    const samples = sampled(0, 5, 0.01, t => (t < 1 ? 5 : 0.5 + Math.sin(2 * Math.PI * 2 * t)));
    const full = assessWakeStatistics(samples, { tolerance: undefined } as never);
    expect(full.stationarity.stationary).toBe(false);
    expect(full.findings.join(" ")).toMatch(/Block means vary/);

    const result = assessWakeStatistics(samples, { window: { start: 1, end: 5 }, characteristicLength: 1, velocity: 10 });
    expect(result.available).toBe(true);
    expect(result.window).toMatchObject({
      requestedStart: 1, requestedEnd: 5, actualStart: 1, actualEnd: 5,
      discarded: { before: { count: 100, fromTime: 0, toTime: 0.99 }, after: null },
    });
    expect(result.window.sampleCount).toBe(401);
    expect(result.totalSamples).toBe(501);
    expect(result.sampling.uniform).toBe(true);
    expect(result.sampling.jitterFraction).toBeLessThan(1e-6);
    expect(result.sampling.nyquistHz).toBeCloseTo(50, 10);
    expect(result.fluctuations.mean).toBeCloseTo(0.5, 6);
    expect(result.fluctuations.std).toBeCloseTo(Math.sqrt(0.5), 2);
    expect(result.fluctuations.rms).toBeCloseTo(Math.sqrt(0.75), 2);
    expect(result.fluctuations.peakToPeak).toBeCloseTo(2, 1);
    expect(result.fluctuations.fluctuationIntensity).toBeCloseTo(Math.SQRT2, 2);
    expect(result.stationarity.stationary).toBe(true);
    expect(result.stationarity.blocks[0].count).toBe(100);
    expect(result.spectrum.available).toBe(true);
    expect(result.spectrum.method).toBe("hann-fft-zero-padded");
    expect(result.spectrum.peakFrequencyHz).toBeCloseTo(2, 1);
    expect(result.spectrum.resolutionHz).toBeCloseTo(100 / 401, 10);
    expect(result.spectrum.zeroPaddedResolutionHz).toBeLessThan(result.spectrum.resolutionHz!);
    expect(result.spectrum.peakAmplitude).toBeCloseTo(1, 1);
    expect(result.spectrum.aliasingRisk).toMatchObject({ risk: false, nearNyquistFraction: 0.8 });
    expect(result.strouhal.number).toBeCloseTo(0.2, 1);
    expect(result.strouhal).toMatchObject({ characteristicLength: 1, velocity: 10, formula: "St = f * L / U" });
    expect(result.autocorrelation.available).toBe(true);
    expect(result.autocorrelation.firstZeroCrossingSeconds).toBeCloseTo(0.125, 2);
    expect(result.autocorrelation.firstMinimumSeconds).toBeCloseTo(0.25, 2);
    expect(result.autocorrelation.integralTimeSeconds).toBeGreaterThan(0);
    expect(result.autocorrelation.values[0]).toBeCloseTo(1, 12);
    expect(result.autocorrelation.values.length).toBe(100);
    expect(result.exclusions.join(" ")).toMatch(/no interpolation or resampling/);
  });

  it("detects irregular sampling and withholds spectral and autocorrelation estimates", () => {
    const samples = Array.from({ length: 64 }, (_, i) => ({
      time: i * 0.01 + (i % 2 ? 0.002 : 0),
      value: Math.sin(2 * Math.PI * 2 * i * 0.01),
    }));
    const result = assessWakeStatistics(samples);
    expect(result.sampling.uniform).toBe(false);
    expect(result.sampling.jitterFraction).toBeCloseTo(1 / 3, 2);
    expect(result.sampling.spectralAvailable).toBe(false);
    expect(result.sampling.reason).toMatch(/vary by more/);
    expect(result.spectrum.available).toBe(false);
    expect(result.spectrum.reason).toMatch(/sampling is irregular/);
    expect(result.autocorrelation.available).toBe(false);
    expect(result.autocorrelation.reason).toMatch(/irregular/);
    expect(result.strouhal.number).toBeNull();
    expect(result.findings.join(" ")).toMatch(/irregular/);
    expect(result.fluctuations.std).toBeGreaterThan(0);
  });

  it("flags aliasing risk when the dominant peak approaches Nyquist and reports resolution and cadence", () => {
    const samples = sampled(0, 4, 0.1, t => 0.2 + Math.sin(2 * Math.PI * 4 * t));
    const result = assessWakeStatistics(samples, { characteristicLength: 0.5, velocity: 2 });
    expect(result.spectrum.available).toBe(true);
    expect(result.spectrum.peakFrequencyHz).toBeCloseTo(4, 1);
    expect(result.spectrum.nyquistHz).toBeCloseTo(5, 10);
    expect(result.spectrum.aliasingRisk?.risk).toBe(true);
    expect(result.spectrum.aliasingRisk?.reason).toMatch(/at or above 0.8 of the Nyquist/);
    expect(result.spectrum.samplesPerCycle).toBeCloseTo(2.5, 2);
    expect(result.spectrum.resolutionHz).toBeCloseTo(10 / 41, 10);
    expect(result.strouhal.number).toBeCloseTo(4 * 0.5 / 2, 1);
    expect(result.spectrum.sampleRateHz).toBeCloseTo(10, 10);
  });

  it("reports a constant or zero-mean signal without dividing by zero or inventing a frequency", () => {
    const zero = assessWakeStatistics(sampled(0, 1, 0.1, () => 0));
    expect(zero.fluctuations.mean).toBe(0);
    expect(zero.fluctuations.fluctuationIntensity).toBeNull();
    expect(zero.fluctuations.intensityUnavailableReason).toMatch(/not divided by zero/);
    expect(zero.spectrum.available).toBe(false);
    expect(zero.spectrum.reason).toMatch(/constant/);
    expect(zero.autocorrelation.available).toBe(false);
    expect(zero.strouhal.number).toBeNull();
    expect(zero.strouhal.reason).toMatch(/No shedding frequency/);
    const constant = assessWakeStatistics(sampled(0, 1, 0.1, () => 2));
    expect(constant.fluctuations.mean).toBe(2);
    expect(constant.fluctuations.std).toBe(0);
    expect(constant.fluctuations.fluctuationIntensity).toBe(0);
    expect(constant.spectrum.available).toBe(false);
    expect(constant.strouhal.reason).toMatch(/No shedding frequency/);
  });

  it("requires explicit positive length and velocity and validates inputs", () => {
    const samples = sampled(0, 2, 0.05, t => Math.sin(2 * Math.PI * 2 * t));
    const noSt = assessWakeStatistics(samples);
    expect(noSt.strouhal.number).toBeNull();
    expect(noSt.strouhal.reason).toMatch(/Provide positive characteristicLength and velocity/);
    expect(() => assessWakeStatistics(samples, { velocity: 10 })).toThrow(/both be positive/);
    expect(() => assessWakeStatistics(samples, { characteristicLength: -1, velocity: 10 })).toThrow(/both be positive/);
    expect(() => assessWakeStatistics(samples, { window: { start: 0, end: 0.01 } })).toThrow(/fewer than four/);
    expect(() => assessWakeStatistics(samples, { blockCount: 1 })).toThrow(/blockCount/);
    expect(() => assessWakeStatistics(samples, { stationarityTolerance: -1 })).toThrow(/stationarityTolerance/);
    expect(() => parseWakeSamples([{ time: 0, value: 1 }, { time: 0, value: 2 }, { time: 1, value: 3 }, { time: 2, value: 4 }])).toThrow(/strictly increasing/);
    expect(() => parseWakeSamples([{ time: 0, value: 1 }, { time: 1, value: Number.NaN }, { time: 2, value: 3 }, { time: 3, value: 4 }])).toThrow(/finite value/);
    const window = selectWakeWindow(parseWakeSamples(samples), { start: 0.5, end: 1.5 });
    expect(window.info.discarded.before?.count).toBe(10);
    expect(window.info.discarded.after?.count).toBe(10);
  });
});
