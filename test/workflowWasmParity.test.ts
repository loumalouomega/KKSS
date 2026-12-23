import { describe, expect, it } from "vitest";
import { assessWakeStatistics, assessWakeStatisticsTs } from "../app/main/services/workflows/wakeStatistics";
import { assessFatigue, assessFatigueTs } from "../app/main/services/workflows/fatigue";
import { analyzeScalarTransport, analyzeScalarTransportTs } from "../app/main/services/workflows/scalarTransport";
import { closedSurfaceKernel, fatigueKernel, fieldDifferencesKernel, interfaceOverlapKernel, macMatrixKernel, manufacturedLevelKernel, rankStatsKernel, scalarProfileKernel, wakeKernel } from "../app/main/services/workflows/kkssCore";
import { computeLoadResultants, computeLoadResultantsTs } from "../app/main/services/workflows/loadResultants";
import { analyzeModeTracking, analyzeModeTrackingTs } from "../app/main/services/workflows/modeTracking";
import { sensorCsvKernel } from "../app/main/services/workflows/kkssCore";
import { assessExperimentalAlignment, assessExperimentalAlignmentTs, parseSensorCsv, parseSensorCsvTs } from "../app/main/services/workflows/experimentalAlignment";
import { compareFieldDifferences, compareFieldDifferencesTs } from "../app/main/services/workflows/fieldDifferences";
import { interfaceOverlap, interfaceOverlapTs } from "../app/main/services/workflows/nonmatchingInterface";
import { evaluateUncertaintySensitivity, evaluateUncertaintySensitivityTs } from "../app/main/services/workflows/uncertaintySensitivity";
import { runManufacturedSolution, runManufacturedSolutionTs } from "../app/main/services/workflows/manufacturedSolution";

function expectCloseObject(actual: unknown, expected: unknown, path = "$", tolerance = 1e-9): void {
  if (typeof actual === "number" && typeof expected === "number") {
    if (Object.is(actual, expected)) return;
    const scale = Math.max(1, Math.abs(actual), Math.abs(expected));
    expect(Math.abs(actual - expected), `${path}: ${actual} vs ${expected}`).toBeLessThanOrEqual(tolerance * scale);
    return;
  }
  if (Array.isArray(actual) && Array.isArray(expected)) {
    expect(actual.length, `${path}.length`).toBe(expected.length);
    actual.forEach((value, index) => expectCloseObject(value, expected[index], `${path}[${index}]`, tolerance));
    return;
  }
  if (actual && expected && typeof actual === "object" && typeof expected === "object") {
    const a = actual as Record<string, unknown>, e = expected as Record<string, unknown>;
    expect(Object.keys(a).sort(), `${path}.keys`).toEqual(Object.keys(e).sort());
    for (const key of Object.keys(e)) expectCloseObject(a[key], e[key], `${path}.${key}`, tolerance);
    return;
  }
  expect(actual, path).toEqual(expected);
}

describe("KKSS Rust/Wasm workflow kernels", () => {
  it("exposes the refreshed wasm exports", () => {
    expect(wakeKernel([0, 1], [1, 2], 2, 1)).toBeUndefined(); // too short: validation returns -1/fallback
    const out = scalarProfileKernel([0, 1, 0, 0, 0, 0, 0, 0], 1, 8, 0.1, 0.9);
    expect(out).toBeDefined();
    expect(out!.length).toBe(12);
    expect(wakeKernel(Array.from({ length: 64 }, (_, i) => i * 0.1), Array.from({ length: 64 }, (_, i) => Math.sin(i)), 4, 20)).toBeDefined();
    const values = [10, -10, 10, -10, 10];
    expect(fatigueKernel(values, [10, 20], [1000, 100], 200, 0, 0)).toBeDefined();
    const interfaceInput = Float64Array.from([
      1, 0, 0, 0, 1, 0, 0, 0, 0,
      0, 1, 0, 1,
      0, 0, 0, 1, 0, 0, 0, 1, 0,
      0, 0, 0, 1, 0, 0, 0, 1, 0,
    ]);
    const overlap = interfaceOverlapKernel(interfaceInput, 1, 1, 1, 1);
    expect(overlap).toBeDefined();
    expect(overlap![0]).toBeCloseTo(0.5, 12);
    const fieldInput = Float64Array.from([
      0, 0, 1, 0, 0, 1,
      1, 1, 1,
      0, 1, 2,
      0.5,
      0,
      0, 0, 1, 0, 0, 1,
      2, 2, 2,
      0, 1, 2,
      0.5,
      0,
    ]);
    const field = fieldDifferencesKernel(fieldInput, 3, 3, 1, 1, 1e-9);
    expect(field).toBeDefined();
    expect(field!.length).toBe(103);
    expect(field![0]).toBeCloseTo(0.5, 12);
    expect(field![1]).toBe(3);
    const mac = macMatrixKernel([1, 1], [[1, 2]], [[2, 4], [1, 0]]);
    expect(mac).toBeDefined();
    expect(mac![0]).toBeCloseTo(1, 12);
    expect(mac![1]).toBeCloseTo(0.2, 12);
    const surface = closedSurfaceKernel(Float64Array.from([
      0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1,
      3, 0, 2, 1, 0,
      3, 0, 1, 3, 0,
      3, 0, 3, 2, 0,
      3, 1, 2, 3, 0,
    ]), 4, 4);
    expect(surface).toBeDefined();
    expect(surface![0]).toBe(6);
    expect(surface![1]).toBe(0);
    expect(surface![2]).toBe(0);
    expect(surface![3]).toBeCloseTo(1 / 6, 12);
    const csv = sensorCsvKernel("time,value\n1,2\n0,1\n");
    expect(csv).toBeDefined();
    expect(Array.from(csv!)).toEqual([0, 1, -1, 1, 2, -1]);
  });

  it("matches the wake-statistics oracle on uniform, irregular and constant histories", () => {
    const uniform = Array.from({ length: 401 }, (_, i) => {
      const t = i * 0.01;
      return { time: t, value: 0.5 + Math.sin(2 * Math.PI * 2 * t) };
    });
    const irregular = Array.from({ length: 64 }, (_, i) => ({
      time: i * 0.01 + (i % 2 ? 0.002 : 0), value: Math.sin(2 * Math.PI * 2 * i * 0.01),
    }));
    const constant = Array.from({ length: 40 }, (_, i) => ({ time: i * 0.1, value: 2 }));
    for (const [samples, options] of [
      [uniform, { blockCount: 5, lagLimit: 30, characteristicLength: 1, velocity: 10 }],
      [irregular, { blockCount: 3, lagLimit: 12 }],
      [constant, {}],
    ] as const) {
      const wasm = assessWakeStatistics(samples, options);
      const ts = assessWakeStatisticsTs(samples, options);
      expectCloseObject(wasm, ts, "$.wake");
    }
  });

  it("matches the fatigue oracle on rainflow, mean-stress and out-of-range histories", () => {
    const sn = [{ stressRange: 10, cycles: 1000 }, { stressRange: 20, cycles: 100 }, { stressRange: 30, cycles: 10 }];
    const histories: Array<[number[], object]> = [
      [[-2, 1, -3, 5, -1, 3, -4, 4, -2], { cycleLimit: 5 }],
      [[10, -10, 10, -10, 10], { unit: "MPa" }],
      [[0, 40, 0, 15, 0], { cycleLimit: 2 }],
      [[20, 0, 20], { meanStressCorrection: "goodman", ultimateStrength: 100 }],
      [[20, 0, 20], { meanStressCorrection: "gerber", ultimateStrength: 100 }],
      [[3, 3, 3], {}],
    ];
    for (const [values, options] of histories) {
      const wasm = assessFatigue(values, sn, options as never);
      const ts = assessFatigueTs(values, sn, options as never);
      expectCloseObject(wasm, ts, "$.fatigue", 1e-10);
    }
  });




  it("matches the sensor-CSV parser and alignment oracle on quoted, reordered and CRLF input", () => {
    const csv = "\uFEFFuncertainty,value,time\r\n0.2,\"1.5\",1.0\r\n\r\n0.1,2.5,0\r\n0.3,-1,2.5\r\n";
    expect(parseSensorCsv(csv)).toEqual(parseSensorCsvTs(csv));
    expect(parseSensorCsv("time,value\n0,1\n1,2\n")).toEqual([{ time: 0, value: 1 }, { time: 1, value: 2 }]);
    const options = {
      sensor: { csv, unit: "N", uncertainty: 0.02, calibration: { gain: 2, offset: 1 } },
      simulation: { unit: "kN", samples: [{ time: 0, value: 0.001 }, { time: 0.5, value: 0.002 }, { time: 1, value: 0.0015 }, { time: 2, value: 0.0002 }, { time: 2.5, value: -0.0005 }] },
      exclusions: [{ from: 0.4, to: 0.6, reason: "sensor glitch" }],
      maxGap: 0.8,
    } as never;
    expectCloseObject(assessExperimentalAlignment(options), assessExperimentalAlignmentTs(options), "$.alignment", 1e-10);
  });

  it("matches the load-resultants oracle on closed, inverted and open surfaces", () => {
    const nodes = [
      { id: 1, x: 0, y: 0, z: 0 }, { id: 2, x: 1, y: 0, z: 0 }, { id: 3, x: 1, y: 1, z: 0 },
      { id: 4, x: 0, y: 1, z: 0 }, { id: 5, x: 0, y: 0, z: 1 }, { id: 6, x: 1, y: 0, z: 1 },
      { id: 7, x: 1, y: 1, z: 1 }, { id: 8, x: 0, y: 1, z: 1 },
    ];
    const facets = [
      { nodes: [1, 4, 3, 2], region: "bottom" }, { nodes: [5, 6, 7, 8], region: "top" },
      { nodes: [1, 2, 6, 5], region: "front" }, { nodes: [2, 3, 7, 6], region: "right" },
      { nodes: [3, 4, 8, 7], region: "back" }, { nodes: [4, 1, 5, 8], region: "left" },
    ];
    const loads = [
      { region: "top", kind: "pressure" as const, pressure: 10, normalReference: [0, 0, 1] as [number, number, number] },
      { region: "front", kind: "traction" as const, traction: [2, 1, -3] as [number, number, number] },
    ];
    const base = { nodes, facets, loads };
    expectCloseObject(computeLoadResultants(base), computeLoadResultantsTs(base), "$.load", 1e-11);
    const inverted = { nodes, facets: facets.map(facet => ({ ...facet, nodes: [...facet.nodes].reverse() })), loads };
    expectCloseObject(computeLoadResultants(inverted), computeLoadResultantsTs(inverted), "$.loadInverted", 1e-11);
    const open = { nodes, facets: facets.slice(0, 5), loads };
    expectCloseObject(computeLoadResultants(open), computeLoadResultantsTs(open), "$.loadOpen", 1e-11);
  });

  it("matches the mode-tracking oracle for modes, subspaces and participation", () => {
    const shape = (mode: number, dof: number) => Math.sin((dof + 1) * (mode + 1) * 0.07) + 0.05 * Math.cos(dof * 0.1 * mode);
    const vec = (values: number[]) => Array.from({ length: 24 }, (_, d) => values[d] ?? 0);
    const reference = {
      modes: [
        { id: "r1", frequencyHz: 10, shape: vec([1, 2, 3, 4]) },
        { id: "r2", frequencyHz: 20, shape: vec([4, -1, 2, 0.5]) },
        { id: "r3a", frequencyHz: 30, shape: vec([1, 0, 0, 1]) },
        { id: "r3b", frequencyHz: 30.00001, shape: vec([0, 1, 1, 0]) },
        ...Array.from({ length: 8 }, (_, i) => ({ id: `rm${i}`, frequencyHz: 40 + i * 7, shape: Array.from({ length: 24 }, (_, d) => shape(i + 3, d)) })),
      ],
      masses: [1, 1.2, 0.8, 1.5].concat(Array.from({ length: 20 }, (_, i) => 1 + (i % 4) * 0.1)),
    };
    const candidate = {
      modes: [
        { id: "c1", frequencyHz: 10.2, shape: vec([1, 2.05, 3, 4]) },
        { id: "c2", frequencyHz: 20.5, shape: vec([4, -1, 2, 0.5]) },
        { id: "c3a", frequencyHz: 30, shape: vec([0, 1, 1, 0]) },
        { id: "c3b", frequencyHz: 30.00001, shape: vec([-1, 0, 0, -1]) },
        ...Array.from({ length: 8 }, (_, i) => ({ id: `cm${i}`, frequencyHz: 40 + i * 7 + 0.1, shape: Array.from({ length: 24 }, (_, d) => shape(i + 3, d) + 0.01 * Math.sin(d)) })),
      ],
    };
    const options = {
      reference, candidate,
      influenceVector: Array.from({ length: 24 }, (_, i) => Math.sin(i * 0.11)),
      response: { kind: "oscillator", mass: 2, stiffness: 300, dampingRatio: 0.05, frequenciesHz: [0, 1, 2.5] },
    } as never;
    expectCloseObject(analyzeModeTracking(options), analyzeModeTrackingTs(options), "$.modes", 1e-9);
  });

  it("matches the field-differences oracle including masking and unmapped samples", () => {
    const coarseNodes: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const fineNodes: [number, number][] = [];
    for (let y = 0; y <= 4; y++) for (let x = 0; x <= 4; x++) fineNodes.push([x / 4, y / 4]);
    const fineElements: Array<{ nodes: [number, number, number]; region?: string }> = [];
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const n0 = y * 5 + x, n1 = n0 + 1, n2 = (y + 1) * 5 + x, n3 = n2 + 1;
      fineElements.push({ nodes: [n0, n1, n3], region: "body" }, { nodes: [n0, n3, n2], region: x === 3 ? "edge" : "body" });
    }
    const make = (mask: boolean): never => ({
      runA: {
        id: "coarse", nodes: coarseNodes,
        elements: [{ nodes: [0, 1, 2], region: "body" }, { nodes: [0, 2, 3], region: "body" }],
        field: { name: "temperature", unit: "K", values: [1, 3, 6, 4] },
      },
      runB: {
        id: "fine", nodes: fineNodes, elements: fineElements,
        field: { name: "temperature", unit: "K", values: fineNodes.map(([x, y]) => 2 * x + 3 * y + 1 + 0.2 * x * y) },
      },
      ...(mask ? { mask: { excludeRegions: ["edge"] } } : {}),
    }) as never;
    for (const mask of [false, true]) {
      const options = make(mask);
      expectCloseObject(compareFieldDifferences(options), compareFieldDifferencesTs(options), "$.field", 1e-9);
    }
  });

  it("matches the interface overlap oracle on offset and reversed-winding facets", () => {
    const make = (offset: number, reverse: boolean): Array<Array<[[number, number, number], [number, number, number], [number, number, number]]>> => {
      const out: Array<Array<[[number, number, number], [number, number, number], [number, number, number]]>> = [];
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        const x0 = x * 0.3 + offset, y0 = y * 0.3;
        const a: [number, number, number] = [x0, y0, 0];
        const b: [number, number, number] = [x0 + 0.25, y0, 0];
        const c: [number, number, number] = [x0 + 0.25, y0 + 0.25, 0];
        const d: [number, number, number] = [x0, y0 + 0.25, 0];
        out.push(reverse ? [[a, c, b], [a, d, c]] : [[a, b, c], [a, c, d]]);
      }
      return out;
    };
    const basis = { e1: [1, 0, 0] as [number, number, number], e2: [0, 1, 0] as [number, number, number], origin: [0, 0, 0] as [number, number, number] };
    for (const [so, to, reverse] of [[0, 0, false], [0.07, -0.05, true]] as const) {
      const source = make(so, false), target = make(to, reverse);
      expectCloseObject(interfaceOverlap(source, target, basis), interfaceOverlapTs(source, target, basis), "$.interface", 1e-9);
    }
  });

  it("matches the scalar-transport oracle on periodic profiles and edge cases", () => {
    const points = 128, length = 1;
    const gaussian = (center: number, amplitude = 1) => Array.from({ length: points }, (_, j) => {
      let d = ((j * length / points - center) % length + length) % length;
      if (d > length / 2) d -= length;
      return amplitude * Math.exp(-0.5 * (d / 0.05) ** 2);
    });
    const options = {
      domainLength: length, velocity: 1, initialProfile: gaussian(0.25),
      runs: [
        { id: "exact", discretization: "shift", timeStep: 0.01, profiles: [{ time: 0.25, values: gaussian(0.5) }] },
        { id: "lag", discretization: "lag", timeStep: 0.01, profiles: [{ time: 0.25, values: gaussian(0.5625, 0.5), injected: 0.01 }] },
      ],
    };
    expectCloseObject(analyzeScalarTransport(options), analyzeScalarTransportTs(options), "$.scalar", 1e-10);
    const pulse = [0, 1, 0, 0, 0, 0, 0, 0];
    const edge = {
      domainLength: 8, velocity: 0, initialProfile: pulse, bounds: { min: 0, max: 1.1 },
      runs: [{ id: "pulse", discretization: "check", timeStep: 0.1, profiles: [{ time: 0.1, values: [0, 1.2, -0.1, 0, 0, 0, 0, 0] }] }],
    };
    expectCloseObject(analyzeScalarTransport(edge), analyzeScalarTransportTs(edge), "$.scalarEdge", 1e-10);
    const zeros = new Array(8).fill(0);
    const zero = { domainLength: 8, velocity: 0, initialProfile: zeros, runs: [{ id: "zero", discretization: "check", timeStep: 0.1, profiles: [{ time: 1, values: zeros, injected: 1, discharged: 1 }] }] };
    expectCloseObject(analyzeScalarTransport(zero), analyzeScalarTransportTs(zero), "$.scalarZero", 1e-10);
  });

  it("finds the same overlaps and lowest containing element as the full sweeps near the input caps", () => {
    // Offsets of zero leave shared edges, where several elements contain a sample.
    const grid = (nx: number, ny: number, shift: number) => {
      const nodes: [number, number][] = [];
      for (let y = 0; y <= ny; y++) for (let x = 0; x <= nx; x++) nodes.push([x / nx + shift, y / ny]);
      const elements: Array<{ nodes: [number, number, number] }> = [];
      for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
        const n0 = y * (nx + 1) + x, n1 = n0 + 1, n2 = n0 + nx + 1, n3 = n2 + 1;
        elements.push({ nodes: [n0, n1, n3] }, { nodes: [n0, n3, n2] });
      }
      return { nodes, elements, field: { name: "f", unit: "1", values: nodes.map(([x, y], i) => Math.sin(x * 9) + y * y + (i % 3) * 0.1) } };
    };
    for (const shift of [0, 0.31, 5]) {
      const options = { runA: { id: "A", ...grid(31, 32, 0) }, runB: { id: "B", ...grid(31, 16, shift) } } as never;
      expectCloseObject(compareFieldDifferences(options), compareFieldDifferencesTs(options), "$.field", 1e-9);
    }
    type P = [number, number, number];
    const facets = (n: number, size: number, shift: number) => Array.from({ length: n * n }, (_, i): Array<[P, P, P]> => {
      const x = (i % n) * size + shift, y = Math.floor(i / n) * size;
      const a: P = [x, y, 0], b: P = [x + size, y, 0], c: P = [x + size, y + size, 0], d: P = [x, y + size, 0];
      return i % 2 ? [[a, b, c], [a, c, d]] : [[a, c, b], [a, d, c]];
    });
    const basis = { e1: [1, 0, 0] as P, e2: [0, 1, 0] as P, origin: [0.2, 0, 0] as P };
    // One huge facet over a fine grid, touching grids and disjoint grids.
    for (const [source, target] of [
      [facets(30, 0.1, 0), facets(1, 3, 0)], [facets(1, 3, 0), facets(30, 0.1, 0)],
      [facets(30, 0.1, 0), facets(20, 0.15, 0.05)], [facets(5, 0.1, 0), facets(5, 0.1, 0.5)], [facets(5, 0.1, 0), facets(5, 0.1, 9)],
    ]) expectCloseObject(interfaceOverlap(source, target, basis), interfaceOverlapTs(source, target, basis), "$.interface", 1e-9);
  });

  it("matches the wake oracle for every FFT size parity", () => {
    for (const n of [8, 33, 100, 513, 3000]) {
      const samples = Array.from({ length: n }, (_, i) => ({ time: i * 0.01, value: Math.sin(i * 0.3) + 0.2 * Math.cos(i * 1.7) + 3 }));
      const options = { blockCount: 3, lagLimit: 40 };
      expectCloseObject(assessWakeStatistics(samples, options), assessWakeStatisticsTs(samples, options), "$.wake", 1e-9);
    }
  });

  it("gives identical rank statistics, including ties, constants, gaps and correlated inputs", () => {
    const inputs = [
      { name: "a", distribution: "normal", mean: 1, stdDev: 2 }, { name: "b", distribution: "lognormal", mean: 0, stdDev: 0.5 },
      { name: "c", distribution: "uniform", min: -1, max: 1 }, { name: "d", distribution: "uniform", min: 0, max: 1 },
      { name: "e", distribution: "triangular", min: 0, mode: 1, max: 3 },
    ];
    for (const correlations of [[], [{ a: "a", b: "b", rho: 0.6 }, { a: "c", b: "a", rho: -0.3 }]]) {
      const options = {
        inputs, correlations, varianceBins: 7, design: { method: "monteCarlo", samples: 3000, seed: 3 },
        observations: Array.from({ length: 2900 }, (_, s) => ({
          sampleIndex: s, failed: s % 41 === 7,
          outputs: { ties: Math.round(4 * Math.sin(s)), constant: 2, smooth: s % 50 === 9 ? null : Math.cos(s * s), zeros: s % 2 ? 0 : -0 },
        })),
      } as never;
      expect(evaluateUncertaintySensitivity(options)).toEqual(evaluateUncertaintySensitivityTs(options));
    }
    expect(rankStatsKernel([[1, 2, 3, 4]], [[2, 4, 6, 9], [5, 5, 5, 5]], 2)).toEqual(Float64Array.from([1, NaN, 5.0625, 0]));
    expect(rankStatsKernel([[1, 2, 3]], [[1, 2]], 0)).toBeUndefined();
  });

  it("keeps the recorded samples digest for a fixed seed", () => {
    const report = evaluateUncertaintySensitivity({
      inputs: [{ name: "a", distribution: "normal", mean: 1, stdDev: 2 }, { name: "b", distribution: "lognormal", mean: 0, stdDev: 0.5 }],
      correlations: [{ a: "a", b: "b", rho: 0.6 }], design: { method: "latinHypercube", samples: 4000, seed: 11 },
    });
    expect(report.design.samplesDigest).toBe("101e09aa7dacec3b3550e41d7e180b0f6d519dfef6e8a30861b335c33ca2d406");
  });

  it("matches the manufactured-solution oracle for each term kind and quadrature order", () => {
    expect(manufacturedLevelKernel([[0, 1, 1]], [[0.5, 1]], 0, 1, 1, 1)).toBeUndefined();
    for (const quadratureOrder of [1, 2, 3] as const) for (const forcingSign of [1, -1] as const) {
      const options = {
        caseKind: "elasticity" as const, length: 2, elasticModulus: 200, area: 0.01,
        exactField: { terms: [
          { kind: "sin" as const, coefficient: 1, waveNumber: 3 }, { kind: "cos" as const, coefficient: 0.3, waveNumber: 7 },
          { kind: "poly" as const, coefficient: 0.5, power: 4 }, { kind: "poly" as const, coefficient: 1, power: 0 },
        ] },
        levels: [100, 500, 2000].map(elements => ({ elements, quadratureOrder, forcingSign })),
      };
      // Finding text prints 12 digits, so only its count is comparable.
      const numbers = ({ findings, ...rest }: ReturnType<typeof runManufacturedSolution>) => ({ ...rest, findings: findings.length });
      expectCloseObject(numbers(runManufacturedSolution(options)), numbers(runManufacturedSolutionTs(options)), "$.manufactured", 1e-9);
    }
  });

  it("stays available after a call that outgrows the retained memory", () => {
    const column = Array.from({ length: 100_000 }, (_, i) => (i * 7919) % 100_003);
    const large = Array.from({ length: 25 }, () => column);
    for (let i = 0; i < 2; i++) {
      expect(rankStatsKernel(large, [column], 0)?.every(rho => Math.abs(rho - 1) < 1e-12)).toBe(true);
      expect(macMatrixKernel([1, 1], [[1, 2]], [[2, 4]])?.[0]).toBeCloseTo(1, 12);
    }
  });
});
