/**
 * Hydraulic pressure-loss and pumping-power budget over declared inlet/outlet
 * sections (pure, Electron-free).
 *
 * Each section sample carries an area, static pressure, signed outward-normal
 * velocity, optional elevation and optional velocity magnitude. The tool
 * reports signed flow, area-weighted pressure, mass-flow-weighted static/
 * kinetic/elevation/total pressures, separates the three contributions in the
 * inlet-to-outlet total-pressure drop, computes pumping power and optionally
 * compares a circular-pipe case with Hagen-Poiseuille at its Reynolds number.
 * Reversed flow and near-zero net flux are exposed instead of hidden in a
 * normalized number.
 */
import type { AppTool } from "../chat/appTools";

export interface FlowSample {
  area: number;
  pressure: number;
  /** Signed along the section's outward normal (negative at an inlet, positive at an outlet in the usual convention). */
  normalVelocity: number;
  elevation?: number;
  /** Velocity magnitude for kinetic pressure; defaults to |normalVelocity|. */
  speed?: number;
}

export interface FlowSection {
  name?: string;
  role: "inlet" | "outlet";
  samples: FlowSample[];
}

export interface FlowBudgetOptions {
  density: number;
  dynamicViscosity?: number;
  gravity?: number;
  sections: FlowSection[];
  pipe?: { length: number; diameter: number };
  /** Relative to absolute section flux; default 1e-9. */
  nearZeroFluxTolerance?: number;
  /** Maximum |outlet - inlet| / max(|outlet|, |inlet|) percent before a finding; default 1. */
  fluxTolerancePercent?: number;
}

export interface SectionSummary {
  name: string;
  role: "inlet" | "outlet";
  sampleCount: number;
  areaM2: number;
  signedOutwardFlowM3PerS: number;
  flowRateM3PerS: number;
  massFlowKgPerS: number;
  referenceVelocityMPerS: number;
  areaWeightedPressurePa: number;
  flowWeightedStaticPressurePa: number | null;
  flowWeightedKineticPressurePa: number | null;
  flowWeightedElevationPressurePa: number | null;
  flowWeightedTotalPressurePa: number | null;
  reversed: boolean;
  reversedSamples: number;
  reversedAreaFraction: number;
  nearZeroFlux: boolean;
  reasons: string[];
}

export interface PressureBudget {
  inletFlowWeightedStaticPressurePa: number;
  outletFlowWeightedStaticPressurePa: number;
  inletFlowWeightedKineticPressurePa: number;
  outletFlowWeightedKineticPressurePa: number;
  inletFlowWeightedElevationPressurePa: number;
  outletFlowWeightedElevationPressurePa: number;
  inletFlowWeightedTotalPressurePa: number;
  outletFlowWeightedTotalPressurePa: number;
  totalPressureDropPa: number;
  staticComponentPa: number;
  kineticComponentPa: number;
  elevationComponentPa: number;
  identityResidualPa: number;
}

export interface PipeCheck {
  lengthM: number;
  diameterM: number;
  pipeAreaM2: number;
  referenceVelocityMPerS: number;
  reynolds: number;
  laminarLimit: 2300;
  laminar: boolean;
  analyticPressureDropPa: number;
  measuredPressureDropPa: number | null;
  relativeErrorPercent: number | null;
  unavailableReason?: string;
  formula: string;
}

export interface FlowBudget {
  version: 1;
  densityKgPerM3: number;
  dynamicViscosityPaS?: number;
  gravityMPerS2: number;
  sections: SectionSummary[];
  summary: {
    inletAreaM2: number;
    outletAreaM2: number;
    inletFlowM3PerS: number;
    outletFlowM3PerS: number;
    inletMassFlowKgPerS: number;
    outletMassFlowKgPerS: number;
    throughputFlowM3PerS: number;
    absoluteSectionFluxM3PerS: number;
    netOutwardFluxM3PerS: number;
    fluxImbalancePercent: number | null;
    nearZeroNetFlux: boolean;
    reversed: boolean;
  };
  pressureBudget: PressureBudget | null;
  pressureBudgetUnavailableReason?: string;
  pumpingPowerW: number | null;
  pumpingPowerReason?: string;
  pipeCheck: PipeCheck | null;
  pipeCheckUnavailableReason?: string;
  formula: string;
  assumptions: string[];
  exclusions: string[];
  findings: string[];
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const projected = (value: number): number => Number(value.toPrecision(12));

interface ParsedSection { name: string; role: "inlet" | "outlet"; samples: Array<{ area: number; pressure: number; normalVelocity: number; elevation: number; speed: number }> }

function parseSections(raw: unknown): ParsedSection[] {
  if (!Array.isArray(raw) || raw.length < 1) throw new Error("sections needs at least one inlet or outlet section.");
  if (raw.length > 50) throw new Error("sections is limited to 50 sections.");
  const names = new Set<string>();
  const parsed = raw.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`sections[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    if (row.role !== "inlet" && row.role !== "outlet") throw new Error(`sections[${index}].role must be inlet or outlet.`);
    const name = row.name === undefined ? `${row.role}-${index + 1}` : typeof row.name === "string" && row.name.trim() ? row.name.trim() : "";
    if (!name || name.length > 120) throw new Error(`sections[${index}].name must be a non-empty string of at most 120 characters when given.`);
    if (names.has(name)) throw new Error(`Duplicate section name "${name}".`);
    names.add(name);
    if (!Array.isArray(row.samples) || row.samples.length < 1) throw new Error(`sections[${index}].samples needs at least one sample.`);
    if (row.samples.length > 100000) throw new Error(`sections[${index}].samples is limited to 100000 samples.`);
    const samples = row.samples.map((sample, sampleIndex) => {
      if (!sample || typeof sample !== "object" || Array.isArray(sample)) throw new Error(`sections[${index}].samples[${sampleIndex}] must be an object.`);
      const s = sample as Record<string, unknown>;
      if (!positive(s.area)) throw new Error(`sections[${index}].samples[${sampleIndex}].area must be a positive finite number.`);
      if (!finite(s.pressure)) throw new Error(`sections[${index}].samples[${sampleIndex}].pressure must be a finite number.`);
      if (!finite(s.normalVelocity)) throw new Error(`sections[${index}].samples[${sampleIndex}].normalVelocity must be a finite number.`);
      if (s.elevation !== undefined && !finite(s.elevation)) throw new Error(`sections[${index}].samples[${sampleIndex}].elevation must be a finite number when given.`);
      if (s.speed !== undefined && !nonNegative(s.speed)) throw new Error(`sections[${index}].samples[${sampleIndex}].speed must be a non-negative finite number when given.`);
      return {
        area: s.area,
        pressure: s.pressure,
        normalVelocity: s.normalVelocity,
        elevation: s.elevation === undefined ? 0 : s.elevation,
        speed: s.speed === undefined ? Math.abs(s.normalVelocity) : s.speed,
      };
    });
    return { name, role: row.role as "inlet" | "outlet", samples };
  });
  if (!parsed.some(section => section.role === "inlet")) throw new Error("At least one inlet section is required.");
  if (!parsed.some(section => section.role === "outlet")) throw new Error("At least one outlet section is required.");
  return parsed;
}

function summarizeSamples(role: "inlet" | "outlet", samples: ParsedSection["samples"], density: number, gravity: number, nearZeroTolerance: number) {
  let areaM2 = 0, outwardFlow = 0, absFlux = 0, areaPressure = 0;
  let directedSum = 0, weightSum = 0, staticWeighted = 0, kineticWeighted = 0, elevationWeighted = 0, totalWeighted = 0;
  let reversedSamples = 0, reversedArea = 0;
  for (const sample of samples) {
    const directed = role === "inlet" ? -sample.normalVelocity : sample.normalVelocity;
    areaM2 += sample.area;
    outwardFlow += sample.area * sample.normalVelocity;
    directedSum += sample.area * directed;
    absFlux += sample.area * Math.abs(directed);
    areaPressure += sample.area * sample.pressure;
    if (directed < 0) { reversedSamples++; reversedArea += sample.area; }
    const weight = density * sample.area * directed;
    const kinetic = 0.5 * density * sample.speed * sample.speed;
    const elevation = density * gravity * sample.elevation;
    weightSum += weight;
    staticWeighted += weight * sample.pressure;
    kineticWeighted += weight * kinetic;
    elevationWeighted += weight * elevation;
    totalWeighted += weight * (sample.pressure + kinetic + elevation);
  }
  const flowRate = directedSum;
  const nearZero = absFlux === 0 || Math.abs(flowRate) <= nearZeroTolerance * absFlux;
  const reasons: string[] = [];
  let flowWeightedStatic: number | null = null, flowWeightedKinetic: number | null = null, flowWeightedElevation: number | null = null, flowWeightedTotal: number | null = null;
  if (nearZero) {
    reasons.push("Signed flow is near zero, so mass-flow-weighted pressures are undefined.");
  } else if (weightSum === 0 || Math.abs(flowRate) <= nearZeroTolerance * Math.max(absFlux, Number.MIN_VALUE)) {
    reasons.push("Signed mass-flow weights cancel, so mass-flow-weighted pressures are undefined.");
  } else {
    flowWeightedStatic = staticWeighted / weightSum;
    flowWeightedKinetic = kineticWeighted / weightSum;
    flowWeightedElevation = elevationWeighted / weightSum;
    flowWeightedTotal = totalWeighted / weightSum;
  }
  return {
    areaM2, outwardFlow, flowRate, absFlux, areaPressure,
    referenceVelocity: areaM2 > 0 ? flowRate / areaM2 : 0,
    reversedSamples, reversed: reversedSamples > 0, reversedAreaFraction: areaM2 > 0 ? reversedArea / areaM2 : 0,
    nearZero, reasons,
    flowWeightedStatic, flowWeightedKinetic, flowWeightedElevation, flowWeightedTotal,
  };
}

export function assessFlowBudget(options: FlowBudgetOptions): FlowBudget {
  if (!options || typeof options !== "object") throw new Error("options must be an object.");
  if (!positive(options.density)) throw new Error("density must be a positive finite number (kg/m^3).");
  if (options.dynamicViscosity !== undefined && !positive(options.dynamicViscosity)) throw new Error("dynamicViscosity must be a positive finite number (Pa*s) when given.");
  const gravity = options.gravity ?? 9.80665;
  if (!nonNegative(gravity)) throw new Error("gravity must be a non-negative finite number (m/s^2).");
  const nearZeroTolerance = options.nearZeroFluxTolerance ?? 1e-9;
  if (!nonNegative(nearZeroTolerance)) throw new Error("nearZeroFluxTolerance must be a non-negative finite number.");
  const fluxTolerancePercent = options.fluxTolerancePercent ?? 1;
  if (!nonNegative(fluxTolerancePercent)) throw new Error("fluxTolerancePercent must be a non-negative finite number.");
  const sections = parseSections(options.sections);

  const findings: string[] = [];
  const summaries: SectionSummary[] = sections.map(section => {
    const stats = summarizeSamples(section.role, section.samples, options.density, gravity, nearZeroTolerance);
    if (stats.reversed) findings.push(`Section "${section.name}" has reversed flow in ${stats.reversedSamples} sample(s) (${(stats.reversedAreaFraction * 100).toPrecision(4)}% of area).`);
    if (stats.nearZero) findings.push(`Section "${section.name}" has near-zero signed flow (${stats.flowRate.toPrecision(5)} m^3/s).`);
    return {
      name: section.name, role: section.role, sampleCount: section.samples.length,
      areaM2: projected(stats.areaM2),
      signedOutwardFlowM3PerS: projected(stats.outwardFlow),
      flowRateM3PerS: projected(stats.flowRate),
      massFlowKgPerS: projected(options.density * stats.flowRate),
      referenceVelocityMPerS: projected(stats.referenceVelocity),
      areaWeightedPressurePa: projected(stats.areaPressure / stats.areaM2),
      flowWeightedStaticPressurePa: stats.flowWeightedStatic === null ? null : projected(stats.flowWeightedStatic),
      flowWeightedKineticPressurePa: stats.flowWeightedKinetic === null ? null : projected(stats.flowWeightedKinetic),
      flowWeightedElevationPressurePa: stats.flowWeightedElevation === null ? null : projected(stats.flowWeightedElevation),
      flowWeightedTotalPressurePa: stats.flowWeightedTotal === null ? null : projected(stats.flowWeightedTotal),
      reversed: stats.reversed, reversedSamples: stats.reversedSamples,
      reversedAreaFraction: projected(stats.reversedAreaFraction),
      nearZeroFlux: stats.nearZero, reasons: stats.reasons,
    };
  });

  const inletSamples = sections.filter(section => section.role === "inlet").flatMap(section => section.samples);
  const outletSamples = sections.filter(section => section.role === "outlet").flatMap(section => section.samples);
  const inlet = summarizeSamples("inlet", inletSamples, options.density, gravity, nearZeroTolerance);
  const outlet = summarizeSamples("outlet", outletSamples, options.density, gravity, nearZeroTolerance);
  const absoluteFlux = inlet.absFlux + outlet.absFlux;
  const throughput = (inlet.flowRate + outlet.flowRate) / 2;
  const netOutward = outlet.flowRate - inlet.flowRate;
  const scale = Math.max(Math.abs(inlet.flowRate), Math.abs(outlet.flowRate));
  const fluxImbalancePercent = scale > 0 ? (Math.abs(netOutward) / scale) * 100 : null;
  const nearZeroNetFlux = absoluteFlux === 0 || Math.abs(throughput) <= nearZeroTolerance * absoluteFlux;
  const reversed = inlet.reversed || outlet.reversed;
  if (reversed && !summaries.some(summary => summary.reversed)) findings.push("One or more inlet/outlet samples flow opposite the declared section direction.");
  if (nearZeroNetFlux) findings.push(`Net through-flow is near zero (throughput ${throughput.toPrecision(5)} m^3/s against absolute section flux ${absoluteFlux.toPrecision(5)} m^3/s).`);
  if (fluxImbalancePercent !== null && fluxImbalancePercent > fluxTolerancePercent) findings.push(`Inlet and outlet flows differ by ${fluxImbalancePercent.toPrecision(4)}% (tolerance ${fluxTolerancePercent}%).`);
  if (fluxImbalancePercent === null) findings.push("Flux imbalance percent is undefined because both inlet and outlet flow rates are zero.");

  let pressureBudget: PressureBudget | null = null;
  let pressureBudgetUnavailableReason: string | undefined;
  const missingWeighted = inlet.flowWeightedTotal === null || outlet.flowWeightedTotal === null;
  if (missingWeighted) {
    pressureBudgetUnavailableReason = "Mass-flow-weighted inlet or outlet total pressure is unavailable (near-zero or cancelling signed flow).";
  } else {
    const staticComponent = inlet.flowWeightedStatic! - outlet.flowWeightedStatic!;
    const kineticComponent = inlet.flowWeightedKinetic! - outlet.flowWeightedKinetic!;
    const elevationComponent = inlet.flowWeightedElevation! - outlet.flowWeightedElevation!;
    const totalDrop = inlet.flowWeightedTotal! - outlet.flowWeightedTotal!;
    pressureBudget = {
      inletFlowWeightedStaticPressurePa: projected(inlet.flowWeightedStatic!),
      outletFlowWeightedStaticPressurePa: projected(outlet.flowWeightedStatic!),
      inletFlowWeightedKineticPressurePa: projected(inlet.flowWeightedKinetic!),
      outletFlowWeightedKineticPressurePa: projected(outlet.flowWeightedKinetic!),
      inletFlowWeightedElevationPressurePa: projected(inlet.flowWeightedElevation!),
      outletFlowWeightedElevationPressurePa: projected(outlet.flowWeightedElevation!),
      inletFlowWeightedTotalPressurePa: projected(inlet.flowWeightedTotal!),
      outletFlowWeightedTotalPressurePa: projected(outlet.flowWeightedTotal!),
      totalPressureDropPa: projected(totalDrop),
      staticComponentPa: projected(staticComponent),
      kineticComponentPa: projected(kineticComponent),
      elevationComponentPa: projected(elevationComponent),
      identityResidualPa: projected(totalDrop - (staticComponent + kineticComponent + elevationComponent)),
    };
  }

  let pumpingPowerW: number | null = null;
  let pumpingPowerReason: string | undefined;
  if (nearZeroNetFlux) pumpingPowerReason = "Net through-flow is near zero; pumping power is undefined rather than a tiny arbitrary number.";
  else if (!pressureBudget) pumpingPowerReason = pressureBudgetUnavailableReason ?? "Total pressure drop is unavailable.";
  else if (throughput <= 0) pumpingPowerReason = "Mean through-flow is not positive; no pump input power is computed for reversed net flow.";
  else pumpingPowerW = projected(throughput * pressureBudget.totalPressureDropPa);

  let pipeCheck: PipeCheck | null = null;
  let pipeCheckUnavailableReason: string | undefined;
  if (options.pipe !== undefined) {
    if (!options.pipe || typeof options.pipe !== "object" || Array.isArray(options.pipe)) throw new Error("pipe must be {length, diameter}.");
    const lengthM = options.pipe.length, diameterM = options.pipe.diameter;
    if (!positive(lengthM) || !positive(diameterM)) throw new Error("pipe.length and pipe.diameter must be positive finite numbers (m).");
    if (options.dynamicViscosity === undefined) throw new Error("dynamicViscosity is required when pipe geometry is supplied for the Hagen-Poiseuille/Reynolds check.");
    const mu = options.dynamicViscosity;
    const pipeArea = Math.PI * diameterM * diameterM / 4;
    const referenceVelocity = throughput / pipeArea;
    const reynolds = options.density * Math.abs(referenceVelocity) * diameterM / mu;
    const laminar = reynolds > 0 && reynolds <= 2300;
    const analytic = 128 * mu * lengthM * throughput / (Math.PI * Math.pow(diameterM, 4));
    let relativeError: number | null = null;
    let unavailableReason: string | undefined;
    if (nearZeroNetFlux) unavailableReason = "Net through-flow is near zero; Hagen-Poiseuille comparison is undefined.";
    else if (throughput <= 0) unavailableReason = "Net through-flow is not positive; Hagen-Poiseuille comparison is undefined.";
    else if (!laminar) {
      unavailableReason = `Reynolds number ${reynolds.toPrecision(5)} exceeds the laminar limit 2300; Hagen-Poiseuille comparison is withheld.`;
      findings.push(unavailableReason);
    } else if (!pressureBudget) unavailableReason = pressureBudgetUnavailableReason ?? "Measured total pressure drop is unavailable.";
    else if (analytic <= 0) unavailableReason = "Hagen-Poiseuille pressure drop is not positive; relative error is undefined.";
    else relativeError = ((pressureBudget.totalPressureDropPa - analytic) / analytic) * 100;
    if (unavailableReason) pipeCheckUnavailableReason = unavailableReason;
    pipeCheck = {
      lengthM, diameterM, pipeAreaM2: projected(pipeArea),
      referenceVelocityMPerS: projected(referenceVelocity),
      reynolds: projected(reynolds), laminarLimit: 2300, laminar,
      analyticPressureDropPa: projected(analytic),
      measuredPressureDropPa: pressureBudget ? pressureBudget.totalPressureDropPa : null,
      relativeErrorPercent: relativeError === null ? null : projected(relativeError),
      ...(unavailableReason ? { unavailableReason } : {}),
      formula: "U = Q / (pi * D^2 / 4); Re = rho * |U| * D / mu; laminar when 0 < Re <= 2300; Hagen-Poiseuille dP = 128 * mu * L * Q / (pi * D^4); relative error = (measured total pressure drop - analytic dP) / analytic dP * 100.",
    };
  }

  return {
    version: 1,
    densityKgPerM3: options.density,
    ...(options.dynamicViscosity !== undefined ? { dynamicViscosityPaS: options.dynamicViscosity } : {}),
    gravityMPerS2: gravity,
    sections: summaries,
    summary: {
      inletAreaM2: projected(inlet.areaM2),
      outletAreaM2: projected(outlet.areaM2),
      inletFlowM3PerS: projected(inlet.flowRate),
      outletFlowM3PerS: projected(outlet.flowRate),
      inletMassFlowKgPerS: projected(options.density * inlet.flowRate),
      outletMassFlowKgPerS: projected(options.density * outlet.flowRate),
      throughputFlowM3PerS: projected(throughput),
      absoluteSectionFluxM3PerS: projected(absoluteFlux),
      netOutwardFluxM3PerS: projected(netOutward),
      fluxImbalancePercent: fluxImbalancePercent === null ? null : projected(fluxImbalancePercent),
      nearZeroNetFlux,
      reversed,
    },
    pressureBudget,
    ...(pressureBudgetUnavailableReason ? { pressureBudgetUnavailableReason } : {}),
    pumpingPowerW,
    ...(pumpingPowerReason ? { pumpingPowerReason } : {}),
    pipeCheck,
    ...(pipeCheckUnavailableReason ? { pipeCheckUnavailableReason } : {}),
    formula: "For each sample directedVelocity = -normalVelocity at an inlet and +normalVelocity at an outlet (outward-normal positive convention); section flow Q = sum(area * directedVelocity); area-weighted pressure = sum(area * p) / sum(area); total pressure p_t = p + 0.5 * rho * speed^2 + rho * g * z; mass-flow-weighted values use w = rho * area * directedVelocity (undefined when signed flow is near zero); inlet-to-outlet total pressure drop = inlet p_t - outlet p_t = staticComponent + kineticComponent + elevationComponent where each component is the inlet-weighted value minus the outlet-weighted value; pumping power P = Q_mean * totalPressureDrop, with Q_mean = (Q_inlet + Q_outlet) / 2; flux imbalance = |Q_outlet - Q_inlet| / max(|Q_outlet|, |Q_inlet|) * 100.",
    assumptions: [
      "Sample velocities are signed along each section's declared outward normal: an inlet normally has negative normalVelocity (inward) and an outlet positive (outward).",
      "Density is constant and incompressible across both sections; pressure is static (gauge or absolute, consistent between sections) and elevation uses the same datum everywhere.",
      "Kinetic pressure uses the supplied speed magnitude, defaulting to |normalVelocity| when speed is omitted; tangential velocity contributes only through an explicit speed.",
      "Throughput is the mean of signed inlet and outlet flow; reversed sections and a mismatch above fluxTolerancePercent are reported findings, not silently averaged away.",
      "Hagen-Poiseuille comparison assumes fully developed laminar flow in a circular pipe, uses the declared diameter and mean throughput velocity, and is withheld above Re 2300.",
      "Pumping power is hydraulic fluid power Q * total pressure drop without pump or motor efficiency; a negative value means hydraulic power available rather than consumed.",
    ],
    exclusions: [
      "No density, viscosity, pipe length, diameter, area, elevation datum or speed is inferred when absent.",
      "No profile integral or field extraction is performed; section samples and areas must be supplied explicitly.",
      "No turbulence model, minor losses, entrance effects or compressibility correction is applied beyond the stated laminar circular-pipe check.",
    ],
    findings,
  };
}

export function flowBudgetTool(): AppTool {
  return {
    name: "app__run_flow_budget",
    description:
      "Read-only hydraulic budget over declared inlet/outlet sections: samples area, static pressure, signed outward-normal normalVelocity (negative at an inlet, positive at an outlet in the usual convention), optional elevation and optional speed. Reports each section's signed flow, mass flow, area-weighted pressure, flow-weighted static/kinetic/elevation/total pressure, reversed-flow area and near-zero flux; aggregates inlet/outlet throughput, flux imbalance, pressure drop split into static/kinetic/elevation contributions (identity preserved), and pumping power P = Q_mean * totalPressureDrop. Optional circular pipe {length, diameter} with density and dynamicViscosity computes reference velocity, Reynolds number and laminar Hagen-Poiseuille pressure drop with relative error (withheld above Re 2300 or near-zero flux). Returns formula, assumptions, exclusions and findings; never writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["density", "sections"],
      properties: {
        density: { type: "number", exclusiveMinimum: 0, description: "Constant fluid density in kg/m^3." },
        dynamicViscosity: { type: "number", exclusiveMinimum: 0, description: "Dynamic viscosity in Pa*s; required with pipe." },
        gravity: { type: "number", minimum: 0, description: "Gravity magnitude in m/s^2; default 9.80665." },
        sections: {
          type: "array", minItems: 1, maxItems: 50,
          items: {
            type: "object", additionalProperties: false, required: ["role", "samples"],
            properties: {
              name: { type: "string", minLength: 1 },
              role: { type: "string", enum: ["inlet", "outlet"] },
              samples: {
                type: "array", minItems: 1, maxItems: 100000,
                items: {
                  type: "object", additionalProperties: false, required: ["area", "pressure", "normalVelocity"],
                  properties: {
                    area: { type: "number", exclusiveMinimum: 0, description: "Sample area in m^2." },
                    pressure: { type: "number", description: "Static pressure in Pa." },
                    normalVelocity: { type: "number", description: "Signed velocity along the section's outward normal in m/s." },
                    elevation: { type: "number", description: "Elevation z in m; default 0." },
                    speed: { type: "number", minimum: 0, description: "Velocity magnitude in m/s; default |normalVelocity|." },
                  },
                },
              },
            },
          },
        },
        pipe: {
          type: "object", additionalProperties: false, required: ["length", "diameter"],
          properties: { length: { type: "number", exclusiveMinimum: 0, description: "Pipe length in m." }, diameter: { type: "number", exclusiveMinimum: 0, description: "Circular pipe diameter in m." } },
        },
        nearZeroFluxTolerance: { type: "number", minimum: 0, description: "Relative near-zero tolerance against absolute section flux; default 1e-9." },
        fluxTolerancePercent: { type: "number", minimum: 0, description: "Inlet/outlet flux imbalance warning threshold in percent; default 1." },
      },
    },
    invoke: async (args) => assessFlowBudget(args as unknown as FlowBudgetOptions),
  };
}
