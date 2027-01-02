import "../localization";
import { differenceText, renderStudyMap, tutorialText, type DifferenceValue, type StudyMapValue, type TutorialValue, probeText, type ProbeValue } from "./studyMapText";
import { t, translate } from "../../shared/i18n";
/**
 * Home screen: the config-driven main menu shown on launch (see homeConfig.ts),
 * plus the recent-files list.
 *
 * The buttons are static config; the recents list and the project-root line are
 * pushed from main over home:toWebview and re-pushed on `homeReady`, so a
 * reload replays them. Both arrive pre-formatted because this is a browser
 * bundle with no node:path.
 */
import { TUTORIALS } from "../../main/services/workflows/tutorialSpecs";
import { settingPaths, steppablePaths, sweepBounds, sweepPreview, sweepRows } from "./sweepInput";
import { WorkflowForm, type WorkflowField } from "./workflowForm";
import { setupUnitPanel } from "./unitPanel";
import { setupShaftPanel } from "./shaftPanel";
import { findingRows, showArgs, verdictRows, type SampleHistory } from "./findings";
import { HOME_BUTTONS } from "./homeConfig";
import { homeAvailability, REASON_TEXT } from "./availability";
import { WIZARD_FAMILIES, checklistRows, examplesFor, type NextStepPayload, type StepCommand, type WizardFamily } from "./wizard";
import { convergencePlots, monitorPlots } from "../../shared/convergencePlots";
import { sensitivityBarSvg, type SensitivityResult } from "../../main/services/workflows/sensitivity";
import { responseSurfaceSvg, type ResponseSurfaceResult } from "../../main/services/workflows/responseSurface";
import { SHELL_GLYPHS } from "../glyphs";
import type { HomeToWebview, ProjectRootInfo, RecentEntry, RecoveryInfo } from "../../main/ipc";

declare global {
  interface Window {
    homeApi: {
      post(message: unknown): void;
      onMessage(handler: (message: unknown) => void): void;
    };
  }
}

const api = window.homeApi;
const menu = document.getElementById("menu") as HTMLDivElement;

for (const { action, icon, label, description } of HOME_BUTTONS) {
  const button = document.createElement("button");
  button.className = "menu-btn card";
  button.title = description;

  const glyph = document.createElement("span");
  glyph.className = "menu-btn-icon toolbar-icon";
  glyph.innerHTML = SHELL_GLYPHS[icon];
  const text = document.createElement("span");
  text.className = "menu-btn-text";
  const title = document.createElement("span");
  title.className = "menu-btn-label";
  title.textContent = label;
  const detail = document.createElement("span");
  detail.className = "menu-btn-description";
  detail.textContent = description;
  text.append(title, detail);
  button.append(glyph, text);

  button.addEventListener("click", () => api.post({ type: "action", action }));
  menu.appendChild(button);
}

const recents = document.getElementById("recents") as HTMLElement;
const recentsList = document.getElementById("recents-list") as HTMLDivElement;

document
  .getElementById("recents-clear")!
  .addEventListener("click", () => api.post({ type: "clearRecents" }));

function renderRecents(entries: RecentEntry[]): void {
  recentsList.replaceChildren();
  for (const entry of entries) {
    const button = document.createElement("button");
    button.className = "recent-btn";
    // Folder in the tooltip, mirroring the native menu's row; and textContent
    // throughout — a file name is data, never markup.
    button.title = entry.description;

    const glyph = document.createElement("span");
    glyph.className = "recent-btn-icon toolbar-icon";
    glyph.innerHTML = SHELL_GLYPHS[entry.mode === "cad" ? "preMode" : "postMode"];
    const label = document.createElement("span");
    label.className = "recent-btn-label";
    label.textContent = entry.label;
    button.append(glyph, label);

    button.addEventListener("click", () =>
      api.post({ type: "openRecent", path: entry.path, mode: entry.mode })
    );
    recentsList.appendChild(button);
  }
  recents.hidden = entries.length === 0;
}

const recovery = document.getElementById("recovery") as HTMLElement;
const recoveryList = document.getElementById("recovery-list") as HTMLDivElement;

/** Task codes main stores with a checkpoint; anything unknown is simply not shown. */
function recoveryTaskText(code: string | undefined): string | null {
  return code === "kratosRun" ? t("A Kratos run was active.") : null;
}

function recoveryButton(label: string, key: string, type: "recoveryRestore" | "recoveryShow" | "recoveryDiscard", disabled = false): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn";
  button.textContent = label;
  button.disabled = disabled;
  button.addEventListener("click", () => api.post({ type, key }));
  return button;
}

function renderRecovery(entries: RecoveryInfo[]): void {
  recoveryList.replaceChildren();
  for (const entry of entries) {
    const row = document.createElement("div");
    row.className = "recovery-row";
    row.setAttribute("role", "group");
    // textContent throughout: a file name is data, never markup.
    const title = document.createElement("div");
    title.className = "recovery-title";
    title.textContent = entry.kind === "mesh"
      ? t("Mesh operations on {0}", { 0: entry.name })
      : entry.name ? t("Text editor changes to {0}", { 0: entry.name }) : t("Untitled text editor buffer");
    row.append(title);
    const detail = document.createElement("div");
    detail.className = "recovery-detail";
    const when = entry.savedAt ? t("Saved {0}", { 0: new Date(entry.savedAt).toLocaleString() }) : "";
    detail.textContent = [when, recoveryTaskText(entry.task)].filter(Boolean).join(" · ");
    if (detail.textContent) row.append(detail);
    if (entry.verdict !== "restorable") {
      const warn = document.createElement("div");
      warn.className = "recovery-warn";
      warn.setAttribute("role", "note");
      warn.textContent = entry.verdict === "sourceMissing"
        ? t("The original file no longer exists, so this cannot be restored.")
        : t("The file changed after this was saved, so it will not be restored over it.");
      row.append(warn);
    }
    const actions = document.createElement("div");
    actions.className = "recovery-actions";
    actions.append(
      recoveryButton(entry.kind === "mesh" ? t("Restore into a new tab") : t("Restore into the text editor"), entry.key, "recoveryRestore", entry.verdict !== "restorable"),
      recoveryButton(t("Show file"), entry.key, "recoveryShow"),
      recoveryButton(t("Discard"), entry.key, "recoveryDiscard"),
    );
    row.append(actions);
    recoveryList.append(row);
  }
  recovery.hidden = entries.length === 0;
}

const projectRootSection = document.getElementById("project-root") as HTMLElement;
const projectRootPath = document.getElementById("project-root-path") as HTMLElement;

const workflow = document.getElementById("workflow") as HTMLElement;
const workflowError = document.getElementById("workflow-error") as HTMLElement;
const studyPicker = document.getElementById("study-picker") as HTMLSelectElement;
const studyPickerLabel = document.getElementById("study-picker-label") as HTMLElement;
const studyReadiness = document.getElementById("study-readiness") as HTMLElement;
const environmentReport = document.getElementById("environment-report") as HTMLElement;
const queueStatus = document.getElementById("queue-status") as HTMLElement;
const runOutputPanel = document.getElementById("run-output-panel") as HTMLDetailsElement;
const runOutputTask = document.getElementById("run-output-task") as HTMLSelectElement;
const runOutputRefresh = document.getElementById("run-output-refresh") as HTMLButtonElement;
const runOutputMeta = document.getElementById("run-output-meta") as HTMLElement;
const runOutputLog = document.getElementById("run-output-log") as HTMLElement;
const duplicateButton = document.getElementById("study-duplicate") as HTMLButtonElement;
const planRunButton = document.getElementById("study-plan-run") as HTMLButtonElement;
const rebuildStaleButton = document.getElementById("study-rebuild-stale") as HTMLButtonElement;
const planSweepButton = document.getElementById("study-plan-sweep") as HTMLButtonElement;
const planGeometrySweepButton = document.getElementById("study-plan-geometry-sweep") as HTMLButtonElement;
const planAdaptiveButton = document.getElementById("study-plan-adaptive") as HTMLButtonElement;
let workflowSnapshot: { project?: { studies?: { id: string; handoff?: { units?: { length?: string | null } } }[]; queue?: { paused: boolean; tasks: { id: string; kind: string; state: string; runId: string }[] } }; queuePlanRevision?: string } | undefined;
let runOutputTimer: ReturnType<typeof setInterval> | undefined;
let runOutputState: { taskId: string; offset: number; text: string } = { taskId: "", offset: 0, text: "" };
let workflowAction: "show-finding" | "queue-preview" | "queue-enqueue" | "queue-resume" | "region-refs" | "region-preview" | "goal-seek-iterates" | "goal-seek-next" | "parameters-preview" | "study-map" | "tutorial" | "difference" | "probe" | undefined;
let manualRuntimeAvailable: boolean | undefined;
let selectedStudy: { id: string; name: string } | undefined;
let selectedRunId: string | undefined;
let activeStates: Record<string, string | undefined> = {};
let activeRunCount = 0;
let selectedRunHasResult = false;

/**
 * One call decides `disabled` for every study/queue button and states why in
 * `title` + `aria-description` (a disabled button is not focusable, so the
 * title is the sighted tooltip and the description covers AT that reads it).
 */
function refreshAvailability(): void {
  const queue = workflowSnapshot?.project?.queue;
  const result = homeAvailability({
    hasProjectFolder: !!projectRootPath.title,
    hasStudy: !!selectedStudy,
    manualRuntimeAvailable,
    states: activeStates,
    hasSelectedRun: !!selectedRunId,
    selectedRunHasResult,
    runCount: activeRunCount,
    monitorCount: (workflowSnapshot as { monitors?: Record<string, unknown[]> } | undefined)?.monitors?.[selectedStudy?.id ?? ""]?.length ?? 0,
    modelFormCount: (workflowSnapshot as { modelFormChoices?: unknown[] } | undefined)?.modelFormChoices?.length ?? 0,
    queue: { paused: !!queue?.paused, taskStates: (queue?.tasks ?? []).map(task => task.state) },
  });
  for (const [id, reason] of Object.entries(result)) {
    const button = document.getElementById(id) as HTMLButtonElement | null;
    if (!button) continue;
    button.disabled = !!reason;
    if (reason) {
      const text = translate(REASON_TEXT[reason]);
      button.title = text;
      button.setAttribute("aria-description", text);
    } else {
      button.removeAttribute("title");
      button.removeAttribute("aria-description");
    }
  }
}

const form = new WorkflowForm(workflow, () => projectRootPath.title);
let workflowPending = false;
function meshFields(ready: boolean): WorkflowField[] {
  return ready ? [{ name: "mesh", label: t("Mesh handling"), choices: [t("Reuse mesh"), t("Regenerate mesh")], value: t("Reuse mesh") }] : [];
}
function reuseMesh(values: Record<string, string>): boolean { return values.mesh === t("Reuse mesh"); }
/** Hold-on-not-converged plan policy: absent and "continue" both mean today's behaviour, so only "hold" is sent. */
function holdField(): WorkflowField {
  return { name: "whenNotConverged", label: t("When a run does not converge:"), choices: [t("Continue dependents"), t("Hold dependents")], value: t("Continue dependents") };
}
function holdDependents(values: Record<string, string>): boolean { return values.whenNotConverged === t("Hold dependents"); }
function meshReady(id: string): boolean {
  return (workflowSnapshot as { readiness?: Record<string, Record<string, string>> } | undefined)?.readiness?.[id]?.mesh === "ready";
}
function confirmAction(title: string, detail: string, accept: (values: Record<string, string>) => void, fields: WorkflowField[] = []): void { form.open(title, fields, accept, detail); }

/** Fills the findings list under a run review; each row with a target gets a Show action. */
function renderFindings(value: unknown): void {
  const list = document.getElementById("run-review-findings") as HTMLElement;
  list.replaceChildren();
  const rows = findingRows(value);
  list.hidden = !rows?.length;
  for (const row of rows ?? []) {
    const item = document.createElement("li");
    item.className = `finding finding-${row.severity}`;
    const text = document.createElement("span");
    text.textContent = `${row.severity === "warning" || row.severity === "error" ? "⚠ " : "ⓘ "}${row.message}`;
    item.append(text);
    const args = showArgs(row, selectedStudy?.id, selectedRunId);
    if (args) {
      const show = document.createElement("button");
      show.type = "button";
      show.className = "btn-link";
      show.textContent = t("Show");
      show.addEventListener("click", () => workflowCall("study_open", args, true));
      item.append(show);
    }
    if (row.fix && selectedStudy?.id) {
      const fixBtn = document.createElement("button");
      fixBtn.type = "button";
      fixBtn.className = "btn-link";
      fixBtn.textContent = t("Fix");
      const fix = row.fix;
      fixBtn.addEventListener("click", () => runFixTarget(selectedStudy!.id, fix, true));
      item.append(fixBtn);
    }
    list.append(item);
  }
}

const VERDICT_STATUS_TEXT = { pass: "Pass", marginal: "Marginal", fail: "Fail", "not-assessed": "Not assessed" } as const;

/** Discrete saved measurements only. The slider indexes samples, while the
 * plot uses their recorded times. Only Show frame opens the viewer. */
function sampleChart(history: SampleHistory): HTMLElement {
  const { points, limit, unit, firstViolation, worst, kind } = history;
  const box = document.createElement("div");
  box.className = "sample-chart";
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  let low = limit, high = limit;
  for (const { value } of points) {
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  const start = points[0].time, end = points[points.length - 1].time;
  const x = (time: number) => `${100 * ((time - start) / (end - start))}%`;
  const y = (v: number) => low === high ? "50%" : `${90 - 80 * ((v - low) / (high - low))}%`;
  const line = document.createElementNS(svg.namespaceURI, "line");
  line.setAttribute("x2", "100%");
  line.setAttribute("y1", y(limit));
  line.setAttribute("y2", y(limit));
  svg.append(line);
  const marker = document.createElementNS(svg.namespaceURI, "circle");
  marker.setAttribute("r", "6");
  marker.setAttribute("class", "sample-marker");
  for (const point of points) {
    const outside = kind === "max" ? point.value > limit : point.value < limit;
    const dot = document.createElementNS(svg.namespaceURI, outside ? "rect" : "circle");
    dot.setAttribute(outside ? "x" : "cx", x(point.time));
    dot.setAttribute(outside ? "y" : "cy", y(point.value));
    if (outside) {
      dot.setAttribute("width", "6");
      dot.setAttribute("height", "6");
      dot.setAttribute("transform", "translate(-3 -3)");
    } else dot.setAttribute("r", "3");
    svg.append(dot);
  }
  svg.append(marker);
  const axis = document.createElement("div");
  axis.className = "sample-axis";
  const key = document.createElement("span");
  key.textContent = t("Limit {0} {1}", { 0: limit, 1: unit });
  axis.append(`t=${start}`, key, `t=${end}`);
  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "0";
  slider.max = String(points.length - 1);
  slider.setAttribute("aria-label", t("Saved sample"));
  const output = document.createElement("output");
  const select = (i: number) => {
    const { time, value } = points[i];
    const margin = kind === "max" ? limit - value : value - limit;
    slider.value = String(i);
    marker.setAttribute("cx", x(time));
    marker.setAttribute("cy", y(value));
    output.textContent = `${i + 1}/${points.length} · t=${time} · ${value} ${unit} · ${t("Margin")} ${Number(margin.toPrecision(6))} ${unit}`;
    slider.setAttribute("aria-valuetext", output.textContent);
  };
  slider.addEventListener("input", () => select(slider.valueAsNumber));
  box.append(svg, axis, slider, output);
  const jump = (label: string, index: number) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-sm btn-outline";
    button.textContent = label;
    button.addEventListener("click", () => select(index));
    box.append(button);
  };
  if (firstViolation !== undefined) jump(t("First violation"), firstViolation);
  jump(t("Worst margin"), worst);
  if (history.source) {
    const { studyId, runId, path, revision, contour } = history.source;
    const show = document.createElement("button");
    show.type = "button";
    show.className = "btn btn-sm btn-primary";
    show.textContent = t("Show frame");
    show.addEventListener("click", () => workflowCall("study_open", {
      studyId, runId, stage: "results", sample: { path, revision, contour, time: points[slider.valueAsNumber].time },
    }, true));
    box.append(show);
  }
  select(worst);
  return box;
}

/** Fills the verdicts list under a run review: the study's own limits against
 *  this run's saved quantities. The status word carries the colour, never the
 *  colour alone; a fact quantity gets the same Show as a finding. */
function renderVerdicts(value: unknown): void {
  const list = document.getElementById("run-review-verdicts") as HTMLElement;
  list.replaceChildren();
  const rows = verdictRows(value);
  list.hidden = !rows?.length;
  for (const row of rows ?? []) {
    const item = document.createElement("li");
    item.className = `finding verdict verdict-${row.status}`;
    const text = document.createElement("div");
    const status = document.createElement("strong");
    status.className = "verdict-status";
    status.textContent = t(VERDICT_STATUS_TEXT[row.status]);
    text.append(status, document.createTextNode(` ${row.label}: ${row.detail}`));
    if (row.history) text.append(sampleChart(row.history));
    item.append(text);
    const args = row.stage && !row.history?.source ? showArgs({ severity: "warning", message: row.detail, stage: row.stage }, selectedStudy?.id, selectedRunId) : undefined;
    if (args) {
      const show = document.createElement("button");
      show.type = "button";
      show.className = "btn-link";
      show.textContent = t("Show");
      show.addEventListener("click", () => workflowCall("study_open", args, true));
      item.append(show);
    }
    list.append(item);
  }
}

function workflowCall(tool: string, args: Record<string, unknown>, keepReview = false): void {
  if (workflowPending) return;
  workflowAction = keepReview ? "show-finding" : ["queue_plan_preview", "queue_parameter_sweep_preview", "queue_geometry_sweep_preview", "queue_adaptive_preview", "queue_retry_variant_preview", "queue_derived_retry_preview", "queue_doubled_loads_preview", "queue_difference_preview", "queue_probe_preview"].includes(tool) ? "queue-preview"
    : tool === "queue_enqueue" ? "queue-enqueue" : tool === "queue_resume" ? "queue-resume"
    : tool === "goal_seek_iterates" ? "goal-seek-iterates" : tool === "goal_seek_next" ? "goal-seek-next"
    : tool === "study_region_references" ? "region-refs" : tool === "study_region_rename" && args.apply !== true ? "region-preview"
    : tool === "study_parameters_set" && args.apply !== true ? "parameters-preview" : undefined;
  workflowPending = true; form.setBusy(true);
  workflowError.hidden = true;
  api.post({ type: "workflow", tool: `app__${tool}`, args });
}

document.getElementById("workflow-check")!.addEventListener("click", () => {
  api.post({ type: "checkEnvironment" });
});
document.getElementById("study-create")!.addEventListener("click", () => {
  form.open(t("New study"), [
    { name: "source", label: t("Geometry file path (inside the project is portable):") },
    { name: "name", label: t("Study name:"), optional: true },
  ], ({source, name}) => workflowCall("study_create", { source, name: name || source.split(/[\\/]/).pop() || t("Study") }));
});
duplicateButton.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  form.open(t("Duplicate"), [{ name: "name", label: t("Name for the duplicate:"), value: t("{0} copy", {0: study.name}) }, ...meshFields(meshReady(study.id))],
    values => workflowCall("study_duplicate", { studyId: study.id, name: values.name, reuseMesh: reuseMesh(values) }));
});
planRunButton.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  form.open(t("Plan run"), [...meshFields(meshReady(study.id)), holdField()], values => {
    workflowCall("queue_plan_preview", { studyId: study.id, reuseMesh: reuseMesh(values), ...(holdDependents(values) ? { onNotConverged: "hold" } : {}) });
  });
});
rebuildStaleButton.addEventListener("click", () => {
  if (selectedStudy) workflowCall("queue_plan_preview", { studyId: selectedStudy.id, staleOnly: true });
});
/** "All combinations" or "Paired lists" → the tools' mode argument. */
const sweepModes = (): readonly string[] => [t("All combinations"), t("Paired lists")];
const parameterSweepModes = (): readonly string[] => [...sweepModes(), t("Latin Hypercube"), t("Sobol")];
const sweepMode = (inputs: Record<string, string>): "grid" | "paired" => inputs.combinations === t("Paired lists") ? "paired" : "grid";
const sweepSampling = (inputs: Record<string, string>): "latinHypercube" | "sobol" | undefined =>
  inputs.combinations === t("Latin Hypercube") ? "latinHypercube" : inputs.combinations === t("Sobol") ? "sobol" : undefined;
/** Names the sweep table offers: the study's parameters, then its case settings. */
function sweepNames(studyId: string): string[] {
  const study = (workflowSnapshot?.project?.studies as Array<{ id: string; caseSettings?: unknown; parameters?: { name: string }[] }> | undefined)?.find(s => s.id === studyId);
  return [...(study?.parameters ?? []).map(p => p.name), ...settingPaths(study?.caseSettings)];
}
planSweepButton.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  form.open(t("Plan sweep"), [
    { name: "parameters", label: t("Case settings or study parameters to sweep. For Latin Hypercube and Sobol, give the lowest and highest value."), table: { rows: [{ name: "values.problem.timeStep", values: "0.05, 0.1, 0.2" }], suggestions: sweepNames(study.id) },
      preview: inputs => sweepPreview(inputs.parameters, { mode: sweepMode(inputs), sampling: sweepSampling(inputs), count: Number(inputs.count), seed: Number(inputs.seed) }) },
    { name: "combinations", label: t("Combine the lists as:"), choices: parameterSweepModes(), value: t("All combinations") },
    { name: "count", label: t("Sampled rows (1–50, for Latin Hypercube or Sobol):"), value: "10" },
    { name: "seed", label: t("Seed (integer, for Latin Hypercube or Sobol):"), value: "1" },
    ...meshFields(meshReady(study.id)),
    holdField(),
    { name: "warmStart", label: t("Warm-start each row from the previous row's restart files:"), choices: [t("No"), t("Yes")], value: t("No") },
  ], inputs => {
    const sampling = sweepSampling(inputs);
    const policy = holdDependents(inputs) ? { onNotConverged: "hold" } : {};
    const warmStart = inputs.warmStart === t("Yes") ? { warmStart: true } : {};
    if (sampling) {
      const count = Number(inputs.count);
      const seed = Number(inputs.seed);
      if (!Number.isInteger(count) || count < 1 || count > 50) throw new Error(t("Enter an integer between 1 and 50 for sample count."));
      if (!Number.isInteger(seed)) throw new Error(t("Enter an integer for seed."));
      const parameters = sweepBounds(inputs.parameters);
      workflowCall("queue_parameter_sweep_preview", { studyId: study.id, reuseMesh: reuseMesh(inputs), parameters, sampling, count, seed, ...policy, ...warmStart });
      return;
    }
    const parameters = sweepRows(inputs.parameters, 4).map(entry => ({ path: entry.name, values: entry.values }));
    workflowCall("queue_parameter_sweep_preview", { studyId: study.id, reuseMesh: reuseMesh(inputs), parameters, mode: sweepMode(inputs), ...policy, ...warmStart });
  });
});
document.getElementById("study-plan-geometry-sweep")!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  form.open(t("Plan geometry sweep"), [
    { name: "variables", label: t("CAD document variables to sweep; the model must define them."), table: { rows: [{ name: "L", values: "10, 20, 30" }], suggestions: [] },
      preview: inputs => sweepPreview(inputs.variables, { mode: sweepMode(inputs), count: 0, seed: 1 }) },
    { name: "combinations", label: t("Combine the lists as:"), choices: sweepModes(), value: t("All combinations") },
    holdField(),
  ], inputs => {
    const variables = sweepRows(inputs.variables, 4);
    workflowCall("queue_geometry_sweep_preview", { studyId: study.id, variables, mode: sweepMode(inputs), ...(holdDependents(inputs) ? { onNotConverged: "hold" } : {}) });
  });
});
planAdaptiveButton.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  form.open(t("Plan adaptive refinement"), [
    { name: "cycles", label: t("Solve cycles (1–10):"), value: "3" },
    { name: "variable", label: t("Result field to adapt to:"), value: "DISPLACEMENT" },
    { name: "hMin", label: t("Minimum element size:"), value: "0.001" },
    { name: "hMax", label: t("Maximum element size:"), value: "0.01" },
    { name: "driver", label: t("Adaptation driver:"), choices: [t("Error indicator"), t("Hessian curvature")], value: t("Error indicator") },
    { name: "targetElements", label: t("Target elements (optional):"), optional: true },
    { name: "maxElements", label: t("Maximum elements (optional):"), optional: true },
    ...meshFields(meshReady(study.id)),
    holdField(),
    { name: "stopField", label: t("Stop quantity field (optional):"), optional: true },
    { name: "stopKind", label: t("Stop quantity kind:"), choices: ["Nodal", "Elemental", "Conditional"], value: "Nodal" },
    { name: "stopComponent", label: t("Stop quantity component:"), choices: ["scalar", "x", "y", "z", "magnitude"], value: "scalar" },
    { name: "stopRegion", label: t("Stop quantity region (optional, default global):"), optional: true },
    { name: "stopReduction", label: t("Stop quantity reduction:"), choices: ["max", "min", "mean", "median", "sum", "minAbs", "maxAbs", "std", "count", "q1", "q3", "iqr"], value: "max" },
    { name: "stopUnit", label: t("Stop quantity unit:"), optional: true },
    { name: "stopMode", label: t("Stop when the quantity change is within:"), choices: [t("No quantity stop"), t("Absolute tolerance"), t("Relative tolerance")], value: t("No quantity stop") },
    { name: "toleranceValue", label: t("Tolerance value:"), optional: true },
  ], inputs => {
    const cycles = Number(inputs.cycles);
    if (!Number.isInteger(cycles) || cycles < 1 || cycles > 10) throw new Error(t("Enter an integer between 1 and 10 for cycles."));
    const hMin = Number(inputs.hMin), hMax = Number(inputs.hMax);
    if (!Number.isFinite(hMin) || !Number.isFinite(hMax) || hMin <= 0 || hMax < hMin) throw new Error(t("Enter positive finite sizes with maximum at least minimum."));
    const optionalCount = (raw: string): number | undefined => {
      if (!raw.trim()) return undefined;
      const value = Number(raw);
      if (!Number.isInteger(value) || value < 1) throw new Error(t("Enter positive integers for target/maximum elements."));
      return value;
    };
    const targetElements = optionalCount(inputs.targetElements);
    const maxElements = optionalCount(inputs.maxElements);
    if (targetElements !== undefined && maxElements !== undefined && targetElements > maxElements) throw new Error(t("Target elements cannot exceed maximum elements."));
    let stopArgs: Record<string, unknown> = {};
    if (inputs.stopMode !== t("No quantity stop")) {
      if (!inputs.stopField.trim() || !inputs.stopUnit.trim()) throw new Error(t("Enter the stop quantity field and unit, or choose no quantity stop."));
      const toleranceValue = Number(inputs.toleranceValue);
      if (!inputs.toleranceValue.trim() || !Number.isFinite(toleranceValue) || toleranceValue < 0) throw new Error(t("Enter a finite tolerance >= 0."));
      stopArgs = {
        stopQuantity: {
          field: inputs.stopField.trim(), kind: inputs.stopKind, component: inputs.stopComponent,
          ...(inputs.stopRegion.trim() ? { region: inputs.stopRegion.trim() } : {}),
          reduction: inputs.stopReduction, unit: inputs.stopUnit.trim(),
        },
        ...(inputs.stopMode === t("Absolute tolerance") ? { tolerance: toleranceValue } : { relativeTolerance: toleranceValue }),
      };
    }
    workflowCall("queue_adaptive_preview", {
      studyId: study.id, reuseMesh: reuseMesh(inputs), cycles,
      variable: inputs.variable.trim(),
      mode: inputs.driver === t("Hessian curvature") ? "hessian" : "error",
      hMin, hMax,
      ...(targetElements !== undefined ? { targetElements } : {}),
      ...(maxElements !== undefined ? { maxElements } : {}),
      ...stopArgs,
      ...(holdDependents(inputs) ? { onNotConverged: "hold" } : {}),
    });
  });
});
document.getElementById("queue-resume")!.addEventListener("click", () => {
  const revision = workflowSnapshot?.queuePlanRevision;
  const tasks = workflowSnapshot?.project?.queue?.tasks ?? [];
  if (!revision || !tasks.length) return;
  const plan = tasks.map(task => `${task.kind}: ${task.id} (${task.state})`).join("\n");
  confirmAction(t("Resume queue"), `${t("Resume this exact persisted plan?\n\n{0}", {0: plan})}\n${revision}`, () => {
    workflowCall("queue_resume", { planRevision: revision });
  });
});
document.getElementById("queue-pause")!.addEventListener("click", () => workflowCall("queue_pause", {}));
document.getElementById("queue-cancel")!.addEventListener("click", () => {
  const tasks = workflowSnapshot?.project?.queue?.tasks ?? [];
  const task = tasks.find(row => ["dispatching", "running", "uncertain"].includes(row.state)) ?? tasks.find(row => ["waiting", "held"].includes(row.state));
  if (task) confirmAction(t("Cancel task"), t("Cancel {0} task {1}?", {0: task.kind, 1: task.id}), () => workflowCall("queue_cancel", { taskId: task.id }));
});
studyPicker.addEventListener("change", () => {
  selectedStudy = studyPicker.selectedOptions[0]
    ? { id: studyPicker.value, name: studyPicker.selectedOptions[0].textContent ?? "Study" }
    : undefined;
  refreshAvailability();
  if (selectedStudy) workflowCall("study_select", { studyId: selectedStudy.id });
});
for (const [id, stage] of [["study-open-geometry", "geometry"], ["study-open-mesh", "mesh"], ["study-open-case", "case"], ["study-open-results", "results"]] as const) {
  (document.getElementById(id) as HTMLButtonElement).addEventListener("click", () => {
    if (selectedStudy) workflowCall("study_open", { studyId: selectedStudy.id, stage, ...(stage === "results" && selectedRunId ? { runId: selectedRunId } : {}) });
  });
}
for (const [id, title, tool, name, label] of [
  ["study-relink-source", t("Relink geometry"), "study_relink_source", "sourcePath", t("Path to the replacement geometry file:")],
  ["study-attach-mesh", t("Attach mesh"), "study_attach_mesh", "meshPath", t("Exported mesh path:")],
] as const) document.getElementById(id)!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  form.open(title, [{ name, label }], values => workflowCall(tool, { studyId: study.id, ...values }));
});
document.getElementById("study-copy-source")!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  confirmAction(t("Copy geometry in project"), t("Copy this geometry into the project? The original file will stay unchanged."),
    () => workflowCall("study_copy_source_into_project", { studyId: study.id }));
});
document.getElementById("environment-retry")!.addEventListener("click", () => api.post({ type: "retrySimulationTools", install: false }));
document.getElementById("environment-install")!.addEventListener("click", () => api.post({ type: "retrySimulationTools", install: true }));
document.getElementById("environment-install-solver")!.addEventListener("click", () => api.post({ type: "installKratosSolver" }));
document.getElementById("study-set-case")!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  form.open(t("Set case snapshot"), [{ name: "settings", label: t("Case state JSON (the mesh viewer writes this beside the mesh):"), multiline: true }], values => {
    let caseSettings: unknown;
    try { caseSettings = JSON.parse(values.settings); } catch { throw new Error(t("Enter a JSON object.")); }
    if (!caseSettings || typeof caseSettings !== "object" || Array.isArray(caseSettings)) throw new Error(t("Enter a JSON object."));
    workflowCall("study_set_settings", { studyId: study.id, caseSettings });
  });
});
document.getElementById("study-import-run")!.addEventListener("click", () => {
  if (selectedStudy) workflowCall("study_import_run", { studyId: selectedStudy.id });
});
let pendingParameters: { studyId: string; parameters: unknown } | undefined;
document.getElementById("study-parameters")!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  form.open(t("Study parameters"), [
    { name: "parameters", label: t("Parameters as a JSON list of {name, expression, targets} (targets: {kind: caseSettings|meshing, path} or {kind: cadVariable, name}):"), value: "[]", multiline: true },
  ], values => {
    let parsed: unknown;
    try { parsed = JSON.parse(values.parameters); } catch { throw new Error(t("Enter a JSON array.")); }
    pendingParameters = { studyId: study.id, parameters: parsed };
    workflowCall("study_parameters_set", { studyId: study.id, parameters: parsed });
  });
});
document.getElementById("study-double-loads")!.addEventListener("click", () => {
  if (selectedStudy) workflowCall("queue_doubled_loads_preview", { studyId: selectedStudy.id });
});
document.getElementById("study-probe")!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  const found = (workflowSnapshot?.project?.studies as Array<{ id: string; caseSettings?: unknown }> | undefined)?.find(s => s.id === study.id);
  const paths = steppablePaths(found?.caseSettings);
  if (!paths.length) { form.open(t("Check before a long study"), [{ name: "none", label: t("This study has no case settings with a number to step. Set up its case first."), value: "" }], () => undefined); return; }
  form.open(t("Check before a long study"), [
    { name: "path", label: t("Three extra solves: one with tighter solver settings, and two with this number stepped up."), choices: paths, value: paths[0]! },
    { name: "step", label: t("Step, as a share of the number:"), value: "0.05" },
  ], values => {
    const step = Number(values.step);
    if (!(step > 0 && step <= 1)) throw new Error(t("Enter a step above 0 and at most 1."));
    workflowCall("queue_probe_preview", { studyId: study.id, path: values.path, relativeStep: step });
  });
});
document.getElementById("study-probe-read")!.addEventListener("click", () => {
  if (!selectedStudy) return;
  workflowCall("run_probe_check", { studyId: selectedStudy.id });
  workflowAction = "probe";
});
document.getElementById("study-transient")!.addEventListener("click", () => {
  const study = selectedStudy, runId = selectedRunId; if (!study || !runId) return;
  form.open(t("Start a transient from this run"), [
    { name: "timeStep", label: t("Time step (s):"), value: "1" },
    { name: "endTime", label: t("End time (s):"), value: "10" },
  ], values => workflowCall("study_transient_from_steady", { studyId: study.id, runId, timeStep: Number(values.timeStep), endTime: Number(values.endTime) }),
    t("Creates a new transient study that starts from the result of this run: a steady heat run, the last state of a flow run, or a static solid. Change its loads before running it."));
});
document.getElementById("study-compare-reference")!.addEventListener("click", () => {
  const study = selectedStudy, runId = selectedRunId; if (!study || !runId) return;
  form.open(t("Compare with another solver…"), [
    { name: "referencePath", label: t("Result file of the other program (.frd, .vtk …):") },
    { name: "field", label: t("Field in this run:"), value: "DISPLACEMENT" },
    { name: "referenceField", label: t("Field in the other file:"), value: "DISP" },
    { name: "unit", label: t("Unit in this run:"), value: "m" },
    { name: "referenceUnit", label: t("Unit in the other file:"), value: "m" },
  ], values => workflowCall("run_compare_reference", { studyId: study.id, runId, ...values }),
    t("Both results must be of the same problem. A difference does not say which one is right."));
});
document.getElementById("study-shrink")!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  form.open(t("Shrink a failing case…"), [
    { name: "maxRuns", label: t("Most solver runs:"), value: "60" },
    { name: "secondsPerRun", label: t("Time limit per run (s):"), value: "120" },
  ], values => workflowCall("study_shrink_failure", { studyId: study.id, maxRuns: Number(values.maxRuns), secondsPerRun: Number(values.secondsPerRun) }),
    t("Runs the solver many times on copies to find a small case that fails the same way. The study is not changed. Progress and a stop button are in the bottom panel."));
});
document.getElementById("study-assimilate")!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  form.open(t("Correct with measurements…"), [
    { name: "readings", label: t("Readings, one per line: time,x,y,z,value"), multiline: true, value: "" },
    { name: "initial", label: t("Starting temperature guess:"), value: "" },
    { name: "spread", label: t("How far off the guess may be:"), value: "" },
    { name: "noise", label: t("Measurement noise (standard deviation):"), value: "" },
    { name: "members", label: t("Ensemble members:"), value: "10" },
    { name: "min", label: t("Lowest possible temperature (optional):"), value: "", optional: true },
    { name: "max", label: t("Highest possible temperature (optional):"), value: "", optional: true },
  ], values => workflowCall("study_assimilate", { studyId: study.id, readings: values.readings, initial: Number(values.initial), spread: Number(values.spread), noise: Number(values.noise), members: Number(values.members), ...(values.min?.trim() ? { min: Number(values.min) } : {}), ...(values.max?.trim() ? { max: Number(values.max) } : {}) }),
    t("For transient heat studies. Runs the solver members × (measurement times + 1) times. The result is an estimate, not a simulation result."));
});
/** "a=1 MPa, b=m" as a record. */
const assignments = (text: string) => Object.fromEntries((text ?? "").split(",").map(part => part.split("=").map(s => s.trim())).filter(part => part.length === 2 && part[0] && part[1]) as [string, string][]);
document.getElementById("study-formula")!.addEventListener("click", () => {
  const study = selectedStudy, runId = selectedRunId; if (!study || !runId) return;
  form.open(t("Derived quantity with units…"), [
    { name: "formula", label: t("Formula (empty: the saved ones):"), value: "", optional: true },
    { name: "units", label: t("Field units (NAME=Pa, …):"), value: "", optional: true },
    { name: "constants", label: t("Constants (yield=250 MPa, …):"), value: "", optional: true },
    { name: "name", label: t("Save on the study as (optional):"), value: "", optional: true },
  ], values => {
    const definition = { formula: values.formula ?? "", units: assignments(values.units), constants: assignments(values.constants) };
    workflowCall(values.name?.trim() ? "study_formula_save" : "result_formula",
      values.name?.trim() ? { studyId: study.id, name: values.name, ...definition } : { studyId: study.id, runId, ...definition });
  }, t("Vector components are NAME_x, NAME_y, NAME_z. A field without a stated unit is evaluated but reported as unchecked."));
});
document.getElementById("study-highlight")!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  form.open(t("Show what a load acts on…"), [{ name: "region", label: t("Mesh region (SubModelPart):"), value: "" }],
    values => workflowCall("study_highlight_load", { studyId: study.id, region: values.region }));
});
document.getElementById("study-calibrate")!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  form.open(t("Calibrate from measurements…"), [
    { name: "parameters", label: t("Values to find, one per line: setting,minimum,maximum"), multiline: true, value: "materials.0.values.YOUNG_MODULUS,50e9,500e9" },
    { name: "measurements", label: t("Measurements, one per line: x,y,z,field,component,value,fit or check"), multiline: true, value: "0,0,0,DISPLACEMENT,z,0,fit\n0,0,0,DISPLACEMENT,z,0,check" },
    { name: "maxRuns", label: t("Most solver runs:"), value: "15" },
  ], values => workflowCall("study_calibrate", { studyId: study.id, parameters: values.parameters, measurements: values.measurements, maxRuns: Number(values.maxRuns) }),
    t("Solves copies of the case until it matches your measurements, and checks the result against the lines marked check. The study is not changed."));
});
document.getElementById("study-sensors")!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  form.open(t("Suggest sensor positions…"), [
    { name: "field", label: t("Result field:"), value: "DISPLACEMENT" },
    { name: "component", label: t("Component:"), choices: ["magnitude", "x", "y", "z"], value: "magnitude" },
    { name: "count", label: t("Number of sensors:"), value: "2" },
  ], values => workflowCall("sensor_mark", { studyId: study.id, field: values.field, component: values.component, count: Number(values.count) }),
    t("Uses the finished runs of this study and its variants, which must share one mesh. You need at least as many runs as sensors."));
});
document.getElementById("study-check-run")!.addEventListener("click", () => {
  if (selectedStudy && selectedRunId) workflowCall("run_check", { studyId: selectedStudy.id, runId: selectedRunId });
});
document.getElementById("study-check-doubled")!.addEventListener("click", () => {
  if (selectedStudy && selectedRunId) workflowCall("run_doubled_loads_check", { studyId: selectedStudy.id, runId: selectedRunId });
});
document.getElementById("study-turn")!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  const mirror = t("Mirrored in the x = 0 plane"), mm = t("Restated in millimetres (static only)");
  form.open(t("Make a turned copy"), [{ name: "transform", label: t("Create a new study on a copy of the mesh, with loads and supports changed too. The original is unchanged."), choices: [t("Turned 90° about Z"), mirror, mm], value: t("Turned 90° about Z") }],
    values => workflowCall("study_turned_copy", { studyId: study.id, ...(values.transform === mirror ? { transform: "mirror" } : values.transform === mm ? { transform: "millimetres" } : {}) }));
});
document.getElementById("study-zoom")!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  const numbers = (text?: string) => { const list = (text ?? "").split(/[,;\s]+/).filter(Boolean).map(Number); return list.length ? list : undefined; };
  form.open(t("Look closer at a hot spot"), [
    { name: "center", label: t("Point to look at (x, y, z; empty for the highest stress of the run):"), optional: true },
    { name: "size", label: t("Size of the box around it, in m (empty to choose for me):"), optional: true },
    { name: "levels", label: t("How many times to halve the elements there:"), choices: ["1", "2", "3", "4"], value: "2" },
  ], values => workflowCall("study_zoom", {
    studyId: study.id, ...(selectedRunId ? { runId: selectedRunId } : {}), center: numbers(values.center), size: numbers(values.size)?.[0], levels: Number(values.levels),
  }), t("Makes a new study of a box cut out of the mesh, refined and moved at its cut faces as in the solved part. Run it and open its review: it compares the stress with the whole part and says whether the box is large enough. This study is not changed."));
});
document.getElementById("study-crack")!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  const shapes = new Map([[t("Ellipse or circle"), "ellipse"], [t("Rectangle"), "rectangle"], [t("Straight, from an edge"), "straight"]]);
  form.open(t("Check a crack"), [
    { name: "shape", label: t("Shape of the crack:"), choices: [...shapes.keys()], value: t("Ellipse or circle") },
    { name: "center", label: t("Centre (x, y, z); for a straight crack, a point on its front:"), value: "0, 0, 0" },
    { name: "normal", label: t("Direction across the crack, the way it opens (x, y, z):"), value: "0, 0, 1" },
    { name: "direction", label: t("Direction along the crack, or the way a straight one grows (x, y, z; empty to choose for me):"), optional: true },
    { name: "a", label: t("Half its length along that direction, in m (a circle's radius):"), value: "" },
    { name: "b", label: t("Half its length the other way, in m (empty for the same):"), optional: true },
    { name: "sizes", label: t("Element sizes at the front, in m; one study for each (empty for a tenth of the smaller half length):"), optional: true },
    { name: "toughness", label: t("Fracture toughness of the material, in MPa·√m (empty for no verdict):"), optional: true },
  ], values => {
    const numbers = (text?: string) => { const list = (text ?? "").split(/[,;\s]+/).filter(Boolean).map(Number); return list.length ? list : undefined; };
    const one = (text?: string) => numbers(text)?.[0];
    const toughness = one(values.toughness);
    workflowCall("study_cracked_copy", {
      studyId: study.id, shape: shapes.get(values.shape ?? "") ?? "ellipse", center: numbers(values.center), normal: numbers(values.normal),
      direction: numbers(values.direction), a: one(values.a), b: one(values.b), sizes: numbers(values.sizes),
      ...(toughness === undefined ? {} : { toughness: toughness * 1e6 }),
    });
  }, t("Makes a new study for each element size, with the same supports, loads and material and a crack in the mesh. Run it and open its review: it compares the stress intensity along the crack's edge with the toughness. This study is not changed."));
});
document.getElementById("study-check-turned")!.addEventListener("click", () => {
  if (selectedStudy && selectedRunId) workflowCall("run_turned_check", { studyId: selectedStudy.id, runId: selectedRunId });
});
document.getElementById("study-map")!.addEventListener("click", () => {
  if (!selectedStudy || workflowPending) return;
  workflowCall("study_map", { studyId: selectedStudy.id });
  workflowAction = "study-map";
});
document.getElementById("study-bundle")!.addEventListener("click", () => {
  const study = selectedStudy, runId = selectedRunId; if (!study || !runId) return;
  form.open(t("Package for a colleague"), [{ name: "outputPath", label: t("Save the .zip as (full path):") }],
    values => workflowCall("run_verification_bundle", { runs: [{ studyId: study.id, runId }], outputPath: values.outputPath, apply: true }));
});
document.getElementById("study-tutorial")!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  const match = t("The one that fits this study");
  const titles = new Map(Object.entries(TUTORIALS).map(([key, spec]) => [translate(spec.title), key]));
  form.open(t("Tutorial steps"), [{ name: "tutorial", label: t("Tutorial"), choices: [match, ...titles.keys()], value: match }],
    values => { form.complete(); showTutorialSteps(study.id, titles.get(values.tutorial)); });
});
/** The study whose tutorial steps are on screen; they are asked for again when it changes. */
let tutorialShown: { studyId: string; tutorial?: string; text: string; seen: string } | undefined;
/** What the steps depend on. Every call pushes a new snapshot, so only a change here asks again. */
function studyState(studyId: string): string {
  return JSON.stringify(((workflowSnapshot?.project?.studies ?? []) as { id: string }[]).find(s => s.id === studyId) ?? null);
}
function showTutorialSteps(studyId: string, tutorial = tutorialShown?.studyId === studyId ? tutorialShown.tutorial : undefined): void {
  if (workflowPending) return;
  workflowCall("tutorial_progress", { studyId, ...(tutorial ? { tutorial } : {}) });
  workflowAction = "tutorial";
  tutorialShown = { studyId, tutorial, text: tutorialShown?.studyId === studyId ? tutorialShown.text : "", seen: studyState(studyId) };
}
/** The other studies of the project, offered by name. */
function otherStudies(studyId: string): { id: string; name: string }[] {
  return ((workflowSnapshot?.project?.studies ?? []) as { id: string; name: string }[]).filter(s => s.id !== studyId);
}
function askDifference(title: string, extra: { name: string; label: string; value?: string }[], accept: (base: string, other: string, values: Record<string, string>) => void): void {
  const study = selectedStudy; if (!study) return;
  const others = otherStudies(study.id);
  const names = others.map((s, i) => `${i + 1}. ${s.name}`);
  form.open(title, [{ name: "other", label: t("Compare with study:"), choices: names, value: names[0] }, ...extra], values => {
    const other = others[names.indexOf(values.other!)];
    if (!other) throw new Error(t("Choose a study to compare with."));
    accept(study.id, other.id, values);
  });
}
document.getElementById("study-difference")!.addEventListener("click", () => askDifference(t("Plan difference runs"), [],
  (studyId, otherStudyId) => workflowCall("queue_difference_preview", { studyId, otherStudyId })));
document.getElementById("study-difference-read")!.addEventListener("click", () => askDifference(t("Explain difference"), [
  { name: "field", label: t("Field (as saved on the run):"), value: "DISPLACEMENT" },
  { name: "component", label: t("Component:"), value: "magnitude" },
], (studyId, otherStudyId, values) => {
  workflowCall("run_explain_difference", { studyId, otherStudyId, field: values.field, component: values.component });
  workflowAction = "difference";
}));
document.getElementById("study-predict")!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  form.open(t("Predict result"), [
    { name: "field", label: t("Field (as saved on the run):"), value: "DISPLACEMENT" },
    { name: "component", label: t("Component:"), value: "magnitude" },
    { name: "region", label: t("Region:"), optional: true },
    { name: "low", label: t("Expected value, or the low end of the range:") },
    { name: "high", label: t("High end of the range:"), optional: true },
    { name: "unit", label: t("Unit:"), value: "mm" },
    { name: "reason", label: t("Why do you expect this?"), multiline: true },
  ], values => {
    const low = Number(values.low.replace(",", "."));
    const high = values.high ? Number(values.high.replace(",", ".")) : low;
    if (!Number.isFinite(low) || !Number.isFinite(high)) throw new Error(t("Enter a number."));
    if (workflowPending) return;
    workflowAction = undefined;
    workflowPending = true; form.setBusy(true);
    workflowError.hidden = true;
    api.post({ type: "prediction", studyId: study.id, prediction: { field: values.field, component: values.component, ...(values.region ? { region: values.region } : {}), low, high, unit: values.unit, reason: values.reason } });
  });
});
for (const [id, tool] of [["study-review-run", "run_review"], ["study-export-review", "run_review_export"]] as const) {
  (document.getElementById(id) as HTMLButtonElement).addEventListener("click", () => {
    if (selectedStudy && selectedRunId) workflowCall(tool, { studyId: selectedStudy.id, runId: selectedRunId });
  });
}
document.getElementById("study-region-refs")!.addEventListener("click", () => {
  if (selectedStudy) workflowCall("study_region_references", { studyId: selectedStudy.id });
});
let pendingRename: { studyId: string; renames: { from: string; to: string }[] } | undefined;
document.getElementById("study-region-rename")!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  form.open(t("Rename region references"), [
    { name: "from", label: t("Region path in the case settings (for example Structure/Inlet):") },
    { name: "to", label: t("New region path in the mesh:") },
  ], values => {
    pendingRename = { studyId: study.id, renames: [{ from: values.from.trim(), to: values.to.trim() }] };
    workflowCall("study_region_rename", { ...pendingRename, includeMonitors: true, apply: false });
  });
});
document.getElementById("study-compare-scale")!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  // A sweep puts each variant in its own study, so offer the whole family's runs.
  const studies = (workflowSnapshot as { project?: { studies?: { id: string; name: string; parentId?: string; runs?: { id: string; state?: string }[] }[] } } | undefined)?.project?.studies ?? [];
  const parent = studies.find(s => s.id === study.id)?.parentId ?? study.id;
  const runs = studies.filter(s => s.id === parent || s.parentId === parent)
    .flatMap(s => (s.runs ?? []).filter(r => r.state === "succeeded").map(r => ({ studyId: s.id, runId: r.id, label: `${s.name} · ${r.id.slice(0, 8)}` })));
  const choices = runs.map(r => r.label);
  form.open(t("Compare with one color scale…"), [
    { name: "left", label: t("Left run:"), choices, value: choices[0] ?? "" },
    { name: "right", label: t("Right run:"), choices, value: choices.at(-1) ?? "" },
    { name: "field", label: t("Result field:"), value: "DISPLACEMENT" },
    { name: "component", label: t("Component:"), choices: ["magnitude", "x", "y", "z"], value: "magnitude" },
    { name: "unit", label: t("Unit to show (optional):"), value: "", optional: true },
    { name: "leftUnit", label: t("Unit stored by the left run:"), value: "", optional: true },
    { name: "rightUnit", label: t("Unit stored by the right run:"), value: "", optional: true },
    { name: "steps", label: t("Result steps, left,right (if they differ):"), value: "", optional: true },
  ], values => {
    const left = runs.find(r => r.label === values.left), right = runs.find(r => r.label === values.right);
    if (!left || !right || left === right) throw new Error(t("Pick two different finished runs."));
    const steps = values.steps!.split(",").map(s => s.trim()).filter(Boolean);
    return workflowCall("run_compare_scale", {
      runs: [{ studyId: left.studyId, runId: left.runId, unit: values.leftUnit || undefined }, { studyId: right.studyId, runId: right.runId, unit: values.rightUnit || undefined }],
      field: values.field, component: values.component, unit: values.unit || undefined, steps: steps.length ? steps : undefined,
    });
  }, t("Opens both results side by side with the same color range. Units are optional: give all three or none."));
});
document.getElementById("study-compare-runs")!.addEventListener("click", () => {
  // mesh 5.17.0's in-editor run comparison on study runs: the selected run is
  // the left side, the form picks the right side from the study's other runs.
  // The Markdown report renders in the run-review area like every other
  // workflowResult string.
  const study = selectedStudy, leftRunId = selectedRunId; if (!study || !leftRunId) return;
  const runs = (workflowSnapshot as { project?: { studies?: { id: string; runs?: { id: string; state?: string }[] }[] } } | undefined)
    ?.project?.studies?.find(s => s.id === study.id)?.runs?.filter(r => r.id !== leftRunId) ?? [];
  if (!runs.length) return;
  const label = (r: { id: string; state?: string }): string => `${r.id.slice(0, 8)} · ${r.state ?? "?"}`;
  form.open(t("Compare runs"), [
    { name: "other", label: t("Other run (the selected run is the left side):"), choices: runs.map(label), value: label(runs[0]) },
  ], values => {
    const match = runs.filter(r => label(r) === values.other);
    if (match.length !== 1) throw new Error(t("Pick one of the listed runs."));
    workflowCall("run_compare", { studyId: study.id, leftRunId, rightRunId: match[0].id });
  });
});
document.getElementById("study-quantity-runs")!.addEventListener("click", () => {
  // Quantity Across Runs (roadmap item 37c): one saved monitor evaluated once
  // per run of the selected study, rendered like the comparison reports.
  const study = selectedStudy; if (!study) return;
  const monitors = ((workflowSnapshot as { monitors?: Record<string, { id: string; name: string }[]> } | undefined)?.monitors?.[study.id]) ?? [];
  if (!monitors.length) return;
  const label = (m: { id: string; name: string }): string => m.name !== m.id ? `${m.name} (${m.id})` : m.id;
  form.open(t("Quantity across runs"), [
    { name: "monitor", label: t("Saved monitor (evaluated once per run):"), choices: monitors.map(label), value: label(monitors[0]) },
  ], values => {
    const match = monitors.filter(m => label(m) === values.monitor);
    if (match.length !== 1) throw new Error(t("Pick one of the listed monitors."));
    workflowCall("run_quantity_table", { studyId: study.id, monitorId: match[0].id });
  });
});
document.getElementById("study-model-form")!.addEventListener("click", () => {
  // Model-form comparison (roadmap item 26): a two-row parameter sweep over
  // one declared modelling choice (current value vs one alternative) on the
  // reused mesh. The ordinary sweep preview/confirm flow then owns the
  // enqueue, and Compare variants tables the saved quantities afterwards.
  const study = selectedStudy; if (!study) return;
  type Choice = { path: string; label: string; current: unknown; options: { value: unknown; label: string }[] };
  const choices = ((workflowSnapshot as { modelFormChoices?: Choice[] } | undefined)?.modelFormChoices) ?? [];
  const pairs: { label: string; path: string; values: unknown[] }[] = [];
  for (const choice of choices) {
    const currentOption = choice.options.find(o => o.value === choice.current);
    if (!currentOption) continue;
    for (const alt of choice.options) {
      if (alt.value === choice.current) continue;
      pairs.push({
        label: t("{0}: {1} instead of {2}", { 0: choice.label, 1: alt.label, 2: currentOption.label }),
        path: choice.path,
        values: [choice.current, alt.value],
      });
    }
  }
  if (!pairs.length) return;
  form.open(t("Compare a modelling choice"), [
    { name: "pair", label: t("Modelling choice (current value first, alternative second):"), choices: pairs.map(p => p.label), value: pairs[0].label },
  ], values => {
    const match = pairs.filter(p => p.label === values.pair);
    if (match.length !== 1) throw new Error(t("Pick one of the listed choices."));
    workflowCall("queue_parameter_sweep_preview", {
      studyId: study.id, reuseMesh: true,
      parameters: [{ path: match[0].path, values: match[0].values }],
    });
  });
});
document.getElementById("study-refinement")!.addEventListener("click", () => {
  const study = selectedStudy, runId = selectedRunId; if (!study || !runId) return;
  form.open(t("Refinement metadata"), [
    { name: "method", label: t("Refinement method"), choices: ['uniform', 'adaptive'], value: 'adaptive' },
    { name: "characteristicSize", label: t("Characteristic size (required for adaptive meshes)"), optional: true },
    { name: "domainMeasure", label: t("Domain measure (uniform count-derived size only)"), optional: true },
    { name: "lengthUnit", label: t("Unit"), choices: ['m', 'cm', 'mm'], value: 'm' },
    { name: "dimension", label: t("Spatial dimension"), choices: ['1', '2', '3'], value: '3' },
    { name: "sizingDefinition", label: t("Sizing definition (same across levels)") },
    { name: "justification", label: t("Why this size represents refinement for the quantity"), multiline: true },
    { name: "comparable", label: t("Comparable geometry and discretization family confirmed"), choices: ['false', 'true'], value: 'false' },
    { name: "asymptotic", label: t("Asymptotic range assumed (not proven)"), choices: ['false', 'true'], value: 'false' },
  ], ({characteristicSize, domainMeasure, dimension, comparable, asymptotic, ...values}) => {
    workflowCall('run_refinement_set', { studyId: study.id, runId, ...values, dimension: Number(dimension), comparable: comparable === 'true', asymptotic: asymptotic === 'true',
      ...(characteristicSize ? { characteristicSize: Number(characteristicSize) } : {}), ...(domainMeasure ? { domainMeasure: Number(domainMeasure) } : {}) });
  });
});
document.getElementById("study-evaluate-quantity")!.addEventListener("click", () => {
  const study = selectedStudy; const runId = selectedRunId; if (!study || !runId) return;
  form.open(t("Evaluate quantity"), [
    { name: "field", label: t("Result field"), value: "DISPLACEMENT" },
    { name: "kind", label: t("Field location"), choices: ["Nodal", "Elemental", "Conditional"], value: "Nodal" },
    { name: "component", label: t("Component"), choices: ["scalar", "x", "y", "z", "magnitude"], value: "magnitude" },
    { name: "reduction", label: t("Reduction"), choices: ["min", "max", "minAbs", "maxAbs", "mean", "std", "median", "sum", "count", "q1", "q3", "iqr"], value: "max" },
    { name: "unit", label: t("Unit") },
    { name: "timeStep", label: t("Time step (optional)"), optional: true },
    { name: "region", label: t("Region or SubModelPart path"), value: "global" },
    { name: "resultPath", label: t("Result path (optional)"), optional: true },
  ], ({timeStep: rawStep, resultPath, ...values}) => {
    const timeStep = rawStep ? Number(rawStep) : undefined;
    if (timeStep !== undefined && (!Number.isSafeInteger(timeStep) || timeStep < 0)) throw new Error(t("Enter a non-negative integer time step."));
    workflowCall("run_quantity_evaluate", { studyId: study.id, runId, ...values, ...(timeStep !== undefined ? { timeStep } : {}), ...(resultPath ? { resultPath } : {}) });
  });
});
// Goal seek: gather the solved iterates (read-only), ask for the next value
// (read-only), then hand a one-value sweep to the usual preview -> enqueue ->
// start confirmations. Nothing here starts a solve.
interface GoalSeekRequest { studyId: string; path: string; quantity: Record<string, unknown>; spec: Record<string, number> }
let goalSeek: GoalSeekRequest | undefined;
document.getElementById("study-goal-seek")!.addEventListener("click", () => {
  const study = selectedStudy; if (!study) return;
  form.open(t("Goal seek"), [
    { name: "path", label: t("Case-settings parameter (dotted path):"), value: "values.problem.timeStep" },
    { name: "target", label: t("Target value of the quantity") },
    { name: "relTolerance", label: t("Relative tolerance"), value: "0.01" },
    { name: "lower", label: t("Lower bound of the parameter") },
    { name: "upper", label: t("Upper bound of the parameter") },
    { name: "maxStep", label: t("Maximum step") },
    { name: "initialStep", label: t("Initial step") },
    { name: "maxSolves", label: t("Maximum solves"), value: "6" },
    { name: "field", label: t("Result field"), value: "DISPLACEMENT" },
    { name: "kind", label: t("Field location"), choices: ["Nodal", "Elemental", "Conditional"], value: "Nodal" },
    { name: "component", label: t("Component"), choices: ["scalar", "x", "y", "z", "magnitude"], value: "magnitude" },
    { name: "reduction", label: t("Reduction"), choices: ["min", "max", "minAbs", "maxAbs", "mean", "std", "median", "sum", "count", "q1", "q3", "iqr"], value: "max" },
    { name: "unit", label: t("Unit") },
    { name: "time", label: t("Time (optional)"), optional: true },
    { name: "region", label: t("Region or SubModelPart path"), value: "global" },
  ], values => {
    const num = (name: string): number => {
      const n = Number(values[name]);
      if (!Number.isFinite(n)) throw new Error(t("Enter a finite number for {0}.", {0: name}));
      return n;
    };
    const spec = { target: num("target"), relTolerance: num("relTolerance"), lower: num("lower"), upper: num("upper"), maxStep: num("maxStep"), initialStep: num("initialStep"), maxSolves: num("maxSolves") };
    if (!Number.isSafeInteger(spec.maxSolves) || spec.maxSolves < 2) throw new Error(t("Enter at least two solves."));
    const time = values.time ? Number(values.time) : undefined;
    if (time !== undefined && !Number.isFinite(time)) throw new Error(t("Enter a finite number for {0}.", {0: "time"}));
    const quantity = { field: values.field, kind: values.kind, component: values.component, region: values.region, reduction: values.reduction, unit: values.unit, ...(time !== undefined ? { time } : {}) };
    goalSeek = { studyId: study.id, path: values.path, quantity, spec };
    workflowCall("goal_seek_iterates", { studyId: study.id, parameterPath: values.path, ...quantity });
  });
});
for (const [id, tool] of [["study-compare-variants", "variants_compare"], ["study-export-comparison", "variants_compare_export"]] as const) {
  (document.getElementById(id) as HTMLButtonElement).addEventListener("click", () => {
    if (selectedStudy) workflowCall(tool, { studyId: selectedStudy.id });
  });
}

// ---- New Simulation wizard ---------------------------------
// Step 1 picks a physics family, step 2 an example of it (or the user's own
// geometry); main extracts/picks, creates the study and answers `wizardDone`.
// The checklist below is rendered from the `nextStep` push main sends with every
// workflow state, so it follows the study as the user works.
/** The wizard's family step, reopenable with a CAD-intent suggestion as its
 *  preselected value and basis detail (the own-geometry round-trip). */
function openFamilyStep(value: string, detail: string | undefined, accept: (chosen: WizardFamily) => void): void {
  const families = WIZARD_FAMILIES.map(f => translate(f.label));
  form.open(translate("New simulation"), [
    { name: "family", label: translate("What do you want to simulate?"), choices: families, value },
  ], ({ family }) => {
    const chosen = WIZARD_FAMILIES[families.indexOf(family)];
    if (!chosen) throw new Error(translate("Choose a physics family."));
    accept(chosen);
  }, detail);
}

document.getElementById("study-wizard")!.addEventListener("click", () => {
  const families = WIZARD_FAMILIES.map(f => translate(f.label));
  openFamilyStep(families[0], undefined, (chosen) => {
    const examples = examplesFor(chosen.id);
    const own = translate("Use my own geometry");
    const labels = examples.map(e => translate(e.label));
    form.complete();
    form.open(translate("Start from"), [
      { name: "start", label: translate("Start from an example case or your own geometry:"), choices: [...labels, own], value: labels[0] ?? own },
    ], ({ start }) => {
      const example = examples[labels.indexOf(start)];
      workflowPending = true; form.setBusy(true); workflowError.hidden = true;
      api.post(example ? { type: "wizardStart", kind: "example", id: example.id } : { type: "wizardStart", kind: "own" });
    });
  });
});

const checklistSection = document.getElementById("study-checklist") as HTMLElement;
const checklistList = document.getElementById("study-checklist-list") as HTMLOListElement;
const COMMAND_BUTTON: Partial<Record<StepCommand, string>> = {
  "relink-source": "study-relink-source", "attach-mesh": "study-attach-mesh", "plan-run": "study-plan-run", "review-run": "study-review-run",
};
const COMMAND_STAGE: Partial<Record<StepCommand, "geometry" | "mesh" | "case">> = {
  "open-geometry": "geometry", "open-mesh": "mesh", "open-case": "case",
};
function runStepCommand(studyId: string, command: StepCommand): void {
  const stage = COMMAND_STAGE[command];
  if (stage) { workflowCall("study_open", { studyId, stage }); return; }
  // Everything else is an existing Home button (and so keeps its own availability rules).
  const button = document.getElementById(COMMAND_BUTTON[command] ?? "") as HTMLButtonElement | null;
  if (button && !button.disabled) button.click();
}
const FIX_FORM_BUTTON: Record<string, string> = {
  createStudy: "study-create",
  relinkSource: "study-relink-source",
  attachMesh: "study-attach-mesh",
  queuePreview: "study-plan-run",
  runReview: "study-review-run",
};
function runFixTarget(studyId: string, fix: { kind: string; form?: string; stage?: string; category?: string }, keepReview = false): void {
  if (fix.kind === "homeForm" && fix.form) {
    const button = document.getElementById(FIX_FORM_BUTTON[fix.form] ?? "") as HTMLButtonElement | null;
    if (button && !button.disabled) button.click();
    return;
  }
  if (fix.kind === "studyStage" && fix.stage) {
    workflowCall("study_open", { studyId, stage: fix.stage, ...(fix.stage === "results" && selectedRunId ? { runId: selectedRunId } : {}) }, keepReview);
    return;
  }
  if (fix.kind === "settings" && fix.category) {
    api.post({ type: "action", action: "settings" });
  }
}
function renderChecklist(value: unknown): void {
  checklistList.replaceChildren();
  const payload = value as NextStepPayload | null;
  checklistSection.hidden = !payload || !Array.isArray(payload.steps);
  if (!payload || !Array.isArray(payload.steps)) return;
  for (const row of checklistRows(payload)) {
    const item = document.createElement("li");
    item.className = `checklist-row${row.isNext ? " is-next" : ""}`;
    const text = document.createElement("span"); text.className = "checklist-text";
    const label = document.createElement("span"); label.className = "checklist-label"; label.textContent = translate(row.label);
    const state = document.createElement("span"); state.className = "checklist-state";
    state.textContent = [translate(row.stateLabel), row.why ? translate(row.why) : undefined].filter(Boolean).join(" \u00b7 ");
    text.append(label, state);
    const open = document.createElement("button"); open.type = "button"; open.className = "btn-link";
    open.textContent = translate(row.button); open.disabled = !row.enabled;
    if (row.why) { open.title = translate(row.why); }
    open.addEventListener("click", () => runStepCommand(payload.studyId, row.command));
    item.append(text, open);
    if (row.fix && row.enabled) {
      const fixBtn = document.createElement("button");
      fixBtn.type = "button";
      fixBtn.className = "btn-link";
      fixBtn.textContent = t("Fix");
      const fix = row.fix;
      fixBtn.addEventListener("click", () => runFixTarget(payload.studyId, fix));
      item.append(fixBtn);
    }
    checklistList.append(item);
  }
}

function renderWorkflow(raw: unknown): void {
  workflow.hidden = false;
  if (!raw || typeof raw !== "object") { studyPickerLabel.hidden = true; selectedStudy = undefined; activeStates = {}; refreshAvailability(); return; }
  const value = raw as { project?: { studies?: { id: string; name: string; parentId?: string; handoff?: { units?: { length?: string | null } }; runs?: { id: string; state?: string; artifacts: { role: string }[] }[] }[]; activeStudyId?: string; activeRunId?: string; queue?: { paused: boolean; tasks: { id: string; studyId: string; kind: string; state: string; runId: string }[] } }; readiness?: Record<string, Record<string, string>>; queuePlanRevision?: string; continueable?: Record<string, { labels: number[] }>; environment?: { manual?: { available: boolean }; requirementsComplete?: boolean } };
  manualRuntimeAvailable = value.environment ? !!value.environment.manual?.available && value.environment.requirementsComplete !== false : undefined;
  workflowSnapshot = value;
  // Only while the steps are still what the report area shows.
  const shown = tutorialShown;
  if (shown?.text && studyState(shown.studyId) !== shown.seen && document.getElementById("run-review")!.textContent === shown.text) queueMicrotask(() => showTutorialSteps(shown.studyId, shown.tutorial));
  const hasProject = !!value.project;
  const studies = hasProject ? value.project?.studies ?? [] : [];
  // A selected project folder is enough to create the first optional study;
  // the project.json file is initialized by the service on that first write.
  studyPicker.replaceChildren();
  for (const study of studies) {
    const option = document.createElement("option");
    option.value = study.id; option.textContent = study.name;
    studyPicker.append(option);
  }
  studyPickerLabel.hidden = studies.length === 0;
  const active = studies.find(s => s.id === value.project?.activeStudyId) ?? studies[0];
  const variantContainer = document.getElementById("variant-rows")!;
  variantContainer.replaceChildren();
  if (active) {
    studyPicker.value = active.id;
    selectedStudy = active;
    activeStates = value.readiness?.[active.id] ?? {};
    selectedRunId = value.project?.activeRunId ?? active.runs?.[Math.max(0, (active.runs?.length ?? 0) - 1)]?.id;
    activeRunCount = active.runs?.length ?? 0;
    selectedRunHasResult = !!active.runs?.some(r => r.id === selectedRunId && r.artifacts.some(a => a.role === "result"));
    const states = activeStates;
    studyReadiness.textContent = ["geometry", "mesh", "case", "run", "results"]
      .map(step => `${translate(step)}: ${translate(states[step] ?? "missing")}`).join(" · ");
    const parentId = active.parentId ?? active.id;
    const group = studies.filter(study => study.id === parentId || study.parentId === parentId);
    for (const study of group) {
      const rowTasks = value.project?.queue?.tasks.filter(task => task.studyId === study.id).sort((a, b) => value.project!.queue!.tasks.indexOf(a) - value.project!.queue!.tasks.indexOf(b)) ?? [];
      const latestRun = study.runs?.[study.runs.length - 1];
      const latestQueueRunId = [...rowTasks].reverse().find(task => task.kind === "solve")?.runId;
      const runId = latestQueueRunId ?? latestRun?.id;
      const tasks = rowTasks.filter(task => !runId || task.runId === runId);
      const selectedRun = study.runs?.find(run => run.id === runId);
      const failure = selectedRun && ["failed", "cancelled", "blocked"].includes(selectedRun.state ?? "") || tasks.some(task => ["failed", "cancelled", "blocked"].includes(task.state));
      const activeTask = tasks.some(task => ["dispatching", "running", "uncertain"].includes(task.state));
      const hasOpenTasks = rowTasks.some(task => ["waiting", "held", "dispatching", "running", "uncertain"].includes(task.state));
      const waitingTasks = tasks.filter(task => ["waiting", "held"].includes(task.state));
      const row = document.createElement("div"); row.className = "variant-row";
      const label = document.createElement("span"); label.className = "variant-row-label";
      const status = selectedRun?.state ?? (tasks.length ? tasks[tasks.length - 1].state : "not run");
      label.textContent = `${study.name} · ${translate(status)}${runId ? ` · ${runId.slice(0, 8)}` : ""}`;
      row.append(label);
      const actions = document.createElement("span"); actions.className = "variant-row-actions";
      if (!failure && !activeTask && waitingTasks.length && value.queuePlanRevision && manualRuntimeAvailable !== false) {
        const resume = document.createElement("button"); resume.type = "button"; resume.className = "btn-link"; resume.textContent = t("Resume row");
        resume.addEventListener("click", () => {
          const taskList = waitingTasks.map(task => `${task.kind}: ${task.state}`).join(" · ");
          confirmAction(t("Resume row"), t("Resume only {0} from the approved queue plan? Other waiting rows will stay held.\n\n{1}\nPlan revision: {2}", {0: study.name, 1: taskList, 2: value.queuePlanRevision}), () =>
            workflowCall("queue_resume_row", { taskId: waitingTasks[0].id, planRevision: value.queuePlanRevision }));
        });
        actions.append(resume);
      }
      if (failure && !hasOpenTasks) {
        const retry = document.createElement("button"); retry.type = "button"; retry.className = "btn-link"; retry.textContent = t("Retry row");
        retry.addEventListener("click", () => {
          form.open(t("Retry row"), meshFields(value.readiness?.[study.id]?.mesh === "ready"), values => {

            workflowCall("queue_retry_variant_preview", { studyId: study.id, reuseMesh: reuseMesh(values) });
          });
        });
        actions.append(retry);
      }
      // Continue a run that ended with restart files (the guided counterpart of
      // mesh 5.38.0's Restart card): a previewed plan over a new study whose
      // solve starts from the source run's restart. The service re-checks every
      // precondition with reasons; this button only gates on what the snapshot
      // already verified.
      const continueable = value.continueable?.[runId ?? ""];
      if (continueable && manualRuntimeAvailable !== false) {
        const label = continueable.labels[continueable.labels.length - 1];
        const cont = document.createElement("button"); cont.type = "button"; cont.className = "btn-link"; cont.textContent = t("Continue row");
        cont.addEventListener("click", () => {
          confirmAction(t("Continue row"), t("Continue {0} from run {1}'s restart label {2} into a new study? Nothing runs before the plan is previewed and approved.", { 0: study.name, 1: (runId ?? "").slice(0, 8), 2: String(label) }), () =>
            workflowCall("queue_plan_preview", { studyId: study.id, reuseMesh: true, continueFrom: { runId, label } }));
        });
        actions.append(cont);
      }
      // A finished topology run: solve what one density cut leaves (optimisedCut.ts).
      const settingsOf = (study as { caseSettings?: { problemtypeId?: string } }).caseSettings;
      if (runId && selectedRun?.state === "succeeded" && settingsOf?.problemtypeId === "optimization") {
        const check = document.createElement("button"); check.type = "button"; check.className = "btn-link"; check.textContent = t("Check this shape");
        check.addEventListener("click", () => form.open(t("Check this shape"), [{ name: "threshold", label: t("Density to cut at, as a share of full material:"), value: "0.5" }],
          values => workflowCall("study_from_cut", { studyId: study.id, runId, threshold: Number(values.threshold) }),
          t("Makes two new static studies with the same supports and loads: the solid part and the cut shape. A cut that leaves loose pieces or removes part of a support or loaded face makes nothing.")));
        actions.append(check);
      }
      // Why did it stop? Read-only diagnosis, and a derived retry that is only a
      // previewed plan over a new study (original run untouched).
      if (runId && selectedRun && ["failed", "cancelled", "succeeded"].includes(selectedRun.state ?? "")) {
        const diag = document.createElement("button"); diag.type = "button"; diag.className = "btn-link"; diag.textContent = t("Diagnose");
        diag.addEventListener("click", () => workflowCall("run_diagnose", { studyId: study.id, runId }));
        actions.append(diag);
        if (manualRuntimeAvailable !== false) {
          const derived = document.createElement("button"); derived.type = "button"; derived.className = "btn-link"; derived.textContent = t("Derived retry");
          derived.addEventListener("click", () =>
            confirmAction(t("Derived retry"), t("Preview a retry of run {0} as a new study with the diagnosed settings changes? The original run is untouched and nothing runs before you approve the plan.", { 0: runId.slice(0, 8) }), () =>
              workflowCall("queue_derived_retry_preview", { studyId: study.id, runId })));
          actions.append(derived);
        }
      }
      row.append(actions); variantContainer.append(row);
    }
  } else {
    selectedStudy = undefined; selectedRunId = undefined; activeStates = {}; activeRunCount = 0; selectedRunHasResult = false;
    studyReadiness.textContent = t("No studies yet.");
  }
  const queue = value.project?.queue;
  const tasks = queue?.tasks ?? [];
  queueStatus.textContent = tasks.length
    ? t("Queue {0}: {1}", {0: queue?.paused ? t("paused") : t("running"), 1: tasks.map(task => `${translate(task.kind)} ${translate(task.state)}`).join(" · ")})
    : t("Queue empty.");
  syncRunOutputPanel(tasks);
  refreshAvailability();
}

function formatCpu(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0 s";
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}h ${m}m ${s}s` : `${m}m ${s}s`;
}

function formatRss(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

function stopRunOutputPolling(): void {
  if (runOutputTimer !== undefined) {
    clearInterval(runOutputTimer);
    runOutputTimer = undefined;
  }
}

function requestRunOutput(resetOffset = false): void {
  const taskId = runOutputTask.value;
  if (!taskId) return;
  if (resetOffset || runOutputState.taskId !== taskId) {
    runOutputState = { taskId, offset: 0, text: "" };
  }
  api.post({ type: "queueTaskOutput", taskId, offset: runOutputState.offset });
}

function updateRunOutputTimer(): void {
  stopRunOutputPolling();
  if (runOutputPanel.hidden || !runOutputPanel.open || document.visibilityState !== "visible") return;
  const taskId = runOutputTask.value;
  if (!taskId) return;
  const task = workflowSnapshot?.project?.queue?.tasks.find(item => item.id === taskId);
  if (!task || !["dispatching", "running"].includes(task.state)) return;
  runOutputTimer = setInterval(() => {
    if (runOutputPanel.hidden || !runOutputPanel.open || document.visibilityState !== "visible") {
      stopRunOutputPolling();
      return;
    }
    requestRunOutput(false);
  }, 2000);
}

function syncRunOutputPanel(tasks: { id: string; kind: string; state: string; runId: string }[]): void {
  if (!tasks.length) {
    runOutputPanel.hidden = true;
    stopRunOutputPolling();
    runOutputTask.replaceChildren();
    runOutputMeta.textContent = "";
    runOutputLog.textContent = "";
    document.getElementById("run-output-chart")!.textContent = "";
    runOutputState = { taskId: "", offset: 0, text: "" };
    return;
  }
  runOutputPanel.hidden = false;
  const previous = runOutputTask.value;
  runOutputTask.replaceChildren();
  for (const task of tasks) {
    const option = document.createElement("option");
    option.value = task.id;
    option.textContent = `${translate(task.kind)} · ${translate(task.state)} · ${task.runId.slice(0, 8)}`;
    runOutputTask.append(option);
  }
  const preferred = tasks.some(task => task.id === previous)
    ? previous
    : tasks.find(task => task.kind === "solve" && ["running", "dispatching"].includes(task.state))?.id
      ?? [...tasks].reverse().find(task => task.kind === "solve")?.id
      ?? tasks[tasks.length - 1].id;
  const changed = preferred !== runOutputState.taskId;
  runOutputTask.value = preferred;
  if (runOutputPanel.open && changed) requestRunOutput(true);
  updateRunOutputTimer();
}

/** Residual against step while a solve runs; without a monitor, say so rather than draw a flat line. */
function renderLiveChart(history: { iteration: number; time: number; residual?: number; converged: boolean | null }[] | undefined, state: string | undefined, step: number | undefined,
  monitors: Parameters<typeof monitorPlots>[0] = []): void {
  const chart = document.getElementById("run-output-chart")!;
  const points = monitorPlots(monitors);
  if (!history?.some(s => s.residual !== undefined)) {
    chart.textContent = t("No live convergence stream: this task has no convergence monitor yet, or its solve publishes no residual (linear solves do not).");
    chart.insertAdjacentHTML("beforeend", points);
    return;
  }
  chart.innerHTML = convergencePlots(history) + points;
  if (state && ["cancelled", "failed", "uncertain"].includes(state)) {
    const marker = document.createElement("p");
    marker.textContent = t("Stopped at step {0} ({1}).", { 0: String(step), 1: translate(state) });
    chart.prepend(marker);
  }
}

function renderRunOutput(raw: unknown): void {
  if (!raw || typeof raw !== "object") return;
  const data = raw as {
    taskId?: string;
    stdout?: string;
    offset?: number;
    totalBytes?: number;
    truncated?: boolean;
    remote?: boolean;
    state?: string;
    convergence?: { label: string; step: number };
    monitors?: Parameters<typeof monitorPlots>[0];
    history?: { iteration: number; time: number; residual?: number; converged: boolean | null }[];
    resources?: { processCount: number; cpuSeconds: number; rssBytes: number };
    note?: string;
    error?: string;
  };
  if (data.taskId && data.taskId !== runOutputTask.value) return;
  if (data.error) {
    runOutputMeta.textContent = data.error;
    return;
  }
  const isNewTask = data.taskId !== runOutputState.taskId;
  const nextText = data.remote && !isNewTask && runOutputState.offset > 0
    ? (runOutputState.text + (data.stdout ?? "")).slice(-100_000)
    : (data.stdout ?? "");
  runOutputState = {
    taskId: data.taskId ?? runOutputTask.value,
    offset: typeof data.offset === "number" ? data.offset : 0,
    text: nextText,
  };
  renderLiveChart(data.history, data.state, data.convergence?.step, data.monitors);
  const metaParts: string[] = [];
  if (data.convergence?.label) metaParts.push(t("Convergence: {0}", { 0: data.convergence.label }));
  if (data.resources) {
    metaParts.push(t("Solver CPU {0} · RSS {1}", { 0: formatCpu(data.resources.cpuSeconds), 1: formatRss(data.resources.rssBytes) }));
  }
  if (data.truncated) metaParts.push(t("Showing last 100 kB"));
  if (data.note) metaParts.push(data.note);
  metaParts.push(t("Display only — convergence comes from the solver monitor, not log lines."));
  runOutputMeta.textContent = metaParts.join(" · ");
  const nearBottom = runOutputLog.scrollHeight - runOutputLog.scrollTop - runOutputLog.clientHeight < 24;
  runOutputLog.textContent = nextText;
  if (nearBottom) runOutputLog.scrollTop = runOutputLog.scrollHeight;
}

runOutputPanel.addEventListener("toggle", () => {
  if (runOutputPanel.open) {
    requestRunOutput(true);
    updateRunOutputTimer();
  } else {
    stopRunOutputPolling();
  }
});
runOutputTask.addEventListener("change", () => {
  if (runOutputPanel.open) requestRunOutput(true);
  updateRunOutputTimer();
});
runOutputRefresh.addEventListener("click", () => requestRunOutput(true));
document.addEventListener("visibilitychange", () => updateRunOutputTimer());

document
  .getElementById("project-root-change")!
  .addEventListener("click", () => api.post({ type: "chooseProjectRoot" }));
document
  .getElementById("project-root-clear")!
  .addEventListener("click", () => api.post({ type: "clearProjectRoot" }));

function renderProjectRoot(info: ProjectRootInfo): void {
  // Only an explicitly chosen root is shown; an inferred one would change every
  // time the focused document did.
  projectRootPath.textContent = info.display ?? "";
  projectRootPath.title = info.path ?? "";
  projectRootSection.hidden = !info.path;
  refreshAvailability();
}

api.onMessage((raw) => {
  const message = raw as HomeToWebview;
  if (message?.type === "recents") renderRecents(message.entries);
  if (message?.type === "recovery") renderRecovery(message.entries);
  else if (message?.type === "projectRoot") renderProjectRoot(message);
  else if (message?.type === "workflowState") renderWorkflow(message.value);
  else if (message?.type === "queueTaskOutput") renderRunOutput(message.value);
  else if (message?.type === "nextStep") renderChecklist(message.value);
  else if (message?.type === "wizardDone") { workflowPending = false; form.complete(); }
  else if (message?.type === "wizardSuggestion") {
    // Own-geometry pick carried CAD Part roles: propose the family (with its
    // basis stated) and let the user confirm or choose differently — the
    // study is created only on the confirm round-trip.
    workflowPending = false; form.complete();
    const suggested = WIZARD_FAMILIES.find(f => f.id === message.family);
    const basis = message.basis.map(b => `${b.part} (${b.role})`).join(", ");
    const detail = translate("Suggested from your model's Parts ({0}): {1}. You can choose a different family.", { 0: basis, 1: suggested ? translate(suggested.label) : message.family });
    openFamilyStep(suggested ? translate(suggested.label) : WIZARD_FAMILIES.map(f => translate(f.label))[0], detail, () => {
      workflowPending = true; form.setBusy(true); workflowError.hidden = true;
      api.post({ type: "wizardStart", kind: "ownConfirm", token: message.token });
    });
  }
  else if (message?.type === "environmentReport") {
    const report = message.value as {
      manual?: { available: boolean; executable?: string; version?: string; kratosVersion?: string; reason?: string; capabilities?: { threads: boolean; mpi: boolean; mpiReason?: string; mpiLauncher?: string }; applications?: { name: string; available: boolean; reason?: string }[] };
      tools?: { available: boolean; executable?: string; version?: string; kratosVersion?: string; reason?: string; applications?: { name: string; available: boolean; reason?: string }[] };
      directory?: string; writable?: boolean; directoryReason?: string; cpuCount?: number; memoryBytes?: number;
      suggestedThreads?: number; requirementsComplete?: boolean; host?: string;
    };
    manualRuntimeAvailable = !!report.manual?.available && report.requirementsComplete !== false && report.writable === true;
    const runtimeLine = (name: string, runtime: typeof report.manual): string => {
      if (!runtime) return `${name}: ${t("unavailable")}`;
      const identity = [runtime.executable, runtime.version && `Python ${runtime.version}`, runtime.kratosVersion && `Kratos ${runtime.kratosVersion}`].filter(Boolean).join(" · ");
      return `${name}: ${runtime.available ? t("available") : runtime.reason ?? t("unavailable")}${identity ? ` · ${identity}` : ""}`;
    };
    const applicationLines = [report.manual, report.tools].flatMap(runtime => runtime?.applications ?? []).map(application =>
      `${application.name}: ${application.available ? t("available") : application.reason ?? t("missing")}`);
    environmentReport.textContent = [
      report.host ? t("Checked on ssh host {0}: guided solves run there", {0: report.host}) : undefined,
      runtimeLine(t("Manual runs"), report.manual),
      runtimeLine(t("Assistant tools"), report.tools),
      ...new Set(applicationLines),
      t("Run directory{0}: {1}", {0: report.directory ? ` (${report.directory})` : "", 1: report.writable ? t("writable") : report.directoryReason ?? t("unavailable")}),
      report.requirementsComplete === false ? t("Required applications: this case has no declared built-in requirements, so verification is incomplete.") : undefined,
      report.cpuCount ? t("Available CPU cores: {0}", {0: report.cpuCount}) : undefined,
      report.memoryBytes ? t("Available memory: {0} GiB", {0: (report.memoryBytes / 1024 ** 3).toFixed(1)}) : undefined,
      report.suggestedThreads ? t("Suggested thread limit: {0}", {0: report.suggestedThreads}) : undefined,
      report.manual?.capabilities?.mpi === false ? t("MPI unavailable: {0}", {0: report.manual.capabilities.mpiReason}) : undefined,
      report.manual?.capabilities?.mpi === true ? t("MPI available via {0}: set MPI Ranks in Settings → Kratos to run guided solves on several ranks of this node.", {0: report.manual.capabilities.mpiLauncher}) : undefined,
    ].filter(Boolean).join("\n");
    (document.getElementById("environment-actions") as HTMLElement).hidden = !!report.tools?.available;
    // The managed solver runtime is local: offered only while this machine's manual runtime is unusable.
    (document.getElementById("environment-solver-actions") as HTMLElement).hidden = !!report.manual?.available || !!report.host;
    refreshAvailability();
  }
  else if (message?.type === "workflowResult") {
    workflowPending = false; form.complete();
    const value = message.value;
    // Show on a finding opens a viewer; the review it came from stays on screen.
    if (workflowAction === "show-finding") { workflowAction = undefined; return; }
    const plots = document.getElementById("run-review-plots")!;
    plots.replaceChildren();
    renderFindings(value);
    renderVerdicts(value);
    const samples = value && typeof value === "object" ? (value as { evidence?: { convergence?: { samples?: unknown } } }).evidence?.convergence?.samples : undefined;
    if (Array.isArray(samples) && samples.every(s => s && typeof s === "object" && typeof s.iteration === "number" &&
      (s.converged === null || typeof s.converged === "boolean"))) {
      plots.innerHTML = convergencePlots(samples);
    } else if (value && typeof value === "object") {
      const cmp = value as { sensitivity?: SensitivityResult[]; responseSurfaces?: ResponseSurfaceResult[] };
      const svgs = [
        ...(Array.isArray(cmp.sensitivity) ? cmp.sensitivity.map(sensitivityBarSvg) : []),
        ...(Array.isArray(cmp.responseSurfaces) ? cmp.responseSurfaces.map(responseSurfaceSvg) : []),
      ].filter(Boolean);
      if (svgs.length) plots.innerHTML = svgs.join("");
    }
    if (workflowAction === "goal-seek-iterates" && value && typeof value === "object" && goalSeek) {
      const found = value as { start?: number | null; iterates?: unknown[] };
      workflowCall("goal_seek_next", { ...goalSeek.spec, ...(typeof found.start === "number" ? { start: found.start } : {}), iterates: found.iterates ?? [] });
      return;
    }
    if (workflowAction === "goal-seek-next" && value && typeof value === "object" && goalSeek) {
      workflowAction = undefined;
      const request = goalSeek; goalSeek = undefined;
      const decision = value as { kind?: string; x?: number; y?: number; reason?: string };
      const review = document.getElementById("run-review") as HTMLElement;
      if (decision.kind === "reached") review.textContent = t("Goal reached: {0} = {1} gives {2}.", {0: request.path, 1: String(decision.x), 2: String(decision.y)});
      else if (decision.kind === "stopped") review.textContent = t("Goal seek stopped: {0}", {0: decision.reason ?? ""});
      else if (decision.kind === "notReached") review.textContent = t("Goal not reached: {0}", {0: decision.reason ?? ""});
      else if (decision.kind === "next" && typeof decision.x === "number") {
        review.textContent = t("Goal seek suggests {0} = {1}. Review the one-value sweep and confirm to queue it.", {0: request.path, 1: String(decision.x)});
        workflowCall("queue_parameter_sweep_preview", { studyId: request.studyId, reuseMesh: meshReady(request.studyId), mode: "grid", parameters: [{ path: request.path, values: [decision.x] }] });
      } else review.textContent = JSON.stringify(value, null, 2);
      return;
    }
    if (workflowAction === "study-map" && value && typeof value === "object") {
      workflowAction = undefined;
      // The map's own buttons are the ones the panel already has, so they keep their confirmations.
      renderStudyMap(document.getElementById("run-review") as HTMLElement, value as StudyMapValue,
        tool => document.getElementById(tool === "app__study_relink_source" ? "study-relink-source" : "study-plan-run")!.click());
      return;
    }
    if ((workflowAction === "tutorial" || workflowAction === "difference" || workflowAction === "probe") && value && typeof value === "object") {
      const text = workflowAction === "tutorial" ? tutorialText(value as TutorialValue) : workflowAction === "probe" ? probeText(value as ProbeValue) : differenceText(value as DifferenceValue);
      if (workflowAction === "tutorial" && tutorialShown) tutorialShown.text = text;
      workflowAction = undefined;
      (document.getElementById("run-review") as HTMLElement).textContent = text;
      return;
    }
    if (workflowAction === "region-refs" && value && typeof value === "object") {
      workflowAction = undefined;
      const report = (value as { report?: { available?: boolean; unavailableReason?: string; regions?: { path: string; status: string; possibleRename?: string; references: { owner: string; label: string }[] }[]; newRegions?: string[] } }).report;
      const lines: string[] = [t("Region references (matched by name only):")];
      if (!report?.available) lines.push(report?.unavailableReason ?? t("Not available for this mesh."));
      else {
        for (const row of report.regions ?? []) {
          const used = row.references.map(r => `${r.owner} ${r.label}`).join(", ");
          lines.push(`${row.status === "kept" ? "✓" : "✗"} ${row.path} — ${used}${row.possibleRename ? ` → ${t("possible rename: {0}", {0: row.possibleRename})}` : ""}`);
        }
        if (report.newRegions?.length) lines.push(t("In the mesh, not referenced: {0}", {0: report.newRegions.join(", ")}));
      }
      (document.getElementById("run-review") as HTMLElement).textContent = lines.join("\n");
      return;
    }
    if (workflowAction === "region-preview" && value && typeof value === "object" && pendingRename) {
      workflowAction = undefined;
      const preview = value as { wouldChange?: number; settingsRevision?: string; monitors?: string[]; monitorRevision?: string };
      const request = pendingRename; pendingRename = undefined;
      const rename = request.renames[0];
      if (preview.settingsRevision && preview.wouldChange) confirmAction(t("Rename region references"),
        t("Move {0} reference(s) from {1} to {2}? This updates study settings and these shared project mesh monitors: {3}.", {0: String(preview.wouldChange), 1: rename.from, 2: rename.to, 3: preview.monitors?.join(", ") || "—"}),
        () => workflowCall("study_region_rename", { ...request, apply: true, includeMonitors: true, expectedMonitorRevision: preview.monitorRevision, expectedSettingsRevision: preview.settingsRevision }));
      (document.getElementById("run-review") as HTMLElement).textContent = t("{0} reference(s) would change.", {0: String(preview.wouldChange ?? 0)});
      return;
    }
    if (workflowAction === "parameters-preview" && value && typeof value === "object" && pendingParameters) {
      workflowAction = undefined;
      const preview = value as { applied?: boolean; rows?: { parameter: string; expression: string; value: number | null; target: { kind: string; path?: string; name?: string }; oldValue?: number; status: string }[]; findings?: { message: string }[]; wouldChange?: number; proposedRevision?: string };
      const request = pendingParameters; pendingParameters = undefined;
      const describe = (row: NonNullable<typeof preview.rows>[number]): string =>
        row.target.kind === "cadVariable" ? t("CAD variable {0}", {0: row.target.name ?? ""})
        : `${row.target.kind === "meshing" ? t("mesh options") : t("case settings")} ${row.target.path ?? ""}`;
      const lines = (preview.rows ?? []).map(row =>
        `${row.parameter} = ${row.value === null ? "?" : String(row.value)} → ${describe(row)}` +
        (row.status === "unchanged" ? t(" (already {0})", {0: String(row.oldValue)})
          : row.status === "applied" ? `: ${String(row.oldValue)} → ${String(row.value)}` : ` (${row.status})`));
      const review = document.getElementById("run-review") as HTMLElement;
      if (preview.findings?.length) {
        review.textContent = t("Study parameters:\n{0}\n{1}", {0: lines.join("\n"), 1: preview.findings.map(f => f.message).join("\n")});
        return;
      }
      if (preview.proposedRevision && preview.wouldChange) confirmAction(t("Apply parameters"),
        t("Study parameters:\n{0}\n\nApply these bindings as one revision-bound edit? CAD variables are never written to the model.", {0: lines.join("\n")}),
        () => workflowCall("study_parameters_set", { studyId: request.studyId, parameters: request.parameters, apply: true, expectedParametersRevision: preview.proposedRevision }));
      review.textContent = t("Study parameters:\n{0}", {0: lines.join("\n") || t("No parameters.")});
      return;
    }
    if (workflowAction === "queue-preview" && value && typeof value === "object") {
      const preview = value as { preflight?: { blocking: string[] }; previewId?: string; summary?: string[]; variants?: { id: string; name: string; runtimeEstimate?: { available: boolean; seconds?: number } }[]; tasks?: { kind: string; id: string; runId: string }[]; runId?: string; nothingToDo?: boolean; nothingToRebuild?: boolean; reevaluate?: unknown[] };
      workflowAction = undefined;
      if (preview.nothingToDo || preview.nothingToRebuild) {
        const study = selectedStudy, runId = selectedRunId;
        const count = preview.reevaluate?.length ?? 0;
        (document.getElementById("run-review") as HTMLElement).textContent = preview.nothingToDo ? t("Everything is current; nothing to rebuild.") : t("Results are current, but {0} saved quantity(ies) were evaluated on a changed result.", {0: String(count)});
        if (preview.nothingToRebuild && study && runId) confirmAction(t("Re-evaluate quantities"), t("Replay the saved quantities of the previous run on the selected run's current result?"), () => workflowCall("run_quantity_reevaluate", { studyId: study.id, runId }));
        return;
      }
      let summary = preview.summary?.join("\n") ?? JSON.stringify(value, null, 2);
      // Ask for the expectation before the first result exists.
      const planned = selectedStudy && (workflowSnapshot?.project?.studies as Array<{ id: string; prediction?: unknown; runs?: Array<{ state: string }> }> | undefined)?.find(s => s.id === selectedStudy!.id);
      if (planned && !planned.prediction && !planned.runs?.some(r => r.state === "succeeded")) summary += "\n" + t("What do you expect? Record it with Predict result before starting.");
      const blocked = (preview.preflight?.blocking.length ?? 0) > 0;
      // One tick box per sweep row; a row switched off is not created or queued.
      const rows = (preview.variants?.length ?? 0) > 1 ? preview.variants! : [];
      const rowBoxes = rows.map(row => ({ name: `row-${row.id}`, label: row.runtimeEstimate?.available ? t("Queue row: {0} (about {1} s)", { 0: row.name, 1: String(Math.round(row.runtimeEstimate.seconds!)) }) : t("Queue row: {0}", { 0: row.name }), checkbox: true, value: "1" }));
      if (preview.previewId) confirmAction(blocked ? t("Run anyway") : t("Persist paused plan"), blocked
        ? t("The pre-solve check found problems that will likely make this solve wrong or fail.\n\n{0}\n\nPersist this paused plan anyway?", {0: summary})
        : t("Queue preview\n\n{0}\n\nPersist this paused plan?", {0: summary}), picked => {
        const skipStudyIds = rows.filter(row => !picked[`row-${row.id}`]).map(row => row.id);
        workflowCall("queue_enqueue", { previewId: preview.previewId, ...(skipStudyIds.length ? { skipStudyIds } : {}) });
      }, rowBoxes);
      (document.getElementById("run-review") as HTMLElement).textContent = t("Run plan preview:\n{0}", {0: summary});
      return;
    }
    if ((workflowAction === "queue-enqueue" || workflowAction === "queue-resume") && value && typeof value === "object") {
      const action = workflowAction;
      workflowAction = undefined;
      if (action === "queue-enqueue") {
        const queued = value as { planRevision?: string; tasks?: { kind: string; id: string; runId: string }[] };
        const taskList = queued.tasks?.map(task => `${task.kind}: ${task.id} · run ${task.runId}`).join("\n") ?? t("No tasks");
        if (queued.planRevision) confirmAction(t("Start plan"), t("The exact plan is persisted and paused. Start it now?\n\nPlan revision: {0}\n{1}", {0: queued.planRevision, 1: taskList}), () => {
          workflowCall("queue_resume", { planRevision: queued.planRevision });
        });
      }
      (document.getElementById("run-review") as HTMLElement).textContent = JSON.stringify(value, null, 2);
      return;
    }
    const review = document.getElementById("run-review") as HTMLElement;
    const saved = value && typeof value === "object" ? (value as { prediction?: { low?: number; high?: number; unit?: string; writtenAfterResult?: boolean; status?: string; detail?: string } | null }).prediction : undefined;
    if (saved?.detail) review.textContent = `${t("Your prediction")}: ${saved.detail}${saved.writtenAfterResult ? " " + t("(written after the result)") : ""}\n\n${JSON.stringify(value, null, 2)}`;
    else if (saved && saved.status === undefined) review.textContent = t("Prediction saved: {0} to {1} {2}.", {0: String(saved.low), 1: String(saved.high), 2: saved.unit ?? ""}) + (saved.writtenAfterResult ? " " + t("(written after the result)") : "");
    // A comparison with another program, or a shrunk case, reads as its sentences, not as raw data.
    else if (((value as { shrink?: boolean } | null)?.shrink === true || (value as { calibration?: boolean } | null)?.calibration === true || (value as { sensorMarks?: boolean } | null)?.sensorMarks === true || (value as { crackedCopies?: boolean } | null)?.crackedCopies === true || (value as { hotSpotZoom?: boolean } | null)?.hotSpotZoom === true || (value as { comparison?: boolean } | null)?.comparison === true || (value as { assimilation?: boolean } | null)?.assimilation === true || (value as { highlight?: boolean } | null)?.highlight === true || (value as { formulaCheck?: boolean } | null)?.formulaCheck === true || typeof (value as { comparison?: unknown } | null)?.comparison === "object") && typeof (value as { summary?: unknown }).summary === "string") review.textContent = (value as { summary: string }).summary;
    else review.textContent = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  }
  else if (message?.type === "workflowBusy") (document.getElementById("workflow-check") as HTMLButtonElement).disabled = message.busy;
  else if (message?.type === "workflowError") { workflowPending = false; form.fail(message.message); workflowError.textContent = message.message; workflowError.hidden = false; }
});

api.post({ type: "homeReady" });

const shaftInput = setupShaftPanel();
document.getElementById("shaft-attach")!.addEventListener("click", () => {
  const study = selectedStudy, shaft = shaftInput();
  if (study && shaft) workflowCall("study_shaft_set", { studyId: study.id, shaft });
});
setupUnitPanel();
