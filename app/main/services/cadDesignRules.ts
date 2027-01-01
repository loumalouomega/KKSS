/**
 * Design rules and the tolerance analysis of one open document, as cad's
 * provider.ts wires them: cad's `RulesHost` over KKSS's kernel worker, Parts
 * sidecar and progress toast.
 */
import { carryRules, type DesignRule } from "../../../cad/src/designRules";
import { RulesHost } from "../../../cad/src/rulesHost";
import type { RuleReadings } from "../../../cad/src/ruleMeasure";
import { evaluateVariables, resolveEditOps, type ParamVariable } from "../../../cad/src/editVariables";
import { applySuppression, effectiveVariables, findConfiguration, type ConfigurationState } from "../../../cad/src/configurations";
import type { EditOp } from "../../../cad/src/editOps";
import { replayTail } from "../../../cad/src/editsSidecar";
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

/** Runs a rebind with what the rules measure carried along as extra Parts, so that their ids follow the edit too. */
export async function rebindWithRules<R extends { parts: Part[] }>(host: RulesHost | undefined, parts: Part[], rebind: (parts: Part[]) => Promise<R>, save: () => Promise<void>): Promise<R> {
  const rules = host?.rules ?? [];
  if (!host || rules.length === 0) return rebind(parts);
  const carried = carryRules(parts, rules);
  const result = await rebind(carried.parts);
  const moved = carried.back(result.parts);
  if (host.moved(rules, moved.rules)) await save();
  return { ...result, parts: moved.parts };
}
