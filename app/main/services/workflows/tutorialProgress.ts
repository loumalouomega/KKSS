/**
 * Which steps of a tutorial a study has really done. Pure: derived from the
 * study on every call, so it keeps its place across restarts and never edits.
 * A step that cannot be checked says so and never ticks; a wrong value is named.
 */
import type { Json, Study } from "./contracts";

export interface TutorialStep { id: string; title: string; status: "done" | "todo" | "wrong" | "check-yourself"; detail?: string }

const record = (v: unknown): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);
const rows = (settings: unknown, key: string): Record<string, Json>[] => record(settings) && Array.isArray(settings[key]) ? (settings[key] as Json[]).filter(record) as Record<string, Json>[] : [];

/** What the structural tutorial asks for. */
const STRUCTURAL = { parts: ["Solid", "Support", "Load"], pressure: 100000, young: 210e9 };
export const CHECKED_TUTORIALS = ["structural"];

export function tutorialProgress(tutorial: string, study: Study, regions: readonly string[] | undefined, geometryReadable: boolean): TutorialStep[] {
  if (!CHECKED_TUTORIALS.includes(tutorial)) throw new Error(`Only these tutorials check their steps: ${CHECKED_TUTORIALS.join(", ")}.`);
  const assignments = rows(study.caseSettings, "assignments"), materials = rows(study.caseSettings, "materials");
  const on = (condition: string) => assignments.filter(a => a.conditionId === condition);
  const placed = (condition: string, region: string, what: string): TutorialStep => {
    const found = on(condition);
    if (!found.length) return { id: condition, title: what, status: "todo" };
    const wrong = found.find(a => a.smpPath !== region);
    return wrong ? { id: condition, title: what, status: "wrong", detail: `It is on "${String(wrong.smpPath)}"; the tutorial puts it on "${region}".` } : { id: condition, title: what, status: "done" };
  };
  const steps: TutorialStep[] = [];
  steps.push({ id: "geometry", title: "Open the geometry in a study", status: geometryReadable ? "done" : "todo" });
  if (regions === undefined) steps.push({ id: "parts", title: "Name the Parts and mesh them", status: study.mesh ? "check-yourself" : "todo", ...(study.mesh ? { detail: "The mesh's part names cannot be read here. Check this yourself." } : {}) });
  else {
    const missing = STRUCTURAL.parts.filter(p => !regions.includes(p));
    steps.push({ id: "parts", title: "Name the Parts and mesh them", status: missing.length ? "todo" : "done", ...(missing.length ? { detail: `Missing: ${missing.join(", ")}.` } : {}) });
  }
  const material = materials.find(m => m.smpPath === "Solid");
  const young = record(material?.values) ? (material!.values as Record<string, Json>).YOUNG_MODULUS : undefined;
  steps.push(!material ? { id: "material", title: "Give the Solid a material", status: materials.length ? "wrong" : "todo", ...(materials.length ? { detail: 'The material is not on "Solid".' } : {}) }
    : typeof young === "number" && young !== STRUCTURAL.young ? { id: "material", title: "Give the Solid a material", status: "wrong", detail: `Young's modulus is ${young}; the tutorial uses ${STRUCTURAL.young}.` }
      : { id: "material", title: "Give the Solid a material", status: "done" });
  steps.push(placed("displacement", "Support", "Fix the support"));
  const load = placed("surfacePressure", "Load", "Press on the load face");
  const value = record(on("surfacePressure")[0]?.values) ? (on("surfacePressure")[0]!.values as Record<string, Json>).value : undefined;
  steps.push(load.status === "done" && value !== STRUCTURAL.pressure ? { ...load, status: "wrong", detail: `The pressure is ${String(value)}; the tutorial uses ${STRUCTURAL.pressure}.` } : load);
  steps.push({ id: "run", title: "Solve the case", status: study.runs.some(r => r.state === "succeeded") ? "done" : "todo" });
  steps.push({ id: "review", title: "Look at the displacement and stress", status: "check-yourself", detail: "Check this yourself: compare the picture with the tutorial." });
  return steps;
}
