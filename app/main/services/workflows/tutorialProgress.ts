/**
 * Which steps of a tutorial a study has really done. Pure: derived from the
 * study on every call, so it keeps its place across restarts and never edits.
 * A step that cannot be checked says so and never ticks; a wrong value is named.
 * What each tutorial asks for mirrors tools/tutorials/cases.mjs (a test keeps
 * them the same).
 */
import type { Json, Study } from "./contracts";
import { TUTORIALS, type TutorialSpec } from "./tutorialSpecs";

export interface TutorialStep {
  id: string;
  /** English template; `args` fill its {0} placeholders. */
  title: string;
  args?: string[];
  status: "done" | "todo" | "wrong" | "check-yourself";
  detail?: string;
}

const record = (v: unknown): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);
const rows = (settings: unknown, key: string): Record<string, Json>[] => record(settings) && Array.isArray(settings[key]) ? (settings[key] as Json[]).filter(record) as Record<string, Json>[] : [];

export const CHECKED_TUTORIALS = Object.keys(TUTORIALS);

/** The regions a tutorial's mesh needs. */
export const tutorialRegions = (spec: TutorialSpec): string[] => [...new Set(spec.assignments.map(a => a[1]))];

/** The tutorial that best fits a study: same problem type, then most shared part names. */
export function guessTutorial(study: Study, regions: readonly string[] | undefined): string {
  const settings = record(study.caseSettings) ? study.caseSettings : {};
  const used = new Set([...(regions ?? []), ...rows(settings, "assignments").map(a => String(a.smpPath))]);
  const score = ([, spec]: [string, TutorialSpec]) =>
    (spec.problemtype === settings.problemtypeId ? 100 : 0) + tutorialRegions(spec).filter(r => used.has(r)).length;
  return Object.entries(TUTORIALS).reduce((best, entry) => score(entry) > score(best) ? entry : best)[0];
}

const same = (want: Json, got: Json): boolean =>
  typeof want === "number" || (typeof want === "string" && want !== "" && Number.isFinite(Number(want)))
    ? got !== null && got !== "" && typeof got !== "boolean" && Number(got) === Number(want)
    : JSON.stringify(want) === JSON.stringify(got);

/** Compares the values a tutorial states with what the study holds. */
function judge(expected: Record<string, Json>, actual: Json | undefined): Pick<TutorialStep, "status" | "detail"> {
  const values = record(actual) ? actual : {};
  const wrong = Object.keys(expected).find(key => values[key] !== undefined && !same(expected[key]!, values[key]!));
  if (wrong) return { status: "wrong", detail: `${wrong} is ${JSON.stringify(values[wrong])}; the tutorial uses ${JSON.stringify(expected[wrong])}.` };
  const unset = Object.keys(expected).filter(key => values[key] === undefined);
  return unset.length ? { status: "check-yourself", detail: `${unset.join(", ")} is not set here. Check the default.` } : { status: "done" };
}

export function tutorialProgress(tutorial: string, study: Study, regions: readonly string[] | undefined, geometryReadable: boolean): TutorialStep[] {
  const spec = TUTORIALS[tutorial];
  if (!spec) throw new Error(`Only these tutorials check their steps: ${CHECKED_TUTORIALS.join(", ")}.`);
  const assignments = rows(study.caseSettings, "assignments"), materials = rows(study.caseSettings, "materials");
  const needed = tutorialRegions(spec);
  const steps: TutorialStep[] = [];
  steps.push({ id: "geometry", title: "Open the geometry in a study", status: geometryReadable ? "done" : "todo" });
  if (regions === undefined) steps.push({ id: "parts", title: "Name the Parts and mesh them", status: study.mesh ? "check-yourself" : "todo", ...(study.mesh ? { detail: "The mesh's part names cannot be read here. Check this yourself." } : {}) });
  else {
    const missing = needed.filter(p => !regions.includes(p));
    steps.push({ id: "parts", title: "Name the Parts and mesh them", status: missing.length ? "todo" : "done", ...(missing.length ? { detail: `Missing: ${missing.join(", ")}.` } : {}) });
  }
  const stated = spec.materials.filter(([, values]) => Object.keys(values).length);
  for (const [region, values] of stated) {
    const found = materials.find(m => m.smpPath === region);
    steps.push({ id: stated.length > 1 ? `material:${region}` : "material", title: "Give {0} a material", args: [region],
      ...(found ? judge(values, found.values) : materials.length ? { status: "wrong", detail: `The material is not on "${region}".` } : { status: "todo" }) });
  }
  for (const [condition, region, values] of spec.assignments) {
    if (condition === "parts") continue;
    const repeated = spec.assignments.filter(a => a[0] === condition).length > 1;
    const step = { id: repeated ? `${condition}:${region}` : condition, title: "Set {0} on {1}", args: [spec.labels?.[condition] ?? LABELS[condition] ?? condition, region] };
    const ofKind = assignments.filter(a => a.conditionId === condition);
    const found = ofKind.find(a => a.smpPath === region);
    if (found) { steps.push({ ...step, ...judge(values, found.values) }); continue; }
    const astray = ofKind.find(a => !spec.assignments.some(b => b[0] === condition && b[1] === a.smpPath));
    steps.push(astray ? { ...step, status: "wrong", detail: `It is on "${String(astray.smpPath)}"; the tutorial puts it on "${region}".` } : { ...step, status: "todo" });
  }
  steps.push({ id: "run", title: "Solve the case", status: study.runs.some(r => r.state === "succeeded") ? "done" : "todo" });
  steps.push({ id: "review", title: "Look at the result", status: "check-yourself", detail: "Compare the picture with the tutorial." });
  return steps;
}

export const LABELS: Record<string, string> = {
  displacement: "the support", surfacePressure: "the pressure", inlet: "the inlet", outlet: "the outlet", slip: "the slip wall",
  noSlip: "the no-slip wall", temperature: "a temperature", thermalFace: "convection", heatFlux: "the heat source",
  farField: "the far field", topography: "the bed height", initialWaterLevel: "the water level",
};
