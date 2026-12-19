import { describe, expect, it } from "vitest";
import {
  manufacturedSolutionTool,
  runManufacturedSolution,
  type ManufacturedSolutionOptions,
} from "../app/main/services/workflows/manufacturedSolution";

const pi = Math.PI;

describe("manufactured-solution verification suite", () => {
  it("generates source and boundary values for a smooth diffusion field and recovers expected P1 convergence rates", () => {
    const options: ManufacturedSolutionOptions = {
      caseKind: "diffusion", length: 1, diffusivity: 1,
      exactField: { terms: [{ kind: "sin", coefficient: 1, waveNumber: pi }] },
      levels: [
        { elements: 32, quadratureOrder: 3 },
        { elements: 4, quadratureOrder: 3 },
        { elements: 8, quadratureOrder: 3 },
        { elements: 16, quadratureOrder: 3 },
      ],
      samplePoints: [0, 0.25, 0.5, 0.75, 1],
    };
    const report = runManufacturedSolution(options);
    expect(report.caseKind).toBe("diffusion");
    expect(report.coefficient).toBe(1);
    expect(report.length).toBe(1);
    expect(report.governingEquation).toMatch(/-κ u''\(x\) = f\(x\).*1D diffusion/);
    expect(report.exactExpression).toContain("sin(");
    expect(report.sourceExpression).toContain("sin(");
    expect(report.sourceExpression).toMatch(/9\.869604401/);
    expect(report.substitution).toMatch(/u\(x\) = .*; u''\(x\) = .*; f\(x\) = -\(κ=1\) u''\(x\) = /);
    expect(report.fluxDefinition).toMatch(/q = -κ u'/);
    expect(report.boundaryData.atStart).toMatchObject({
      x: 0, u: 0, uPrime: expect.closeTo(pi, 8), uDoublePrime: 0, source: expect.closeTo(0, 12),
      flux: expect.closeTo(-pi, 8),
    });
    expect(report.boundaryData.atEnd).toMatchObject({
      x: 1, u: expect.closeTo(0, 12), uPrime: expect.closeTo(-pi, 8),
      uDoublePrime: expect.closeTo(0, 8), source: expect.closeTo(0, 8),
      flux: expect.closeTo(pi, 8),
    });
    expect(report.sourceSamples).toHaveLength(5);
    expect(report.sourceSamples[2]).toMatchObject({
      x: 0.5, u: 1, uPrime: expect.closeTo(0, 10), uDoublePrime: expect.closeTo(-pi * pi, 8),
      source: expect.closeTo(pi * pi, 8),
    });
    expect(report.sourceSamples[1]).toMatchObject({
      x: 0.25, u: expect.closeTo(Math.SQRT1_2, 10), source: expect.closeTo(pi * pi * Math.SQRT1_2, 8),
    });

    expect(report.levels.map(level => level.elements)).toEqual([4, 8, 16, 32]);
    expect(report.levels.map(level => level.meshSize)).toEqual([0.25, 0.125, 0.0625, 0.03125]);
    expect(report.levels.every(level => level.quadratureOrder === 3 && level.quadraturePointsPerElement === 3 && level.nodeCount === level.elements + 1)).toBe(true);
    const levels = report.levels;
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i].l2Error).toBeLessThan(levels[i - 1].l2Error);
      expect(levels[i].energyError).toBeLessThan(levels[i - 1].energyError);
    }
    expect(levels[0].l2ErrorSquared).toBeCloseTo(levels[0].l2Error ** 2, 5);
    expect(levels[0].energyErrorSquared).toBeCloseTo(levels[0].energyError ** 2, 5);
    expect(levels[0].relativeL2Error).toBeCloseTo(levels[0].l2Error / levels[0].exactL2Norm, 8);
    expect(levels[0].relativeEnergyError).toBeCloseTo(levels[0].energyError / levels[0].exactEnergyNorm, 8);
    expect(levels[0].observedL2Rate).toBeNull();
    expect(levels[0].observedEnergyRate).toBeNull();
    for (const level of levels.slice(1)) {
      expect(level.observedL2Rate).toBeCloseTo(2, 1);
      expect(level.observedEnergyRate).toBeCloseTo(1, 1);
      expect(Math.abs(level.observedL2Rate! - 2)).toBeLessThan(0.35);
      expect(Math.abs(level.observedEnergyRate! - 1)).toBeLessThan(0.35);
      expect(level.signErrorDetected).toBe(false);
      expect(level.solutionSignCorrelation).toBeGreaterThan(0.99);
    }
    expect(report.expectedRates).toEqual({ l2: 2, energy: 1, orderTolerance: 0.35 });
    expect(report.observedRates.l2).toEqual([null, ...levels.slice(1).map(level => level.observedL2Rate)]);
    expect(report.ratesConsistent).toBe(true);
    expect(report.signErrorDetected).toBe(false);
    expect(report.verificationPassed).toBe(true);
    expect(report.findings.join(" ")).toMatch(/Manufactured diffusion problem:/);
    expect(report.findings.join(" ")).toMatch(/Exact field u\(x\) = .*source f\(x\) = /);
    expect(report.findings.join(" ")).toMatch(/Level 4 elements \(h = 0\.25, quadrature order 3, forcing sign 1\): L2 error/);
    expect(report.findings.join(" ")).toMatch(/Verification passed: smooth manufactured solution recovers the expected P1 convergence rates with no sign error detected\./);
    expect(report.formula).toMatch(/P1 expected rates are L2 2 and energy 1/);
    expect(report.assumptions.join(" ")).toMatch(/uniform with N equal P1 elements/);
    expect(report.exclusions.join(" ")).toMatch(/does not invoke Kratos/);
  });

  it("handles an axial-elasticity polynomial field with constant source and exact rates", () => {
    const report = runManufacturedSolution({
      caseKind: "elasticity", length: 2, elasticModulus: 1000, area: 2,
      exactField: { terms: [{ kind: "poly", coefficient: 1, power: 2 }] },
      levels: [{ elements: 2, quadratureOrder: 2 }, { elements: 4, quadratureOrder: 2 }, { elements: 8, quadratureOrder: 2 }],
      samplePoints: [0, 1, 2],
    });
    expect(report.coefficient).toBe(2000);
    expect(report.governingEquation).toMatch(/1D axial elasticity/);
    expect(report.exactExpression).toBe("1*x^2");
    expect(report.sourceExpression).toMatch(/-4000/);
    expect(report.boundaryData.atStart).toMatchObject({ x: 0, u: 0, uPrime: 0, source: -4000, flux: 0 });
    expect(report.boundaryData.atEnd).toMatchObject({ x: 2, u: 4, uPrime: 4, source: -4000, flux: 8000 });
    expect(report.sourceSamples[1]).toEqual({ x: 1, u: 1, uPrime: 2, uDoublePrime: 2, source: -4000 });
    expect(report.fluxDefinition).toMatch(/N = EA u'/);
    for (const level of report.levels) {
      expect(level.signErrorDetected).toBe(false);
      expect(level.relativeL2Error).not.toBeNull();
    }
    for (const level of report.levels.slice(1)) {
      expect(level.observedL2Rate).toBeCloseTo(2, 3);
      expect(level.observedEnergyRate).toBeCloseTo(1, 3);
    }
    expect(report.ratesConsistent).toBe(true);
    expect(report.verificationPassed).toBe(true);
  });

  it("exposes an opposite-sign solution from a forcing sign flip with an explicit explanation", () => {
    const report = runManufacturedSolution({
      caseKind: "diffusion", length: 1, diffusivity: 2,
      exactField: { terms: [{ kind: "sin", coefficient: 1, waveNumber: pi }] },
      levels: [{ elements: 8, forcingSign: -1 }, { elements: 16, forcingSign: -1 }],
    });
    expect(report.levels.every(level => level.forcingSign === -1)).toBe(true);
    expect(report.levels.every(level => level.signErrorDetected)).toBe(true);
    expect(report.levels[0].solutionSignCorrelation).toBeLessThan(-0.99);
    expect(report.signErrorDetected).toBe(true);
    expect(report.ratesConsistent).toBe(false);
    expect(report.verificationPassed).toBe(false);
    expect(report.findings.join(" ")).toMatch(/Sign error detected at 8 elements: the numerical solution is opposite in sign/);
    expect(report.findings.join(" ")).toMatch(/check the sign of the forcing term relative to -\(κ=2\) u'' = f/);
    expect(report.findings.join(" ")).toMatch(/Verification failed: at least one level shows an opposite-sign solution/);
    expect(report.findings.join(" ")).toMatch(/Verification failed: observed rates do not consistently match/);

    const single = runManufacturedSolution({
      caseKind: "diffusion", length: 1, diffusivity: 1,
      exactField: { terms: [{ kind: "cos", coefficient: 1, waveNumber: 0 }] },
      levels: [{ elements: 4, quadratureOrder: 1 }],
    });
    expect(single.levels[0].l2Error).toBeCloseTo(0, 12);
    expect(single.levels[0].observedL2Rate).toBeNull();
    expect(single.ratesConsistent).toBeNull();
    expect(single.ratesConsistentReason).toMatch(/At least two levels with positive L2 and energy errors/);
    expect(single.verificationPassed).toBe(false);
    expect(single.findings.join(" ")).toMatch(/At least two levels with positive L2 and energy errors are required/);
  });

  it("validates inputs and exposes the read-class tool", async () => {
    const valid: ManufacturedSolutionOptions = {
      caseKind: "diffusion", length: 1, diffusivity: 1,
      exactField: { terms: [{ kind: "sin", coefficient: 1, waveNumber: pi }] },
      levels: [{ elements: 4 }],
    };
    expect(() => runManufacturedSolution(null as never)).toThrow(/must be an object/);
    expect(() => runManufacturedSolution({ ...valid, caseKind: "heat" as never })).toThrow(/diffusion or elasticity/);
    expect(() => runManufacturedSolution({ ...valid, length: 0 })).toThrow(/length/);
    expect(() => runManufacturedSolution({ ...valid, diffusivity: 0 })).toThrow(/positive diffusivity/);
    expect(() => runManufacturedSolution({ ...valid, elasticModulus: 1 })).toThrow(/does not take elasticModulus/);
    expect(() => runManufacturedSolution({ ...valid, caseKind: "elasticity", diffusivity: 1, elasticModulus: 1, area: 1 })).toThrow(/does not take diffusivity/);
    expect(() => runManufacturedSolution({ ...valid, caseKind: "elasticity", area: 1 })).toThrow(/positive elasticModulus/);
    expect(() => runManufacturedSolution({ ...valid, caseKind: "elasticity", elasticModulus: 1 })).toThrow(/positive area/);
    expect(() => runManufacturedSolution({ ...valid, exactField: { terms: [] } })).toThrow(/at least one term/);
    expect(() => runManufacturedSolution({ ...valid, exactField: { terms: [{ kind: "poly", coefficient: 0, power: 2 }] } })).toThrow(/no non-zero coefficient/);
    expect(() => runManufacturedSolution({ ...valid, exactField: { terms: [{ kind: "poly", coefficient: Number.NaN, power: 2 }] } })).toThrow(/coefficient/);
    expect(() => runManufacturedSolution({ ...valid, exactField: { terms: [{ kind: "poly", coefficient: 1, power: 1.5 }] } })).toThrow(/power/);
    expect(() => runManufacturedSolution({ ...valid, exactField: { terms: [{ kind: "sin", coefficient: 1, waveNumber: Number.NaN }] } })).toThrow(/waveNumber/);
    expect(() => runManufacturedSolution({ ...valid, exactField: { terms: [{ kind: "exp", coefficient: 1 } as never] } })).toThrow(/kind must be poly, sin or cos/);
    expect(() => runManufacturedSolution({ ...valid, levels: [] })).toThrow(/at least one mesh level/);
    expect(() => runManufacturedSolution({ ...valid, levels: [{ elements: 0 }] })).toThrow(/elements/);
    expect(() => runManufacturedSolution({ ...valid, levels: [{ elements: 1.5 }] })).toThrow(/elements/);
    expect(() => runManufacturedSolution({ ...valid, levels: [{ elements: 4 }, { elements: 4 }] })).toThrow(/distinct element counts/);
    expect(() => runManufacturedSolution({ ...valid, levels: [{ elements: 4, quadratureOrder: 4 as never }] })).toThrow(/quadratureOrder/);
    expect(() => runManufacturedSolution({ ...valid, levels: [{ elements: 4, forcingSign: 0 as never }] })).toThrow(/forcingSign/);
    expect(() => runManufacturedSolution({ ...valid, samplePoints: [-1] })).toThrow(/inside \[0, length\]/);
    expect(() => runManufacturedSolution({ ...valid, orderTolerance: -1 })).toThrow(/orderTolerance/);

    const tool = manufacturedSolutionTool();
    expect(tool.name).toBe("app__run_manufactured_solution");
    const output = await tool.invoke({ ...valid, levels: [{ elements: 4 }, { elements: 8 }] } as unknown as Record<string, unknown>) as { verificationPassed: boolean; levels: Array<{ l2Error: number }> };
    expect(output.verificationPassed).toBe(true);
    expect(output.levels[0].l2Error).toBeGreaterThan(output.levels[1].l2Error);
  });
});
