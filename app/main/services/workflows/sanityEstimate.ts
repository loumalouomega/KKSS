/**
 * Closed-form order-of-magnitude sanity estimates beside a study's review
 * (pure, Electron-free).
 *
 * Recognises only well-defined canonical setups from the study's case
 * settings; anything else returns an empty list rather than a forced
 * comparison. Never passes or fails a run — a large ratio only adds an
 * advisory finding to check units, loads and supports.
 */
import type { Finding, Json, Quantity } from "./contracts";

export interface SanityEstimate {
  label: "estimate";
  kind:
    | "cantilever-tip-load"
    | "cantilever-distributed-load"
    | "thermal-1d-slab"
    | "pipe-poiseuille"
    | "channel-poiseuille"
    | "cantilever-first-mode";
  title: string;
  quantityName: string;
  value: number;
  unit: string;
  formula: string;
  inputs: Record<string, { value: number; unit?: string }>;
  assumptions: string[];
  matchedQuantity?: { field: string; value: number; unit: string };
  ratio?: number;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const posNum = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined;

const finNum = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;

function extractGeometryAndProps(settings: Json): Record<string, unknown> {
  if (!isObj(settings)) return {};
  const merged: Record<string, unknown> = {};
  if (isObj(settings.values)) Object.assign(merged, settings.values);
  if (isObj(settings.sanity)) Object.assign(merged, settings.sanity);
  if (isObj(settings.geometry)) Object.assign(merged, settings.geometry);
  if (Array.isArray(settings.materials) && settings.materials.length > 0 && isObj(settings.materials[0])) {
    const mat = settings.materials[0];
    if (isObj(mat.properties)) Object.assign(merged, mat.properties);
    else Object.assign(merged, mat);
  }
  return merged;
}

function problemtypeOf(settings: Json): string {
  if (!isObj(settings)) return "";
  if (typeof settings.problemtypeId === "string") return settings.problemtypeId.toLowerCase();
  if (typeof settings.problemtype === "string") return settings.problemtype.toLowerCase();
  return "";
}

function matchQuantity(
  quantities: Quantity[],
  fieldPattern: RegExp,
  expectedUnit?: string
): Quantity | undefined {
  return quantities.find(
    (q) =>
      q.value !== null &&
      Number.isFinite(q.value) &&
      fieldPattern.test(q.field) &&
      (!expectedUnit || q.unit.toLowerCase() === expectedUnit.toLowerCase())
  );
}

export function computeSanityEstimates(
  settings: Json,
  quantities: Quantity[] = []
): { estimates: SanityEstimate[]; findings: Finding[] } {
  const pt = problemtypeOf(settings);
  const props = extractGeometryAndProps(settings);
  const estimates: SanityEstimate[] = [];
  const findings: Finding[] = [];

  const L = posNum(props.length ?? props.L);
  const b = posNum(props.width ?? props.b);
  const h = posNum(props.height ?? props.thickness ?? props.h);
  const E = posNum(props.youngModulus ?? props.YOUNG_MODULUS ?? props.E);
  const rho = posNum(props.density ?? props.DENSITY ?? props.rho);

  // 1. Cantilever beam tip or distributed load (structural)
  if ((pt.includes("structural") || pt === "") && L && b && h && E) {
    const I = (b * h ** 3) / 12;
    const tipF = posNum(props.tipLoad ?? props.pointLoad ?? props.F);
    const distW = posNum(props.distributedLoad ?? props.lineLoad ?? props.w);
    const isEigen = pt.includes("eigen") || props.eigen === true || posNum(props.modeNumber) !== undefined;

    if (isEigen && rho) {
      const A = b * h;
      const lambda1 = 1.875104068711961;
      const f1 = (lambda1 ** 2 / (2 * Math.PI * L ** 2)) * Math.sqrt((E * I) / (rho * A));
      const matched = matchQuantity(quantities, /FREQ|EIGEN|MODE/i, "Hz");
      const ratio = matched && matched.value !== null && f1 > 0 ? Math.abs(matched.value) / f1 : undefined;
      estimates.push({
        label: "estimate",
        kind: "cantilever-first-mode",
        title: "Cantilever first bending mode (Euler-Bernoulli)",
        quantityName: "First natural frequency",
        value: f1,
        unit: "Hz",
        formula: "f1 = (1.8751^2 / (2 * pi * L^2)) * sqrt(E * I / (rho * A)), I = b * h^3 / 12, A = b * h",
        inputs: {
          L: { value: L, unit: "m" },
          b: { value: b, unit: "m" },
          h: { value: h, unit: "m" },
          E: { value: E, unit: "Pa" },
          rho: { value: rho, unit: "kg/m^3" },
        },
        assumptions: [
          "Prismatic rectangular cross-section (b x h) clamped at one end, free at the other",
          "Euler-Bernoulli beam (slender: shear deformation and rotary inertia neglected)",
          "Linear elastic, isotropic, uniform material",
        ],
        ...(matched && matched.value !== null ? { matchedQuantity: { field: matched.field, value: matched.value, unit: matched.unit }, ratio } : {}),
      });
    } else if (tipF) {
      const delta = (tipF * L ** 3) / (3 * E * I);
      const matched = matchQuantity(quantities, /DISPLACEMENT/i, "m");
      const ratio = matched && matched.value !== null && delta > 0 ? Math.abs(matched.value) / delta : undefined;
      estimates.push({
        label: "estimate",
        kind: "cantilever-tip-load",
        title: "Prismatic cantilever tip deflection",
        quantityName: "Tip deflection",
        value: delta,
        unit: "m",
        formula: "delta = F * L^3 / (3 * E * I), I = b * h^3 / 12",
        inputs: {
          F: { value: tipF, unit: "N" },
          L: { value: L, unit: "m" },
          b: { value: b, unit: "m" },
          h: { value: h, unit: "m" },
          E: { value: E, unit: "Pa" },
        },
        assumptions: [
          "Prismatic rectangular cross-section (b x h) fixed at one end with concentrated tip force F",
          "Small-deflection Euler-Bernoulli beam theory",
          "Linear elastic, isotropic material",
        ],
        ...(matched && matched.value !== null ? { matchedQuantity: { field: matched.field, value: matched.value, unit: matched.unit }, ratio } : {}),
      });
    } else if (distW) {
      const delta = (distW * L ** 4) / (8 * E * I);
      const matched = matchQuantity(quantities, /DISPLACEMENT/i, "m");
      const ratio = matched && matched.value !== null && delta > 0 ? Math.abs(matched.value) / delta : undefined;
      estimates.push({
        label: "estimate",
        kind: "cantilever-distributed-load",
        title: "Prismatic cantilever distributed-load deflection",
        quantityName: "Tip deflection",
        value: delta,
        unit: "m",
        formula: "delta = w * L^4 / (8 * E * I), I = b * h^3 / 12",
        inputs: {
          w: { value: distW, unit: "N/m" },
          L: { value: L, unit: "m" },
          b: { value: b, unit: "m" },
          h: { value: h, unit: "m" },
          E: { value: E, unit: "Pa" },
        },
        assumptions: [
          "Uniformly distributed load w along length L on a rectangular cantilever (b x h)",
          "Small-deflection Euler-Bernoulli beam theory",
          "Linear elastic, isotropic material",
        ],
        ...(matched && matched.value !== null ? { matchedQuantity: { field: matched.field, value: matched.value, unit: matched.unit }, ratio } : {}),
      });
    }
  }

  // 2. 1D thermal slab between two fixed temperatures
  const k = posNum(props.conductivity ?? props.CONDUCTIVITY ?? props.k);
  const T0 = finNum(props.T0 ?? props.tempLeft ?? props.tCold);
  const T1 = finNum(props.T1 ?? props.tempRight ?? props.tHot);
  if ((pt.includes("thermal") || pt.includes("convection") || pt === "") && L && k && T0 !== undefined && T1 !== undefined) {
    const q = (k * Math.abs(T1 - T0)) / L;
    const matched = matchQuantity(quantities, /HEAT_FLUX|FLUX/i);
    const ratio = matched && matched.value !== null && q > 0 ? Math.abs(matched.value) / q : undefined;
    estimates.push({
      label: "estimate",
      kind: "thermal-1d-slab",
      title: "1D steady slab heat flux",
      quantityName: "Heat flux magnitude",
      value: q,
      unit: "W/m^2",
      formula: "q = k * |T1 - T0| / L",
      inputs: {
        k: { value: k, unit: "W/(m*K)" },
        T0: { value: T0, unit: "K" },
        T1: { value: T1, unit: "K" },
        L: { value: L, unit: "m" },
      },
      assumptions: [
        "1D steady-state conduction across thickness L with fixed end temperatures T0 and T1",
        "Constant thermal conductivity k and adiabatic lateral boundaries",
        "No internal volumetric heat generation",
      ],
      ...(matched && matched.value !== null ? { matchedQuantity: { field: matched.field, value: matched.value, unit: matched.unit }, ratio } : {}),
    });
  }

  // 3. Fully developed pipe or channel flow (Poiseuille)
  const mu = posNum(props.viscosity ?? props.DYNAMIC_VISCOSITY ?? props.mu);
  const uMean = posNum(props.meanVelocity ?? props.inletVelocity ?? props.uMean);
  const D = posNum(props.diameter ?? props.D);
  const H = posNum(props.channelHeight ?? props.H);
  if ((pt.includes("fluid") || pt === "") && L && mu && uMean) {
    if (D) {
      const dp = (32 * mu * L * uMean) / (D ** 2);
      const matched = matchQuantity(quantities, /PRESSURE/i, "Pa");
      const ratio = matched && matched.value !== null && dp > 0 ? Math.abs(matched.value) / dp : undefined;
      estimates.push({
        label: "estimate",
        kind: "pipe-poiseuille",
        title: "Hagen-Poiseuille circular pipe pressure drop",
        quantityName: "Pressure drop",
        value: dp,
        unit: "Pa",
        formula: "dp = 32 * mu * L * u_mean / D^2",
        inputs: {
          mu: { value: mu, unit: "Pa*s" },
          L: { value: L, unit: "m" },
          u_mean: { value: uMean, unit: "m/s" },
          D: { value: D, unit: "m" },
        },
        assumptions: [
          "Steady, incompressible, laminar, fully developed circular pipe flow (Re < 2300)",
          "No-slip walls and negligible entrance length effects",
        ],
        ...(matched && matched.value !== null ? { matchedQuantity: { field: matched.field, value: matched.value, unit: matched.unit }, ratio } : {}),
      });
    } else if (H) {
      const dp = (12 * mu * L * uMean) / (H ** 2);
      const matched = matchQuantity(quantities, /PRESSURE/i, "Pa");
      const ratio = matched && matched.value !== null && dp > 0 ? Math.abs(matched.value) / dp : undefined;
      estimates.push({
        label: "estimate",
        kind: "channel-poiseuille",
        title: "Plane Poiseuille channel pressure drop",
        quantityName: "Pressure drop",
        value: dp,
        unit: "Pa",
        formula: "dp = 12 * mu * L * u_mean / H^2",
        inputs: {
          mu: { value: mu, unit: "Pa*s" },
          L: { value: L, unit: "m" },
          u_mean: { value: uMean, unit: "m/s" },
          H: { value: H, unit: "m" },
        },
        assumptions: [
          "Steady, incompressible, laminar, fully developed 2D channel flow between parallel plates",
          "No-slip walls and negligible entrance length effects",
        ],
        ...(matched && matched.value !== null ? { matchedQuantity: { field: matched.field, value: matched.value, unit: matched.unit }, ratio } : {}),
      });
    }
  }

  for (const est of estimates) {
    if (est.ratio !== undefined && (est.ratio < 0.1 || est.ratio > 10)) {
      findings.push({
        severity: "warning",
        target: "case",
        message: `Sanity estimate "${est.title}" (${est.value.toPrecision(3)} ${est.unit}) differs from solved ${est.matchedQuantity?.field} (${est.matchedQuantity?.value.toPrecision(3)} ${est.matchedQuantity?.unit}) by ratio ${est.ratio.toPrecision(3)} — check units, loads and supports.`,
      });
    }
  }

  return { estimates, findings };
}
