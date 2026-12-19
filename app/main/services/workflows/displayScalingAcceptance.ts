/**
 * Display-scaling and task-state acceptance audit over explicit records
 * (pure, Electron-free; no browser/Electron launched, no screenshots captured
 * or reviewed, no UI controls, dialogs, keyboard traversal or terminal toggles
 * exercised and no file, process, timer or network I/O).
 *
 * Audits the required task states (narrow Project rail, Hub review, paused
 * debugger, split Markdown preview and pending vault write) across both VS Code
 * themes (vscode-dark, vscode-light) and both interface languages (en, es) for
 * long translated labels, keyboard traversal, control reachability/no clipped,
 * unnamed or overlapping controls, canceled-dialog focus return, reviewed
 * screenshots and reviewed semantic JSON digests, plus the full existing
 * Electron scaling matrix of device scale factors 1/1.25/1.5/2 crossed with app
 * zooms 1/1.5 and terminal-toggle click checks. Missing records/combinations
 * and any failed check become blockers; nothing is launched or written.
 */
import type { AppTool } from "../chat/appTools";

export type DisplayTaskState =
  | "narrow-project-rail"
  | "hub-review"
  | "paused-debugger"
  | "split-markdown-preview"
  | "pending-vault-write";
export type DisplayTheme = "vscode-dark" | "vscode-light";
export type DisplayLanguage = "en" | "es";

const TASK_STATES: DisplayTaskState[] = [
  "narrow-project-rail",
  "hub-review",
  "paused-debugger",
  "split-markdown-preview",
  "pending-vault-write",
];
const THEMES: DisplayTheme[] = ["vscode-dark", "vscode-light"];
const LANGUAGES: DisplayLanguage[] = ["en", "es"];
const DEVICE_SCALE_FACTORS = [1, 1.25, 1.5, 2];
const APP_ZOOMS = [1, 1.5];

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const boolean = (value: unknown, path: string): boolean => {
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean.`);
  return value;
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function parseIssues(value: unknown, path: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 200) throw new Error(`${path} must be an array of up to 200 strings.`);
  return value.map((item, index) => nonEmpty(item, `${path}[${index}]`, 1000));
}
function taskStateKey(state: DisplayTaskState, theme: DisplayTheme, language: DisplayLanguage): string {
  return `${state}/${theme}/${language}`;
}
function scalingKey(deviceScaleFactor: number, appZoom: number): string {
  return `${deviceScaleFactor}@${appZoom}`;
}

interface ParsedTaskStateRecord {
  state: DisplayTaskState;
  theme: DisplayTheme;
  language: DisplayLanguage;
  longLabels: { checked: boolean; clipped: boolean };
  keyboard: { traversalPassed: boolean };
  controls: { reachable: boolean; clipped: boolean; unnamed: boolean; overlapping: boolean };
  dialogFocus: { canceledDialogFocusReturned: boolean };
  screenshotsReviewed: boolean;
  semanticDigestReviewed: boolean;
  issues: string[];
}
interface ParsedScalingRecord {
  deviceScaleFactor: number;
  appZoom: number;
  clipped: boolean;
  unnamed: boolean;
  overlapping: boolean;
  terminalToggleClickPassed: boolean;
  issues: string[];
}

export interface DisplayScalingTaskStateInput {
  state: DisplayTaskState;
  theme: DisplayTheme;
  language: DisplayLanguage;
  longLabels: { checked: boolean; clipped: boolean };
  keyboard: { traversalPassed: boolean };
  controls: { reachable: boolean; clipped: boolean; unnamed: boolean; overlapping: boolean };
  dialogFocus: { canceledDialogFocusReturned: boolean };
  screenshotsReviewed: boolean;
  semanticDigestReviewed: boolean;
  issues?: string[];
}

export interface DisplayScalingMatrixRecordInput {
  deviceScaleFactor: number;
  appZoom: number;
  clipped: boolean;
  unnamed: boolean;
  overlapping: boolean;
  terminalToggleClickPassed: boolean;
  issues?: string[];
}

export interface DisplayScalingAcceptanceOptions {
  taskStates: DisplayScalingTaskStateInput[];
  scalingMatrix: DisplayScalingMatrixRecordInput[];
}

export interface DisplayScalingTaskStateReport {
  state: DisplayTaskState;
  theme: DisplayTheme;
  language: DisplayLanguage;
  longLabels: { checked: boolean; clipped: boolean; passed: boolean };
  keyboard: { traversalPassed: boolean; passed: boolean };
  controls: { reachable: boolean; clipped: boolean; unnamed: boolean; overlapping: boolean; passed: boolean };
  dialogFocus: { canceledDialogFocusReturned: boolean; passed: boolean };
  screenshotsReviewed: boolean;
  semanticDigestReviewed: boolean;
  passed: boolean;
  issues: string[];
}

export interface DisplayScalingMatrixReport {
  deviceScaleFactor: number;
  appZoom: number;
  clipped: boolean;
  unnamed: boolean;
  overlapping: boolean;
  terminalToggleClickPassed: boolean;
  passed: boolean;
  issues: string[];
}

export interface DisplayScalingMissingTaskState {
  state: DisplayTaskState;
  theme: DisplayTheme;
  language: DisplayLanguage;
  key: string;
}

export interface DisplayScalingMissingCombination {
  deviceScaleFactor: number;
  appZoom: number;
  key: string;
}

export interface DisplayScalingAcceptanceReport {
  version: 1;
  required: {
    taskStates: DisplayTaskState[];
    themes: DisplayTheme[];
    languages: DisplayLanguage[];
    deviceScaleFactors: number[];
    appZooms: number[];
  };
  taskStates: DisplayScalingTaskStateReport[];
  missingTaskStates: DisplayScalingMissingTaskState[];
  scalingMatrix: DisplayScalingMatrixReport[];
  missingScalingCombinations: DisplayScalingMissingCombination[];
  summary: {
    requiredStates: number;
    requiredThemes: number;
    requiredLanguages: number;
    requiredThemeLanguageCombosPerState: number;
    expectedTaskStateRecords: number;
    recordedTaskStateRecords: number;
    passedTaskStateRecords: number;
    failedTaskStateRecords: number;
    missingTaskStateRecords: number;
    expectedScalingCombinations: number;
    recordedScalingRecords: number;
    passedScalingRecords: number;
    failedScalingRecords: number;
    missingScalingRecords: number;
    reviewedScreenshots: number;
    reviewedSemanticDigests: number;
    blockerCount: number;
  };
  status: "verified" | "gaps";
  blockers: string[];
  requiresReview: true;
  applied: false;
  executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

export function evaluateDisplayScalingAcceptance(options: DisplayScalingAcceptanceOptions): DisplayScalingAcceptanceReport {
  if (!isObject(options)) throw new Error("Display-scaling acceptance arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;

  if (!Array.isArray(opts.taskStates) || opts.taskStates.length > 20) throw new Error("taskStates must be an array of up to 20 entries.");
  const taskStateRecords: ParsedTaskStateRecord[] = [];
  const seenTaskStates = new Set<string>();
  for (let index = 0; index < opts.taskStates.length; index++) {
    const raw = opts.taskStates[index];
    const path = `taskStates[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    if (!TASK_STATES.includes(raw.state as DisplayTaskState)) {
      throw new Error(`${path}.state must be narrow-project-rail, hub-review, paused-debugger, split-markdown-preview or pending-vault-write.`);
    }
    if (!THEMES.includes(raw.theme as DisplayTheme)) throw new Error(`${path}.theme must be vscode-dark or vscode-light.`);
    if (!LANGUAGES.includes(raw.language as DisplayLanguage)) throw new Error(`${path}.language must be en or es.`);
    const state = raw.state as DisplayTaskState;
    const theme = raw.theme as DisplayTheme;
    const language = raw.language as DisplayLanguage;
    const key = taskStateKey(state, theme, language);
    if (seenTaskStates.has(key)) throw new Error(`Duplicate task-state record for ${key}.`);
    seenTaskStates.add(key);

    if (!isObject(raw.longLabels)) throw new Error(`${path}.longLabels must be an object.`);
    const longLabels = {
      checked: boolean(raw.longLabels.checked, `${path}.longLabels.checked`),
      clipped: boolean(raw.longLabels.clipped, `${path}.longLabels.clipped`),
    };
    if (!isObject(raw.keyboard)) throw new Error(`${path}.keyboard must be an object.`);
    const keyboard = {
      traversalPassed: boolean(raw.keyboard.traversalPassed, `${path}.keyboard.traversalPassed`),
    };
    if (!isObject(raw.controls)) throw new Error(`${path}.controls must be an object.`);
    const controls = {
      reachable: boolean(raw.controls.reachable, `${path}.controls.reachable`),
      clipped: boolean(raw.controls.clipped, `${path}.controls.clipped`),
      unnamed: boolean(raw.controls.unnamed, `${path}.controls.unnamed`),
      overlapping: boolean(raw.controls.overlapping, `${path}.controls.overlapping`),
    };
    if (!isObject(raw.dialogFocus)) throw new Error(`${path}.dialogFocus must be an object.`);
    const dialogFocus = {
      canceledDialogFocusReturned: boolean(raw.dialogFocus.canceledDialogFocusReturned, `${path}.dialogFocus.canceledDialogFocusReturned`),
    };
    taskStateRecords.push({
      state, theme, language, longLabels, keyboard, controls, dialogFocus,
      screenshotsReviewed: boolean(raw.screenshotsReviewed, `${path}.screenshotsReviewed`),
      semanticDigestReviewed: boolean(raw.semanticDigestReviewed, `${path}.semanticDigestReviewed`),
      issues: parseIssues(raw.issues, `${path}.issues`),
    });
  }

  if (!Array.isArray(opts.scalingMatrix) || opts.scalingMatrix.length > 8) throw new Error("scalingMatrix must be an array of up to 8 entries.");
  const scalingRecords: ParsedScalingRecord[] = [];
  const seenScaling = new Set<string>();
  for (let index = 0; index < opts.scalingMatrix.length; index++) {
    const raw = opts.scalingMatrix[index];
    const path = `scalingMatrix[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    if (!DEVICE_SCALE_FACTORS.includes(raw.deviceScaleFactor as number)) {
      throw new Error(`${path}.deviceScaleFactor must be 1, 1.25, 1.5 or 2.`);
    }
    if (!APP_ZOOMS.includes(raw.appZoom as number)) throw new Error(`${path}.appZoom must be 1 or 1.5.`);
    const deviceScaleFactor = raw.deviceScaleFactor as number;
    const appZoom = raw.appZoom as number;
    const key = scalingKey(deviceScaleFactor, appZoom);
    if (seenScaling.has(key)) throw new Error(`Duplicate scaling-matrix record for deviceScaleFactor ${deviceScaleFactor} and appZoom ${appZoom}.`);
    seenScaling.add(key);
    scalingRecords.push({
      deviceScaleFactor, appZoom,
      clipped: boolean(raw.clipped, `${path}.clipped`),
      unnamed: boolean(raw.unnamed, `${path}.unnamed`),
      overlapping: boolean(raw.overlapping, `${path}.overlapping`),
      terminalToggleClickPassed: boolean(raw.terminalToggleClickPassed, `${path}.terminalToggleClickPassed`),
      issues: parseIssues(raw.issues, `${path}.issues`),
    });
  }

  const blockers: string[] = [];
  const taskStateReports: DisplayScalingTaskStateReport[] = taskStateRecords.map(record => {
    const issues: string[] = record.issues.map(issue => `Recorded issue: ${issue}`);
    if (!record.longLabels.checked) issues.push("Long translated labels were not checked.");
    if (record.longLabels.clipped) issues.push("Long translated labels were clipped.");
    if (!record.keyboard.traversalPassed) issues.push("Keyboard traversal did not pass.");
    if (!record.controls.reachable) issues.push("Not all controls were reachable.");
    if (record.controls.clipped) issues.push("Clipped controls were detected.");
    if (record.controls.unnamed) issues.push("Unnamed controls were detected.");
    if (record.controls.overlapping) issues.push("Overlapping controls were detected.");
    if (!record.dialogFocus.canceledDialogFocusReturned) issues.push("Focus did not return after a canceled dialog.");
    if (!record.screenshotsReviewed) issues.push("Screenshots were not reviewed.");
    if (!record.semanticDigestReviewed) issues.push("Semantic JSON digest review did not pass.");
    const passed = issues.length === 0;
    const label = `Task state "${record.state}" (${record.theme}/${record.language})`;
    for (const issue of issues) blockers.push(`${label}: ${issue}`);
    return {
      state: record.state,
      theme: record.theme,
      language: record.language,
      longLabels: { ...record.longLabels, passed: record.longLabels.checked && !record.longLabels.clipped },
      keyboard: { ...record.keyboard, passed: record.keyboard.traversalPassed },
      controls: {
        ...record.controls,
        passed: record.controls.reachable && !record.controls.clipped && !record.controls.unnamed && !record.controls.overlapping,
      },
      dialogFocus: { ...record.dialogFocus, passed: record.dialogFocus.canceledDialogFocusReturned },
      screenshotsReviewed: record.screenshotsReviewed,
      semanticDigestReviewed: record.semanticDigestReviewed,
      passed,
      issues,
    };
  });

  const missingTaskStates: DisplayScalingMissingTaskState[] = [];
  for (const state of TASK_STATES) {
    for (const theme of THEMES) {
      for (const language of LANGUAGES) {
        const key = taskStateKey(state, theme, language);
        if (seenTaskStates.has(key)) continue;
        missingTaskStates.push({ state, theme, language, key });
        blockers.push(`Missing task-state acceptance record for "${state}" (${theme}/${language}).`);
      }
    }
  }

  const scalingMatrix: DisplayScalingMatrixReport[] = scalingRecords.map(record => {
    const issues: string[] = record.issues.map(issue => `Recorded issue: ${issue}`);
    if (record.clipped) issues.push("Clipped controls were detected at this device scale and app zoom.");
    if (record.unnamed) issues.push("Unnamed controls were detected at this device scale and app zoom.");
    if (record.overlapping) issues.push("Overlapping controls were detected at this device scale and app zoom.");
    if (!record.terminalToggleClickPassed) issues.push("Terminal-toggle click did not pass at this device scale and app zoom.");
    const passed = issues.length === 0;
    const label = `Scaling deviceScaleFactor ${record.deviceScaleFactor} appZoom ${record.appZoom}`;
    for (const issue of issues) blockers.push(`${label}: ${issue}`);
    return { ...record, passed, issues };
  });

  const missingScalingCombinations: DisplayScalingMissingCombination[] = [];
  for (const deviceScaleFactor of DEVICE_SCALE_FACTORS) {
    for (const appZoom of APP_ZOOMS) {
      const key = scalingKey(deviceScaleFactor, appZoom);
      if (seenScaling.has(key)) continue;
      missingScalingCombinations.push({ deviceScaleFactor, appZoom, key });
      blockers.push(`Missing scaling-matrix record for deviceScaleFactor ${deviceScaleFactor} appZoom ${appZoom}.`);
    }
  }

  const expectedTaskStateRecords = TASK_STATES.length * THEMES.length * LANGUAGES.length;
  const expectedScalingCombinations = DEVICE_SCALE_FACTORS.length * APP_ZOOMS.length;
  const passedTaskStateRecords = taskStateReports.filter(record => record.passed).length;
  const failedTaskStateRecords = taskStateReports.length - passedTaskStateRecords;
  const passedScalingRecords = scalingMatrix.filter(record => record.passed).length;
  const failedScalingRecords = scalingMatrix.length - passedScalingRecords;
  const summary = {
    requiredStates: TASK_STATES.length,
    requiredThemes: THEMES.length,
    requiredLanguages: LANGUAGES.length,
    requiredThemeLanguageCombosPerState: THEMES.length * LANGUAGES.length,
    expectedTaskStateRecords,
    recordedTaskStateRecords: taskStateReports.length,
    passedTaskStateRecords,
    failedTaskStateRecords,
    missingTaskStateRecords: missingTaskStates.length,
    expectedScalingCombinations,
    recordedScalingRecords: scalingMatrix.length,
    passedScalingRecords,
    failedScalingRecords,
    missingScalingRecords: missingScalingCombinations.length,
    reviewedScreenshots: taskStateReports.filter(record => record.screenshotsReviewed).length,
    reviewedSemanticDigests: taskStateReports.filter(record => record.semanticDigestReviewed).length,
    blockerCount: blockers.length,
  };
  const status: DisplayScalingAcceptanceReport["status"] = blockers.length === 0 ? "verified" : "gaps";

  const findings: string[] = [];
  findings.push(`Display-scaling and task-state acceptance audit: ${TASK_STATES.length} required task state(s) x ${THEMES.length} theme(s) x ${LANGUAGES.length} language(s) = ${expectedTaskStateRecords} required record(s), ${summary.recordedTaskStateRecords} recorded (${summary.passedTaskStateRecords} passed, ${summary.failedTaskStateRecords} failed, ${summary.missingTaskStateRecords} missing); scaling matrix ${DEVICE_SCALE_FACTORS.length} device scale factor(s) x ${APP_ZOOMS.length} app zoom(s) = ${expectedScalingCombinations} required combination(s), ${summary.recordedScalingRecords} recorded (${summary.passedScalingRecords} passed, ${summary.failedScalingRecords} failed, ${summary.missingScalingRecords} missing); reviewed screenshots ${summary.reviewedScreenshots}/${expectedTaskStateRecords}, reviewed semantic digests ${summary.reviewedSemanticDigests}/${expectedTaskStateRecords}; blockers ${summary.blockerCount}, status ${status}.`);
  for (const record of taskStateReports) {
    findings.push(`Task state "${record.state}" (${record.theme}, ${record.language}): ${record.passed ? "passed" : "failed"} longLabels checked=${record.longLabels.checked} clipped=${record.longLabels.clipped} passed=${record.longLabels.passed}, keyboard traversalPassed=${record.keyboard.traversalPassed} passed=${record.keyboard.passed}, controls reachable=${record.controls.reachable} clipped=${record.controls.clipped} unnamed=${record.controls.unnamed} overlapping=${record.controls.overlapping} passed=${record.controls.passed}, dialogFocus canceledDialogFocusReturned=${record.dialogFocus.canceledDialogFocusReturned} passed=${record.dialogFocus.passed}, screenshotsReviewed=${record.screenshotsReviewed}, semanticDigestReviewed=${record.semanticDigestReviewed}.${record.issues.length > 0 ? ` Issues: ${record.issues.join(" ")}` : ""}`);
  }
  for (const missing of missingTaskStates) {
    findings.push(`Missing task-state acceptance record for "${missing.state}" (${missing.theme}/${missing.language}).`);
  }
  for (const record of scalingMatrix) {
    findings.push(`Scaling matrix deviceScaleFactor=${record.deviceScaleFactor} appZoom=${record.appZoom}: passed=${record.passed} clipped=${record.clipped} unnamed=${record.unnamed} overlapping=${record.overlapping}, terminalToggleClickPassed=${record.terminalToggleClickPassed}.${record.issues.length > 0 ? ` Issues: ${record.issues.join(" ")}` : ""}`);
  }
  for (const missing of missingScalingCombinations) {
    findings.push(`Missing scaling-matrix record for deviceScaleFactor=${missing.deviceScaleFactor} appZoom=${missing.appZoom}.`);
  }
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only audit: no browser or Electron window was launched, no screenshots were captured or reviewed, no semantic JSON digest was computed and no UI control, keyboard traversal, dialog or terminal toggle was exercised; every record is supplied by the caller and checked structurally (requiresReview=true, applied=false, executionAllowed=false).");

  return {
    version: 1,
    required: {
      taskStates: [...TASK_STATES],
      themes: [...THEMES],
      languages: [...LANGUAGES],
      deviceScaleFactors: [...DEVICE_SCALE_FACTORS],
      appZooms: [...APP_ZOOMS],
    },
    taskStates: taskStateReports,
    missingTaskStates,
    scalingMatrix,
    missingScalingCombinations,
    summary,
    status,
    blockers,
    requiresReview: true,
    applied: false,
    executionAllowed: false,
    findings,
    formula: `Required task states are narrow-project-rail, hub-review, paused-debugger, split-markdown-preview and pending-vault-write; themes are vscode-dark and vscode-light; languages are en and es, so each required (state, theme, language) triple forms 5*2*2=20 expected task-state records. taskStates records have unique state/theme/language triples (duplicates refused, unknown values rejected); each record passes only when longLabels.checked=true, longLabels.clipped=false, keyboard.traversalPassed=true, controls.reachable=true with controls.clipped=false, controls.unnamed=false and controls.overlapping=false, dialogFocus.canceledDialogFocusReturned=true, screenshotsReviewed=true and semanticDigestReviewed=true, with no recorded issues; any recorded issue or failing field adds an issue and a blocker naming the state/theme/language. Missing task-state triples are listed in missingTaskStates and add blockers rather than being synthesized. The scaling matrix requires all 4 device scale factors (1, 1.25, 1.5, 2) x 2 app zooms (1, 1.5) = 8 expected combinations with unique (deviceScaleFactor, appZoom) pairs (duplicates refused, other scale/zoom values rejected); each scaling record passes only when clipped=false, unnamed=false, overlapping=false, terminalToggleClickPassed=true and no recorded issues, otherwise every failing flag/issue adds an issue and a blocker naming the scaling combination. Missing scaling combinations are listed in missingScalingCombinations and add blockers. summary counts recorded/passed/failed/missing records, reviewed screenshot and semantic digest flags, and blockerCount. status is verified only when blockers is empty (all 20 task-state records and 8 scaling combinations present and passing) else gaps; blockers prefix name the task-state triple or scaling combination. Nothing is launched, captured, reviewed, exercised or written.`,
    assumptions: [
      "Task-state acceptance records (state, theme, language, long-label check/clipping, keyboard traversal, control reachability/clipping/unnamed/overlapping, canceled-dialog focus return, screenshot review and semantic JSON digest review flags, optional issues) and scaling-matrix records (deviceScaleFactor, appZoom, clipped/unnamed/overlapping, terminal-toggle click, optional issues) are explicit caller-supplied declarations; the tool launches no browser or Electron window, captures no screenshots, reviews no image or JSON digest itself, clicks no terminal toggle and operates no dialog.",
      "Required task states are fixed to narrow-project-rail, hub-review, paused-debugger, split-markdown-preview and pending-vault-write; themes are fixed to vscode-dark and vscode-light; languages are fixed to en and es. Every state/theme/language triple is required (20 records); unknown state/theme/language values are refused structurally while omissions are reported as gaps and blockers.",
      "The scaling matrix is the existing KKSS Electron scaling matrix: device scale factors 1, 1.25, 1.5 and 2 crossed with app zooms 1 and 1.5 (the largest ZOOM_PRESETS value), giving 8 unique combinations. clipped, unnamed and overlapping are failure flags (true means a defect was recorded; false means none), and terminalToggleClickPassed=true means the terminal-toggle click passed.",
      "Review flags are boolean declarations: screenshotsReviewed and semanticDigestReviewed must both be true for each task-state triple, and a false value is a blocker; no embedded screenshot bytes, image hashes or semantic JSON snapshots are compared, diffed or stored.",
      "Duplicate state/theme/language triples and duplicate deviceScaleFactor/appZoom combinations are refused as invalid arguments rather than merged; optional per-record issues arrays are treated as recorded failures copied into issues, blockers and findings.",
      "A canceled-dialog focus-return check is represented by dialogFocus.canceledDialogFocusReturned (false is a blocker), and long translated labels are represented by longLabels.checked plus longLabels.clipped (requiring checked=true and clipped=false).",
    ],
    exclusions: [
      "No Electron, browser, Playwright, Xvfb, native menu, dialog, keyboard simulation, terminal-toggle click or renderer page is launched, driven, instrumented or inspected; acceptance execution and harness automation are outside this pure audit.",
      "No screenshots, semantic JSON files, DOM measurements, bounding boxes, contrast/theme CSS variables or translation catalogs are opened, captured, generated, diffed or reviewed by the tool; only caller-supplied booleans and records are evaluated.",
      "No automatic repair, git baseline update, CI workflow dispatch, screenshot regeneration or record synthesis is performed; missing task-state triples or scaling combinations are reported as gaps and blockers only.",
      "No translation quality, locale completeness, screen-reader behavior, WCAG compliance, zoom persistence, window-layout geometry beyond supplied flags or dynamic viewport resize is computed; those remain harness outputs represented by the declared checks.",
      "No file, report artifact or state store is read or written by this tool; findings, blockers and the JSON report are return values only.",
    ],
  };
}

export function displayScalingAcceptanceTool(): AppTool {
  return {
    name: "app__run_display_scaling_acceptance",
    description:
      "Read-only audit of display-scaling and task-state acceptance records. Checks the required task states (narrow-project-rail, hub-review, paused-debugger, split-markdown-preview, pending-vault-write) across vscode-dark and vscode-light themes and en/es languages for long translated labels, keyboard traversal, control reachability/no clipped, unnamed or overlapping controls, canceled-dialog focus return, reviewed screenshots and reviewed semantic JSON digests; also checks the full 4 device scale factors (1, 1.25, 1.5, 2) x 2 app zooms (1, 1.5) scaling matrix with terminal-toggle click passes, reporting gaps, blockers and status. Never launches a browser or Electron, captures or reviews screenshots, computes semantic JSON digests or exercises the UI itself.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["taskStates", "scalingMatrix"],
      properties: {
        taskStates: {
          type: "array", maxItems: 20,
          items: {
            type: "object", additionalProperties: false,
            required: ["state", "theme", "language", "longLabels", "keyboard", "controls", "dialogFocus", "screenshotsReviewed", "semanticDigestReviewed"],
            properties: {
              state: { type: "string", enum: [...TASK_STATES] },
              theme: { type: "string", enum: [...THEMES] },
              language: { type: "string", enum: [...LANGUAGES] },
              longLabels: {
                type: "object", additionalProperties: false, required: ["checked", "clipped"],
                properties: { checked: { type: "boolean" }, clipped: { type: "boolean" } },
              },
              keyboard: {
                type: "object", additionalProperties: false, required: ["traversalPassed"],
                properties: { traversalPassed: { type: "boolean" } },
              },
              controls: {
                type: "object", additionalProperties: false, required: ["reachable", "clipped", "unnamed", "overlapping"],
                properties: {
                  reachable: { type: "boolean" }, clipped: { type: "boolean" },
                  unnamed: { type: "boolean" }, overlapping: { type: "boolean" },
                },
              },
              dialogFocus: {
                type: "object", additionalProperties: false, required: ["canceledDialogFocusReturned"],
                properties: { canceledDialogFocusReturned: { type: "boolean" } },
              },
              screenshotsReviewed: { type: "boolean" },
              semanticDigestReviewed: { type: "boolean" },
              issues: { type: "array", maxItems: 200, items: { type: "string", minLength: 1 } },
            },
          },
        },
        scalingMatrix: {
          type: "array", maxItems: 8,
          items: {
            type: "object", additionalProperties: false,
            required: ["deviceScaleFactor", "appZoom", "clipped", "unnamed", "overlapping", "terminalToggleClickPassed"],
            properties: {
              deviceScaleFactor: { type: "number", enum: [...DEVICE_SCALE_FACTORS] },
              appZoom: { type: "number", enum: [...APP_ZOOMS] },
              clipped: { type: "boolean" },
              unnamed: { type: "boolean" },
              overlapping: { type: "boolean" },
              terminalToggleClickPassed: { type: "boolean" },
              issues: { type: "array", maxItems: 200, items: { type: "string", minLength: 1 } },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateDisplayScalingAcceptance(args as unknown as DisplayScalingAcceptanceOptions),
  };
}
