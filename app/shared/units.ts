/**
 * The one unit table: linear units (factor to SI) plus temperature, which is
 * affine and so is handled apart, as a reading or as a difference. Pure and
 * import-free: the Home converter, the assistant tool and the quantity
 * definitions all use it.
 */
export interface UnitInfo {
  dimension: string;
  factor: number;
}

const INCH = 0.0254;
const POUND = 0.45359237;
const GRAVITY = 9.80665;
const LBF = POUND * GRAVITY;

export const UNITS: Record<string, UnitInfo> = {
  "1": { dimension: "dimensionless", factor: 1 },
  dimensionless: { dimension: "dimensionless", factor: 1 },
  "-": { dimension: "dimensionless", factor: 1 },
  Pa: { dimension: "pressure", factor: 1 },
  kPa: { dimension: "pressure", factor: 1e3 },
  MPa: { dimension: "pressure", factor: 1e6 },
  GPa: { dimension: "pressure", factor: 1e9 },
  bar: { dimension: "pressure", factor: 1e5 },
  "N/mm^2": { dimension: "pressure", factor: 1e6 },
  "N/m^2": { dimension: "pressure", factor: 1 },
  psi: { dimension: "pressure", factor: LBF / (INCH * INCH) },
  ksi: { dimension: "pressure", factor: (1000 * LBF) / (INCH * INCH) },
  "m/s": { dimension: "velocity", factor: 1 },
  "mm/s": { dimension: "velocity", factor: 1e-3 },
  "cm/s": { dimension: "velocity", factor: 1e-2 },
  "km/h": { dimension: "velocity", factor: 1 / 3.6 },
  "ft/s": { dimension: "velocity", factor: 12 * INCH },
  m: { dimension: "length", factor: 1 },
  cm: { dimension: "length", factor: 1e-2 },
  mm: { dimension: "length", factor: 1e-3 },
  in: { dimension: "length", factor: INCH },
  ft: { dimension: "length", factor: 12 * INCH },
  N: { dimension: "force", factor: 1 },
  kN: { dimension: "force", factor: 1e3 },
  MN: { dimension: "force", factor: 1e6 },
  lbf: { dimension: "force", factor: LBF },
  "m^2": { dimension: "area", factor: 1 },
  "cm^2": { dimension: "area", factor: 1e-4 },
  "mm^2": { dimension: "area", factor: 1e-6 },
  "in^2": { dimension: "area", factor: INCH * INCH },
  "m^3": { dimension: "volume", factor: 1 },
  "cm^3": { dimension: "volume", factor: 1e-6 },
  "mm^3": { dimension: "volume", factor: 1e-9 },
  L: { dimension: "volume", factor: 1e-3 },
  kg: { dimension: "mass", factor: 1 },
  g: { dimension: "mass", factor: 1e-3 },
  t: { dimension: "mass", factor: 1e3 },
  lb: { dimension: "mass", factor: POUND },
  "kg/m^3": { dimension: "density", factor: 1 },
  "g/cm^3": { dimension: "density", factor: 1e3 },
  "t/mm^3": { dimension: "density", factor: 1e12 },
  "lb/in^3": { dimension: "density", factor: POUND / (INCH * INCH * INCH) },
  s: { dimension: "time", factor: 1 },
  ms: { dimension: "time", factor: 1e-3 },
  min: { dimension: "time", factor: 60 },
  h: { dimension: "time", factor: 3600 },
  J: { dimension: "energy", factor: 1 },
  kJ: { dimension: "energy", factor: 1e3 },
  "N*m": { dimension: "energy", factor: 1 },
  "N*mm": { dimension: "energy", factor: 1e-3 },
  W: { dimension: "power", factor: 1 },
  kW: { dimension: "power", factor: 1e3 },
};

export const TEMPERATURE_UNITS = ["K", "degC", "degF"] as const;
export type TemperatureUnit = (typeof TEMPERATURE_UNITS)[number];
export type TemperatureKind = "reading" | "difference";

/** Spellings people type: "°C", "mm²", "N/mm2", "N·m". */
export function normalizeUnit(input: string): string {
  let unit = input.trim().replace(/²/g, "^2").replace(/³/g, "^3").replace(/[·×]/g, "*");
  unit = unit.replace(/^(?:°|º)\s*([CF])$/i, (_m, c: string) => `deg${c.toUpperCase()}`);
  if (/^kelvin$/i.test(unit)) return "K";
  const spelled = unit.replace(/(mm|cm|m|in|ft)([23])(?=$|\/)/g, "$1^$2").replace(/Nm$/, "N*m");
  return Object.prototype.hasOwnProperty.call(UNITS, spelled) || (TEMPERATURE_UNITS as readonly string[]).includes(spelled) ? spelled : unit;
}

export function isTemperature(unit: string): unit is TemperatureUnit {
  return (TEMPERATURE_UNITS as readonly string[]).includes(unit);
}

export function unitDimension(unit: string): string | null {
  const name = normalizeUnit(unit);
  if (isTemperature(name)) return "temperature";
  return Object.prototype.hasOwnProperty.call(UNITS, name) ? UNITS[name].dimension : null;
}

/** Every unit of the same kind, for the converter's lists. */
export function unitsOfDimension(dimension: string): string[] {
  if (dimension === "temperature") return [...TEMPERATURE_UNITS];
  return Object.keys(UNITS).filter((name) => UNITS[name].dimension === dimension && name !== "-" && name !== "dimensionless");
}

export const DIMENSIONS: string[] = [...new Set(Object.values(UNITS).map((u) => u.dimension)), "temperature"].filter((d) => d !== "dimensionless");

function toKelvin(value: number, unit: TemperatureUnit): number {
  return unit === "K" ? value : unit === "degC" ? value + 273.15 : (value - 32) * (5 / 9) + 273.15;
}

function fromKelvin(kelvin: number, unit: TemperatureUnit): number {
  return unit === "K" ? kelvin : unit === "degC" ? kelvin - 273.15 : (kelvin - 273.15) * (9 / 5) + 32;
}

export interface Conversion {
  value: number;
  from: string;
  to: string;
  dimension: string;
  result: number;
  formula: string;
  temperatureKind?: TemperatureKind;
}

export function convertUnit(value: number, from: string, to: string, temperatureKind?: TemperatureKind): Conversion {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("value must be a finite number.");
  const a = normalizeUnit(from);
  const b = normalizeUnit(to);
  const da = unitDimension(a);
  const db = unitDimension(b);
  const supported = () => [...Object.keys(UNITS), ...TEMPERATURE_UNITS].join(", ");
  if (!da) throw new Error(`Unknown unit "${from}" (supported: ${supported()}).`);
  if (!db) throw new Error(`Unknown unit "${to}" (supported: ${supported()}).`);
  if (da !== db) throw new Error(`Cannot convert ${from} (${da}) to ${to} (${db}): they are different kinds.`);
  if (isTemperature(a) && isTemperature(b)) {
    if (!temperatureKind) throw new Error("For temperatures, say whether this is a reading or a difference (20 °C is 293.15 K, but a 20 °C rise is 20 K).");
    if (temperatureKind === "difference") {
      const step = (u: TemperatureUnit) => (u === "degF" ? 5 / 9 : 1);
      const result = (value * step(a)) / step(b);
      return { value, from: a, to: b, dimension: da, result, temperatureKind, formula: `difference × ${step(a) / step(b)}` };
    }
    return { value, from: a, to: b, dimension: da, result: fromKelvin(toKelvin(value, a), b), temperatureKind, formula: `${a} → K → ${b}` };
  }
  const factor = UNITS[a].factor / UNITS[b].factor;
  return { value, from: a, to: b, dimension: da, result: value * factor, formula: `${value} ${a} × ${factor} = ${value * factor} ${b}` };
}
