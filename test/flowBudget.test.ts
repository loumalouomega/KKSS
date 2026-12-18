import { describe, expect, it } from "vitest";
import { assessFlowBudget, flowBudgetTool } from "../app/main/services/workflows/flowBudget";

describe("hydraulic pressure-loss and pumping budget", () => {
  it("recovers Hagen-Poiseuille pressure loss and pumping power for fully developed laminar pipe flow", () => {
    const diameter = 0.1, length = 2, density = 1000, mu = 0.001, meanVelocity = 0.01;
    const pipeArea = Math.PI * diameter * diameter / 4;
    const flow = meanVelocity * pipeArea;
    const analytic = 128 * mu * length * flow / (Math.PI * diameter ** 4);
    const inlet = { name: "inlet", role: "inlet" as const, samples: [
      { area: pipeArea / 2, pressure: analytic, normalVelocity: -meanVelocity },
      { area: pipeArea / 2, pressure: analytic, normalVelocity: -meanVelocity },
    ] };
    const outlet = { name: "outlet", role: "outlet" as const, samples: [
      { area: pipeArea / 2, pressure: 0, normalVelocity: meanVelocity },
      { area: pipeArea / 2, pressure: 0, normalVelocity: meanVelocity },
    ] };
    const result = assessFlowBudget({ density, dynamicViscosity: mu, sections: [inlet, outlet], pipe: { length, diameter } });
    expect(result.summary).toMatchObject({ fluxImbalancePercent: 0, nearZeroNetFlux: false, reversed: false });
    expect(result.summary.inletAreaM2).toBeCloseTo(pipeArea, 12);
    expect(result.summary.outletAreaM2).toBeCloseTo(pipeArea, 12);
    expect(result.summary.inletFlowM3PerS).toBeCloseTo(flow, 12);
    expect(result.summary.outletFlowM3PerS).toBeCloseTo(flow, 12);
    expect(result.sections[0]).toMatchObject({ name: "inlet", role: "inlet", reversed: false, nearZeroFlux: false });
    expect(result.sections[0].areaWeightedPressurePa).toBeCloseTo(analytic, 10);
    expect(result.sections[0].flowWeightedTotalPressurePa).toBeCloseTo(analytic + 0.5 * density * meanVelocity ** 2, 10);
    expect(result.sections[1].flowWeightedTotalPressurePa).toBeCloseTo(0.5 * density * meanVelocity ** 2, 10);
    expect(result.pressureBudget!.totalPressureDropPa).toBeCloseTo(analytic, 10);
    expect(result.pressureBudget!.staticComponentPa).toBeCloseTo(analytic, 10);
    expect(result.pressureBudget!.kineticComponentPa).toBeCloseTo(0, 10);
    expect(result.pressureBudget!.elevationComponentPa).toBeCloseTo(0, 10);
    expect(result.pressureBudget!.identityResidualPa).toBeCloseTo(0, 12);
    expect(result.pumpingPowerW).toBeCloseTo(flow * analytic, 12);
    expect(result.pipeCheck).toMatchObject({ lengthM: length, diameterM: diameter, laminarLimit: 2300, laminar: true });
    expect(result.pipeCheck!.referenceVelocityMPerS).toBeCloseTo(meanVelocity, 10);
    expect(result.pipeCheck!.analyticPressureDropPa).toBeCloseTo(analytic, 10);
    expect(result.pipeCheck!.measuredPressureDropPa).toBeCloseTo(analytic, 10);
    expect(result.pipeCheck!.relativeErrorPercent).toBeCloseTo(0, 8);
    expect(result.pipeCheck!.reynolds).toBeCloseTo(1000, 8);
  });

  it("separates elevation and kinetic contributions and distinguishes area-weighted from mass-flow-weighted pressure", () => {
    const result = assessFlowBudget({
      density: 1000,
      gravity: 10,
      sections: [
        { name: "inlet", role: "inlet", samples: [
          { area: 1, pressure: 100, normalVelocity: -1, elevation: 0, speed: 1 },
          { area: 1, pressure: 200, normalVelocity: -3, elevation: 2, speed: 3 },
        ] },
        { name: "outlet", role: "outlet", samples: [
          { area: 1, pressure: 50, normalVelocity: 1, elevation: 0, speed: 1 },
          { area: 1, pressure: 50, normalVelocity: 3, elevation: 0, speed: 3 },
        ] },
      ],
    });
    expect(result.sections[0]).toMatchObject({
      areaM2: 2, flowRateM3PerS: 4, referenceVelocityMPerS: 2,
      areaWeightedPressurePa: 150,
      flowWeightedStaticPressurePa: 175,
      flowWeightedKineticPressurePa: 3500,
      flowWeightedElevationPressurePa: 15000,
      flowWeightedTotalPressurePa: 18675,
    });
    expect(result.sections[1]).toMatchObject({
      areaWeightedPressurePa: 50,
      flowWeightedStaticPressurePa: 50,
      flowWeightedKineticPressurePa: 3500,
      flowWeightedElevationPressurePa: 0,
      flowWeightedTotalPressurePa: 3550,
    });
    expect(result.pressureBudget).toMatchObject({
      totalPressureDropPa: 15125,
      staticComponentPa: 125,
      kineticComponentPa: 0,
      elevationComponentPa: 15000,
    });
    expect(result.pumpingPowerW).toBeCloseTo(4 * 15125, 10);
  });

  it("exposes reversed flow and withholds pumping power for near-zero net flux", () => {
    const result = assessFlowBudget({
      density: 1000,
      sections: [
        { name: "inlet", role: "inlet", samples: [{ area: 1, pressure: 100, normalVelocity: 1 }] },
        { name: "outlet", role: "outlet", samples: [{ area: 1, pressure: 100, normalVelocity: 1 }] },
      ],
    });
    expect(result.sections[0]).toMatchObject({ reversed: true, reversedSamples: 1, reversedAreaFraction: 1, flowRateM3PerS: -1 });
    expect(result.summary).toMatchObject({ reversed: true, nearZeroNetFlux: true, throughputFlowM3PerS: 0 });
    expect(result.summary.fluxImbalancePercent).toBeCloseTo(200, 8);
    expect(result.pumpingPowerW).toBeNull();
    expect(result.pumpingPowerReason).toMatch(/near zero/);
    expect(result.findings.join(" ")).toMatch(/reversed flow/);
    expect(result.findings.join(" ")).toMatch(/Net through-flow is near zero/);

    const stopped = assessFlowBudget({
      density: 1000,
      sections: [
        { name: "inlet", role: "inlet", samples: [{ area: 1, pressure: 0, normalVelocity: 0 }] },
        { name: "outlet", role: "outlet", samples: [{ area: 1, pressure: 0, normalVelocity: 0 }] },
      ],
    });
    expect(stopped.summary.nearZeroNetFlux).toBe(true);
    expect(stopped.pressureBudget).toBeNull();
    expect(stopped.pressureBudgetUnavailableReason).toMatch(/near-zero/);
    expect(stopped.pumpingPowerW).toBeNull();
    expect(stopped.summary.fluxImbalancePercent).toBeNull();
  });

  it("withholds the Hagen-Poiseuille comparison outside the laminar Reynolds range", () => {
    const diameter = 0.01, density = 1000, mu = 0.001, speed = 1;
    const area = Math.PI * diameter * diameter / 4;
    const result = assessFlowBudget({
      density, dynamicViscosity: mu,
      sections: [
        { name: "inlet", role: "inlet", samples: [{ area, pressure: 1000, normalVelocity: -speed }] },
        { name: "outlet", role: "outlet", samples: [{ area, pressure: 0, normalVelocity: speed }] },
      ],
      pipe: { length: 1, diameter },
    });
    expect(result.pipeCheck).toMatchObject({ laminar: false, relativeErrorPercent: null });
    expect(result.pipeCheck!.reynolds).toBeCloseTo(10000, 8);
    expect(result.pipeCheck!.unavailableReason).toMatch(/exceeds the laminar limit/);
    expect(result.findings.join(" ")).toMatch(/Hagen-Poiseuille comparison is withheld/);
  });

  it("validates section, sample and pipe inputs and exposes the tool", async () => {
    expect(() => assessFlowBudget({ density: 0, sections: [] })).toThrow(/density/);
    expect(() => assessFlowBudget({ density: 1000, sections: [{ role: "inlet", samples: [] }] })).toThrow(/at least one sample/);
    expect(() => assessFlowBudget({ density: 1000, sections: [{ role: "inlet", samples: [{ area: 1, pressure: 0, normalVelocity: 0 }] }] })).toThrow(/outlet/);
    expect(() => assessFlowBudget({ density: 1000, sections: [{ role: "inlet", samples: [{ area: -1, pressure: 0, normalVelocity: 1 }] }, { role: "outlet", samples: [{ area: 1, pressure: 0, normalVelocity: 1 }] }] })).toThrow(/area/);
    expect(() => assessFlowBudget({
      density: 1000,
      sections: [{ role: "inlet", samples: [{ area: 1, pressure: 0, normalVelocity: -1 }] }, { role: "outlet", samples: [{ area: 1, pressure: 0, normalVelocity: 1 }] }],
      pipe: { length: 1, diameter: 0.1 },
    })).toThrow(/dynamicViscosity is required/);
    const tool = flowBudgetTool();
    expect(tool.name).toBe("app__run_flow_budget");
    const result = await tool.invoke({
      density: 1000,
      sections: [{ role: "inlet", samples: [{ area: 1, pressure: 10, normalVelocity: -1 }] }, { role: "outlet", samples: [{ area: 1, pressure: 0, normalVelocity: 1 }] }],
    }) as { summary: { inletFlowM3PerS: number } };
    expect(result.summary.inletFlowM3PerS).toBe(1);
  });
});
