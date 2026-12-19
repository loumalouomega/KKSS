import { describe, expect, it } from "vitest";
import {
  evaluateDisplayScalingAcceptance,
  displayScalingAcceptanceTool,
  type DisplayScalingAcceptanceOptions,
  type DisplayScalingAcceptanceReport,
  type DisplayTaskState,
  type DisplayTheme,
  type DisplayLanguage,
} from "../app/main/services/workflows/displayScalingAcceptance";

const STATES: DisplayTaskState[] = [
  "narrow-project-rail",
  "hub-review",
  "paused-debugger",
  "split-markdown-preview",
  "pending-vault-write",
];
const THEMES: DisplayTheme[] = ["vscode-dark", "vscode-light"];
const LANGUAGES: DisplayLanguage[] = ["en", "es"];
const SCALES = [1, 1.25, 1.5, 2];
const ZOOMS = [1, 1.5];

function passingTaskState(
  state: DisplayTaskState,
  theme: DisplayTheme,
  language: DisplayLanguage,
): DisplayScalingAcceptanceOptions["taskStates"][number] {
  return {
    state,
    theme,
    language,
    longLabels: { checked: true, clipped: false },
    keyboard: { traversalPassed: true },
    controls: { reachable: true, clipped: false, unnamed: false, overlapping: false },
    dialogFocus: { canceledDialogFocusReturned: true },
    screenshotsReviewed: true,
    semanticDigestReviewed: true,
  };
}

function passingScaling(
  deviceScaleFactor: number,
  appZoom: number,
): DisplayScalingAcceptanceOptions["scalingMatrix"][number] {
  return {
    deviceScaleFactor,
    appZoom,
    clipped: false,
    unnamed: false,
    overlapping: false,
    terminalToggleClickPassed: true,
  };
}

function baseOptions(): DisplayScalingAcceptanceOptions {
  return {
    taskStates: STATES.flatMap(state => THEMES.flatMap(theme => LANGUAGES.map(language => passingTaskState(state, theme, language)))),
    scalingMatrix: SCALES.flatMap(deviceScaleFactor => ZOOMS.map(appZoom => passingScaling(deviceScaleFactor, appZoom))),
  };
}

describe("display-scaling and task-state acceptance audit", () => {
  it("verifies all 20 task-state records and all 8 scaling-matrix combinations with exact report details", () => {
    const report = evaluateDisplayScalingAcceptance(baseOptions());
    expect(report.version).toBe(1);
    expect(report.required).toEqual({
      taskStates: STATES,
      themes: THEMES,
      languages: LANGUAGES,
      deviceScaleFactors: SCALES,
      appZooms: ZOOMS,
    });
    expect(report.taskStates).toHaveLength(20);
    expect(report.missingTaskStates).toEqual([]);
    expect(report.scalingMatrix).toHaveLength(8);
    expect(report.missingScalingCombinations).toEqual([]);
    expect(report.taskStates[0]).toEqual({
      state: "narrow-project-rail",
      theme: "vscode-dark",
      language: "en",
      longLabels: { checked: true, clipped: false, passed: true },
      keyboard: { traversalPassed: true, passed: true },
      controls: { reachable: true, clipped: false, unnamed: false, overlapping: false, passed: true },
      dialogFocus: { canceledDialogFocusReturned: true, passed: true },
      screenshotsReviewed: true,
      semanticDigestReviewed: true,
      passed: true,
      issues: [],
    });
    expect(report.taskStates[19]).toEqual({
      state: "pending-vault-write",
      theme: "vscode-light",
      language: "es",
      longLabels: { checked: true, clipped: false, passed: true },
      keyboard: { traversalPassed: true, passed: true },
      controls: { reachable: true, clipped: false, unnamed: false, overlapping: false, passed: true },
      dialogFocus: { canceledDialogFocusReturned: true, passed: true },
      screenshotsReviewed: true,
      semanticDigestReviewed: true,
      passed: true,
      issues: [],
    });
    expect(report.scalingMatrix).toEqual([
      { deviceScaleFactor: 1, appZoom: 1, clipped: false, unnamed: false, overlapping: false, terminalToggleClickPassed: true, passed: true, issues: [] },
      { deviceScaleFactor: 1, appZoom: 1.5, clipped: false, unnamed: false, overlapping: false, terminalToggleClickPassed: true, passed: true, issues: [] },
      { deviceScaleFactor: 1.25, appZoom: 1, clipped: false, unnamed: false, overlapping: false, terminalToggleClickPassed: true, passed: true, issues: [] },
      { deviceScaleFactor: 1.25, appZoom: 1.5, clipped: false, unnamed: false, overlapping: false, terminalToggleClickPassed: true, passed: true, issues: [] },
      { deviceScaleFactor: 1.5, appZoom: 1, clipped: false, unnamed: false, overlapping: false, terminalToggleClickPassed: true, passed: true, issues: [] },
      { deviceScaleFactor: 1.5, appZoom: 1.5, clipped: false, unnamed: false, overlapping: false, terminalToggleClickPassed: true, passed: true, issues: [] },
      { deviceScaleFactor: 2, appZoom: 1, clipped: false, unnamed: false, overlapping: false, terminalToggleClickPassed: true, passed: true, issues: [] },
      { deviceScaleFactor: 2, appZoom: 1.5, clipped: false, unnamed: false, overlapping: false, terminalToggleClickPassed: true, passed: true, issues: [] },
    ]);
    expect(report.summary).toEqual({
      requiredStates: 5,
      requiredThemes: 2,
      requiredLanguages: 2,
      requiredThemeLanguageCombosPerState: 4,
      expectedTaskStateRecords: 20,
      recordedTaskStateRecords: 20,
      passedTaskStateRecords: 20,
      failedTaskStateRecords: 0,
      missingTaskStateRecords: 0,
      expectedScalingCombinations: 8,
      recordedScalingRecords: 8,
      passedScalingRecords: 8,
      failedScalingRecords: 0,
      missingScalingRecords: 0,
      reviewedScreenshots: 20,
      reviewedSemanticDigests: 20,
      blockerCount: 0,
    });
    expect(report.status).toBe("verified");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings).toHaveLength(30);
    expect(report.findings[0]).toBe(
      "Display-scaling and task-state acceptance audit: 5 required task state(s) x 2 theme(s) x 2 language(s) = 20 required record(s), 20 recorded (20 passed, 0 failed, 0 missing); scaling matrix 4 device scale factor(s) x 2 app zoom(s) = 8 required combination(s), 8 recorded (8 passed, 0 failed, 0 missing); reviewed screenshots 20/20, reviewed semantic digests 20/20; blockers 0, status verified.",
    );
    expect(report.findings[1]).toBe(
      'Task state "narrow-project-rail" (vscode-dark, en): passed longLabels checked=true clipped=false passed=true, keyboard traversalPassed=true passed=true, controls reachable=true clipped=false unnamed=false overlapping=false passed=true, dialogFocus canceledDialogFocusReturned=true passed=true, screenshotsReviewed=true, semanticDigestReviewed=true.',
    );
    expect(report.findings[21]).toBe(
      "Scaling matrix deviceScaleFactor=1 appZoom=1: passed=true clipped=false unnamed=false overlapping=false, terminalToggleClickPassed=true.",
    );
    expect(report.findings[29]).toBe(
      "Read-only audit: no browser or Electron window was launched, no screenshots were captured or reviewed, no semantic JSON digest was computed and no UI control, keyboard traversal, dialog or terminal toggle was exercised; every record is supplied by the caller and checked structurally (requiresReview=true, applied=false, executionAllowed=false).",
    );
    expect(report.formula).toBe(
      "Required task states are narrow-project-rail, hub-review, paused-debugger, split-markdown-preview and pending-vault-write; themes are vscode-dark and vscode-light; languages are en and es, so each required (state, theme, language) triple forms 5*2*2=20 expected task-state records. taskStates records have unique state/theme/language triples (duplicates refused, unknown values rejected); each record passes only when longLabels.checked=true, longLabels.clipped=false, keyboard.traversalPassed=true, controls.reachable=true with controls.clipped=false, controls.unnamed=false and controls.overlapping=false, dialogFocus.canceledDialogFocusReturned=true, screenshotsReviewed=true and semanticDigestReviewed=true, with no recorded issues; any recorded issue or failing field adds an issue and a blocker naming the state/theme/language. Missing task-state triples are listed in missingTaskStates and add blockers rather than being synthesized. The scaling matrix requires all 4 device scale factors (1, 1.25, 1.5, 2) x 2 app zooms (1, 1.5) = 8 expected combinations with unique (deviceScaleFactor, appZoom) pairs (duplicates refused, other scale/zoom values rejected); each scaling record passes only when clipped=false, unnamed=false, overlapping=false, terminalToggleClickPassed=true and no recorded issues, otherwise every failing flag/issue adds an issue and a blocker naming the scaling combination. Missing scaling combinations are listed in missingScalingCombinations and add blockers. summary counts recorded/passed/failed/missing records, reviewed screenshot and semantic digest flags, and blockerCount. status is verified only when blockers is empty (all 20 task-state records and 8 scaling combinations present and passing) else gaps; blockers prefix name the task-state triple or scaling combination. Nothing is launched, captured, reviewed, exercised or written.",
    );
    expect(report.assumptions).toEqual([
      "Task-state acceptance records (state, theme, language, long-label check/clipping, keyboard traversal, control reachability/clipping/unnamed/overlapping, canceled-dialog focus return, screenshot review and semantic JSON digest review flags, optional issues) and scaling-matrix records (deviceScaleFactor, appZoom, clipped/unnamed/overlapping, terminal-toggle click, optional issues) are explicit caller-supplied declarations; the tool launches no browser or Electron window, captures no screenshots, reviews no image or JSON digest itself, clicks no terminal toggle and operates no dialog.",
      "Required task states are fixed to narrow-project-rail, hub-review, paused-debugger, split-markdown-preview and pending-vault-write; themes are fixed to vscode-dark and vscode-light; languages are fixed to en and es. Every state/theme/language triple is required (20 records); unknown state/theme/language values are refused structurally while omissions are reported as gaps and blockers.",
      "The scaling matrix is the existing KKSS Electron scaling matrix: device scale factors 1, 1.25, 1.5 and 2 crossed with app zooms 1 and 1.5 (the largest ZOOM_PRESETS value), giving 8 unique combinations. clipped, unnamed and overlapping are failure flags (true means a defect was recorded; false means none), and terminalToggleClickPassed=true means the terminal-toggle click passed.",
      "Review flags are boolean declarations: screenshotsReviewed and semanticDigestReviewed must both be true for each task-state triple, and a false value is a blocker; no embedded screenshot bytes, image hashes or semantic JSON snapshots are compared, diffed or stored.",
      "Duplicate state/theme/language triples and duplicate deviceScaleFactor/appZoom combinations are refused as invalid arguments rather than merged; optional per-record issues arrays are treated as recorded failures copied into issues, blockers and findings.",
      "A canceled-dialog focus-return check is represented by dialogFocus.canceledDialogFocusReturned (false is a blocker), and long translated labels are represented by longLabels.checked plus longLabels.clipped (requiring checked=true and clipped=false).",
    ]);
    expect(report.exclusions).toEqual([
      "No Electron, browser, Playwright, Xvfb, native menu, dialog, keyboard simulation, terminal-toggle click or renderer page is launched, driven, instrumented or inspected; acceptance execution and harness automation are outside this pure audit.",
      "No screenshots, semantic JSON files, DOM measurements, bounding boxes, contrast/theme CSS variables or translation catalogs are opened, captured, generated, diffed or reviewed by the tool; only caller-supplied booleans and records are evaluated.",
      "No automatic repair, git baseline update, CI workflow dispatch, screenshot regeneration or record synthesis is performed; missing task-state triples or scaling combinations are reported as gaps and blockers only.",
      "No translation quality, locale completeness, screen-reader behavior, WCAG compliance, zoom persistence, window-layout geometry beyond supplied flags or dynamic viewport resize is computed; those remain harness outputs represented by the declared checks.",
      "No file, report artifact or state store is read or written by this tool; findings, blockers and the JSON report are return values only.",
    ]);
  });

  it("reports missing task-state/theme/language records and missing scaling combinations as gaps and blockers", () => {
    const options = baseOptions();
    options.taskStates = options.taskStates.filter(record => !(record.state === "pending-vault-write" && record.theme === "vscode-light" && record.language === "es"));
    options.scalingMatrix = options.scalingMatrix.filter(record => !(record.deviceScaleFactor === 1.25 && record.appZoom === 1.5));
    const report = evaluateDisplayScalingAcceptance(options);
    expect(report.status).toBe("gaps");
    expect(report.missingTaskStates).toEqual([
      { state: "pending-vault-write", theme: "vscode-light", language: "es", key: "pending-vault-write/vscode-light/es" },
    ]);
    expect(report.missingScalingCombinations).toEqual([
      { deviceScaleFactor: 1.25, appZoom: 1.5, key: "1.25@1.5" },
    ]);
    expect(report.summary).toMatchObject({
      recordedTaskStateRecords: 19,
      passedTaskStateRecords: 19,
      failedTaskStateRecords: 0,
      missingTaskStateRecords: 1,
      recordedScalingRecords: 7,
      passedScalingRecords: 7,
      failedScalingRecords: 0,
      missingScalingRecords: 1,
      reviewedScreenshots: 19,
      reviewedSemanticDigests: 19,
      blockerCount: 2,
    });
    expect(report.blockers).toEqual([
      'Missing task-state acceptance record for "pending-vault-write" (vscode-light/es).',
      "Missing scaling-matrix record for deviceScaleFactor 1.25 appZoom 1.5.",
    ]);
    expect(report.findings).toContain('Missing task-state acceptance record for "pending-vault-write" (vscode-light/es).');
    expect(report.findings).toContain("Missing scaling-matrix record for deviceScaleFactor=1.25 appZoom=1.5.");
    expect(report.findings).toContain('Blocker: Missing task-state acceptance record for "pending-vault-write" (vscode-light/es).');
    expect(report.findings[0]).toContain("19 recorded (19 passed, 0 failed, 1 missing)");
    expect(report.findings[0]).toContain("status gaps.");

    const empty = evaluateDisplayScalingAcceptance({ taskStates: [], scalingMatrix: [] });
    expect(empty.status).toBe("gaps");
    expect(empty.taskStates).toEqual([]);
    expect(empty.scalingMatrix).toEqual([]);
    expect(empty.missingTaskStates).toHaveLength(20);
    expect(empty.missingScalingCombinations).toHaveLength(8);
    expect(empty.summary).toMatchObject({
      recordedTaskStateRecords: 0,
      missingTaskStateRecords: 20,
      recordedScalingRecords: 0,
      missingScalingRecords: 8,
      blockerCount: 28,
    });
    expect(empty.findings[0]).toContain("20 missing");
    expect(empty.findings[0]).toContain("8 missing");
    expect(empty.findings[0]).toContain("status gaps.");
  });

  it("blocks long-label clipping, keyboard failures, unreachable/clipped/unnamed/overlapping controls, missing focus return and unreviewed screenshots or semantic digests", () => {
    const options = baseOptions();
    const task = options.taskStates.find(record => record.state === "paused-debugger" && record.theme === "vscode-light" && record.language === "es");
    if (!task) throw new Error("test fixture task state missing.");
    task.longLabels = { checked: false, clipped: true };
    task.keyboard.traversalPassed = false;
    task.controls = { reachable: false, clipped: true, unnamed: true, overlapping: true };
    task.dialogFocus.canceledDialogFocusReturned = false;
    task.screenshotsReviewed = false;
    task.semanticDigestReviewed = false;
    task.issues = ["manual baseline drift"];

    const report = evaluateDisplayScalingAcceptance(options);
    expect(report.status).toBe("gaps");
    const failed = report.taskStates[11];
    expect(failed).toMatchObject({
      state: "paused-debugger",
      theme: "vscode-light",
      language: "es",
      longLabels: { checked: false, clipped: true, passed: false },
      keyboard: { traversalPassed: false, passed: false },
      controls: { reachable: false, clipped: true, unnamed: true, overlapping: true, passed: false },
      dialogFocus: { canceledDialogFocusReturned: false, passed: false },
      screenshotsReviewed: false,
      semanticDigestReviewed: false,
      passed: false,
    });
    expect(failed.issues).toEqual([
      "Recorded issue: manual baseline drift",
      "Long translated labels were not checked.",
      "Long translated labels were clipped.",
      "Keyboard traversal did not pass.",
      "Not all controls were reachable.",
      "Clipped controls were detected.",
      "Unnamed controls were detected.",
      "Overlapping controls were detected.",
      "Focus did not return after a canceled dialog.",
      "Screenshots were not reviewed.",
      "Semantic JSON digest review did not pass.",
    ]);
    expect(report.blockers).toHaveLength(11);
    expect(report.blockers[0]).toBe('Task state "paused-debugger" (vscode-light/es): Recorded issue: manual baseline drift');
    expect(report.blockers).toContain('Task state "paused-debugger" (vscode-light/es): Long translated labels were clipped.');
    expect(report.blockers).toContain('Task state "paused-debugger" (vscode-light/es): Keyboard traversal did not pass.');
    expect(report.blockers).toContain('Task state "paused-debugger" (vscode-light/es): Focus did not return after a canceled dialog.');
    expect(report.blockers).toContain('Task state "paused-debugger" (vscode-light/es): Screenshots were not reviewed.');
    expect(report.blockers).toContain('Task state "paused-debugger" (vscode-light/es): Semantic JSON digest review did not pass.');
    expect(report.blockers).toContain('Task state "paused-debugger" (vscode-light/es): Clipped controls were detected.');
    expect(report.blockers).toContain('Task state "paused-debugger" (vscode-light/es): Unnamed controls were detected.');
    expect(report.blockers).toContain('Task state "paused-debugger" (vscode-light/es): Overlapping controls were detected.');
    expect(report.blockers).toContain('Task state "paused-debugger" (vscode-light/es): Not all controls were reachable.');
    expect(report.blockers).toContain('Task state "paused-debugger" (vscode-light/es): Long translated labels were not checked.');
    expect(report.summary).toMatchObject({
      recordedTaskStateRecords: 20,
      passedTaskStateRecords: 19,
      failedTaskStateRecords: 1,
      missingTaskStateRecords: 0,
      reviewedScreenshots: 19,
      reviewedSemanticDigests: 19,
      blockerCount: 11,
    });
    const findingsLine = report.findings.find(line => line.startsWith('Task state "paused-debugger" (vscode-light, es):'));
    expect(findingsLine).toContain("failed");
    expect(findingsLine).toContain("Issues: Recorded issue: manual baseline drift Long translated labels were not checked. Long translated labels were clipped.");
    expect(findingsLine).toContain("Keyboard traversal did not pass.");
    expect(findingsLine).toContain("Focus did not return after a canceled dialog.");
    expect(findingsLine).toContain("Screenshots were not reviewed.");
    expect(findingsLine).toContain("Semantic JSON digest review did not pass.");
    expect(report.findings).toContain('Blocker: Task state "paused-debugger" (vscode-light/es): Long translated labels were clipped.');
    expect(report.findings[0]).toContain("blockers 11, status gaps.");
  });

  it("blocks failed scaling-matrix checks: clipped, unnamed, overlapping and failed terminal-toggle clicks", () => {
    const options = baseOptions();
    const first = options.scalingMatrix[0];
    first.clipped = true;
    first.unnamed = true;
    first.overlapping = true;
    first.terminalToggleClickPassed = false;
    first.issues = ["edge clipped"];
    const second = options.scalingMatrix[4];
    second.terminalToggleClickPassed = false;

    const report = evaluateDisplayScalingAcceptance(options);
    expect(report.status).toBe("gaps");
    expect(report.scalingMatrix[0]).toMatchObject({
      deviceScaleFactor: 1,
      appZoom: 1,
      clipped: true,
      unnamed: true,
      overlapping: true,
      terminalToggleClickPassed: false,
      passed: false,
    });
    expect(report.scalingMatrix[0].issues).toEqual([
      "Recorded issue: edge clipped",
      "Clipped controls were detected at this device scale and app zoom.",
      "Unnamed controls were detected at this device scale and app zoom.",
      "Overlapping controls were detected at this device scale and app zoom.",
      "Terminal-toggle click did not pass at this device scale and app zoom.",
    ]);
    expect(report.scalingMatrix[4]).toMatchObject({
      deviceScaleFactor: 1.5,
      appZoom: 1,
      clipped: false,
      unnamed: false,
      overlapping: false,
      terminalToggleClickPassed: false,
      passed: false,
    });
    expect(report.scalingMatrix[4].issues).toEqual([
      "Terminal-toggle click did not pass at this device scale and app zoom.",
    ]);
    expect(report.blockers).toEqual([
      "Scaling deviceScaleFactor 1 appZoom 1: Recorded issue: edge clipped",
      "Scaling deviceScaleFactor 1 appZoom 1: Clipped controls were detected at this device scale and app zoom.",
      "Scaling deviceScaleFactor 1 appZoom 1: Unnamed controls were detected at this device scale and app zoom.",
      "Scaling deviceScaleFactor 1 appZoom 1: Overlapping controls were detected at this device scale and app zoom.",
      "Scaling deviceScaleFactor 1 appZoom 1: Terminal-toggle click did not pass at this device scale and app zoom.",
      "Scaling deviceScaleFactor 1.5 appZoom 1: Terminal-toggle click did not pass at this device scale and app zoom.",
    ]);
    expect(report.summary).toMatchObject({
      recordedScalingRecords: 8,
      passedScalingRecords: 6,
      failedScalingRecords: 2,
      missingScalingRecords: 0,
      blockerCount: 6,
    });
    expect(report.findings.find(line => line.startsWith("Scaling matrix deviceScaleFactor=1 appZoom=1:"))).toContain(
      "Issues: Recorded issue: edge clipped Clipped controls were detected at this device scale and app zoom.",
    );
    expect(report.findings.find(line => line.startsWith("Scaling matrix deviceScaleFactor=1.5 appZoom=1:"))).toContain(
      "passed=false clipped=false unnamed=false overlapping=false, terminalToggleClickPassed=false. Issues: Terminal-toggle click did not pass at this device scale and app zoom.",
    );
    expect(report.findings).toContain("Blocker: Scaling deviceScaleFactor 1 appZoom 1: Overlapping controls were detected at this device scale and app zoom.");
    expect(report.findings[0]).toContain("recorded (6 passed, 2 failed, 0 missing)");
    expect(report.findings[0]).toContain("status gaps.");
  });

  it("validates arguments strictly and exposes the read-only app tool with a matching schema", async () => {
    const valid = baseOptions();
    const task = valid.taskStates[0];
    const scale = valid.scalingMatrix[0];
    const withTaskStates = (value: unknown) => () => evaluateDisplayScalingAcceptance({ ...baseOptions(), taskStates: value as never });
    const withTask = (overrides: Record<string, unknown>) => () => evaluateDisplayScalingAcceptance({
      ...baseOptions(), taskStates: [{ ...baseOptions().taskStates[0], ...overrides } as never],
    });
    const withScalingMatrix = (value: unknown) => () => evaluateDisplayScalingAcceptance({ ...baseOptions(), scalingMatrix: value as never });
    const withScale = (overrides: Record<string, unknown>) => () => evaluateDisplayScalingAcceptance({
      ...baseOptions(), scalingMatrix: [{ ...baseOptions().scalingMatrix[0], ...overrides } as never],
    });

    expect(() => evaluateDisplayScalingAcceptance(null as never)).toThrow(/must be an object/);
    expect(() => evaluateDisplayScalingAcceptance([] as never)).toThrow(/must be an object/);
    expect(withTaskStates("x")).toThrow(/taskStates must be an array/);
    expect(withTaskStates(undefined)).toThrow(/taskStates must be an array/);
    expect(withTaskStates(Array(21).fill(task))).toThrow(/taskStates must be an array of up to 20 entries/);
    expect(withTaskStates([null])).toThrow(/taskStates\[0\] must be an object/);
    expect(withTask({ state: "unknown-state" })).toThrow(/taskStates\[0\]\.state must be narrow-project-rail, hub-review, paused-debugger, split-markdown-preview or pending-vault-write/);
    expect(withTask({ theme: "solarized" })).toThrow(/taskStates\[0\]\.theme must be vscode-dark or vscode-light/);
    expect(withTask({ language: "fr" })).toThrow(/taskStates\[0\]\.language must be en or es/);
    expect(() => evaluateDisplayScalingAcceptance({ ...baseOptions(), taskStates: [task, task] })).toThrow(/Duplicate task-state record for narrow-project-rail\/vscode-dark\/en/);
    expect(withTask({ longLabels: null })).toThrow(/taskStates\[0\]\.longLabels must be an object/);
    expect(withTask({ longLabels: { checked: "yes", clipped: false } })).toThrow(/longLabels\.checked must be a boolean/);
    expect(withTask({ longLabels: { checked: true, clipped: 1 } })).toThrow(/longLabels\.clipped must be a boolean/);
    expect(withTask({ keyboard: null })).toThrow(/taskStates\[0\]\.keyboard must be an object/);
    expect(withTask({ keyboard: { traversalPassed: "yes" } })).toThrow(/keyboard\.traversalPassed must be a boolean/);
    expect(withTask({ controls: null })).toThrow(/taskStates\[0\]\.controls must be an object/);
    expect(withTask({ controls: { reachable: "yes", clipped: false, unnamed: false, overlapping: false } })).toThrow(/controls\.reachable must be a boolean/);
    expect(withTask({ controls: { reachable: true, clipped: "no", unnamed: false, overlapping: false } })).toThrow(/controls\.clipped must be a boolean/);
    expect(withTask({ controls: { reachable: true, clipped: false, unnamed: 0, overlapping: false } })).toThrow(/controls\.unnamed must be a boolean/);
    expect(withTask({ controls: { reachable: true, clipped: false, unnamed: false, overlapping: 1 } })).toThrow(/controls\.overlapping must be a boolean/);
    expect(withTask({ dialogFocus: null })).toThrow(/taskStates\[0\]\.dialogFocus must be an object/);
    expect(withTask({ dialogFocus: { canceledDialogFocusReturned: "yes" } })).toThrow(/dialogFocus\.canceledDialogFocusReturned must be a boolean/);
    expect(withTask({ screenshotsReviewed: "yes" })).toThrow(/taskStates\[0\]\.screenshotsReviewed must be a boolean/);
    expect(withTask({ semanticDigestReviewed: 1 })).toThrow(/taskStates\[0\]\.semanticDigestReviewed must be a boolean/);
    expect(withTask({ issues: "x" })).toThrow(/taskStates\[0\]\.issues must be an array/);
    expect(withTask({ issues: [""] })).toThrow(/taskStates\[0\]\.issues\[0\]/);
    expect(withTask({ issues: Array(201).fill("x") })).toThrow(/taskStates\[0\]\.issues must be an array of up to 200 strings/);

    expect(withScalingMatrix("x")).toThrow(/scalingMatrix must be an array/);
    expect(withScalingMatrix(undefined)).toThrow(/scalingMatrix must be an array/);
    expect(withScalingMatrix(Array(9).fill(scale))).toThrow(/scalingMatrix must be an array of up to 8 entries/);
    expect(withScalingMatrix([null])).toThrow(/scalingMatrix\[0\] must be an object/);
    expect(withScale({ deviceScaleFactor: 1.3 })).toThrow(/scalingMatrix\[0\]\.deviceScaleFactor must be 1, 1\.25, 1\.5 or 2/);
    expect(withScale({ deviceScaleFactor: "1.5" })).toThrow(/scalingMatrix\[0\]\.deviceScaleFactor must be 1, 1\.25, 1\.5 or 2/);
    expect(withScale({ appZoom: 2 })).toThrow(/scalingMatrix\[0\]\.appZoom must be 1 or 1\.5/);
    expect(withScale({ appZoom: "1" })).toThrow(/scalingMatrix\[0\]\.appZoom must be 1 or 1\.5/);
    expect(() => evaluateDisplayScalingAcceptance({ ...baseOptions(), scalingMatrix: [scale, scale] })).toThrow(/Duplicate scaling-matrix record for deviceScaleFactor 1 and appZoom 1/);
    expect(withScale({ clipped: "no" })).toThrow(/scalingMatrix\[0\]\.clipped must be a boolean/);
    expect(withScale({ unnamed: 0 })).toThrow(/scalingMatrix\[0\]\.unnamed must be a boolean/);
    expect(withScale({ overlapping: 1 })).toThrow(/scalingMatrix\[0\]\.overlapping must be a boolean/);
    expect(withScale({ terminalToggleClickPassed: "yes" })).toThrow(/scalingMatrix\[0\]\.terminalToggleClickPassed must be a boolean/);
    expect(withScale({ issues: "x" })).toThrow(/scalingMatrix\[0\]\.issues must be an array/);
    expect(withScale({ issues: [""] })).toThrow(/scalingMatrix\[0\]\.issues\[0\]/);

    const tool = displayScalingAcceptanceTool();
    expect(tool.name).toBe("app__run_display_scaling_acceptance");
    expect(tool.description).toMatch(/Read-only audit of display-scaling and task-state acceptance records/);
    expect(tool.description).toMatch(/Never launches a browser or Electron, captures or reviews screenshots, computes semantic JSON digests or exercises the UI itself/);
    const schema = tool.inputSchema as Record<string, any>;
    expect(schema.type).toBe("object");
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toEqual(["taskStates", "scalingMatrix"]);
    const taskSchema = schema.properties.taskStates;
    expect(taskSchema.type).toBe("array");
    expect(taskSchema.maxItems).toBe(20);
    expect(taskSchema.items.additionalProperties).toBe(false);
    expect(taskSchema.items.required).toEqual([
      "state", "theme", "language", "longLabels", "keyboard", "controls", "dialogFocus", "screenshotsReviewed", "semanticDigestReviewed",
    ]);
    expect(taskSchema.items.properties.state.enum).toEqual(STATES);
    expect(taskSchema.items.properties.theme.enum).toEqual(THEMES);
    expect(taskSchema.items.properties.language.enum).toEqual(LANGUAGES);
    expect(taskSchema.items.properties.longLabels.required).toEqual(["checked", "clipped"]);
    expect(taskSchema.items.properties.keyboard.required).toEqual(["traversalPassed"]);
    expect(taskSchema.items.properties.controls.required).toEqual(["reachable", "clipped", "unnamed", "overlapping"]);
    expect(taskSchema.items.properties.dialogFocus.required).toEqual(["canceledDialogFocusReturned"]);
    expect(taskSchema.items.properties.issues.maxItems).toBe(200);
    const scalingSchema = schema.properties.scalingMatrix;
    expect(scalingSchema.type).toBe("array");
    expect(scalingSchema.maxItems).toBe(8);
    expect(scalingSchema.items.additionalProperties).toBe(false);
    expect(scalingSchema.items.required).toEqual([
      "deviceScaleFactor", "appZoom", "clipped", "unnamed", "overlapping", "terminalToggleClickPassed",
    ]);
    expect(scalingSchema.items.properties.deviceScaleFactor.enum).toEqual(SCALES);
    expect(scalingSchema.items.properties.appZoom.enum).toEqual(ZOOMS);
    expect(scalingSchema.items.properties.issues.maxItems).toBe(200);

    const output = await tool.invoke(valid as unknown as Record<string, unknown>) as DisplayScalingAcceptanceReport;
    expect(output.status).toBe("verified");
    expect(output.summary.passedTaskStateRecords).toBe(20);
    expect(output.summary.passedScalingRecords).toBe(8);
    expect(output.summary.blockerCount).toBe(0);
    await expect(tool.invoke({ taskStates: [], scalingMatrix: [] })).resolves.toMatchObject({ status: "gaps" });
    await expect(tool.invoke({} as Record<string, unknown>)).rejects.toThrow(/taskStates must be an array/);
  });
});
