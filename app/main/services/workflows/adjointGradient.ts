/**
 * Adjoint directional-derivative verification against central finite
 * differences (pure, Electron-free).
 *
 * Compares a supplied adjoint derivative with central differences
 * `(f(x+h) - f(x-h)) / (2h)` across several perturbation sizes, preserving the
 * design-variable scale (raw and scaled derivatives plus relative step h/scale)
 * and the mesh-quality and convergence evidence recorded for the adjoint and
 * every perturbation. It recovers the expected truncation-error trend on a
 * smooth response, flags perturbations that change topology or contact state
 * (or degrade mesh quality / fail to converge) as suspect and excludes them
 * from the best-step comparison, detects round-off/cancellation when the error
 * grows again at the smallest h, and assesses explicit absolute/relative
 * tolerances without dividing by a zero adjoint derivative. Nothing is solved,
 * meshed or written.
 */
import type { AppTool } from "../chat/appTools";

export type MeshQualityEvidence = "preserved" | "degraded" | "unreported";
export interface ConvergenceEvidence {
  converged: boolean;
  residual?: number;
  iterations?: number;
}
export interface AdjointGradientOptions {
  objective?: string;
  unit?: string;
  designVariable: { name: string; value?: number; scale?: number };
  adjoint: {
    derivative: number;
    convergence?: ConvergenceEvidence;
    meshQuality?: MeshQualityEvidence;
  };
  finiteDifferences: Array<{
    h: number;
    forward: number;
    backward: number;
    base?: number;
    topologyChanged?: boolean;
    contactStateChanged?: boolean;
    meshQuality?: MeshQualityEvidence;
    convergence?: ConvergenceEvidence;
  }>;
  tolerance: { absolute?: number; relative?: number };
  expectedOrder?: number;
  orderTolerance?: number;
}
export interface FiniteDifferenceStep {
  h: number;
  relativeStep: number;
  forward: number;
  backward: number;
  base: number | null;
  centralDerivative: number;
  centralDerivativeScaled: number;
  errorAbsolute: number;
  errorRelative: number | null;
  errorRelativeReason?: string;
  topologyChanged: boolean;
  contactStateChanged: boolean;
  meshQuality: MeshQualityEvidence;
  convergence: ConvergenceEvidence | null;
  evidenceComplete: boolean;
  tolerable: boolean;
  usable: boolean;
  suspect: boolean;
  reasons: string[];
}
export interface AdjointEvidence {
  derivative: number;
  scaledDerivative: number;
  scale: number;
  convergence: ConvergenceEvidence | null;
  meshQuality: MeshQualityEvidence;
  evidenceComplete: boolean;
  issues: string[];
}
export interface BestStep {
  h: number;
  relativeStep: number;
  centralDerivative: number;
  centralDerivativeScaled: number;
  errorAbsolute: number;
  errorRelative: number | null;
  errorRelativeReason?: string;
}
export interface ObservedOrder {
  fromH: number;
  toH: number;
  observedOrder: number | null;
  consistentWithExpected: boolean | null;
  reason?: string;
}
export interface GradientTrend {
  expectedOrder: number;
  orderTolerance: number;
  observedOrders: ObservedOrder[];
  smoothTrend: boolean | null;
  cancellationsSuspected: boolean;
  nonSmoothOrWrongOrder: boolean;
  reason?: string;
}
export interface AdjointGradientReport {
  version: 1;
  objective?: string;
  unit?: string;
  designVariable: { name: string; value: number | null; scale: number };
  adjoint: AdjointEvidence;
  steps: FiniteDifferenceStep[];
  bestStep: BestStep | null;
  verification: {
    assessed: boolean;
    passed: boolean;
    tolerance: { absolute?: number; relative?: number };
    reason?: string;
    evidenceComplete: boolean;
  };
  trend: GradientTrend;
  suspectSteps: Array<{ h: number; reasons: string[]; topologyChanged: boolean; contactStateChanged: boolean }>;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const positive = (value: unknown): value is number => finite(value) && value > 0;
const nonNegative = (value: unknown): value is number => finite(value) && value >= 0;
const nonEmpty = (value: unknown, name: string, max = 160): string => {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${name} must be a non-empty string.`);
  const text = value.trim();
  if (text.length > max) throw new Error(`${name} is limited to ${max} characters.`);
  return text;
};
const round = (value: number): number => Number(value.toPrecision(12));
const isMeshQuality = (value: unknown): value is MeshQualityEvidence =>
  value === "preserved" || value === "degraded" || value === "unreported";

function parseConvergence(raw: unknown, name: string): ConvergenceEvidence | undefined {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${name} must be an object when given.`);
  const row = raw as Record<string, unknown>;
  if (typeof row.converged !== "boolean") throw new Error(`${name}.converged must be a boolean.`);
  if (row.residual !== undefined && !nonNegative(row.residual)) throw new Error(`${name}.residual must be a non-negative finite number when given.`);
  if (row.iterations !== undefined && (!finite(row.iterations) || !Number.isInteger(row.iterations) || row.iterations < 0)) throw new Error(`${name}.iterations must be a non-negative integer when given.`);
  return {
    converged: row.converged,
    ...(row.residual !== undefined ? { residual: row.residual as number } : {}),
    ...(row.iterations !== undefined ? { iterations: row.iterations as number } : {}),
  };
}

export function verifyAdjointGradient(options: AdjointGradientOptions): AdjointGradientReport {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("Adjoint gradient arguments must be an object.");
  const objective = options.objective === undefined ? undefined : nonEmpty(options.objective, "objective", 160);
  const unit = options.unit === undefined ? undefined : nonEmpty(options.unit, "unit", 40);
  if (!options.designVariable || typeof options.designVariable !== "object" || Array.isArray(options.designVariable)) throw new Error("designVariable must be an object {name, value?, scale?}.");
  const dv = options.designVariable as unknown as Record<string, unknown>;
  const dvName = nonEmpty(dv.name, "designVariable.name", 160);
  if (dv.value !== undefined && !finite(dv.value)) throw new Error("designVariable.value must be a finite number when given.");
  if (dv.scale !== undefined && !positive(dv.scale)) throw new Error("designVariable.scale must be a positive finite number when given.");
  const scale = (dv.scale as number | undefined) ?? 1;
  if (!options.adjoint || typeof options.adjoint !== "object" || Array.isArray(options.adjoint)) throw new Error("adjoint must be an object {derivative, convergence?, meshQuality?}.");
  const adjointRaw = options.adjoint as unknown as Record<string, unknown>;
  if (!finite(adjointRaw.derivative)) throw new Error("adjoint.derivative must be a finite number.");
  const adjointConvergence = parseConvergence(adjointRaw.convergence, "adjoint.convergence") ?? null;
  if (adjointRaw.meshQuality !== undefined && !isMeshQuality(adjointRaw.meshQuality)) throw new Error("adjoint.meshQuality must be preserved, degraded or unreported when given.");
  const adjointMeshQuality: MeshQualityEvidence = (adjointRaw.meshQuality as MeshQualityEvidence | undefined) ?? "unreported";
  if (!options.tolerance || typeof options.tolerance !== "object" || Array.isArray(options.tolerance)) throw new Error("tolerance must be an object {absolute?, relative?}.");
  const toleranceRaw = options.tolerance as unknown as Record<string, unknown>;
  if (toleranceRaw.absolute !== undefined && !nonNegative(toleranceRaw.absolute)) throw new Error("tolerance.absolute must be a non-negative finite number when given.");
  if (toleranceRaw.relative !== undefined && !nonNegative(toleranceRaw.relative)) throw new Error("tolerance.relative must be a non-negative finite number when given.");
  if (toleranceRaw.absolute === undefined && toleranceRaw.relative === undefined) throw new Error("tolerance needs at least absolute or relative.");
  const tolerance = {
    ...(toleranceRaw.absolute !== undefined ? { absolute: toleranceRaw.absolute as number } : {}),
    ...(toleranceRaw.relative !== undefined ? { relative: toleranceRaw.relative as number } : {}),
  };
  const expectedOrder = options.expectedOrder === undefined ? 2 : options.expectedOrder;
  const orderTolerance = options.orderTolerance === undefined ? 0.5 : options.orderTolerance;
  if (!positive(expectedOrder)) throw new Error("expectedOrder must be a positive finite number.");
  if (!nonNegative(orderTolerance)) throw new Error("orderTolerance must be a non-negative finite number.");
  if (!Array.isArray(options.finiteDifferences) || options.finiteDifferences.length < 1) throw new Error("finiteDifferences needs at least one perturbation size.");
  if (options.finiteDifferences.length > 50) throw new Error("finiteDifferences is limited to 50 perturbation sizes.");

  const seenH = new Set<number>();
  const rawSteps = options.finiteDifferences.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`finiteDifferences[${index}] must be an object.`);
    const row = item as unknown as Record<string, unknown>;
    if (!positive(row.h)) throw new Error(`finiteDifferences[${index}].h must be a positive finite number.`);
    if (seenH.has(row.h as number)) throw new Error(`finiteDifferences[${index}] repeats perturbation size h=${row.h}.`);
    seenH.add(row.h as number);
    if (!finite(row.forward) || !finite(row.backward)) throw new Error(`finiteDifferences[${index}].forward and backward must be finite numbers.`);
    if (row.base !== undefined && !finite(row.base)) throw new Error(`finiteDifferences[${index}].base must be a finite number when given.`);
    if (row.topologyChanged !== undefined && typeof row.topologyChanged !== "boolean") throw new Error(`finiteDifferences[${index}].topologyChanged must be a boolean when given.`);
    if (row.contactStateChanged !== undefined && typeof row.contactStateChanged !== "boolean") throw new Error(`finiteDifferences[${index}].contactStateChanged must be a boolean when given.`);
    if (row.meshQuality !== undefined && !isMeshQuality(row.meshQuality)) throw new Error(`finiteDifferences[${index}].meshQuality must be preserved, degraded or unreported when given.`);
    return {
      h: row.h as number, forward: row.forward as number, backward: row.backward as number,
      base: (row.base as number | undefined) ?? null,
      topologyChanged: row.topologyChanged === true,
      contactStateChanged: row.contactStateChanged === true,
      meshQuality: (row.meshQuality as MeshQualityEvidence | undefined) ?? "unreported",
      convergence: parseConvergence(row.convergence, `finiteDifferences[${index}].convergence`) ?? null,
    };
  });

  const adjointDerivative = adjointRaw.derivative as number;
  const adjointScaled = adjointDerivative * scale;
  const adjointIssues: string[] = [];
  if (!adjointConvergence) adjointIssues.push("Adjoint convergence evidence was not reported.");
  else if (!adjointConvergence.converged) adjointIssues.push("Adjoint solve did not converge.");
  if (adjointMeshQuality === "unreported") adjointIssues.push("Adjoint mesh-quality evidence was not reported.");
  else if (adjointMeshQuality === "degraded") adjointIssues.push("Adjoint mesh quality was degraded.");
  const adjointEvidenceComplete = adjointConvergence?.converged === true && adjointMeshQuality === "preserved";
  const adjoint: AdjointEvidence = {
    derivative: round(adjointDerivative), scaledDerivative: round(adjointScaled), scale,
    convergence: adjointConvergence, meshQuality: adjointMeshQuality,
    evidenceComplete: adjointEvidenceComplete, issues: adjointIssues,
  };

  const steps: FiniteDifferenceStep[] = rawSteps.map(step => {
    const central = (step.forward - step.backward) / (2 * step.h);
    if (!Number.isFinite(central)) throw new Error(`Central difference for h=${step.h} is not finite.`);
    const errorAbsolute = Math.abs(central - adjointDerivative);
    const nearZero = Math.abs(adjointDerivative) <= 1e-12 * Math.max(1, Math.abs(central));
    const errorRelative = nearZero ? null : errorAbsolute / Math.abs(adjointDerivative);
    const reasons: string[] = [];
    if (step.topologyChanged) reasons.push("Perturbation changes topology; the finite difference is suspect and excluded from the best-step comparison.");
    if (step.contactStateChanged) reasons.push("Perturbation changes contact state; the finite difference is suspect and excluded from the best-step comparison.");
    if (step.meshQuality === "degraded") reasons.push("Perturbation degrades mesh quality; the finite difference is not trusted.");
    if (step.meshQuality === "unreported") reasons.push("Perturbation mesh-quality evidence was not reported.");
    if (!step.convergence) reasons.push("Perturbation convergence evidence was not reported.");
    else if (!step.convergence.converged) reasons.push("Perturbation primary solve did not converge; the finite difference is not trusted.");
    const suspect = step.topologyChanged || step.contactStateChanged;
    const tolerated = !suspect && step.meshQuality !== "degraded" && (step.convergence === null || step.convergence.converged !== false);
    const evidenceComplete = step.meshQuality === "preserved" && step.convergence?.converged === true;
    return {
      h: step.h,
      relativeStep: round(step.h / scale),
      forward: step.forward, backward: step.backward, base: step.base,
      centralDerivative: round(central),
      centralDerivativeScaled: round(central * scale),
      errorAbsolute: round(errorAbsolute),
      errorRelative: errorRelative === null ? null : round(errorRelative),
      ...(nearZero ? { errorRelativeReason: "Adjoint derivative is near zero; relative error is undefined." } : {}),
      topologyChanged: step.topologyChanged, contactStateChanged: step.contactStateChanged,
      meshQuality: step.meshQuality, convergence: step.convergence,
      evidenceComplete, tolerable: tolerated, usable: tolerated, suspect,
      reasons: [...new Set(reasons)],
    };
  }).sort((a, b) => b.h - a.h);

  const findings: string[] = [];
  for (const issue of adjointIssues) findings.push(issue);

  const usableSteps = steps.filter(step => step.usable);
  const best = [...usableSteps].sort((a, b) => a.errorAbsolute - b.errorAbsolute || b.h - a.h)[0];
  const suspectSteps = steps.filter(step => step.suspect || step.meshQuality === "degraded" || step.convergence?.converged === false)
    .map(step => ({ h: step.h, reasons: step.reasons, topologyChanged: step.topologyChanged, contactStateChanged: step.contactStateChanged }));
  for (const step of steps) {
    if (step.topologyChanged) findings.push(`Suspect perturbation at h=${step.h}: changes topology; derivative comparison at this step is not trusted.`);
    if (step.contactStateChanged) findings.push(`Suspect perturbation at h=${step.h}: changes contact state; derivative comparison at this step is not trusted.`);
    if (step.meshQuality === "degraded") findings.push(`Perturbation at h=${step.h} degrades mesh quality; the finite difference is not trusted.`);
    if (step.meshQuality === "unreported") findings.push(`Perturbation at h=${step.h} does not report mesh-quality evidence.`);
    if (!step.convergence) findings.push(`Perturbation at h=${step.h} does not report convergence evidence.`);
    else if (!step.convergence.converged) findings.push(`Perturbation at h=${step.h} primary solve did not converge; the finite difference is not trusted.`);
  }
  if (usableSteps.some(step => !step.evidenceComplete) && best) {
    findings.push("At least one usable finite-difference step lacks complete mesh-quality and convergence evidence; review the recorded evidence before relying on the derivative comparison.");
  }

  const bestStep: BestStep | null = best ? {
    h: best.h, relativeStep: best.relativeStep,
    centralDerivative: best.centralDerivative, centralDerivativeScaled: best.centralDerivativeScaled,
    errorAbsolute: best.errorAbsolute, errorRelative: best.errorRelative,
    ...(best.errorRelativeReason ? { errorRelativeReason: best.errorRelativeReason } : {}),
  } : null;

  let verification: AdjointGradientReport["verification"];
  if (!usableSteps.length || !best) {
    verification = { assessed: false, passed: false, tolerance, evidenceComplete: false, reason: "No usable finite-difference perturbation remains (all steps are suspect, degraded or non-converged)." };
    findings.push(verification.reason!);
  } else if (adjointConvergence?.converged === false) {
    verification = { assessed: false, passed: false, tolerance, evidenceComplete: false, reason: "Adjoint solve did not converge; the derivative comparison cannot be assessed." };
  } else if (adjointMeshQuality === "degraded") {
    verification = { assessed: false, passed: false, tolerance, evidenceComplete: false, reason: "Adjoint mesh quality was degraded; the derivative comparison cannot be assessed." };
  } else if (tolerance.relative !== undefined && best.errorRelative === null) {
    const reason = "Relative tolerance was requested but the adjoint derivative is near zero; relative error is undefined (supply an absolute tolerance instead).";
    verification = {
      assessed: false, passed: false, tolerance,
      evidenceComplete: adjointEvidenceComplete && steps.every(step => !step.usable || step.evidenceComplete),
      reason,
    };
    findings.push(reason);
  } else {
    const absolutePass = tolerance.absolute === undefined || best.errorAbsolute <= tolerance.absolute;
    const relativePass = tolerance.relative === undefined || (best.errorRelative !== null && best.errorRelative <= tolerance.relative);
    const passed = absolutePass && relativePass;
    const evidenceComplete = adjointEvidenceComplete && usableSteps.every(step => step.evidenceComplete);
    verification = {
      assessed: true, passed, tolerance, evidenceComplete,
      ...(!passed ? { reason: `Best-step derivative difference (absolute ${best.errorAbsolute}${best.errorRelative !== null ? `, relative ${best.errorRelative}` : ""}) exceeds the declared tolerance at h=${best.h}.` } : {}),
    };
    if (!passed) findings.push(verification.reason!);
  }

  // Truncation-error trend over usable steps sorted coarse → fine by h.
  const trendSteps = [...usableSteps].sort((a, b) => b.h - a.h);
  const observedOrders: ObservedOrder[] = [];
  for (let i = 0; i + 1 < trendSteps.length; i++) {
    const coarse = trendSteps[i], fine = trendSteps[i + 1];
    if (!(coarse.errorAbsolute > 0) || !(fine.errorAbsolute > 0)) {
      observedOrders.push({ fromH: coarse.h, toH: fine.h, observedOrder: null, consistentWithExpected: null, reason: "Zero or non-finite error prevents an observed order estimate." });
      continue;
    }
    const order = Math.log(coarse.errorAbsolute / fine.errorAbsolute) / Math.log(coarse.h / fine.h);
    if (!Number.isFinite(order)) {
      observedOrders.push({ fromH: coarse.h, toH: fine.h, observedOrder: null, consistentWithExpected: null, reason: "Observed order is not finite." });
      continue;
    }
    observedOrders.push({
      fromH: coarse.h, toH: fine.h, observedOrder: round(order),
      consistentWithExpected: Math.abs(order - expectedOrder) <= orderTolerance,
      ...(Math.abs(order - expectedOrder) > orderTolerance ? { reason: `Observed order ${round(order)} differs from expected ${expectedOrder} by more than ${orderTolerance}.` } : {}),
    });
  }
  let cancellationsSuspected = false;
  if (trendSteps.length >= 2) {
    const finest = trendSteps[trendSteps.length - 1];
    const previous = trendSteps[trendSteps.length - 2];
    if (finest.errorAbsolute > previous.errorAbsolute * (1 + 1e-12)) {
      cancellationsSuspected = true;
      findings.push(`Finite-difference error increases from h=${previous.h} (${previous.errorAbsolute}) to the smallest h=${finest.h} (${finest.errorAbsolute}); round-off/cancellation is suspected, so increase the perturbation size.`);
    }
  }
  const ordersAvailable = observedOrders.length > 0 && observedOrders.some(entry => entry.observedOrder !== null);
  const nonSmoothOrWrongOrder = observedOrders.some(entry => entry.observedOrder !== null && entry.consistentWithExpected === false);
  if (nonSmoothOrWrongOrder) findings.push(`Observed truncation-error order deviates from expected order ${expectedOrder} (±${orderTolerance}); the response may be non-smooth, not in the asymptotic range, or contaminated by noise/cancellation.`);
  const smoothTrend = trendSteps.length < 2 ? null : (!cancellationsSuspected && !nonSmoothOrWrongOrder && ordersAvailable);
  const trend: GradientTrend = {
    expectedOrder, orderTolerance, observedOrders, smoothTrend,
    cancellationsSuspected, nonSmoothOrWrongOrder,
    ...(trendSteps.length < 2 ? { reason: "Fewer than two usable perturbation sizes remain; the truncation-error trend cannot be estimated." }
      : cancellationsSuspected ? { reason: "Error grows again at the smallest perturbation size (round-off/cancellation suspected)." }
      : nonSmoothOrWrongOrder ? { reason: `Observed orders do not match the expected order ${expectedOrder} within ±${orderTolerance}; check smoothness and asymptotic range.` }
      : {}),
  };

  return {
    version: 1,
    ...(objective ? { objective } : {}),
    ...(unit ? { unit } : {}),
    designVariable: { name: dvName, value: dv.value === undefined ? null : dv.value as number, scale },
    adjoint,
    steps,
    bestStep,
    verification,
    trend,
    suspectSteps,
    findings: [...new Set(findings)],
    formula: "Central finite difference: dF/dx ≈ (F(x+h) - F(x-h)) / (2h); derivative error = centralDifference - adjointDerivative; relative error = |error| / |adjointDerivative| (undefined near zero); design-variable scaling reports scaledDerivative = derivative × scale and relativeStep = h / scale; expected central-difference truncation order is p (default 2), estimated between two perturbation sizes as observedOrder = ln(error_coarse/error_fine) / ln(h_coarse/h_fine); the derivative passes when the best usable step (smallest absolute error, excluding suspect/degraded/non-converged steps) satisfies every supplied absolute and relative tolerance.",
    assumptions: [
      "The objective is evaluated on the same physical design variable; designVariable.scale is the characteristic scale (x = scale × x_scaled) and is applied to both adjoint and central derivatives and to relative perturbation sizes h/scale so scaling is preserved in the report.",
      "Adjoint derivative, F(x+h), F(x-h) and optional F(x) are caller-supplied; the adjoint and each finite-difference evaluation should share the same objective definition, discretization and consistent unit system.",
      "Mesh-quality evidence is preserved per evaluation: preserved is trusted, degraded makes the comparison unassessed/unusable, unreported is carried with a finding; convergence evidence likewise records converged/failed and residual/iterations when supplied.",
      "A perturbation that changes topology or contact state is not a smooth derivative sample: it is flagged as a suspect perturbation and excluded from best-step selection and the trend, even if its raw difference looks small.",
      "A smooth central difference has error O(h^p) with expected p=2 (default), decreasing as h decreases until round-off/cancellation dominates; the tool recovers observed orders between usable perturbation sizes and flags non-monotonic error or orders outside expectedOrder ± orderTolerance.",
      "The best-step comparison uses raw derivatives (equivalently scaled derivatives, since scale cancels in error metrics); absolute and relative tolerances both apply when supplied, and a relative tolerance with a near-zero adjoint derivative is unassessable rather than divided by zero.",
    ],
    exclusions: [
      "No design-variable perturbation, mesh deformation, solver call or adjoint solve is performed; all derivatives and evidences are supplied by the caller.",
      "Changing topology, contact state, material/boundary-condition state or solver revision between perturbations is not repaired here; suspect steps are flagged and excluded rather than interpolated.",
      "A passing comparison verifies consistency of supplied derivatives under the declared tolerance, not adjoint implementation correctness for all responses or mesh-independent convergence of the underlying objective.",
      "No regression of derivative consistency across design-variable components, no higher-order Richardson extrapolation of the finite difference, and no automatic selection of h beyond reporting errors/trend are performed; zero/near-zero derivative relative errors stay undefined with a reason.",
      "Evidence labels are trusted as supplied; the tool does not inspect meshes, solver logs or residuals to verify them.",
    ],
  };
}

export function adjointGradientTool(): AppTool {
  return {
    name: "app__run_adjoint_gradient",
    description:
      "Read-only verification of an adjoint directional derivative against central finite differences over several perturbation sizes. Compares (forward - backward)/(2h) to the supplied adjoint derivative, preserves design-variable scaling (scaledDerivative = derivative × scale, relativeStep = h/scale), records mesh-quality and convergence evidence per adjoint/perturbation, flags and excludes perturbations that change topology or contact state or degrade/fail convergence, recovers observed truncation-error orders against expectedOrder/orderTolerance, detects round-off cancellation when error grows at the smallest h, picks the best usable step and assesses explicit absolute/relative tolerances (near-zero adjoint derivative leaves relative error undefined with a reason). Returns steps, bestStep, verification, trend, suspectSteps, findings, formula, assumptions and exclusions; never perturbs, solves or writes.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["designVariable", "adjoint", "finiteDifferences", "tolerance"],
      properties: {
        objective: { type: "string", minLength: 1 },
        unit: { type: "string", minLength: 1 },
        designVariable: {
          type: "object", additionalProperties: false, required: ["name"],
          properties: {
            name: { type: "string", minLength: 1 },
            value: { type: "number" },
            scale: { type: "number", exclusiveMinimum: 0, description: "Characteristic variable scale; scaled derivative = derivative × scale, relativeStep = h/scale (default 1)." },
          },
        },
        adjoint: {
          type: "object", additionalProperties: false, required: ["derivative"],
          properties: {
            derivative: { type: "number" },
            convergence: {
              type: "object", additionalProperties: false, required: ["converged"],
              properties: { converged: { type: "boolean" }, residual: { type: "number", minimum: 0 }, iterations: { type: "integer", minimum: 0 } },
            },
            meshQuality: { type: "string", enum: ["preserved", "degraded", "unreported"] },
          },
        },
        finiteDifferences: {
          type: "array", minItems: 1, maxItems: 50,
          items: {
            type: "object", additionalProperties: false, required: ["h", "forward", "backward"],
            properties: {
              h: { type: "number", exclusiveMinimum: 0 },
              forward: { type: "number" },
              backward: { type: "number" },
              base: { type: "number" },
              topologyChanged: { type: "boolean" },
              contactStateChanged: { type: "boolean" },
              meshQuality: { type: "string", enum: ["preserved", "degraded", "unreported"] },
              convergence: {
                type: "object", additionalProperties: false, required: ["converged"],
                properties: { converged: { type: "boolean" }, residual: { type: "number", minimum: 0 }, iterations: { type: "integer", minimum: 0 } },
              },
            },
          },
        },
        tolerance: {
          type: "object", additionalProperties: false,
          properties: { absolute: { type: "number", minimum: 0 }, relative: { type: "number", minimum: 0 } },
        },
        expectedOrder: { type: "number", exclusiveMinimum: 0 },
        orderTolerance: { type: "number", minimum: 0 },
      },
    },
    invoke: async (args) => verifyAdjointGradient(args as unknown as AdjointGradientOptions),
  };
}
