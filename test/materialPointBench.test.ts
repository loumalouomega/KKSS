import { describe, expect, it } from "vitest";
import {
  materialPointBenchTool,
  runMaterialPointBench,
  type MaterialPointOptions,
} from "../app/main/services/workflows/materialPointBench";

describe("material point test bench", () => {
  it("recovers the elastic slope, post-yield tangent, yield stress and permanent strain of a bilinear law", () => {
    const strains = [0, 0.0005, 0.001, 0.0015, 0.002, 0.003, 0.0025, 0.00198];
    const report = runMaterialPointBench({
      law: "bilinear-hardening", mode: "tension",
      E: 200000, yieldStress: 200, tangentModulus: 2000,
      history: strains.map((strain, index) => ({ strain, time: index })),
    });
    expect(report.parameters).toMatchObject({
      E: 200000, tangentModulus: 2000, yieldStress: 200,
      hardeningModulus: expect.closeTo((200000 * 2000) / 198000, 8),
    });
    const atYield = report.states.find(state => Math.abs(state.strain - 0.001) < 1e-12)!;
    expect(atYield).toMatchObject({ stress: 200, plasticStrain: 0, mechanicalStrain: 0.001, yielded: false });
    const peak = report.states.find(state => Math.abs(state.strain - 0.003) < 1e-12)!;
    expect(peak.stress).toBeCloseTo(204, 10);
    expect(peak.plasticStrain).toBeCloseTo(0.00198, 10);
    expect(peak.accumulatedPlasticStrain).toBeCloseTo(0.00198, 10);
    expect(peak.yielded).toBe(true);
    const final = report.states[report.states.length - 1];
    expect(final.stress).toBeCloseTo(0, 9);
    expect(final.plasticStrain).toBeCloseTo(0.00198, 10);
    expect(report.measures).toMatchObject({
      elasticSlopeMeasured: 200000, elasticSlopeErrorPercent: 0,
      postYieldSlopeMeasured: 2000, yieldStressMeasured: 200,
      finalStress: expect.closeTo(0, 9),
      finalPlasticStrain: expect.closeTo(0.00198, 10),
      permanentStrain: expect.closeTo(0.00198, 10),
      maxPlasticStrain: expect.closeTo(0.00198, 10),
      accumulatedPlasticStrain: expect.closeTo(0.00198, 10),
      maxStress: 204, minStress: 0, maxAbsStress: 204,
    });
    expect(report.measures.dissipatedEnergy).toBeGreaterThan(0.39);
    expect(report.measures.elasticEnergy).toBeCloseTo(0, 9);
    expect(Math.abs(report.measures.energyBalanceResidual)).toBeLessThan(1e-6);
    expect(report.curves.stress).toHaveLength(strains.length);
    expect(report.curves.plasticStrain).toEqual(report.states.map(state => state.plasticStrain));
    expect(report.curves.dissipatedEnergy.at(-1)).toBeCloseTo(report.measures.dissipatedEnergy, 10);
    expect(report.plotSvg.startsWith("<svg")).toBe(true);
    expect(report.plotSvg).toContain("stress vs strain");
    expect(report.plotSvg).toContain("plastic strain");
    expect(report.plotSvg).toContain("dissipated energy");
    expect(report.plotSvg.match(/<polyline/g)).toHaveLength(3);
    expect(report.formula).toMatch(/radial return/);
    expect(report.assumptions.join(" ")).toMatch(/Permanent strain is the final plastic strain/);
    expect(report.findings.join(" ")).toMatch(/Plastic deformation occurred/);
  });

  it("clamps stress at yield for an elastic-perfectly-plastic law in tension and compression", () => {
    const tension = runMaterialPointBench({
      law: "elastic-perfectly-plastic", mode: "tension", E: 1000, yieldStress: 10,
      history: [{ strain: 0 }, { strain: 0.005 }, { strain: 0.01 }, { strain: 0.02 }],
    });
    expect(tension.parameters).toMatchObject({ tangentModulus: 0, hardeningModulus: 0 });
    expect(tension.states.map(state => state.stress)).toEqual([0, 5, 10, 10]);
    expect(tension.states.map(state => state.plasticStrain)).toEqual([0, 0, 0, 0.01]);
    expect(tension.measures.elasticSlopeMeasured).toBe(1000);
    expect(tension.measures.postYieldSlopeMeasured).toBe(0);
    expect(tension.measures.yieldStressMeasured).toBe(10);
    expect(tension.measures.permanentStrain).toBeCloseTo(0.01, 12);
    expect(tension.measures.dissipatedEnergy).toBeCloseTo(10 * 0.01, 12);

    const compression = runMaterialPointBench({
      law: "elastic-perfectly-plastic", mode: "compression", E: 1000, yieldStress: 10,
      history: [{ strain: 0 }, { strain: -0.005 }, { strain: -0.01 }, { strain: -0.02 }],
    });
    expect(compression.states.map(state => state.stress)).toEqual([0, -5, -10, -10]);
    expect(compression.measures.permanentStrain).toBeCloseTo(-0.01, 12);
    expect(compression.measures.elasticSlopeMeasured).toBe(1000);
    expect(compression.measures.maxStress).toBe(0);
    expect(compression.measures.minStress).toBe(-10);
    expect(compression.measures.maxAbsStress).toBe(10);

    const reversed = runMaterialPointBench({
      law: "elastic-perfectly-plastic", E: 1000, yieldStress: 10,
      history: [{ strain: 0 }, { strain: 0.02 }, { strain: 0.01 }, { strain: 0 }, { strain: -0.01 }, { strain: -0.02 }],
    });
    expect(reversed.states.map(state => state.stress)).toEqual([0, 10, 0, -10, -10, -10]);
    expect(reversed.states.map(state => state.plasticStrain)).toEqual([0, 0.01, 0.01, 0.01, 0, -0.01]);
    expect(reversed.measures.finalStress).toBe(-10);
  });

  it("includes thermal strain when thermalExpansion is supplied and reports temperature histories", () => {
    const restrained = runMaterialPointBench({
      law: "linear-elastic", E: 200000, thermalExpansion: 1e-5, referenceTemperature: 20,
      history: [
        { strain: 0, temperature: 20, time: 0 },
        { strain: 0, temperature: 70, time: 1 },
        { strain: 0, temperature: 120, time: 2 },
      ],
    });
    expect(restrained.states[1]).toMatchObject({ thermalStrain: 0.0005, mechanicalStrain: -0.0005, stress: -100 });
    expect(restrained.states[2]).toMatchObject({ thermalStrain: 0.001, mechanicalStrain: -0.001, stress: -200 });
    expect(restrained.measures.maxTemperatureChange).toBe(100);
    expect(restrained.measures.elasticSlopeMeasured).toBe(200000);
    expect(restrained.measures.postYieldSlopeReason).toMatch(/no post-yield branch/);
    expect(restrained.measures.yieldStressReason).toMatch(/no yield stress/);
    expect(restrained.findings.join(" ")).toMatch(/thermal strain is included/);
    expect(restrained.parameters).toMatchObject({ thermalExpansion: 1e-5, referenceTemperature: 20, yieldStress: null, hardeningModulus: null });

    const ignored = runMaterialPointBench({
      law: "linear-elastic", E: 200000,
      history: [{ strain: 0, temperature: 20 }, { strain: 0, temperature: 120 }],
    });
    expect(ignored.states[1]).toMatchObject({ thermalStrain: 0, mechanicalStrain: 0, stress: 0 });
    expect(ignored.findings.join(" ")).toMatch(/without thermalExpansion/);
    expect(ignored.measures.maxTemperatureChange).toBe(120);
  });

  it("reports null measures with reasons for histories that start yielded or have no elastic states", () => {
    const startsYielded = runMaterialPointBench({
      law: "elastic-perfectly-plastic", E: 1000, yieldStress: 10,
      history: [{ strain: 0.02 }, { strain: 0.03 }],
    });
    expect(startsYielded.measures.elasticSlopeMeasured).toBeNull();
    expect(startsYielded.measures.elasticSlopeReason).toMatch(/Fewer than two elastic states/);
    expect(startsYielded.measures.yieldStressMeasured).toBeNull();
    expect(startsYielded.measures.yieldStressReason).toMatch(/begins already yielded/);
    expect(startsYielded.measures.postYieldSlopeMeasured).toBe(0);
    expect(startsYielded.states[0].stress).toBe(10);
    expect(startsYielded.measures.permanentStrain).toBeCloseTo(0.02, 12);
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: MaterialPointOptions = {
      law: "linear-elastic", mode: "shear", E: 1000,
      history: [{ strain: 0 }, { strain: 0.001 }],
    };
    expect(() => runMaterialPointBench({ ...valid, law: "creep" as never })).toThrow(/law/);
    expect(() => runMaterialPointBench({ ...valid, mode: "torsion" as never })).toThrow(/mode/);
    expect(() => runMaterialPointBench({ ...valid, E: 0 })).toThrow(/E must be/);
    expect(() => runMaterialPointBench({ ...valid, yieldStress: 10 })).toThrow(/does not take yieldStress/);
    expect(() => runMaterialPointBench({ law: "bilinear-hardening", E: 1000, yieldStress: 10, history: valid.history })).toThrow(/tangentModulus/);
    expect(() => runMaterialPointBench({ law: "bilinear-hardening", E: 1000, yieldStress: 10, tangentModulus: 1000, history: valid.history })).toThrow(/less than E/);
    expect(() => runMaterialPointBench({ law: "elastic-perfectly-plastic", E: 1000, yieldStress: 10, tangentModulus: 1, history: valid.history })).toThrow(/tangentModulus 0/);
    expect(() => runMaterialPointBench({ law: "elastic-perfectly-plastic", E: 1000, history: valid.history })).toThrow(/yieldStress/);
    expect(() => runMaterialPointBench({ ...valid, history: [{ strain: 0 }] })).toThrow(/at least two points/);
    expect(() => runMaterialPointBench({ ...valid, history: [{ strain: 0, time: 0 }, { strain: 0.001, time: 0 }] })).toThrow(/strictly increasing/);
    expect(() => runMaterialPointBench({ ...valid, history: [{ strain: 0 }, { strain: Number.NaN }] })).toThrow(/strain/);
    expect(() => runMaterialPointBench({ ...valid, thermalExpansion: Number.NaN })).toThrow(/thermalExpansion/);

    const tool = materialPointBenchTool();
    expect(tool.name).toBe("app__run_material_point_bench");
    const result = await tool.invoke(valid as unknown as Record<string, unknown>) as { law: string; mode: string; measures: { finalStress: number } };
    expect(result.law).toBe("linear-elastic");
    expect(result.mode).toBe("shear");
    expect(result.measures.finalStress).toBeCloseTo(1, 10);
  });
});
