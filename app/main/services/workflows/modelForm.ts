/**
 * Model-form choices per built-in problemtype (roadmap item 26, pure).
 *
 * A mesh-sensitivity study answers "is the mesh fine enough"; a model-form
 * comparison answers "does the answer depend on a modelling choice I made"
 * — laminar or RANS-style turbulence, linear or non-linear material,
 * small- or total-Lagrangian elements. Which settings count is declared
 * here, app-side, from the built-in problemtypes' own enum fields in the
 * mesh submodule (the upstream declaration the item imagined would live
 * beside them; until it does, this table is pinned by test against each
 * problemtype's default case state, so a renamed field fails CI here
 * instead of in a user's sweep).
 *
 * A choice is an ordinary dotted case-settings path plus its legitimate
 * values: comparing two values is a two-row parameter sweep over that path,
 * previewed, enqueued and compared through the machinery that already
 * exists. Nothing here picks a winner — the parameter tables state the
 * difference and mark diverged rows.
 */
import type { Json } from "./contracts";

export interface ModelFormOption {
  value: Json;
  label: string;
}

export interface ModelFormChoice {
  /** Dotted path into the case settings (the sweep's parameterPath). */
  path: string;
  label: string;
  options: readonly ModelFormOption[];
}

export const MODEL_FORM_CHOICES: Readonly<Record<string, readonly ModelFormChoice[]>> = {
  structural: [
    {
      path: "values.problem.analysisType",
      label: "Linearity",
      options: [
        { value: "linear", label: "Linear" },
        { value: "non_linear", label: "Non-linear" },
      ],
    },
    {
      path: "values.problem.elementBase",
      label: "Element formulation",
      options: [
        { value: "SmallDisplacementElement", label: "Solid small displacements" },
        { value: "TotalLagrangianElement", label: "Solid total Lagrangian" },
        { value: "UpdatedLagrangianElement", label: "Solid updated Lagrangian" },
      ],
    },
  ],
  fluid: [
    {
      path: "values.problem.strategy",
      label: "Strategy",
      options: [
        { value: "monolithic", label: "Monolithic" },
        { value: "fractional_step", label: "Fractional step" },
        { value: "stokes", label: "Stokes (monolithic, linear)" },
      ],
    },
    {
      path: "values.problem.elementType",
      label: "Element",
      options: [
        { value: "qsvms", label: "Quasi-static VMS" },
        { value: "dvms", label: "Dynamic VMS" },
        { value: "fic", label: "FIC" },
        { value: "p2p1", label: "P2-P1 continuous (quadratic)" },
        { value: "weakly_compressible", label: "Weakly compressible" },
      ],
    },
  ],
  rans: [
    {
      path: "values.problem.turbulenceModel",
      label: "Turbulence model",
      options: [
        { value: "k_epsilon", label: "k-epsilon" },
        { value: "k_omega", label: "k-omega" },
        { value: "k_omega_sst", label: "k-omega SST" },
      ],
    },
  ],
  convectionDiffusion: [
    {
      path: "values.problem.analysisType",
      label: "Linearity",
      options: [
        { value: "linear", label: "Linear" },
        { value: "non_linear", label: "Non-linear" },
      ],
    },
  ],
  potentialFlow: [
    {
      path: "values.problem.formulation",
      label: "Formulation",
      options: [
        { value: "incompressible", label: "Incompressible" },
        { value: "compressible", label: "Compressible" },
      ],
    },
  ],
};

/** The declared model-form choices for a problemtype (empty when none). */
export function modelFormChoices(problemtypeId: string): readonly ModelFormChoice[] {
  return MODEL_FORM_CHOICES[problemtypeId] ?? [];
}

/** Dotted-path lookup mirroring the sweep's own traversal; undefined when absent. */
export function valueAtPath(root: unknown, dottedPath: string): Json | undefined {
  let current: unknown = root;
  for (const part of dottedPath.split(".")) {
    if (!current || typeof current !== "object" || Array.isArray(current)) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current as Json;
}
