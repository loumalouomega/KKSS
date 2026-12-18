import { describe, expect, it } from "vitest";
import { assessThermalBudget, thermalBudgetTool } from "../app/main/services/workflows/thermalBudget";

describe("thermal energy budgets, hotspots and resistance networks", () => {
  it("balances steady and transient energy terms by region and mechanism with signs, areas and fluxes", () => {
    const steady = assessThermalBudget({
      terms: [
        { label: "generation", region: "core", mechanism: "generation", heatRateW: 100, areaM2: 0.01 },
        { label: "convection out", region: "surface", mechanism: "convection", heatRateW: -80, areaM2: 0.02 },
        { label: "storage", region: "core", mechanism: "storage", heatRateW: 20, areaM2: 0.01 },
      ],
    });
    expect(steady.balance).toMatchObject({
      status: "balanced", residualW: 0, sourceAndTransferSumW: 20, storageRateW: 20, totalAbsoluteHeatRateW: 200,
    });
    expect(steady.balance!.byMechanism).toEqual({ generation: 100, storage: 20, conduction: 0, convection: -80, contact: 0, other: 0 });
    expect(steady.balance!.byRegion).toEqual([
      { region: "core", generationW: 100, storageW: 20, conductionW: 0, convectionW: 0, contactW: 0, otherW: 0, residualContributionW: 80 },
      { region: "surface", generationW: 0, storageW: 0, conductionW: 0, convectionW: -80, contactW: 0, otherW: 0, residualContributionW: -80 },
    ]);
    expect(steady.balance!.terms).toMatchObject([
      { label: "generation", sign: 1, heatRateW: 100, areaM2: 0.01, heatFluxWPerM2: 10000 },
      { label: "convection out", sign: -1, heatRateW: -80, areaM2: 0.02, heatFluxWPerM2: -4000 },
      { label: "storage", sign: 1, heatRateW: 20, areaM2: 0.01, heatFluxWPerM2: 2000 },
    ]);

    const cooling = assessThermalBudget({
      terms: [
        { label: "contact", region: "interface", mechanism: "contact", heatRateW: 50, areaM2: 0.5, deltaTK: 2 },
        { label: "conduction out", region: "wall", mechanism: "conduction", heatRateW: -50 },
        { label: "cooling", region: "core", mechanism: "storage", heatRateW: -80 },
        { label: "convection out", region: "wall", mechanism: "convection", heatRateW: -80 },
      ],
    });
    // Same bare balance as the steady example would be 0 - 0? contact+conduction+convection = -80, storage = -80 -> residual 0.
    expect(cooling.balance).toMatchObject({ status: "balanced", residualW: 0 });
    expect(cooling.balance!.terms[0]).toMatchObject({
      label: "contact", sign: 1, areaM2: 0.5, heatFluxWPerM2: 100, deltaTK: 2,
      thermalResistanceKPerW: 0.04, arealResistanceM2KPerW: 0.02,
    });
    expect(cooling.findings.join(" ")).toMatch(/Contact term "contact" in interface: jump 2 K at 50 W over 0.5 m\^2/);

    const imbalanced = assessThermalBudget({
      terms: [
        { label: "gen", mechanism: "generation", heatRateW: 100 },
        { label: "out", mechanism: "convection", heatRateW: -70 },
        { label: "store", mechanism: "storage", heatRateW: 20 },
      ],
    });
    expect(imbalanced.balance).toMatchObject({ status: "imbalanced", residualW: 10 });
    expect(imbalanced.findings.join(" ")).toMatch(/Thermal balance residual is 10/);
  });

  it("compares a two-layer wall analytic resistance network with and without interface resistance", () => {
    const base = assessThermalBudget({
      temperatureUnit: "C",
      resistanceNetwork: {
        layers: [
          { thicknessM: 0.1, conductivityWPerMK: 10, areaM2: 2 },
          { thicknessM: 0.05, conductivityWPerMK: 20, areaM2: 2 },
        ],
        heatRateW: 100,
        startTemperature: 350,
      },
    });
    expect(base.resistance).toMatchObject({
      unit: "C", totalResistanceKPerW: 0.00625, layerResistanceKPerW: 0.00625, interfaceResistanceKPerW: 0, totalDropK: 0.625, startTemperature: 350, endTemperature: 349.375,
    });
    expect(base.resistance!.layers).toHaveLength(2);
    expect(base.resistance!.layers[0].resistanceKPerW).toBeCloseTo(0.005, 12);
    expect(base.resistance!.layers[0].dropK).toBeCloseTo(0.5, 12);
    expect(base.resistance!.layers[0].endTemperature).toBeCloseTo(349.5, 12);
    expect(base.resistance!.layers[1].resistanceKPerW).toBeCloseTo(0.00125, 12);
    expect(base.resistance!.layers[1].dropK).toBeCloseTo(0.125, 12);
    expect(base.resistance!.layers[1].endTemperature).toBeCloseTo(349.375, 9);
    expect(base.resistance!.interfaces).toEqual([]);

    const withInterface = assessThermalBudget({
      temperatureUnit: "C",
      resistanceNetwork: {
        layers: [
          { name: "insulation", thicknessM: 0.1, conductivityWPerMK: 10, areaM2: 2 },
          { name: "substrate", thicknessM: 0.05, conductivityWPerMK: 20, areaM2: 2 },
        ],
        interfaceResistanceKPerW: 0.001,
        heatRateW: 100,
        startTemperature: 350,
      },
    });
    expect(withInterface.resistance).toMatchObject({
      totalResistanceKPerW: 0.00725, layerResistanceKPerW: 0.00625, interfaceResistanceKPerW: 0.001, totalDropK: 0.725, endTemperature: 349.275,
    });
    expect(withInterface.resistance!.interfaces).toHaveLength(1);
    expect(withInterface.resistance!.interfaces[0]).toMatchObject({ name: "interface-1", afterLayer: 1, resistanceKPerW: 0.001, dropK: 0.1 });
    expect(withInterface.resistance!.interfaces[0].sharePercent).toBeCloseTo((0.001 / 0.00725) * 100, 8);
    expect(withInterface.resistance!.layers[0].endTemperature).toBeCloseTo(349.5, 9);
    expect(withInterface.resistance!.interfaces[0].endTemperature).toBeCloseTo(349.4, 9);
    expect(withInterface.resistance!.layers[1].endTemperature).toBeCloseTo(349.275, 9);
    expect(withInterface.findings.join(" ")).toMatch(/Interface resistance contributes/);
  });

  it("tracks peak location and time above a limit with linear interpolation and strict equality handling", () => {
    const result = assessThermalBudget({
      temperatureUnit: "C",
      limitTemperature: 360,
      histories: [
        { name: "core", region: "core", location: [0, 0, 0], samples: [
          { time: 0, temperature: 300 }, { time: 1, temperature: 350 }, { time: 2, temperature: 400 }, { time: 3, temperature: 350 }, { time: 4, temperature: 300 },
        ] },
        { name: "surface", region: "surface", location: [0, 1, 0], samples: [
          { time: 0, temperature: 300 }, { time: 1, temperature: 330 }, { time: 2, temperature: 340 }, { time: 3, temperature: 330 }, { time: 4, temperature: 300 },
        ] },
      ],
    });
    expect(result.temperatures).toMatchObject({
      unit: "C",
      hotspot: { name: "core", region: "core", location: [0, 0, 0], temperature: 400, time: 2 },
      limit: { value: 360, unit: "C", exceeded: true, exceededHistories: ["core"] },
    });
    const core = result.temperatures!.histories.find(history => history.name === "core")!;
    expect(core.peak).toEqual({ temperature: 400, time: 2 });
    expect(core.aboveLimit).toMatchObject({
      exceeded: true, timeAboveLimitSeconds: 1.6, fractionOfWindow: 0.4, firstCrossingTime: 1.2,
      intervals: [{ from: 1.2, to: 2.8 }],
    });
    const surface = result.temperatures!.histories.find(history => history.name === "surface")!;
    expect(surface.aboveLimit).toMatchObject({ exceeded: false, timeAboveLimitSeconds: 0, fractionOfWindow: 0, firstCrossingTime: null, intervals: [] });
    expect(result.findings.join(" ")).toMatch(/Temperature limit 360 C exceeded by core/);

    const noLimit = assessThermalBudget({
      histories: [{ name: "single", samples: [{ time: 0, temperature: 300 }, { time: 1, temperature: 310 }] }],
    });
    expect(noLimit.temperatures!.limit).toBeNull();
    expect(noLimit.temperatures!.limitUnavailableReason).toMatch(/No limitTemperature/);
    expect(noLimit.temperatures!.histories[0].aboveLimit).toBeNull();
    expect(noLimit.temperatures!.hotspot).toMatchObject({ name: "single", temperature: 310, time: 1 });

    const equal = assessThermalBudget({
      limitTemperature: 400,
      histories: [{ name: "edge", samples: [{ time: 0, temperature: 400 }, { time: 1, temperature: 400 }] }],
    });
    expect(equal.temperatures!.histories[0].aboveLimit).toMatchObject({ exceeded: false, timeAboveLimitSeconds: 0, intervals: [] });
  });

  it("validates inputs and exposes the tool", async () => {
    expect(() => assessThermalBudget({})).toThrow(/at least one of terms/);
    expect(() => assessThermalBudget({ limitTemperature: 300 })).toThrow(/requires histories/);
    expect(() => assessThermalBudget({ terms: [{ label: "x", mechanism: "generation", heatRateW: 1, areaM2: 0 }] })).toThrow(/areaM2/);
    expect(() => assessThermalBudget({ histories: [{ samples: [{ time: 1, temperature: 1 }, { time: 1, temperature: 2 }] }] })).toThrow(/strictly increasing/);
    expect(() => assessThermalBudget({
      resistanceNetwork: {
        layers: [{ thicknessM: 0.1, conductivityWPerMK: 1, areaM2: 1 }, { thicknessM: 0.1, conductivityWPerMK: 1, areaM2: 1 }, { thicknessM: 0.1, conductivityWPerMK: 1, areaM2: 1 }],
        interfaceResistanceKPerW: 0.1, heatRateW: 1, startTemperature: 300,
      },
    })).toThrow(/two-layer wall shorthand/);
    expect(() => assessThermalBudget({
      resistanceNetwork: {
        layers: [{ thicknessM: 0.1, conductivityWPerMK: 1, areaM2: 1 }, { thicknessM: 0.1, conductivityWPerMK: 1, areaM2: 1 }],
        interfaces: [{ afterLayer: 2, resistanceKPerW: 0.1 }], heatRateW: 1, startTemperature: 300,
      },
    })).toThrow(/afterLayer/);
    const tool = thermalBudgetTool();
    expect(tool.name).toBe("app__run_thermal_budget");
    const result = await tool.invoke({
      terms: [{ label: "gen", mechanism: "generation", heatRateW: 10 }, { label: "out", mechanism: "convection", heatRateW: -10 }],
    }) as { balance: { status: string } };
    expect(result.balance.status).toBe("balanced");
  });
});
