/**
 * Design rules, the tolerance analysis and the exploded views of one open
 * document, as cad's provider.ts wires them: cad's `RulesHost` and
 * `AssemblyHost` over KKSS's kernel worker, Parts sidecar and progress toast.
 */
import { AssemblyHost } from "../../../cad/src/assemblyHost";
import type { DesignRule } from "../../../cad/src/designRules";
import type { PlanReport, RemovalOptions, RemovalReport, UnitSpec } from "../../../cad/src/disassemblyHost";
import { carryStored } from "../../../cad/src/explodedViews";
import { RulesHost } from "../../../cad/src/rulesHost";
import type { RuleReadings } from "../../../cad/src/ruleMeasure";
import { evaluateVariables, resolveEditOps, type ParamVariable } from "../../../cad/src/editVariables";
import { applySuppression, effectiveVariables, findConfiguration, type ConfigurationState } from "../../../cad/src/configurations";
import type { EditOp } from "../../../cad/src/editOps";
import { replayTail } from "../../../cad/src/editsSidecar";
import type { PartsFile } from "../../../cad/src/partsSidecar";
import { resolvePlaneRefs } from "../../../cad/src/planeRefs";
import type { ConstructionPlane, HostToWebview, Part } from "../../../cad/src/protocol";
import type { OcctSourceFormat } from "./cadConfigState";
import type { ProgressToast } from "./notifications";

export interface DocumentRulesDeps {
  brep: boolean;
  /** The document as it is now. */
  state: () => { ops: EditOp[]; variables: ParamVariable[]; config: ConfigurationState; bakedThrough: number; planes: ConstructionPlane[]; parts: Part[] };
  read: () => Promise<{ bytes: Uint8Array; format: string }>;
  measure: (bytes: Uint8Array, format: OcctSourceFormat, ops: EditOp[], rules: DesignRule[], parts: Part[]) => Promise<RuleReadings>;
  save: (rules: DesignRule[]) => Promise<void>;
  progress: () => ProgressToast;
  post: (message: HostToWebview) => void;
}

export function documentRules(deps: DocumentRulesDeps): RulesHost {
  return new RulesHost({
    post: deps.post,
    measure: async (rules, overrides) => {
      if (!deps.brep) throw new Error("Design rules need a model of exact surfaces. A mesh has no faces to measure between.");
      const src = await deps.read(), now = deps.state();
      const ops = overrides
        ? resolveEditOps(now.ops, evaluateVariables(effectiveVariables(now.variables, now.config).variables.map((v) => (v.name in overrides ? { ...v, expr: String(overrides[v.name]) } : v))).values).ops
        : now.ops;
      const tail = replayTail(applySuppression(ops, findConfiguration(now.config, now.config.activeConfiguration)), now.bakedThrough);
      return deps.measure(src.bytes, src.format as OcctSourceFormat, resolvePlaneRefs(tail, now.planes).ops, rules, now.parts);
    },
    variables: () => { const now = deps.state(); return effectiveVariables(now.variables, now.config).variables; },
    save: deps.save,
    progress: async (task) => {
      const toast = deps.progress();
      let cancelled = false;
      toast.onCancel(() => { cancelled = true; });
      try { return await task((done) => toast.report(`Analysing tolerances… ${done} models rebuilt`), () => cancelled); }
      finally { toast.done(); }
    },
  });
}

export interface DocumentAssemblyDeps extends Pick<DocumentRulesDeps, "brep" | "state" | "read" | "post"> {
  check: (bytes: Uint8Array, format: OcctSourceFormat, ops: EditOp[], units: UnitSpec[], moving: string, options: RemovalOptions) => Promise<RemovalReport>;
  plan: (bytes: Uint8Array, format: OcctSourceFormat, ops: EditOp[], units: UnitSpec[], options: RemovalOptions & { base?: string }) => Promise<PlanReport>;
  save: () => Promise<void>;
}

/** Exploded views, and what stands in a part's way (cad's Assembly Steps panel). */
export function documentAssembly(deps: DocumentAssemblyDeps): AssemblyHost {
  const source = async (): Promise<[Uint8Array, OcctSourceFormat, EditOp[]]> => {
    if (!deps.brep) throw new Error("Only a model of solids can be taken apart.");
    const src = await deps.read(), now = deps.state();
    const tail = replayTail(applySuppression(now.ops, findConfiguration(now.config, now.config.activeConfiguration)), now.bakedThrough);
    return [src.bytes, src.format as OcctSourceFormat, resolvePlaneRefs(tail, now.planes).ops];
  };
  return new AssemblyHost({
    post: deps.post,
    parts: () => deps.state().parts,
    check: async (...asked) => deps.check(...(await source()), ...asked),
    plan: async (...asked) => deps.plan(...(await source()), ...asked),
    save: deps.save,
  });
}

/** What both need of the document, once its Parts sidecar is read. */
export interface StoredDeps extends Pick<DocumentRulesDeps, "brep" | "state" | "read" | "progress" | "post"> {
  kernel: Pick<typeof import("../cadComputeClient").cadCompute, "measureRules" | "checkPartRemoval" | "planAssemblySteps">;
  runtimePath: string;
  /** Writes the Parts with the rules and views as they are now. */
  save: () => Promise<void>;
}

/** The rules and exploded views of a document that was just opened. */
export function openStored(deps: StoredDeps, stored: PartsFile): [RulesHost, AssemblyHost] {
  const { kernel, runtimePath } = deps;
  const rules = documentRules({ ...deps, measure: (...asked) => kernel.measureRules(runtimePath, ...asked), save: () => deps.save() });
  const assembly = documentAssembly({ ...deps, check: (...asked) => kernel.checkPartRemoval(runtimePath, ...asked), plan: (...asked) => kernel.planAssemblySteps(runtimePath, ...asked) });
  rules.adopt(stored.rules);
  assembly.adopt(stored.explodedViews);
  return [rules, assembly];
}

/** Runs a rebind with the entities of the rules and exploded views carried along as extra Parts, so that their ids follow the edit too. */
export async function rebindWithStored<R extends { parts: Part[] }>(host: RulesHost | undefined, assembly: AssemblyHost | undefined, parts: Part[], rebind: (parts: Part[]) => Promise<R>, save: () => Promise<void>): Promise<R> {
  const rules = host?.rules ?? [], views = assembly?.views ?? [];
  if (rules.length + views.length === 0) return rebind(parts);
  const carried = carryStored(parts, rules, views);
  const result = await rebind(carried.parts);
  const moved = carried.back(result.parts);
  if ([host?.moved(rules, moved.rules), assembly?.moved(views, moved.views)].includes(true)) await save();
  return { ...result, parts: moved.parts };
}
