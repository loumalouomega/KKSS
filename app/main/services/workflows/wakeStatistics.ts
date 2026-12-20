/**
 * Unsteady wake statistics from a sampled lift (or other force/coefficient)
 * history (pure, Electron-free).
 *
 * Selects an inclusive physical-time window, checks sampling regularity,
 * compares equal-count block means for stationarity, computes the normalized
 * autocorrelation and the dominant shedding frequency from a Hann-windowed,
 * zero-padded FFT, and derives the Strouhal number only from an explicit
 * characteristic length and velocity. Irregular sampling and constant signals
 * withhold the spectral numbers with a reason; an output near Nyquist is
 * flagged as an aliasing risk. No resampling, time-unit conversion or hidden
 * signal filtering is performed.
 */
import type { AppTool } from "../chat/appTools";
import { wakeKernel } from "./kkssCore";

export interface WakeSample { time: number; value: number }
export interface WakeWindow { start?: number; end?: number }
export interface WakeOptions {
  window?: WakeWindow;
  blockCount?: number;
  stationarityTolerance?: number;
  characteristicLength?: number;
  velocity?: number;
  lagLimit?: number;
}

export interface WakeBlockMean { index: number; count: number; startTime: number; endTime: number; mean: number }
export interface WakeStatistics {
  version: 1;
  available: boolean;
  reason?: string;
  totalSamples: number;
  window: {
    requestedStart: number | null;
    requestedEnd: number | null;
    actualStart: number;
    actualEnd: number;
    sampleCount: number;
    discarded: {
      before: { count: number; fromTime: number; toTime: number } | null;
      after: { count: number; fromTime: number; toTime: number } | null;
    };
  };
  sampling: {
    uniform: boolean;
    medianDt: number;
    meanDt: number;
    jitterFraction: number;
    toleranceFraction: number;
    spectralAvailable: boolean;
    reason?: string;
    nyquistHz: number | null;
  };
  fluctuations: {
    mean: number;
    rms: number;
    std: number;
    min: number;
    max: number;
    peakToPeak: number;
    fluctuationIntensity: number | null;
    intensityUnavailableReason?: string;
  };
  stationarity: {
    blockCount: number;
    blocks: WakeBlockMean[];
    blockMeanRange: number;
    relativeBlockMeanDrift: number;
    tolerance: number;
    stationary: boolean;
  };
  spectrum: {
    available: boolean;
    reason?: string;
    method: "hann-fft-zero-padded";
    sampleCount?: number;
    sampleRateHz?: number;
    resolutionHz?: number;
    zeroPaddedResolutionHz?: number;
    nyquistHz?: number;
    peakFrequencyHz?: number;
    peakAmplitude?: number;
    samplesPerCycle?: number;
    aliasingRisk: { risk: boolean; nearNyquistFraction: 0.8; reason: string } | null;
  };
  autocorrelation: {
    available: boolean;
    reason?: string;
    lagSeconds: number[];
    values: number[];
    firstZeroCrossingSeconds: number | null;
    firstMinimumSeconds: number | null;
    integralTimeSeconds: number | null;
  };
  strouhal: {
    number: number | null;
    characteristicLength?: number;
    velocity?: number;
    formula: "St = f * L / U";
    reason?: string;
  };
  formula: string;
  exclusions: string[];
  findings: string[];
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;
const nextPow2 = (n: number): number => {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
};

export function parseWakeSamples(raw: unknown): WakeSample[] {
  if (!Array.isArray(raw) || raw.length < 4) throw new Error("samples needs at least four {time, value} points.");
  if (raw.length > 50000) throw new Error("samples is limited to 50000 points.");
  const out: WakeSample[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`Sample ${i} must be a {time, value} object.`);
    const r = item as Record<string, unknown>;
    if (!finite(r.time)) throw new Error(`Sample ${i} needs a finite time.`);
    if (!finite(r.value)) throw new Error(`Sample ${i} needs a finite value.`);
    if (out.length && r.time <= out[out.length - 1].time) throw new Error("Sample times must be strictly increasing.");
    out.push({ time: r.time, value: r.value });
  }
  return out;
}

function fft(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (2 * Math.PI / len) * (inverse ? 1 : -1);
    const wLenR = Math.cos(angle), wLenI = Math.sin(angle);
    const half = len >> 1;
    for (let start = 0; start < n; start += len) {
      let wR = 1, wI = 0;
      for (let j = 0; j < half; j++) {
        const uR = re[start + j], uI = im[start + j];
        const vR = re[start + j + half] * wR - im[start + j + half] * wI;
        const vI = re[start + j + half] * wI + im[start + j + half] * wR;
        re[start + j] = uR + vR; im[start + j] = uI + vI;
        re[start + j + half] = uR - vR; im[start + j + half] = uI - vI;
        const nextWR = wR * wLenR - wI * wLenI;
        wI = wR * wLenI + wI * wLenR;
        wR = nextWR;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }
}

function autocorrelation(centered: readonly number[], fs: number, lagLimit: number): WakeStatistics["autocorrelation"] {
  const n = centered.length;
  const m = nextPow2(Math.max(2, n * 2));
  const re = new Float64Array(m), im = new Float64Array(m);
  for (let i = 0; i < n; i++) re[i] = centered[i];
  fft(re, im, false);
  for (let i = 0; i < m; i++) {
    re[i] = re[i] * re[i] + im[i] * im[i];
    im[i] = 0;
  }
  fft(re, im, true);
  const zero = re[0];
  if (!(zero > 0)) {
    return { available: false, lagSeconds: [], values: [], firstZeroCrossingSeconds: null, firstMinimumSeconds: null, integralTimeSeconds: null };
  }
  const values: number[] = [];
  for (let lag = 0; lag < n; lag++) values.push(re[lag] / zero);
  let firstZero: number | null = null;
  for (let lag = 1; lag < n; lag++) {
    if (values[lag] <= 0 && values[lag - 1] > 0) {
      const fraction = values[lag - 1] / (values[lag - 1] - values[lag]);
      firstZero = ((lag - 1) + fraction) / fs;
      break;
    }
  }
  let firstMin: number | null = null;
  for (let lag = 1; lag + 1 < n; lag++) {
    if (values[lag] < values[lag - 1] && values[lag] <= values[lag + 1] && values[lag] < 0) {
      firstMin = lag / fs;
      break;
    }
  }
  let integral = 0;
  const dt = 1 / fs;
  for (let lag = 0; lag < n; lag++) {
    if (lag > 0 && values[lag] <= 0) break;
    integral += ((values[lag] + (values[lag + 1] ?? values[lag])) / 2) * dt;
  }
  const shown = Math.max(1, Math.min(lagLimit, n));
  return {
    available: true,
    lagSeconds: Array.from({ length: shown }, (_, i) => i / fs),
    values: values.slice(0, shown),
    firstZeroCrossingSeconds: firstZero,
    firstMinimumSeconds: firstMin,
    integralTimeSeconds: firstZero === null ? null : Math.max(0, integral),
  };
}

interface SpectrumResult {
  frequencyHz: number;
  amplitude: number;
  resolutionHz: number;
  zeroPaddedResolutionHz: number;
  nyquistHz: number;
  aliasingRisk: boolean;
  aliasingReason: string;
  samplesPerCycle: number;
}

function dominantFrequency(centered: readonly number[], fs: number): SpectrumResult | undefined {
  const n = centered.length;
  if (n < 8) return undefined;
  const m = nextPow2(Math.max(256, n * 8));
  const re = new Float64Array(m), im = new Float64Array(m);
  let windowSum = 0;
  for (let i = 0; i < n; i++) {
    const w = n > 1 ? 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1))) : 1;
    windowSum += w;
    re[i] = centered[i] * w;
  }
  fft(re, im, false);
  const half = m >> 1;
  let best = 1, bestMag = 0;
  for (let k = 1; k < half; k++) {
    const mag = Math.hypot(re[k], im[k]);
    if (mag > bestMag) { bestMag = mag; best = k; }
  }
  if (!(bestMag > 0)) return undefined;
  // Parabolic interpolation on log magnitudes when neighbours are positive.
  let delta = 0;
  if (best > 1 && best < half - 1) {
    const a = Math.log(Math.max(Number.MIN_VALUE, Math.hypot(re[best - 1], im[best - 1])));
    const b = Math.log(Math.max(Number.MIN_VALUE, Math.hypot(re[best], im[best])));
    const c = Math.log(Math.max(Number.MIN_VALUE, Math.hypot(re[best + 1], im[best + 1])));
    const denom = a - 2 * b + c;
    if (Number.isFinite(denom) && Math.abs(denom) > 1e-18) delta = Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / denom));
  }
  const zeroPaddedResolutionHz = fs / m;
  const frequencyHz = (best + delta) * zeroPaddedResolutionHz;
  const amplitude = (2 * bestMag) / Math.max(windowSum, Number.MIN_VALUE);
  const resolutionHz = fs / n;
  const nyquistHz = fs / 2;
  const nearNyquist = frequencyHz / nyquistHz >= 0.8 - 1e-3;
  const samplesPerCycle = frequencyHz > 0 ? fs / frequencyHz : 0;
  const aliasingReason = nearNyquist
    ? `dominant frequency ${frequencyHz.toPrecision(5)} Hz is at or above 0.8 of the Nyquist frequency ${nyquistHz.toPrecision(5)} Hz; verify the output cadence, aliasing is possible.`
    : `dominant frequency ${frequencyHz.toPrecision(5)} Hz is below 0.8 of the Nyquist frequency ${nyquistHz.toPrecision(5)} Hz.`;
  return {
    frequencyHz, amplitude, resolutionHz, zeroPaddedResolutionHz, nyquistHz,
    aliasingRisk: nearNyquist, aliasingReason, samplesPerCycle,
  };
}

export function selectWakeWindow(samples: readonly WakeSample[], window?: WakeWindow): {
  selected: WakeSample[];
  info: WakeStatistics["window"];
} {
  if (!samples.length) throw new Error("samples is empty.");
  const first = samples[0].time, last = samples[samples.length - 1].time;
  if (window !== undefined && (!window || typeof window !== "object" || Array.isArray(window))) throw new Error("window must be {start?, end?}.");
  const requestedStart = window?.start;
  const requestedEnd = window?.end;
  if (requestedStart !== undefined && !finite(requestedStart)) throw new Error("window.start must be a finite time.");
  if (requestedEnd !== undefined && !finite(requestedEnd)) throw new Error("window.end must be a finite time.");
  const start = requestedStart ?? first;
  const end = requestedEnd ?? last;
  if (!(start < end)) throw new Error("window.start must be less than window.end.");
  const selected = samples.filter(sample => sample.time >= start && sample.time <= end);
  if (selected.length < 4) throw new Error("The selected time window contains fewer than four samples.");
  const before = samples.filter(sample => sample.time < start);
  const after = samples.filter(sample => sample.time > end);
  const range = (list: WakeSample[]) => ({ count: list.length, fromTime: list[0].time, toTime: list[list.length - 1].time });
  return {
    selected,
    info: {
      requestedStart: requestedStart ?? null,
      requestedEnd: requestedEnd ?? null,
      actualStart: selected[0].time,
      actualEnd: selected[selected.length - 1].time,
      sampleCount: selected.length,
      discarded: { before: before.length ? range(before) : null, after: after.length ? range(after) : null },
    },
  };
}

export interface WakeKernelResult {
  mean: number;
  std: number;
  rms: number;
  min: number;
  max: number;
  medianDt: number;
  meanDt: number;
  jitterFraction: number;
  blockMeans: number[];
  spectrum?: { frequencyHz: number; amplitude: number; samplesPerCycle: number };
  autocorrelation?: {
    available: boolean;
    values: number[];
    firstZeroCrossingSeconds: number | null;
    firstMinimumSeconds: number | null;
    integralTimeSeconds: number | null;
  };
}

/** TypeScript oracle/fallback for the numeric wake kernel. */
export function wakeKernelTs(times: readonly number[], values: readonly number[], blockCount: number, lagLimit: number): WakeKernelResult {
  const n = values.length;
  const mean = values.reduce((sum, value) => sum + value, 0) / n;
  const centered = values.map(value => value - mean);
  const std = Math.sqrt(centered.reduce((sum, value) => sum + value * value, 0) / n);
  const rms = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / n);
  let min = values[0], max = values[0];
  for (const value of values) { if (value < min) min = value; if (value > max) max = value; }
  const dts: number[] = [];
  for (let i = 1; i < n; i++) dts.push(times[i] - times[i - 1]);
  const sortedDts = [...dts].sort((a, b) => a - b);
  const medianDt = sortedDts[Math.floor(sortedDts.length / 2)];
  const meanDt = (times[n - 1] - times[0]) / (n - 1);
  const jitterFraction = medianDt > 0 ? Math.max(...dts.map(dt => Math.abs(dt - medianDt) / medianDt)) : Number.POSITIVE_INFINITY;
  const uniform = medianDt > 0 && jitterFraction <= 0.02;
  const blockMeans: number[] = [];
  for (let b = 0; b < blockCount; b++) {
    const from = Math.floor((b * n) / blockCount), to = Math.floor(((b + 1) * n) / blockCount);
    blockMeans.push(values.slice(from, to).reduce((sum, value) => sum + value, 0) / (to - from));
  }
  const fs = uniform ? 1 / meanDt : null;
  const spec = uniform && std > 0 && n >= 8 && fs !== null ? dominantFrequency(centered, fs) : undefined;
  let autocorrelationResult: WakeKernelResult["autocorrelation"];
  if (spec) {
    const ac = autocorrelation(centered, fs!, lagLimit);
    autocorrelationResult = {
      available: ac.available,
      values: ac.values,
      firstZeroCrossingSeconds: ac.firstZeroCrossingSeconds,
      firstMinimumSeconds: ac.firstMinimumSeconds,
      integralTimeSeconds: ac.integralTimeSeconds,
    };
  }
  return {
    mean, std, rms, min, max, medianDt, meanDt, jitterFraction, blockMeans,
    ...(spec ? { spectrum: { frequencyHz: spec.frequencyHz, amplitude: spec.amplitude, samplesPerCycle: spec.samplesPerCycle } } : {}),
    ...(autocorrelationResult ? { autocorrelation: autocorrelationResult } : {}),
  };
}

function wakeKernelWasm(times: readonly number[], values: readonly number[], blockCount: number, lagLimit: number): WakeKernelResult | undefined {
  const out = wakeKernel(times, values, blockCount, lagLimit);
  if (!out || out.length < 17) return undefined;
  const hasSpectrum = out[8] !== 0;
  const hasAutocorrelation = out[12] !== 0;
  const shown = hasAutocorrelation ? out[16] : 0;
  const expected = 17 + blockCount + (hasAutocorrelation ? shown : 0);
  if (out.length !== expected) return undefined;
  const blockMeans = Array.from(out.subarray(17, 17 + blockCount));
  const nullIfNaN = (value: number): number | null => Number.isNaN(value) ? null : value;
  const spectrum = hasSpectrum ? { frequencyHz: out[9], amplitude: out[10], samplesPerCycle: out[11] } : undefined;
  const autocorrelationResult = hasAutocorrelation ? {
    available: true,
    values: Array.from(out.subarray(17 + blockCount, 17 + blockCount + shown)),
    firstZeroCrossingSeconds: nullIfNaN(out[13]),
    firstMinimumSeconds: nullIfNaN(out[14]),
    integralTimeSeconds: nullIfNaN(out[15]),
  } : undefined;
  return {
    mean: out[0], std: out[1], rms: out[2], min: out[3], max: out[4],
    medianDt: out[5], meanDt: out[6], jitterFraction: out[7], blockMeans,
    ...(spectrum ? { spectrum } : {}),
    ...(autocorrelationResult ? { autocorrelation: autocorrelationResult } : {}),
  };
}

function analyzeWakeStatistics(
  rawSamples: unknown,
  options: WakeOptions,
  kernel: (times: readonly number[], values: readonly number[], blockCount: number, lagLimit: number) => WakeKernelResult,
): WakeStatistics {
  const samples = parseWakeSamples(rawSamples);
  const { selected, info } = selectWakeWindow(samples, options.window);
  const n = selected.length;
  const values = selected.map(sample => sample.value);
  const times = selected.map(sample => sample.time);

  const blockCountOption = options.blockCount ?? 4;
  if (!Number.isInteger(blockCountOption) || blockCountOption < 2 || blockCountOption > 20) throw new Error("blockCount must be an integer from 2 to 20.");
  const blockCount = Math.min(blockCountOption, n);
  const stationarityTolerance = options.stationarityTolerance ?? 0.2;
  if (!finite(stationarityTolerance) || stationarityTolerance < 0) throw new Error("stationarityTolerance must be a finite non-negative number.");
  const lagLimitOption = options.lagLimit ?? 100;
  if (!Number.isInteger(lagLimitOption) || lagLimitOption < 1 || lagLimitOption > 1000) throw new Error("lagLimit must be an integer from 1 to 1000.");
  const lagLimit = lagLimitOption;

  const numeric = kernel(times, values, blockCount, lagLimit);
  const { mean, std, rms, min, max, medianDt, meanDt, jitterFraction, blockMeans } = numeric;
  const intensityScale = Math.max(Math.abs(mean), Math.abs(rms), Number.MIN_VALUE);
  const fluctuationIntensity = Math.abs(mean) > 1e-12 * intensityScale ? std / Math.abs(mean) : null;
  const toleranceFraction = 0.02;
  const uniform = medianDt > 0 && jitterFraction <= toleranceFraction;
  const fs = uniform ? 1 / meanDt : null;

  const blocks: WakeBlockMean[] = [];
  for (let b = 0; b < blockCount; b++) {
    const from = Math.floor((b * n) / blockCount), to = Math.floor(((b + 1) * n) / blockCount);
    blocks.push({
      index: b,
      count: to - from,
      startTime: times[from],
      endTime: times[Math.max(from, to - 1)],
      mean: blockMeans[b],
    });
  }
  let blockMeanMin = blockMeans[0], blockMeanMax = blockMeans[0];
  for (const value of blockMeans) { if (value < blockMeanMin) blockMeanMin = value; if (value > blockMeanMax) blockMeanMax = value; }
  const blockMeanRange = blockMeanMax - blockMeanMin;
  const relativeBlockMeanDrift = rms > 0 ? blockMeanRange / rms : 0;
  const stationary = relativeBlockMeanDrift <= stationarityTolerance;

  const findings: string[] = [];
  if (!stationary) findings.push(`Block means vary by ${relativeBlockMeanDrift.toPrecision(4)} of the RMS signal (tolerance ${stationarityTolerance}); the selected window may contain a transient or non-stationary trend.`);
  if (!uniform) findings.push(`Sampling is irregular (largest deviation ${Number.isFinite(jitterFraction) ? (jitterFraction * 100).toPrecision(4) : "infinite"}% from the median interval, tolerance ${toleranceFraction * 100}%); spectral and autocorrelation estimates are withheld.`);
  if (intensityScale > 0 && fluctuationIntensity === null) findings.push("Mean signal is zero, so fluctuationIntensity is unavailable instead of dividing by zero.");
  if (options.characteristicLength !== undefined || options.velocity !== undefined) {
    if (!positive(options.characteristicLength) || !positive(options.velocity)) throw new Error("characteristicLength and velocity must both be positive finite numbers when provided.");
  }

  let spectralReason: string | undefined;
  if (!uniform) spectralReason = "sampling is irregular; resampling is not performed, so spectral estimates are unavailable.";
  else if (std === 0) spectralReason = "the signal is constant over the window, so there is no dominant shedding frequency.";
  else if (n < 8) spectralReason = "fewer than eight samples are available in the window for a spectral estimate.";
  const spectrumResult: SpectrumResult | undefined = numeric.spectrum && uniform && fs !== null ? (() => {
    const zeroPaddedResolutionHz = fs / nextPow2(Math.max(256, n * 8));
    const resolutionHz = fs / n;
    const nyquistHz = fs / 2;
    const frequencyHz = numeric.spectrum!.frequencyHz;
    const nearNyquist = frequencyHz / nyquistHz >= 0.8 - 1e-3;
    const aliasingReason = nearNyquist
      ? `dominant frequency ${frequencyHz.toPrecision(5)} Hz is at or above 0.8 of the Nyquist frequency ${nyquistHz.toPrecision(5)} Hz; verify the output cadence, aliasing is possible.`
      : `dominant frequency ${frequencyHz.toPrecision(5)} Hz is below 0.8 of the Nyquist frequency ${nyquistHz.toPrecision(5)} Hz.`;
    return {
      frequencyHz,
      amplitude: numeric.spectrum!.amplitude,
      resolutionHz,
      zeroPaddedResolutionHz,
      nyquistHz,
      aliasingRisk: nearNyquist,
      aliasingReason,
      samplesPerCycle: numeric.spectrum!.samplesPerCycle,
    };
  })() : undefined;
  if (!spectrumResult && spectralReason === undefined) spectralReason = "no non-zero spectral peak was found.";
  const spectralAvailable = spectrumResult !== undefined;
  const ac = numeric.autocorrelation;
  const autocorr: WakeStatistics["autocorrelation"] = spectralAvailable
    ? ac && ac.available
      ? {
          available: true,
          lagSeconds: Array.from({ length: ac.values.length }, (_, i) => i / fs!),
          values: ac.values,
          firstZeroCrossingSeconds: ac.firstZeroCrossingSeconds,
          firstMinimumSeconds: ac.firstMinimumSeconds,
          integralTimeSeconds: ac.integralTimeSeconds,
        }
      : { available: false, lagSeconds: [], values: [], firstZeroCrossingSeconds: null, firstMinimumSeconds: null, integralTimeSeconds: null }
    : {
        available: false,
        ...(spectralReason ? { reason: spectralReason } : {}),
        lagSeconds: [], values: [], firstZeroCrossingSeconds: null, firstMinimumSeconds: null, integralTimeSeconds: null,
      };
  if (!spectralAvailable && autocorr.reason) findings.push(`Autocorrelation unavailable: ${autocorr.reason}`);

  let strouhal: WakeStatistics["strouhal"];
  if (spectrumResult) {
    if (options.characteristicLength !== undefined && options.velocity !== undefined) {
      strouhal = {
        number: spectrumResult.frequencyHz * options.characteristicLength / options.velocity,
        characteristicLength: options.characteristicLength, velocity: options.velocity, formula: "St = f * L / U",
      };
    } else {
      strouhal = { number: null, formula: "St = f * L / U", reason: "Provide positive characteristicLength and velocity to compute the Strouhal number; no length or velocity is inferred." };
    }
  } else {
    strouhal = { number: null, formula: "St = f * L / U", reason: `No shedding frequency is available (${spectralReason ?? "spectral statistics are unavailable"}).` };
  }

  const available = n >= 4;
  return {
    version: 1,
    available,
    ...(available ? {} : { reason: "The selected window has too few samples for statistics." }),
    totalSamples: samples.length,
    window: info,
    sampling: {
      uniform, medianDt, meanDt, jitterFraction, toleranceFraction,
      spectralAvailable: spectralAvailable && uniform,
      ...(!uniform ? { reason: "sampling intervals vary by more than the tolerance from the median interval." } : {}),
      nyquistHz: uniform ? 1 / (2 * meanDt) : null,
    },
    fluctuations: {
      mean, rms, std, min, max, peakToPeak: max - min,
      fluctuationIntensity,
      ...(fluctuationIntensity === null ? { intensityUnavailableReason: "mean signal is zero (or negligible against its RMS); fluctuation intensity is not divided by zero." } : {}),
    },
    stationarity: {
      blockCount, blocks, blockMeanRange, relativeBlockMeanDrift, tolerance: stationarityTolerance, stationary,
    },
    spectrum: spectrumResult ? {
      available: true, method: "hann-fft-zero-padded", sampleCount: n, sampleRateHz: fs!,
      resolutionHz: spectrumResult.resolutionHz, zeroPaddedResolutionHz: spectrumResult.zeroPaddedResolutionHz,
      nyquistHz: spectrumResult.nyquistHz, peakFrequencyHz: spectrumResult.frequencyHz,
      peakAmplitude: spectrumResult.amplitude, samplesPerCycle: spectrumResult.samplesPerCycle,
      aliasingRisk: { risk: spectrumResult.aliasingRisk, nearNyquistFraction: 0.8, reason: spectrumResult.aliasingReason },
    } : {
      available: false, reason: spectralReason ?? "spectral statistics are unavailable.", method: "hann-fft-zero-padded",
      ...(uniform ? { sampleCount: n, sampleRateHz: fs!, nyquistHz: 1 / (2 * meanDt) } : {}),
      aliasingRisk: null,
    },
    autocorrelation: autocorr,
    strouhal,
    formula: "Block means partition the selected window samples into equal-count blocks; autocorrelation is the normalized linear ACF of the mean-removed signal; the dominant frequency is the Hann-windowed, zero-padded FFT peak with parabolic interpolation; St = f * L / U only from explicit positive L and U.",
    exclusions: [
      "Only samples with time >= window.start and time <= window.end are used; no interpolation or resampling of irregular samples is performed.",
      "Mean removal (detrending by a constant) is applied to the ACF and spectrum; no other filter, window-overlap averaging or transient removal is hidden.",
      "Frequency is reported in cycles per time unit (Hz when times are seconds); time units are never converted.",
      "Lift fluctuations describe the selected scalar history; drag, coefficients, pressure integration and physical causes are not inferred.",
    ],
    findings,
  };
}

export function assessWakeStatistics(rawSamples: unknown, options: WakeOptions = {}): WakeStatistics {
  return analyzeWakeStatistics(rawSamples, options, (times, values, blockCount, lagLimit) =>
    wakeKernelWasm(times, values, blockCount, lagLimit) ?? wakeKernelTs(times, values, blockCount, lagLimit));
}

/** Oracle/fallback path using only the TypeScript numeric kernel. */
export function assessWakeStatisticsTs(rawSamples: unknown, options: WakeOptions = {}): WakeStatistics {
  return analyzeWakeStatistics(rawSamples, options, wakeKernelTs);
}

export function wakeStatisticsTool(): AppTool {
  return {
    name: "app__run_wake_statistics",
    description:
      "Read-only unsteady wake statistics of a sampled lift (or other scalar force/coefficient) history {time, value}: select an inclusive physical-time window, report discarded samples, detect irregular sampling (2% median-interval tolerance), compare 2–20 block means against RMS drift (stationarity tolerance default 0.2), compute normalized autocorrelation (first zero crossing, first negative minimum, integral time), dominant shedding frequency from a Hann-windowed zero-padded FFT with parabolic interpolation, lift fluctuation statistics and Strouhal number only from explicit positive characteristicLength and velocity. Irregular sampling or a constant signal withholds spectral/autocorrelation numbers with reasons; a dominant frequency at or above 0.8 Nyquist flags aliasing risk; fluctuationIntensity is null for a zero mean (never divided by zero). Reports sample counts, resolution, discarded intervals, formula, exclusions and findings; never solves or writes.",
    inputSchema: {
      type: "object",
      properties: {
        samples: {
          type: "array", minItems: 4, maxItems: 50000,
          items: { type: "object", properties: { time: { type: "number" }, value: { type: "number" } }, required: ["time", "value"], additionalProperties: false },
          description: "Scalar history in strictly increasing physical time order; time units are used as given (seconds give Hz).",
        },
        window: {
          type: "object", additionalProperties: false,
          properties: { start: { type: "number" }, end: { type: "number" } },
          description: "Inclusive physical-time interval; omit a bound to keep that side of the history.",
        },
        blockCount: { type: "integer", minimum: 2, maximum: 20, description: "Number of equal-count blocks for the block-mean comparison (default 4)." },
        stationarityTolerance: { type: "number", minimum: 0, description: "Maximum (max block mean - min block mean)/RMS tolerated as stationary (default 0.2)." },
        characteristicLength: { type: "number", description: "Positive characteristic length L for St = f * L / U; never inferred." },
        velocity: { type: "number", description: "Positive free-stream velocity U for St = f * L / U; never inferred." },
        lagLimit: { type: "integer", minimum: 1, maximum: 1000, description: "Number of autocorrelation lags returned (default 100)." },
      },
      required: ["samples"],
      additionalProperties: false,
    },
    invoke: async (args) => assessWakeStatistics(args.samples, {
      ...(args.window !== undefined ? { window: args.window as WakeWindow } : {}),
      ...(args.blockCount !== undefined ? { blockCount: args.blockCount as number } : {}),
      ...(args.stationarityTolerance !== undefined ? { stationarityTolerance: args.stationarityTolerance as number } : {}),
      ...(args.characteristicLength !== undefined ? { characteristicLength: args.characteristicLength as number } : {}),
      ...(args.velocity !== undefined ? { velocity: args.velocity as number } : {}),
      ...(args.lagLimit !== undefined ? { lagLimit: args.lagLimit as number } : {}),
    }),
  };
}
