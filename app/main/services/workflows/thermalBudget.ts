/**
 * Thermal energy balance, hotspot/limit history and series resistance network
 * (pure, Electron-free).
 *
 * Signed heat-rate terms resolve generation, storage, conduction, convection
 * and contact mechanisms by region (with optional area and temperature jump),
 * temperature histories track the peak location/time and time above a limit
 * with linear interpolation between saved samples, and a layered resistance
 * network computes layer/interface resistances and node temperatures. Interface
 * resistance (including thermal contact resistance generated as a thin layer
 * in mesh item 109) is explicit, never inferred.
 */
import type { AppTool } from "../chat/appTools";

export type TemperatureUnit = "K" | "C";
export type ThermalMechanism = "generation" | "storage" | "conduction" | "convection" | "contact" | "other";
const MECHANISMS: ThermalMechanism[] = ["generation", "storage", "conduction", "convection", "contact", "other"];

export interface ThermalTerm {
  label: string;
  region?: string;
  mechanism: ThermalMechanism;
  /** Non-storage: positive is heat entering the region/control volume (generation positive source; outflows negative). Storage: positive is increasing stored thermal energy, negative is cooling. Balance residual = sum(non-storage) - sum(storage). */
  heatRateW: number;
  areaM2?: number;
  /** Optional temperature difference (K) across this mechanism (for conduction/contact jumps). */
  deltaTK?: number;
}

export interface ThermalHistory {
  name?: string;
  region?: string;
  location?: [number, number, number];
  samples: Array<{ time: number; temperature: number }>;
}

export interface ResistanceLayer {
  name?: string;
  thicknessM: number;
  conductivityWPerMK: number;
  areaM2: number;
}

export interface ResistanceInterface {
  afterLayer: number;
  resistanceKPerW: number;
  name?: string;
}

export interface ResistanceNetworkInput {
  layers: ResistanceLayer[];
  /** Shorthand for a two-layer wall: contact/interface resistance inserted between layer 1 and 2. */
  interfaceResistanceKPerW?: number;
  /** Explicit interfaces for any layer count; 1-based afterLayer index. */
  interfaces?: ResistanceInterface[];
  heatRateW: number;
  startTemperature: number;
}

export interface ThermalBudgetOptions {
  temperatureUnit?: TemperatureUnit;
  terms?: ThermalTerm[];
  histories?: ThermalHistory[];
  limitTemperature?: number;
  toleranceW?: number;
  resistanceNetwork?: ResistanceNetworkInput;
}

export interface ThermalTermResult {
  label: string;
  region: string;
  mechanism: ThermalMechanism;
  heatRateW: number;
  sign: 1 | -1 | 0;
  areaM2?: number;
  heatFluxWPerM2?: number;
  deltaTK?: number;
  thermalResistanceKPerW?: number | null;
  arealResistanceM2KPerW?: number | null;
  resistanceUnavailableReason?: string;
}

export interface ThermalRegionSummary {
  region: string;
  generationW: number;
  storageW: number;
  conductionW: number;
  convectionW: number;
  contactW: number;
  otherW: number;
  residualContributionW: number;
}

export interface ThermalBalance {
  signConvention: string;
  toleranceW: number;
  residualW: number;
  status: "balanced" | "imbalanced";
  sourceAndTransferSumW: number;
  storageRateW: number;
  totalAbsoluteHeatRateW: number;
  byMechanism: Record<ThermalMechanism, number>;
  byRegion: ThermalRegionSummary[];
  terms: ThermalTermResult[];
}

export interface TemperatureAboveLimit {
  exceeded: boolean;
  timeAboveLimitSeconds: number;
  fractionOfWindow: number | null;
  firstCrossingTime: number | null;
  intervals: Array<{ from: number; to: number }>;
}

export interface ThermalHistorySummary {
  name: string;
  region?: string;
  location?: [number, number, number];
  sampleCount: number;
  startTime: number;
  endTime: number;
  peak: { temperature: number; time: number };
  aboveLimit: TemperatureAboveLimit | null;
}

export interface ThermalTemperatures {
  unit: TemperatureUnit;
  hotspot: { name: string; region?: string; location?: [number, number, number]; temperature: number; time: number } | null;
  limit: { value: number; unit: TemperatureUnit; exceeded: boolean; exceededHistories: string[] } | null;
  limitUnavailableReason?: string;
  histories: ThermalHistorySummary[];
}

export interface ResistanceNetworkResult {
  unit: TemperatureUnit;
  heatRateW: number;
  startTemperature: number;
  endTemperature: number;
  totalResistanceKPerW: number;
  layerResistanceKPerW: number;
  interfaceResistanceKPerW: number;
  totalDropK: number;
  layers: Array<{ name: string; thicknessM: number; conductivityWPerMK: number; areaM2: number; resistanceKPerW: number; dropK: number; sharePercent: number; endTemperature: number }>;
  interfaces: Array<{ name: string; afterLayer: number; resistanceKPerW: number; dropK: number; sharePercent: number; endTemperature: number }>;
  formula: string;
}

export interface ThermalBudget {
  version: 1;
  temperatureUnit: TemperatureUnit;
  balance: ThermalBalance | null;
  temperatures: ThermalTemperatures | null;
  resistance: ResistanceNetworkResult | null;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const positive = (value: unknown): value is number => finite(value) && value > 0;
const projected = (value: number): number => Number(value.toPrecision(12));

function parseTerms(raw: unknown): ThermalTerm[] {
  if (!Array.isArray(raw) || raw.length < 1) throw new Error("terms must be a non-empty array when given.");
  if (raw.length > 200) throw new Error("terms is limited to 200 terms.");
  const labels = new Set<string>();
  return raw.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`terms[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    if (typeof row.label !== "string" || !row.label.trim() || row.label.length > 120) throw new Error(`terms[${index}].label must be a non-empty string of at most 120 characters.`);
    const label = row.label.trim();
    if (labels.has(label)) throw new Error(`Duplicate term label "${label}".`);
    labels.add(label);
    if (row.region !== undefined && (typeof row.region !== "string" || !row.region.trim() || row.region.length > 120)) throw new Error(`terms[${index}].region must be a non-empty string of at most 120 characters when given.`);
    if (typeof row.mechanism !== "string" || !MECHANISMS.includes(row.mechanism as ThermalMechanism)) throw new Error(`terms[${index}].mechanism must be one of ${MECHANISMS.join(", ")}.`);
    if (!finite(row.heatRateW)) throw new Error(`terms[${index}].heatRateW must be a finite number (W).`);
    if (row.areaM2 !== undefined && !positive(row.areaM2)) throw new Error(`terms[${index}].areaM2 must be a positive finite number (m^2) when given.`);
    if (row.deltaTK !== undefined && !finite(row.deltaTK)) throw new Error(`terms[${index}].deltaTK must be a finite number (K) when given.`);
    return {
      label, region: typeof row.region === "string" ? row.region.trim() : "global",
      mechanism: row.mechanism as ThermalMechanism, heatRateW: row.heatRateW,
      ...(row.areaM2 !== undefined ? { areaM2: row.areaM2 } : {}),
      ...(row.deltaTK !== undefined ? { deltaTK: row.deltaTK } : {}),
    };
  });
}

function summarizeTerms(terms: ThermalTerm[], toleranceOption: number | undefined): { balance: ThermalBalance; findings: string[] } {
  const findings: string[] = [];
  const results: ThermalTermResult[] = terms.map(term => {
    const sign: 1 | -1 | 0 = term.heatRateW > 0 ? 1 : term.heatRateW < 0 ? -1 : 0;
    const resistance = term.deltaTK !== undefined
      ? term.heatRateW === 0 ? null : term.deltaTK / term.heatRateW
      : undefined;
    const arealResistance = term.deltaTK !== undefined && term.areaM2 !== undefined
      ? term.heatRateW === 0 ? null : (term.deltaTK * term.areaM2) / term.heatRateW
      : undefined;
    const resistanceUnavailableReason = term.deltaTK !== undefined && term.heatRateW === 0
      ? "heatRateW is zero, so deltaTK / heatRateW resistance is undefined."
      : undefined;
    if (term.mechanism === "contact" && term.deltaTK !== undefined) {
      findings.push(`Contact term "${term.label}"${term.region !== "global" ? ` in ${term.region}` : ""}: jump ${term.deltaTK} K at ${term.heatRateW} W${term.areaM2 !== undefined ? ` over ${term.areaM2} m^2` : ""}${resistance !== null && resistance !== undefined ? ` (R = ${resistance.toPrecision(5)} K/W)` : ""}.`);
    }
    return {
      label: term.label, region: term.region ?? "global", mechanism: term.mechanism,
      heatRateW: term.heatRateW, sign,
      ...(term.areaM2 !== undefined ? { areaM2: term.areaM2, heatFluxWPerM2: projected(term.heatRateW / term.areaM2) } : {}),
      ...(term.deltaTK !== undefined ? { deltaTK: term.deltaTK } : {}),
      ...(resistance !== undefined ? { thermalResistanceKPerW: resistance === null ? null : projected(resistance) } : {}),
      ...(arealResistance !== undefined ? { arealResistanceM2KPerW: arealResistance === null ? null : projected(arealResistance) } : {}),
      ...(resistanceUnavailableReason ? { resistanceUnavailableReason } : {}),
    };
  });
  const byMechanism = Object.fromEntries(MECHANISMS.map(mechanism => [mechanism, 0])) as Record<ThermalMechanism, number>;
  for (const term of terms) byMechanism[term.mechanism] += term.heatRateW;
  const sourceAndTransferSumW = terms.filter(term => term.mechanism !== "storage").reduce((sum, term) => sum + term.heatRateW, 0);
  const storageRateW = terms.filter(term => term.mechanism === "storage").reduce((sum, term) => sum + term.heatRateW, 0);
  const residualW = sourceAndTransferSumW - storageRateW;
  const totalAbsoluteHeatRateW = terms.reduce((sum, term) => sum + Math.abs(term.heatRateW), 0);
  const toleranceW = toleranceOption ?? Math.max(1e-9, 1e-6 * totalAbsoluteHeatRateW);
  if (!finite(toleranceW) || toleranceW < 0) throw new Error("toleranceW must be a non-negative finite number when given.");
  const regionOrder: string[] = [];
  const regionMap = new Map<string, ThermalRegionSummary>();
  for (const term of terms) {
    const region = term.region ?? "global";
    let summary = regionMap.get(region);
    if (!summary) {
      summary = { region, generationW: 0, storageW: 0, conductionW: 0, convectionW: 0, contactW: 0, otherW: 0, residualContributionW: 0 };
      regionMap.set(region, summary); regionOrder.push(region);
    }
    summary[`${term.mechanism}W` as `${ThermalMechanism}W`] += term.heatRateW;
  }
  for (const summary of regionMap.values()) summary.residualContributionW = (summary.generationW + summary.conductionW + summary.convectionW + summary.contactW + summary.otherW) - summary.storageW;
  const byRegion = regionOrder.map(region => regionMap.get(region)!);
  const status = Math.abs(residualW) <= toleranceW ? "balanced" : "imbalanced";
  if (status === "imbalanced") findings.push(`Thermal balance residual is ${residualW.toPrecision(6)} W against tolerance ${toleranceW.toPrecision(6)} W.`);
  for (const region of byRegion) {
    if (Math.abs(region.residualContributionW) > toleranceW) findings.push(`Region "${region.region}" contributes ${region.residualContributionW.toPrecision(6)} W to the residual.`);
  }
  return {
    balance: {
      signConvention: "Non-storage mechanisms: positive heatRateW enters the region/control volume (generation is a positive source; conduction, convection, contact and other are positive inward and negative outward). Storage: positive heatRateW means stored thermal energy increasing (heating), negative means cooling. Residual = (generation + conduction + convection + contact + other) - storage; balanced when |residual| <= toleranceW.",
      toleranceW: projected(toleranceW), residualW: projected(residualW), status,
      sourceAndTransferSumW: projected(sourceAndTransferSumW), storageRateW: projected(storageRateW),
      totalAbsoluteHeatRateW: projected(totalAbsoluteHeatRateW), byMechanism, byRegion, terms: results,
    },
    findings,
  };
}

function timeAboveLimit(samples: Array<{ time: number; temperature: number }>, limit: number): TemperatureAboveLimit {
  const intervals: Array<{ from: number; to: number }> = [];
  let total = 0;
  for (let i = 1; i < samples.length; i++) {
    const previous = samples[i - 1], current = samples[i];
    const a = previous.temperature > limit, b = current.temperature > limit;
    const dt = current.time - previous.time;
    if (!a && !b) continue;
    if (a && b) {
      total += dt;
      const last = intervals[intervals.length - 1];
      if (last && previous.time <= last.to + 1e-12) last.to = current.time; else intervals.push({ from: previous.time, to: current.time });
      continue;
    }
    if (a && !b) {
      const crossing = previous.time + dt * (previous.temperature - limit) / (previous.temperature - current.temperature);
      total += crossing - previous.time;
      const last = intervals[intervals.length - 1];
      if (last && previous.time <= last.to + 1e-12) last.to = crossing; else intervals.push({ from: previous.time, to: crossing });
    } else {
      const crossing = previous.time + dt * (limit - previous.temperature) / (current.temperature - previous.temperature);
      total += current.time - crossing;
      intervals.push({ from: crossing, to: current.time });
    }
  }
  const duration = samples[samples.length - 1].time - samples[0].time;
  return {
    exceeded: total > 0 || samples.some(sample => sample.temperature > limit),
    timeAboveLimitSeconds: projected(total),
    fractionOfWindow: duration > 0 ? projected(total / duration) : null,
    firstCrossingTime: intervals.length ? projected(intervals[0].from) : null,
    intervals: intervals.map(interval => ({ from: projected(interval.from), to: projected(interval.to) })),
  };
}

function summarizeHistories(raw: unknown, limit: number | undefined, unit: TemperatureUnit, findings: string[]): ThermalTemperatures {
  if (!Array.isArray(raw) || raw.length < 1) throw new Error("histories must be a non-empty array when given.");
  if (raw.length > 50) throw new Error("histories is limited to 50 histories.");
  const names = new Set<string>();
  const histories: ThermalHistorySummary[] = raw.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`histories[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    const name = row.name === undefined ? `history-${index + 1}` : typeof row.name === "string" ? row.name.trim() : "";
    if (!name || name.length > 120) throw new Error(`histories[${index}].name must be a non-empty string of at most 120 characters when given.`);
    if (names.has(name)) throw new Error(`Duplicate history name "${name}".`);
    names.add(name);
    if (row.region !== undefined && (typeof row.region !== "string" || !row.region.trim() || row.region.length > 120)) throw new Error(`histories[${index}].region must be a non-empty string of at most 120 characters when given.`);
    let location: [number, number, number] | undefined;
    if (row.location !== undefined) {
      if (!Array.isArray(row.location) || row.location.length !== 3 || !row.location.every(finite)) throw new Error(`histories[${index}].location must be three finite numbers [x, y, z].`);
      location = [row.location[0], row.location[1], row.location[2]];
    }
    if (!Array.isArray(row.samples) || row.samples.length < 2) throw new Error(`histories[${index}].samples needs at least two {time, temperature} points.`);
    if (row.samples.length > 100000) throw new Error(`histories[${index}].samples is limited to 100000 points.`);
    let previousTime: number | undefined;
    const rawSamples = row.samples as unknown[];
    const samples = rawSamples.map((sample, sampleIndex) => {
      if (!sample || typeof sample !== "object" || Array.isArray(sample)) throw new Error(`histories[${index}].samples[${sampleIndex}] must be {time, temperature}.`);
      const s = sample as Record<string, unknown>;
      if (!finite(s.time) || !finite(s.temperature)) throw new Error(`histories[${index}].samples[${sampleIndex}] needs finite time and temperature.`);
      if (previousTime !== undefined && s.time <= previousTime) throw new Error(`histories[${index}].samples times must be strictly increasing.`);
      previousTime = s.time;
      return { time: s.time, temperature: s.temperature };
    });
    let peak = samples[0];
    for (const sample of samples) if (sample.temperature > peak.temperature || (sample.temperature === peak.temperature && sample.time < peak.time)) peak = sample;
    return {
      name, ...(typeof row.region === "string" ? { region: row.region.trim() } : {}), ...(location ? { location } : {}),
      sampleCount: samples.length, startTime: samples[0].time, endTime: samples[samples.length - 1].time,
      peak: { temperature: peak.temperature, time: peak.time },
      aboveLimit: limit === undefined ? null : timeAboveLimit(samples, limit),
    };
  });
  let hotspotHistory = histories[0];
  for (const history of histories) {
    if (history.peak.temperature > hotspotHistory.peak.temperature || (history.peak.temperature === hotspotHistory.peak.temperature && history.peak.time < hotspotHistory.peak.time)) hotspotHistory = history;
  }
  const hotspot = {
    name: hotspotHistory.name,
    ...(hotspotHistory.region !== undefined ? { region: hotspotHistory.region } : {}),
    ...(hotspotHistory.location !== undefined ? { location: hotspotHistory.location } : {}),
    temperature: hotspotHistory.peak.temperature, time: hotspotHistory.peak.time,
  };
  let limitResult: ThermalTemperatures["limit"] = null;
  let limitUnavailableReason: string | undefined;
  if (limit === undefined) limitUnavailableReason = "No limitTemperature was supplied; peak temperature is reported but no time-above-limit is computed.";
  else {
    if (!finite(limit)) throw new Error("limitTemperature must be a finite number when given.");
    const exceededHistories = histories.filter(history => history.aboveLimit!.exceeded).map(history => history.name);
    limitResult = { value: limit, unit, exceeded: exceededHistories.length > 0, exceededHistories };
    if (limitResult.exceeded) findings.push(`Temperature limit ${limit} ${unit} exceeded by ${exceededHistories.join(", ")}; hotspot ${hotspot.temperature} ${unit} at ${hotspot.name} t=${hotspot.time}.`);
    else findings.push(`Temperature limit ${limit} ${unit} not exceeded; hotspot ${hotspot.temperature} ${unit} at ${hotspot.name} t=${hotspot.time}.`);
  }
  return { unit, hotspot, limit: limitResult, ...(limitUnavailableReason ? { limitUnavailableReason } : {}), histories };
}

function summarizeResistance(raw: unknown, unit: TemperatureUnit, findings: string[]): ResistanceNetworkResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("resistanceNetwork must be an object.");
  const value = raw as Record<string, unknown>;
  if (!Array.isArray(value.layers) || value.layers.length < 1) throw new Error("resistanceNetwork.layers needs at least one layer.");
  if (value.layers.length > 50) throw new Error("resistanceNetwork.layers is limited to 50 layers.");
  if (!finite(value.heatRateW)) throw new Error("resistanceNetwork.heatRateW must be a finite number (W).");
  if (!finite(value.startTemperature)) throw new Error("resistanceNetwork.startTemperature must be a finite number.");
  const ifaceShorthand = value.interfaceResistanceKPerW;
  if (ifaceShorthand !== undefined && !nonNegative(ifaceShorthand)) throw new Error("resistanceNetwork.interfaceResistanceKPerW must be a non-negative finite number (K/W).");
  if (value.interfaces !== undefined && !Array.isArray(value.interfaces)) throw new Error("resistanceNetwork.interfaces must be an array when given.");
  if (ifaceShorthand !== undefined && value.interfaces !== undefined) throw new Error("Give either interfaceResistanceKPerW or interfaces, not both.");
  if (ifaceShorthand !== undefined && value.layers.length !== 2) throw new Error("interfaceResistanceKPerW is the two-layer wall shorthand; use interfaces for other layer counts.");
  const names = new Set<string>();
  const layerRaw = value.layers.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`resistanceNetwork.layers[${index}] must be an object.`);
    const row = item as Record<string, unknown>;
    const name = row.name === undefined ? `layer-${index + 1}` : typeof row.name === "string" ? row.name.trim() : "";
    if (!name || name.length > 120) throw new Error(`resistanceNetwork.layers[${index}].name must be a non-empty string of at most 120 characters when given.`);
    if (names.has(name)) throw new Error(`Duplicate resistance layer name "${name}".`);
    names.add(name);
    if (!positive(row.thicknessM)) throw new Error(`resistanceNetwork.layers[${index}].thicknessM must be positive.`);
    if (!positive(row.conductivityWPerMK)) throw new Error(`resistanceNetwork.layers[${index}].conductivityWPerMK must be positive.`);
    if (!positive(row.areaM2)) throw new Error(`resistanceNetwork.layers[${index}].areaM2 must be positive.`);
    return { name, thicknessM: row.thicknessM, conductivityWPerMK: row.conductivityWPerMK, areaM2: row.areaM2 };
  });
  const interfacesRaw = ifaceShorthand !== undefined
    ? [{ name: "interface-1", afterLayer: 1, resistanceKPerW: ifaceShorthand }]
    : Array.isArray(value.interfaces)
      ? (value.interfaces as unknown[]).map((item, index) => {
          if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`resistanceNetwork.interfaces[${index}] must be an object.`);
          const row = item as Record<string, unknown>;
          if (typeof row.afterLayer !== "number" || !Number.isInteger(row.afterLayer) || row.afterLayer < 1 || row.afterLayer > layerRaw.length - 1) throw new Error(`resistanceNetwork.interfaces[${index}].afterLayer must be an integer from 1 to ${layerRaw.length - 1}.`);
          if (!nonNegative(row.resistanceKPerW)) throw new Error(`resistanceNetwork.interfaces[${index}].resistanceKPerW must be a non-negative finite number (K/W).`);
          const name = row.name === undefined ? `interface-${index + 1}` : typeof row.name === "string" ? row.name.trim() : "";
          if (!name || name.length > 120) throw new Error(`resistanceNetwork.interfaces[${index}].name must be a non-empty string of at most 120 characters when given.`);
          if (names.has(name)) throw new Error(`Duplicate resistance interface name "${name}".`);
          names.add(name);
          return { name, afterLayer: row.afterLayer, resistanceKPerW: row.resistanceKPerW };
        })
      : [];
  for (const iface of interfacesRaw) if (!names.has(iface.name)) names.add(iface.name);

  const heatRateW = value.heatRateW as number;
  const startTemperature = value.startTemperature as number;
  const totalLayerR = layerRaw.reduce((sum, layer) => sum + layer.thicknessM / (layer.conductivityWPerMK * layer.areaM2), 0);
  const totalInterfaceR = interfacesRaw.reduce((sum, iface) => sum + iface.resistanceKPerW, 0);
  const totalResistance = totalLayerR + totalInterfaceR;
  const totalDrop = heatRateW * totalResistance;
  let temperature = startTemperature;
  const layerResults: ResistanceNetworkResult["layers"] = [];
  const interfaceResults: ResistanceNetworkResult["interfaces"] = [];
  const sortedInterfaces = [...interfacesRaw].sort((a, b) => a.afterLayer - b.afterLayer);
  for (let index = 0; index < layerRaw.length; index++) {
    const layer = layerRaw[index];
    const resistance = layer.thicknessM / (layer.conductivityWPerMK * layer.areaM2);
    const drop = heatRateW * resistance;
    temperature -= drop;
    layerResults.push({
      name: layer.name, thicknessM: layer.thicknessM, conductivityWPerMK: layer.conductivityWPerMK, areaM2: layer.areaM2,
      resistanceKPerW: projected(resistance), dropK: projected(drop),
      sharePercent: totalResistance > 0 ? projected((resistance / totalResistance) * 100) : 0,
      endTemperature: projected(temperature),
    });
    for (const iface of sortedInterfaces.filter(entry => entry.afterLayer === index + 1)) {
      const idrop = heatRateW * iface.resistanceKPerW;
      temperature -= idrop;
      interfaceResults.push({
        name: iface.name, afterLayer: iface.afterLayer, resistanceKPerW: projected(iface.resistanceKPerW),
        dropK: projected(idrop), sharePercent: totalResistance > 0 ? projected((iface.resistanceKPerW / totalResistance) * 100) : 0,
        endTemperature: projected(temperature),
      });
    }
  }
  if (totalInterfaceR > 0) findings.push(`Interface resistance contributes ${projected(totalInterfaceR)} K/W (${(totalResistance > 0 ? (totalInterfaceR / totalResistance) * 100 : 0).toPrecision(4)}% of the network); its temperature drop is ${projected(heatRateW * totalInterfaceR)} K at ${heatRateW} W.`);
  return {
    unit, heatRateW, startTemperature, endTemperature: projected(temperature),
    totalResistanceKPerW: projected(totalResistance), layerResistanceKPerW: projected(totalLayerR), interfaceResistanceKPerW: projected(totalInterfaceR),
    totalDropK: projected(totalDrop), layers: layerResults, interfaces: interfaceResults,
    formula: "For each layer R_i = thickness / (conductivity * area) [K/W]; interfaces add R_j [K/W]; total R = sum(layer R) + sum(interface R); node temperatures start at startTemperature and each segment subtracts heatRateW * segmentResistance (positive heatRateW flows from the first layer toward the last); totalDropK = heatRateW * totalR.",
  };
}

export function assessThermalBudget(options: ThermalBudgetOptions): ThermalBudget {
  if (!options || typeof options !== "object") throw new Error("options must be an object.");
  const unit = options.temperatureUnit ?? "K";
  if (unit !== "K" && unit !== "C") throw new Error("temperatureUnit must be K or C.");
  if (options.limitTemperature !== undefined && options.histories === undefined) throw new Error("limitTemperature requires histories.");
  if (options.terms === undefined && options.histories === undefined && options.resistanceNetwork === undefined) throw new Error("Provide at least one of terms, histories or resistanceNetwork.");
  const findings: string[] = [];
  let balance: ThermalBalance | null = null;
  let temperatures: ThermalTemperatures | null = null;
  let resistance: ResistanceNetworkResult | null = null;
  if (options.terms !== undefined) {
    const terms = parseTerms(options.terms);
    const summary = summarizeTerms(terms, options.toleranceW);
    balance = summary.balance;
    findings.push(...summary.findings);
  } else if (options.toleranceW !== undefined && (!finite(options.toleranceW) || options.toleranceW < 0)) {
    throw new Error("toleranceW must be a non-negative finite number when given.");
  }
  if (options.histories !== undefined) {
    if (options.limitTemperature !== undefined && !finite(options.limitTemperature)) throw new Error("limitTemperature must be a finite number when given.");
    temperatures = summarizeHistories(options.histories, options.limitTemperature, unit, findings);
  }
  if (options.resistanceNetwork !== undefined) resistance = summarizeResistance(options.resistanceNetwork, unit, findings);

  if (balance) findings.push(`Thermal balance ${balance.status}: residual ${balance.residualW} W (tolerance ${balance.toleranceW} W) for ${balance.terms.length} term(s).`);
  if (resistance) findings.push(`Resistance network: total ${resistance.totalResistanceKPerW} K/W (layers ${resistance.layerResistanceKPerW}, interfaces ${resistance.interfaceResistanceKPerW}), drop ${resistance.totalDropK} K from ${resistance.startTemperature} to ${resistance.endTemperature} ${unit}.`);

  return {
    version: 1,
    temperatureUnit: unit,
    balance,
    temperatures,
    resistance,
    findings,
    formula: "Thermal balance: residualW = sum(non-storage heatRateW) - sum(storage heatRateW), where non-storage positive enters the region/control volume and storage positive means stored energy increasing; balanced when |residualW| <= toleranceW (default max(1e-9 W, 1e-6 * sum |heatRateW|)). Heat flux = heatRateW / areaM2 with sign preserved; term resistance = deltaTK / heatRateW and areal resistance = deltaTK * areaM2 / heatRateW when deltaTK is given and heatRateW != 0. Temperature histories: peak is the maximum sample; time above limit integrates linear segments between consecutive saved samples strictly above limitTemperature, reporting intervals and fraction of the saved window. Resistance network: R_layer = thickness / (conductivity * area), R_interface explicit; total R = sum layers + sum interfaces; dropK = heatRateW * R per segment; node temperature starts at startTemperature and subtracts each drop.",
    assumptions: [
      "Non-storage heatRateW is signed positive into the named region/control volume; storage is signed positive when stored thermal energy increases (heating) and negative when cooling.",
      "Area is supplied per term when a heat flux is meaningful; signed heatFluxWPerM2 preserves the heatRateW sign and no area is inferred.",
      "Temperature histories are sampled at the given times; time above a limit assumes a linear temperature variation between consecutive saved samples, so an exceedance between frames is estimated by linear interpolation, not by hidden higher-frequency data.",
      "K and C are used as declared temperature labels for peak/limit comparisons and resistance deltas; no absolute temperature conversion is applied to deltas.",
      "Layer/interface resistance values are explicit in K/W; a heatRateW positive flows from the first layer to the last, and heatRateW negative reverses every drop direction.",
      "Contact/interface thermal resistance is explicit; mesh item 109's thin-layer contact generation is not read automatically, and no interface resistance is invented when absent.",
    ],
    exclusions: [
      "No heat rate, area, temperature jump, layer thickness, conductivity or interface resistance is inferred from solver fields or geometry.",
      "No radiation view factors, temperature-dependent properties, phase change or transient heat capacity are modeled; storage is a supplied rate.",
      "No sample is excluded from a temperature history except as supplied by the caller; missing samples between saved frames are not reconstructed beyond linear interpolation.",
      "No convergence, safety or material limit is asserted by a balanced or exceeded result.",
    ],
  };
}

export function thermalBudgetTool(): AppTool {
  return {
    name: "app__run_thermal_budget",
    description:
      "Read-only thermal budget: signed term balance by mechanism (generation/storage/conduction/convection/contact/other) and region with per-term sign, area, heat flux W/m^2 and optional deltaTK/thermal resistance (residual = sum non-storage - sum storage, configurable toleranceW); temperature histories {name, region?, location?, samples:[{time, temperature}]} with peak location/time, global hotspot and time above limitTemperature using linear interpolation between samples; and a layered resistanceNetwork {layers:[{thicknessM, conductivityWPerMK, areaM2}], interfaceResistanceKPerW? for two-layer wall or interfaces:[{afterLayer, resistanceKPerW}], heatRateW, startTemperature} giving each layer/interface resistance, drop, share and node temperatures. Returns findings, formula, assumptions and exclusions; never writes.",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        temperatureUnit: { type: "string", enum: ["K", "C"] },
        toleranceW: { type: "number", minimum: 0 },
        limitTemperature: { type: "number" },
        terms: {
          type: "array", minItems: 1, maxItems: 200,
          items: {
            type: "object", additionalProperties: false, required: ["label", "mechanism", "heatRateW"],
            properties: {
              label: { type: "string", minLength: 1 },
              region: { type: "string", minLength: 1 },
              mechanism: { type: "string", enum: MECHANISMS },
              heatRateW: { type: "number", description: "Non-storage positive enters the region/control volume; storage positive means stored thermal energy increasing." },
              areaM2: { type: "number", exclusiveMinimum: 0 },
              deltaTK: { type: "number", description: "Optional temperature difference in K across this mechanism." },
            },
          },
        },
        histories: {
          type: "array", minItems: 1, maxItems: 50,
          items: {
            type: "object", additionalProperties: false, required: ["samples"],
            properties: {
              name: { type: "string", minLength: 1 },
              region: { type: "string", minLength: 1 },
              location: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
              samples: {
                type: "array", minItems: 2, maxItems: 100000,
                items: { type: "object", additionalProperties: false, required: ["time", "temperature"], properties: { time: { type: "number" }, temperature: { type: "number" } } },
              },
            },
          },
        },
        resistanceNetwork: {
          type: "object", additionalProperties: false, required: ["layers", "heatRateW", "startTemperature"],
          properties: {
            layers: {
              type: "array", minItems: 1, maxItems: 50,
              items: {
                type: "object", additionalProperties: false, required: ["thicknessM", "conductivityWPerMK", "areaM2"],
                properties: {
                  name: { type: "string", minLength: 1 },
                  thicknessM: { type: "number", exclusiveMinimum: 0 },
                  conductivityWPerMK: { type: "number", exclusiveMinimum: 0 },
                  areaM2: { type: "number", exclusiveMinimum: 0 },
                },
              },
            },
            interfaceResistanceKPerW: { type: "number", minimum: 0, description: "Two-layer wall shorthand: interface resistance between layers 1 and 2 in K/W." },
            interfaces: {
              type: "array", maxItems: 49,
              items: {
                type: "object", additionalProperties: false, required: ["afterLayer", "resistanceKPerW"],
                properties: {
                  name: { type: "string", minLength: 1 },
                  afterLayer: { type: "integer", minimum: 1, maximum: 49 },
                  resistanceKPerW: { type: "number", minimum: 0 },
                },
              },
            },
            heatRateW: { type: "number" },
            startTemperature: { type: "number" },
          },
        },
      },
    },
    invoke: async (args) => assessThermalBudget(args as unknown as ThermalBudgetOptions),
  };
}
