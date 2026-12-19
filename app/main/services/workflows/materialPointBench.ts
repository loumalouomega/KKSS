/**
 * One-dimensional material point test bench (pure, Electron-free).
 *
 * Integrates explicit strain and optional temperature histories through a
 * small-strain 1D constitutive law: linear elastic, bilinear kinematic/isotropic
 * hardening (parameterized by the elastic modulus E, yield stress and post-yield
 * tangent modulus) or elastic-perfectly plastic (tangent 0). A radial return
 * update gives stress, plastic strain (also the permanent strain upon elastic
 * unloading), accumulated plastic strain, elastic energy and dissipated plastic
 * work; mechanical strain is total strain minus thermal strain
 * `alpha (T - T_ref)`. The result recovers the measured elastic slope,
 * post-yield tangent, yield stress, permanent strain and energy measures from
 * the history, returns curve series and a small inline SVG plot, and records
 * findings/assumptions/exclusions. Nothing is solved in a finite element or
 * written to disk.
 */
import type { AppTool } from "../chat/appTools";

export type MaterialPointLaw = "linear-elastic" | "bilinear-hardening" | "elastic-perfectly-plastic";
export type MaterialPointMode = "tension" | "compression" | "shear";
export interface MaterialPointHistoryPoint {
  strain: number;
  temperature?: number;
  time?: number;
}
export interface MaterialPointOptions {
  law: MaterialPointLaw;
  mode?: MaterialPointMode;
  E: number;
  yieldStress?: number;
  tangentModulus?: number;
  thermalExpansion?: number;
  referenceTemperature?: number;
  history: MaterialPointHistoryPoint[];
}
export interface MaterialPointStateRow {
  index: number;
  time: number | null;
  strain: number;
  temperature: number | null;
  thermalStrain: number;
  mechanicalStrain: number;
  stress: number;
  elasticStrain: number;
  plasticStrain: number;
  accumulatedPlasticStrain: number;
  elasticEnergy: number;
  dissipatedEnergy: number;
  totalWork: number;
  mechanicalWork: number;
  yielded: boolean;
}
export interface MaterialPointReport {
  version: 1;
  law: MaterialPointLaw;
  mode: MaterialPointMode;
  parameters: {
    E: number;
    tangentModulus: number;
    hardeningModulus: number | null;
    yieldStress: number | null;
    thermalExpansion: number | null;
    referenceTemperature: number;
  };
  measures: {
    elasticSlopeMeasured: number | null;
    elasticSlopeErrorPercent: number | null;
    elasticSlopeReason?: string;
    postYieldSlopeMeasured: number | null;
    postYieldSlopeReason?: string;
    yieldStressMeasured: number | null;
    yieldStressReason?: string;
    maxStress: number;
    minStress: number;
    maxAbsStress: number;
    finalStress: number;
    finalPlasticStrain: number;
    permanentStrain: number;
    maxPlasticStrain: number;
    accumulatedPlasticStrain: number;
    elasticEnergy: number;
    dissipatedEnergy: number;
    totalWork: number;
    mechanicalWork: number;
    energyBalanceResidual: number;
    maxTemperatureChange: number;
  };
  states: MaterialPointStateRow[];
  curves: {
    strain: number[];
    stress: number[];
    plasticStrain: number[];
    accumulatedPlasticStrain: number[];
    temperature: number[];
    thermalStrain: number[];
    dissipatedEnergy: number[];
    elasticEnergy: number[];
  };
  plotSvg: string;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const round = (value: number): number => Number(value.toPrecision(12));
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;

function parseHistory(raw: unknown): Array<{ strain: number; temperature?: number; time?: number }> {
  if (!Array.isArray(raw) || raw.length < 2) throw new Error("history needs at least two points.");
  if (raw.length > 10000) throw new Error("history is limited to 10000 points.");
  let previousTime: number | undefined;
  return raw.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`history[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    if (!finite(row.strain)) throw new Error(`history[${index}].strain must be a finite number.`);
    if (row.temperature !== undefined && !finite(row.temperature)) throw new Error(`history[${index}].temperature must be a finite number when given.`);
    if (row.time !== undefined) {
      if (!finite(row.time)) throw new Error(`history[${index}].time must be a finite number when given.`);
      if (previousTime !== undefined && !(row.time > previousTime)) throw new Error(`history times must be strictly increasing (index ${index}).`);
      previousTime = row.time;
    }
    return {
      strain: row.strain as number,
      ...(row.temperature !== undefined ? { temperature: row.temperature as number } : {}),
      ...(row.time !== undefined ? { time: row.time as number } : {}),
    };
  });
}

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

function renderMaterialPointSvg(states: MaterialPointStateRow[], title: string): string {
  const width = 780, height = 230, gap = 18, panelW = 236, top = 28, bottom = 30;
  const panels: Array<{ title: string; xs: number[]; ys: number[]; color: string; yLabel: string }> = [
    { title: "stress vs strain", xs: states.map(state => state.strain), ys: states.map(state => state.stress), color: "#1f6feb", yLabel: "stress" },
    { title: "plastic strain", xs: states.map(state => state.index), ys: states.map(state => state.plasticStrain), color: "#8250df", yLabel: "plastic strain" },
    { title: "dissipated energy", xs: states.map(state => state.index), ys: states.map(state => state.dissipatedEnergy), color: "#bf3989", yLabel: "dissipated energy" },
  ];
  const rendered = panels.map((panel, index) => {
    const x0 = gap + index * (panelW + gap), pad = 14;
    const minX = Math.min(...panel.xs), maxX = Math.max(...panel.xs);
    const minY = Math.min(...panel.ys, 0), maxY = Math.max(...panel.ys, 0);
    const spanX = maxX - minX || 1, spanY = maxY - minY || 1;
    const toX = (value: number): number => x0 + pad + ((value - minX) / spanX) * (panelW - pad * 2);
    const toY = (value: number): number => top + (height - top - bottom) - ((value - minY) / spanY) * (height - top - bottom - pad);
    const points = panel.xs.map((value, pointIndex) => `${round(toX(value))},${round(toY(panel.ys[pointIndex]))}`).join(" ");
    const zeroY = toY(0);
    return `<rect x="${x0}" y="4" width="${panelW}" height="${height - 8}" fill="none" stroke="#ddd"/>`
      + `<line x1="${x0 + pad}" y1="${zeroY}" x2="${x0 + panelW - pad}" y2="${zeroY}" stroke="#bbb"/>`
      + `<line x1="${x0 + pad}" y1="${top}" x2="${x0 + pad}" y2="${height - bottom}" stroke="#999"/>`
      + `<text x="${x0 + pad}" y="20" font-family="sans-serif" font-size="11" fill="#333">${escapeXml(panel.title)}</text>`
      + `<polyline points="${points}" fill="none" stroke="${panel.color}" stroke-width="2"/>`
      + `<text x="${x0 + pad}" y="${height - 10}" font-family="sans-serif" font-size="10" fill="#555">x [${round(minX)} … ${round(maxX)}]</text>`
      + `<text x="${x0 + panelW - pad - 54}" y="${top + 10}" font-family="sans-serif" font-size="10" fill="#555">${escapeXml(panel.yLabel)} [${round(minY)} … ${round(maxY)}]</text>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title)}"><rect width="${width}" height="${height}" fill="#fff"/>${rendered}</svg>`;
}

export function runMaterialPointBench(options: MaterialPointOptions): MaterialPointReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Material point arguments must be an object.");
  if (options.law !== "linear-elastic" && options.law !== "bilinear-hardening" && options.law !== "elastic-perfectly-plastic") {
    throw new Error("law must be linear-elastic, bilinear-hardening or elastic-perfectly-plastic.");
  }
  const mode = options.mode ?? "tension";
  if (mode !== "tension" && mode !== "compression" && mode !== "shear") throw new Error("mode must be tension, compression or shear.");
  if (!positive(options.E)) throw new Error("E must be a positive finite number.");
  const E = options.E;
  let yieldStress: number | null = null;
  let tangentModulus = 0;
  if (options.law === "linear-elastic") {
    if (options.yieldStress !== undefined || options.tangentModulus !== undefined) {
      throw new Error("linear-elastic does not take yieldStress or tangentModulus.");
    }
  } else if (options.law === "elastic-perfectly-plastic") {
    if (!positive(options.yieldStress)) throw new Error("yieldStress must be a positive finite number for an elastic-perfectly-plastic law.");
    yieldStress = options.yieldStress;
    if (options.tangentModulus !== undefined && options.tangentModulus !== 0) throw new Error("elastic-perfectly-plastic requires tangentModulus 0 or omitted.");
    tangentModulus = 0;
  } else {
    if (!positive(options.yieldStress)) throw new Error("yieldStress must be a positive finite number for a bilinear-hardening law.");
    if (!positive(options.tangentModulus) || options.tangentModulus >= E) throw new Error("bilinear-hardening requires a tangentModulus greater than 0 and less than E.");
    yieldStress = options.yieldStress;
    tangentModulus = options.tangentModulus;
  }
  const hardeningModulus = options.law === "linear-elastic" ? null
    : tangentModulus === 0 ? 0
    : (E * tangentModulus) / (E - tangentModulus);
  if (options.thermalExpansion !== undefined && !finite(options.thermalExpansion)) throw new Error("thermalExpansion must be a finite number when given.");
  const thermalExpansion = options.thermalExpansion ?? null;
  const referenceTemperature = options.referenceTemperature ?? 0;
  if (!finite(referenceTemperature)) throw new Error("referenceTemperature must be a finite number when given.");
  const history = parseHistory(options.history);
  const hasTemperature = history.some(point => point.temperature !== undefined);
  const findings: string[] = [];
  if (hasTemperature && thermalExpansion === null) {
    findings.push("A temperature history was supplied without thermalExpansion; temperature is reported but thermal strain is taken as zero.");
  }
  if (options.law !== "linear-elastic" && yieldStress === null) throw new Error("yieldStress is required for plastic laws.");

  let plasticStrain = 0;
  let accumulatedPlasticStrain = 0;
  let plasticWork = 0;
  let totalWork = 0;
  let mechanicalWork = 0;
  let previousPointStrain = 0;
  let previousThermalStrain = 0;
  let previousMechanicalStrain = 0;
  let previousStressState = 0;
  const yieldTol = yieldStress === null ? 0 : 1e-12 * Math.max(1, yieldStress);
  const states: MaterialPointStateRow[] = history.map((point, index) => {
    const temperature = point.temperature ?? referenceTemperature;
    const thermalStrain = thermalExpansion === null ? 0 : thermalExpansion * (temperature - referenceTemperature);
    const mechanicalStrain = point.strain - thermalStrain;
    let stress: number;
    let yieldedThisStep = false;
    if (options.law === "linear-elastic") {
      stress = E * (mechanicalStrain - plasticStrain);
    } else {
      const sigmaYield = yieldStress! + (hardeningModulus ?? 0) * accumulatedPlasticStrain;
      const trialStress = E * (mechanicalStrain - plasticStrain);
      const excess = Math.abs(trialStress) - sigmaYield;
      if (excess <= yieldTol) {
        stress = trialStress;
      } else {
        const sign = trialStress >= 0 ? 1 : -1;
        const deltaGamma = excess / (E + (hardeningModulus ?? 0));
        stress = trialStress - E * deltaGamma * sign;
        plasticStrain += deltaGamma * sign;
        accumulatedPlasticStrain += deltaGamma;
        plasticWork += 0.5 * (sigmaYield + Math.abs(stress)) * deltaGamma;
        yieldedThisStep = true;
      }
    }
    const totalDelta = point.strain - previousPointStrain;
    const mechanicalDelta = mechanicalStrain - previousMechanicalStrain;
    totalWork += 0.5 * (previousStressState + stress) * totalDelta;
    mechanicalWork += 0.5 * (previousStressState + stress) * mechanicalDelta;
    previousPointStrain = point.strain;
    previousThermalStrain = thermalStrain;
    previousMechanicalStrain = mechanicalStrain;
    previousStressState = stress;
    const elasticEnergy = (stress * stress) / (2 * E);
    return {
      index, time: point.time ?? null,
      strain: round(point.strain), temperature: point.temperature === undefined ? null : round(temperature),
      thermalStrain: round(thermalStrain), mechanicalStrain: round(mechanicalStrain),
      stress: round(stress), elasticStrain: round(stress / E),
      plasticStrain: round(plasticStrain), accumulatedPlasticStrain: round(accumulatedPlasticStrain),
      elasticEnergy: round(elasticEnergy), dissipatedEnergy: round(plasticWork),
      totalWork: round(totalWork), mechanicalWork: round(mechanicalWork),
      yielded: yieldedThisStep,
    };
  });

  // Measured initial elastic slope from points while no plastic strain exists.
  const elasticStates = states.filter(state => Math.abs(state.plasticStrain) <= 1e-15);
  let elasticSlopeMeasured: number | null = null;
  let elasticSlopeReason: string | undefined;
  if (elasticStates.length >= 2) {
    const first = elasticStates[0], second = elasticStates[1];
    const dx = second.mechanicalStrain - first.mechanicalStrain;
    if (Math.abs(dx) > 1e-15) elasticSlopeMeasured = round((second.stress - first.stress) / dx);
    else elasticSlopeReason = "First two elastic states have the same mechanical strain; elastic slope is undefined.";
  } else {
    elasticSlopeReason = "Fewer than two elastic states are available to measure the initial slope.";
  }
  if (elasticSlopeMeasured === null && elasticSlopeReason === undefined) elasticSlopeReason = "Elastic slope could not be measured.";
  const elasticSlopeErrorPercent = elasticSlopeMeasured === null ? null : round(((elasticSlopeMeasured - E) / E) * 100);

  // Measured post-yield tangent from consecutive points that both load
  // plastically in the same direction (mechanical strain and stress move
  // together after the first yield).
  let postYieldSlopeMeasured: number | null = null;
  let postYieldSlopeReason: string | undefined;
  if (options.law === "linear-elastic") postYieldSlopeReason = "Linear-elastic law has no post-yield branch.";
  else {
    const slopes: number[] = [];
    for (let i = 1; i < states.length; i++) {
      const previous = states[i - 1], current = states[i];
      const plasticDelta = current.plasticStrain - previous.plasticStrain;
      const dx = current.mechanicalStrain - previous.mechanicalStrain;
      if (Math.abs(plasticDelta) <= 1e-15 || Math.abs(dx) <= 1e-15) continue;
      // Plastic loading continuation: plastic flow and mechanical strain increments share a sign.
      if (Math.sign(plasticDelta) === Math.sign(dx)) slopes.push((current.stress - previous.stress) / dx);
    }
    if (slopes.length) {
      slopes.sort((a, b) => a - b);
      postYieldSlopeMeasured = round(slopes[Math.floor(slopes.length / 2)]);
    } else postYieldSlopeReason = "No plastic loading step between consecutive points is available to measure the post-yield tangent.";
  }
  let yieldStressMeasured: number | null = null;
  let yieldStressReason: string | undefined;
  if (options.law === "linear-elastic") yieldStressReason = "Linear-elastic law has no yield stress.";
  else {
    const preYield = states.filter(state => Math.abs(state.plasticStrain) <= 1e-15);
    if (preYield.length) yieldStressMeasured = round(Math.max(...preYield.map(state => Math.abs(state.stress))));
    else yieldStressReason = "History begins already yielded; no elastic state is available to measure yield stress.";
    if (yieldStressMeasured !== null && yieldStressMeasured < yieldTol) yieldStressMeasured = null;
    if (yieldStressMeasured === null && yieldStressReason === undefined) yieldStressReason = "Measured yield stress is zero; no pre-yield state recorded stress.";
  }

  const stresses = states.map(state => state.stress);
  const maxStress = Math.max(...stresses);
  const minStress = Math.min(...stresses);
  const maxAbsStress = Math.max(...stresses.map(value => Math.abs(value)));
  const finalState = states[states.length - 1];
  const maxPlasticStrain = Math.max(...states.map(state => Math.abs(state.plasticStrain)));
  const finalElasticEnergy = finalState.elasticEnergy;
  const energyBalanceResidual = mechanicalWork - finalElasticEnergy - plasticWork;
  if (maxPlasticStrain > 0 && options.law !== "linear-elastic") {
    findings.push(`Plastic deformation occurred (maximum |plastic strain| ${round(maxPlasticStrain)}); final plastic strain is ${round(finalState.plasticStrain)}.`);
  }
  if (Math.abs(energyBalanceResidual) > 1e-6 * Math.max(1, Math.abs(mechanicalWork), Math.abs(finalElasticEnergy), Math.abs(plasticWork))) {
    findings.push(`Mechanical work differs from elastic plus dissipated energy by ${round(energyBalanceResidual)}; trapezoidal work integration is approximate for coarse strain increments.`);
  }
  const maxTemperatureChange = Math.max(...history.map(point => Math.abs((point.temperature ?? referenceTemperature) - referenceTemperature)));
  if (maxTemperatureChange > 0) findings.push(`Temperature changed by up to ${round(maxTemperatureChange)}; thermal strain${thermalExpansion === null ? " is zero because thermalExpansion was omitted" : " is included as alpha (T - T_ref)"}.`);
  const title = `Material point ${options.law} stress-strain`;

  return {
    version: 1,
    law: options.law, mode,
    parameters: {
      E, tangentModulus: options.law === "linear-elastic" ? 0 : tangentModulus,
      hardeningModulus: hardeningModulus === null ? null : round(hardeningModulus),
      yieldStress: yieldStress === null ? null : round(yieldStress),
      thermalExpansion, referenceTemperature,
    },
    measures: {
      elasticSlopeMeasured, elasticSlopeErrorPercent: elasticSlopeErrorPercent === null ? null : round(elasticSlopeErrorPercent),
      ...(elasticSlopeReason ? { elasticSlopeReason } : {}),
      postYieldSlopeMeasured, ...(postYieldSlopeReason ? { postYieldSlopeReason } : {}),
      yieldStressMeasured, ...(yieldStressReason ? { yieldStressReason } : {}),
      maxStress: round(maxStress), minStress: round(minStress), maxAbsStress: round(maxAbsStress),
      finalStress: round(finalState.stress),
      finalPlasticStrain: round(finalState.plasticStrain),
      permanentStrain: round(finalState.plasticStrain),
      maxPlasticStrain: round(maxPlasticStrain),
      accumulatedPlasticStrain: round(finalState.accumulatedPlasticStrain),
      elasticEnergy: round(finalElasticEnergy),
      dissipatedEnergy: round(plasticWork),
      totalWork: round(totalWork),
      mechanicalWork: round(mechanicalWork),
      energyBalanceResidual: round(energyBalanceResidual),
      maxTemperatureChange: round(maxTemperatureChange),
    },
    states,
    curves: {
      strain: states.map(state => state.strain),
      stress: states.map(state => state.stress),
      plasticStrain: states.map(state => state.plasticStrain),
      accumulatedPlasticStrain: states.map(state => state.accumulatedPlasticStrain),
      temperature: states.map(state => state.temperature ?? referenceTemperature),
      thermalStrain: states.map(state => state.thermalStrain),
      dissipatedEnergy: states.map(state => state.dissipatedEnergy),
      elasticEnergy: states.map(state => state.elasticEnergy),
    },
    plotSvg: renderMaterialPointSvg(states, title),
    findings: [...new Set(findings)],
    formula: "Mechanical strain εm = εtotal - α(T - T_ref); elastic trial stress σ_tr = E(εm - εp). For plastic laws with current yield size σyield = σy + H α and hardening modulus H = E·Et/(E - Et) (Et = post-yield tangent modulus; H=0 for elastic-perfectly plastic): if |σ_tr| - σyield <= tolerance the step is elastic (σ=σ_tr); otherwise radial return gives Δγ = (|σ_tr| - σyield)/(E + H), sign = sign(σ_tr), σ = σ_tr - E Δγ sign, εp += Δγ sign, α += Δγ and dissipated energy increment = 0.5(σ_yield_before + |σ|) Δγ. Elastic energy = 0.5 σ²/E; total/mechanical work use trapezoidal ∫σ dε over the history; mechanical energy balance residual = mechanicalWork - elasticEnergy - dissipatedEnergy. Measured elastic slope uses the first two elastic states' stress/mechanicalStrain difference; measured post-yield tangent uses the median slope of consecutive plastic-loading steps; measured yield stress is the largest |stress| among elastic states.",
    assumptions: [
      "Small-strain 1D scalar behavior in the declared mode (tension, compression or shear label; E is the relevant elastic modulus in the model's consistent unit system); the first sample is integrated from an initially stress-free, plastic-strain-free state at strain 0 and referenceTemperature.",
      "Linear isotropic hardening is parameterized by the elastic modulus E, positive yieldStress and post-yield tangentModulus Et in (0, E); hardeningModulus H = E·Et/(E−Et) is reported, and Et=0 with law elastic-perfectly-plastic gives H=0.",
      "Thermal strain is α(T − T_ref) with a constant scalar thermalExpansion and referenceTemperature (default 0); omitted temperatures use the reference temperature, and temperatures supplied without thermalExpansion leave thermal strain zero with a finding.",
      "The radial return update is exact for monotonically loaded 1D bilinear behavior; work integrals use the trapezoidal rule between saved history points, so coarse strain increments leave a small reported energy-balance residual.",
      "Measured elastic slope comes from the first two states with zero plastic strain; measured post-yield slope is the median of consecutive plastic-loading slopes; measured yield stress is the largest absolute stress among elastic states. A history that begins already yielded leaves those measures null with reasons.",
      "Permanent strain is the final plastic strain internal variable: under elastic unloading to zero stress it equals the residual strain, while a final state that is still loaded retains elastic strain on top.",
    ],
    exclusions: [
      "No finite-element assembly, multi-axial yield surface, kinematic hardening, viscoplasticity, creep, damage, temperature-dependent modulus/thermal expansion or phase transformation is modeled.",
      "No solver file, mesh, material preset or test coupon is read or written; the history and parameters are caller-supplied.",
      "No automatic choice of material parameters or fitting to experimental curves is performed, and stress/strain units are treated as consistent labels without conversion.",
      "The inline SVG plots three panels (stress vs total strain, plastic strain and dissipated energy); mechanical strain, accumulated plastic strain, temperature, thermal strain, elastic energy and remaining work history are available as curve arrays and state rows for the caller to plot.",
      "The bench verifies the declared 1D law's integration and measures its response; it does not validate that the law applies to a full multi-axial engineering problem.",
    ],
  };
}

export function materialPointBenchTool(): AppTool {
  return {
    name: "app__run_material_point_bench",
    description:
      "Read-only 1D material point test bench over an explicit strain/temperature history: supports linear-elastic, bilinear-hardening (E, yieldStress, post-yield tangentModulus) and elastic-perfectly-plastic laws with thermal strain alpha(T-T_ref). Integrates radial-return stress, plastic/accumulated plastic strain, elastic energy, dissipated plastic work and total/mechanical work; reports measured elastic slope, post-yield tangent, yield stress, permanent/final plastic strain, extrema, energy balance, state rows, curve arrays (stress, plastic strain, temperature, energies) three inline SVG panels (stress-strain, plastic strain, dissipated energy) and explicit measures. Never reads files or runs a finite-element solve.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["law", "E", "history"],
      properties: {
        law: { type: "string", enum: ["linear-elastic", "bilinear-hardening", "elastic-perfectly-plastic"] },
        mode: { type: "string", enum: ["tension", "compression", "shear"] },
        E: { type: "number", exclusiveMinimum: 0 },
        yieldStress: { type: "number", exclusiveMinimum: 0 },
        tangentModulus: { type: "number", minimum: 0 },
        thermalExpansion: { type: "number" },
        referenceTemperature: { type: "number" },
        history: {
          type: "array", minItems: 2, maxItems: 10000,
          items: {
            type: "object", additionalProperties: false, required: ["strain"],
            properties: { strain: { type: "number" }, temperature: { type: "number" }, time: { type: "number" } },
          },
        },
      },
    },
    invoke: async (args) => runMaterialPointBench(args as unknown as MaterialPointOptions),
  };
}
