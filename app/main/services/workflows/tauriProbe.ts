/**
 * Tauri host feasibility probe decision-gate audit over explicit prototype
 * records (pure, Electron-free; no Tauri/Node sidecar/Electron build, package,
 * webview, GPU, benchmark or installer is run or measured).
 *
 * Follows doc/tauri-migration.md: checks the recorded source-inspection
 * assessment, the disposable src-tauri/ prototype/precondition and Electron
 * build staying usable, per-platform Linux/macOS/Windows packaged-build probes
 * with required workflow/graphics/security/desktop/automation checks, recorded
 * measurement targets (open ratios ≤110% of Electron, VTK FPS ≥90%, camera no
 * regression with frame times, zero state losses, idle-memory reduction above
 * run-to-run variation, installer/installed size savings, Linux Wayland+X11),
 * and the pass/partial/fail decision record. A phased port plan is admitted
 * only for a complete pass across all three platforms and remains review-only.
 */
import type { AppTool } from "../chat/appTools";

export type ProbeOs = "linux" | "macos" | "windows";
export type ProbeOutcome = "pass" | "partial" | "fail";
export type PhasedPlanPhase = "feasibility" | "desktop-abstraction" | "desktop-migration" | "production-readiness" | "selective-native-services";

const OSES: ProbeOs[] = ["linux", "macos", "windows"];
const OUTCOMES: ProbeOutcome[] = ["pass", "partial", "fail"];
const PHASES: PhasedPlanPhase[] = ["feasibility", "desktop-abstraction", "desktop-migration", "production-readiness", "selective-native-services"];
const MAX_OPEN_RATIO = 1.10;
const MIN_VTK_FPS_RATIO = 0.90;

const nonEmpty = (value: unknown, path: string, maxLength = 1000): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) throw new Error(`${path} must be a non-empty string up to ${maxLength} characters.`);
  return value.trim();
};
const optionalString = (value: unknown, path: string, maxLength = 1000): string | null => {
  if (value === undefined || value === null) return null;
  return nonEmpty(value, path, maxLength);
};
const boolean = (value: unknown, path: string): boolean => {
  if (typeof value !== "boolean") throw new Error(`${path} must be a boolean.`);
  return value;
};
const finiteNumber = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${path} must be a finite number.`);
  return value;
};
const nonNegativeInteger = (value: unknown, path: string): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw new Error(`${path} must be a non-negative integer.`);
  return value;
};
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function parseStringArray(value: unknown, path: string, maxItems: number, maxLength = 300, minItems = 0): string[] {
  if (!Array.isArray(value) || value.length < minItems || value.length > maxItems) {
    throw new Error(`${path} must be an array of ${minItems} to ${maxItems} strings.`);
  }
  return value.map((item, index) => nonEmpty(item, `${path}[${index}]`, maxLength));
}

interface PlatformChecks {
  launchHomeAndViewers: boolean;
  sidecarHost: boolean;
  stepMeshMdpaVtkWorkflow: boolean;
  splitModesStateHistory: boolean;
  graphicsComputation: boolean;
  securityResources: boolean;
  desktopIntegration: boolean;
  automation: boolean;
  linuxWaylandAndX11: boolean | null;
}
interface PlatformMeasurements {
  stepOpenRatio: number;
  largeMdpaOpenRatio: number;
  vtkFpsRatio: number;
  cameraRegression: boolean;
  cameraFrameTimesRecorded: boolean;
  stateLosses: number;
  idleMemoryReductionPercent: number;
  runToRunVariationPercent: number;
  installerSizeSavingBytes: number;
  installerSizeSavingPercent: number;
  installedSizeSavingBytes: number;
  installedSizeSavingPercent: number;
}
interface ParsedPlatform {
  os: ProbeOs;
  architecture: string;
  native: boolean;
  live: boolean;
  webview: string;
  webviewVersion: string;
  osVersion: string;
  driver: string;
  hardware: string;
  commit: string;
  inputHashes: string[];
  buildFlags: string[];
  checks: PlatformChecks;
  measurements: PlatformMeasurements;
}

function parsePlatformChecks(value: unknown, path: string): PlatformChecks {
  if (!isObject(value)) throw new Error(`${path} must be an object.`);
  let linuxWaylandAndX11: boolean | null = null;
  if (value.linuxWaylandAndX11 !== undefined && value.linuxWaylandAndX11 !== null) {
    linuxWaylandAndX11 = boolean(value.linuxWaylandAndX11, `${path}.linuxWaylandAndX11`);
  }
  return {
    launchHomeAndViewers: boolean(value.launchHomeAndViewers, `${path}.launchHomeAndViewers`),
    sidecarHost: boolean(value.sidecarHost, `${path}.sidecarHost`),
    stepMeshMdpaVtkWorkflow: boolean(value.stepMeshMdpaVtkWorkflow, `${path}.stepMeshMdpaVtkWorkflow`),
    splitModesStateHistory: boolean(value.splitModesStateHistory, `${path}.splitModesStateHistory`),
    graphicsComputation: boolean(value.graphicsComputation, `${path}.graphicsComputation`),
    securityResources: boolean(value.securityResources, `${path}.securityResources`),
    desktopIntegration: boolean(value.desktopIntegration, `${path}.desktopIntegration`),
    automation: boolean(value.automation, `${path}.automation`),
    linuxWaylandAndX11,
  };
}
function parsePlatformMeasurements(value: unknown, path: string): PlatformMeasurements {
  if (!isObject(value)) throw new Error(`${path} must be an object.`);
  return {
    stepOpenRatio: finiteNumber(value.stepOpenRatio, `${path}.stepOpenRatio`),
    largeMdpaOpenRatio: finiteNumber(value.largeMdpaOpenRatio, `${path}.largeMdpaOpenRatio`),
    vtkFpsRatio: finiteNumber(value.vtkFpsRatio, `${path}.vtkFpsRatio`),
    cameraRegression: boolean(value.cameraRegression, `${path}.cameraRegression`),
    cameraFrameTimesRecorded: boolean(value.cameraFrameTimesRecorded, `${path}.cameraFrameTimesRecorded`),
    stateLosses: nonNegativeInteger(value.stateLosses, `${path}.stateLosses`),
    idleMemoryReductionPercent: finiteNumber(value.idleMemoryReductionPercent, `${path}.idleMemoryReductionPercent`),
    runToRunVariationPercent: finiteNumber(value.runToRunVariationPercent, `${path}.runToRunVariationPercent`),
    installerSizeSavingBytes: nonNegativeInteger(value.installerSizeSavingBytes, `${path}.installerSizeSavingBytes`),
    installerSizeSavingPercent: finiteNumber(value.installerSizeSavingPercent, `${path}.installerSizeSavingPercent`),
    installedSizeSavingBytes: nonNegativeInteger(value.installedSizeSavingBytes, `${path}.installedSizeSavingBytes`),
    installedSizeSavingPercent: finiteNumber(value.installedSizeSavingPercent, `${path}.installedSizeSavingPercent`),
  };
}

export interface TauriProbeOptions {
  assessment: {
    path: string;
    present: boolean;
    sourceInspectionVersion: string;
    electronRemainsReleaseTarget: boolean;
  };
  prototype: {
    disposableSrcTauri: boolean;
    electronBuildKeptWorking: boolean;
    requiredPlatforms?: ProbeOs[];
    platforms: Array<{
      os: ProbeOs;
      architecture: string;
      native: boolean;
      live: boolean;
      webview: string;
      webviewVersion: string;
      osVersion: string;
      driver: string;
      hardware: string;
      commit: string;
      inputHashes: string[];
      buildFlags: string[];
      checks: {
        launchHomeAndViewers: boolean;
        sidecarHost: boolean;
        stepMeshMdpaVtkWorkflow: boolean;
        splitModesStateHistory: boolean;
        graphicsComputation: boolean;
        securityResources: boolean;
        desktopIntegration: boolean;
        automation: boolean;
        linuxWaylandAndX11?: boolean | null;
      };
      measurements: PlatformMeasurements;
    }>;
  };
  decision: {
    outcome: ProbeOutcome;
    rationale: string;
    failingOs?: ProbeOs | null;
    failingCases?: string[];
    failingVersions?: string[];
    repeatProbeYearly?: boolean;
    moveToNonGoals?: boolean;
    reopeningConditions?: string[];
  };
  phasedPlan?: Array<{ phase: PhasedPlanPhase; effort: string; deliverable: string }> | null;
}

export function evaluateTauriProbe(options: TauriProbeOptions): Record<string, unknown> {
  if (!isObject(options)) throw new Error("Tauri feasibility probe arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  const blockers: string[] = [];

  if (!isObject(opts.assessment)) throw new Error("assessment must be an object.");
  const assessmentRaw = opts.assessment;
  const assessmentPath = nonEmpty(assessmentRaw.path, "assessment.path", 300);
  const assessmentPresent = boolean(assessmentRaw.present, "assessment.present");
  const sourceInspectionVersion = nonEmpty(assessmentRaw.sourceInspectionVersion, "assessment.sourceInspectionVersion", 100);
  const electronRemainsReleaseTarget = boolean(assessmentRaw.electronRemainsReleaseTarget, "assessment.electronRemainsReleaseTarget");
  const assessmentIssues: string[] = [];
  if (assessmentPath !== "doc/tauri-migration.md") assessmentIssues.push(`Assessment path is "${assessmentPath}", not "doc/tauri-migration.md".`);
  if (!assessmentPresent) assessmentIssues.push("The Electron to Tauri 2 migration assessment document is not recorded as present.");
  if (!electronRemainsReleaseTarget) assessmentIssues.push("Electron must remain the release target while the probe is evaluated and reviewed.");
  for (const issue of assessmentIssues) blockers.push(`Assessment: ${issue}`);

  if (!isObject(opts.prototype)) throw new Error("prototype must be an object.");
  const protoRaw = opts.prototype;
  const disposableSrcTauri = boolean(protoRaw.disposableSrcTauri, "prototype.disposableSrcTauri");
  const electronBuildKeptWorking = boolean(protoRaw.electronBuildKeptWorking, "prototype.electronBuildKeptWorking");
  const protoIssues: string[] = [];
  if (!disposableSrcTauri) protoIssues.push("Probe must add a disposable src-tauri/ beside app/, cad/, mesh/ and crates/.");
  if (!electronBuildKeptWorking) protoIssues.push("The Electron build must keep working so the same revision and data can be compared side by side.");
  for (const issue of protoIssues) blockers.push(`Prototype: ${issue}`);

  const requiredPlatforms = protoRaw.requiredPlatforms === undefined ? OSES.slice() : (() => {
    if (!Array.isArray(protoRaw.requiredPlatforms) || protoRaw.requiredPlatforms.length < 1 || protoRaw.requiredPlatforms.length > 3) throw new Error("prototype.requiredPlatforms must be an array of 1 to 3 OS names.");
    const seen = new Set<string>();
    return protoRaw.requiredPlatforms.map((item, index) => {
      if (!OSES.includes(item as ProbeOs)) throw new Error(`prototype.requiredPlatforms[${index}] must be linux, macos or windows.`);
      if (seen.has(item as string)) throw new Error(`Duplicate prototype.requiredPlatforms entry "${item}".`);
      seen.add(item as string);
      return item as ProbeOs;
    });
  })();
  if (!Array.isArray(protoRaw.platforms) || protoRaw.platforms.length > 10) throw new Error("prototype.platforms must be an array of up to 10 entries.");
  const seenOs = new Set<string>();
  const rawPlatforms = protoRaw.platforms.map((raw, index): ParsedPlatform => {
    const path = `prototype.platforms[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    if (!OSES.includes(raw.os as ProbeOs)) throw new Error(`${path}.os must be linux, macos or windows.`);
    const os = raw.os as ProbeOs;
    if (seenOs.has(os)) throw new Error(`Duplicate prototype platform record for "${os}".`);
    seenOs.add(os);
    return {
      os,
      architecture: nonEmpty(raw.architecture, `${path}.architecture`, 100),
      native: boolean(raw.native, `${path}.native`),
      live: boolean(raw.live, `${path}.live`),
      webview: nonEmpty(raw.webview, `${path}.webview`, 200),
      webviewVersion: nonEmpty(raw.webviewVersion, `${path}.webviewVersion`, 200),
      osVersion: nonEmpty(raw.osVersion, `${path}.osVersion`, 200),
      driver: nonEmpty(raw.driver, `${path}.driver`, 300),
      hardware: nonEmpty(raw.hardware, `${path}.hardware`, 300),
      commit: nonEmpty(raw.commit, `${path}.commit`, 200),
      inputHashes: parseStringArray(raw.inputHashes, `${path}.inputHashes`, 100, 300, 1),
      buildFlags: parseStringArray(raw.buildFlags, `${path}.buildFlags`, 200, 300, 0),
      checks: parsePlatformChecks(raw.checks, `${path}.checks`),
      measurements: parsePlatformMeasurements(raw.measurements, `${path}.measurements`),
    };
  });

  const platformReports: Array<Record<string, unknown>> = [];
  const platformIssuesByOs = new Map<ProbeOs, string[]>();
  for (const os of requiredPlatforms) {
    const platform = rawPlatforms.find(item => item.os === os) ?? null;
    const issues: string[] = [];
    if (platform === null) {
      issues.push(`No prototype record for required platform "${os}".`);
      platformIssuesByOs.set(os, issues);
      platformReports.push({
        os, required: true, recordFound: false, architecture: null, native: false, live: false,
        webview: null, webviewVersion: null, osVersion: null, driver: null, hardware: null, commit: null,
        inputHashes: [], buildFlags: [], checks: null, measurements: null,
        metrics: null, issues, passed: false, equivalent: false,
      });
      continue;
    }
    if (!platform.native) issues.push("Platform run is not marked native.");
    if (!platform.live) issues.push("Platform run is not marked live/packaged.");
    const checks = platform.checks;
    const checkLabels: Array<[boolean, string]> = [
      [checks.launchHomeAndViewers, "launch Home and both viewers"],
      [checks.sidecarHost, "host CadHost/MeshHost/VsCode shim/McpHub in a Node sidecar with the OCCT/Gmsh worker off the UI thread"],
      [checks.stepMeshMdpaVtkWorkflow, "open a STEP model, generate a mesh, load MDPA and animate a VTK series"],
      [checks.splitModesStateHistory, "split two documents, switch modes, return to Home and verify camera/selection/edits/undo history, closing one tab without breaking the other"],
      [checks.graphicsComputation, "verify WebGL 2 extensions, shaders, picking, simultaneous contexts, GPU memory, WASM limits, blob workers, VTK-wasm JSPI and rendered fields/mesh counts against Electron"],
      [checks.securityResources, "match protocol origins, kkss-file root restrictions, CSP and rejected paths"],
      [checks.desktopIntegration, "exercise associations, external kkss links, updater, file drops, session recovery and starting/streaming/stopping a Kratos job without orphan children"],
      [checks.automation, "demonstrate an automated acceptance run (ported smoke/e2e/perf scenarios)"],
    ];
    for (const [passed, label] of checkLabels) {
      if (!passed) issues.push(`Acceptance check did not pass: ${label}.`);
    }
    if (platform.os === "linux" && checks.linuxWaylandAndX11 !== true) {
      issues.push("Linux rendering must be verified on both Wayland and X11.");
    }
    const m = platform.measurements;
    if (!(m.stepOpenRatio > 0) || m.stepOpenRatio > MAX_OPEN_RATIO) issues.push(`STEP opening ratio ${m.stepOpenRatio} exceeds ${MAX_OPEN_RATIO} (110% of Electron).`);
    if (!(m.largeMdpaOpenRatio > 0) || m.largeMdpaOpenRatio > MAX_OPEN_RATIO) issues.push(`Large MDPA opening ratio ${m.largeMdpaOpenRatio} exceeds ${MAX_OPEN_RATIO} (110% of Electron).`);
    if (!(m.vtkFpsRatio > 0) || m.vtkFpsRatio < MIN_VTK_FPS_RATIO) issues.push(`VTK playback FPS ratio ${m.vtkFpsRatio} is below ${MIN_VTK_FPS_RATIO} (90% of Electron).`);
    if (m.cameraRegression) issues.push("Camera movement/picking recorded a noticeable regression.");
    if (!m.cameraFrameTimesRecorded) issues.push("Camera frame times were not recorded.");
    if (m.stateLosses !== 0) issues.push(`Split/hide/restore/close recorded ${m.stateLosses} context/state loss(es).`);
    if (!(m.idleMemoryReductionPercent > m.runToRunVariationPercent)) {
      issues.push(`Idle memory reduction ${m.idleMemoryReductionPercent}% is not larger than run-to-run variation ${m.runToRunVariationPercent}%.`);
    }
    if (m.installerSizeSavingPercent < 0 || m.installedSizeSavingPercent < 0) {
      issues.push("Installer/installed size percentage savings must be non-negative recordings.");
    }
    const metrics = {
      stepOpenLimitRatio: MAX_OPEN_RATIO, stepOpenWithin: m.stepOpenRatio > 0 && m.stepOpenRatio <= MAX_OPEN_RATIO,
      largeMdpaOpenWithin: m.largeMdpaOpenRatio > 0 && m.largeMdpaOpenRatio <= MAX_OPEN_RATIO,
      vtkFpsRatioMinimum: MIN_VTK_FPS_RATIO, vtkFpsWithin: m.vtkFpsRatio > 0 && m.vtkFpsRatio >= MIN_VTK_FPS_RATIO,
      cameraFrameTimesRecorded: m.cameraFrameTimesRecorded, cameraRegression: m.cameraRegression,
      stateLosses: m.stateLosses,
      idleMemoryReductionAboveVariation: m.idleMemoryReductionPercent > m.runToRunVariationPercent,
      installerSizeSaving: { bytes: m.installerSizeSavingBytes, percent: m.installerSizeSavingPercent },
      installedSizeSaving: { bytes: m.installedSizeSavingBytes, percent: m.installedSizeSavingPercent },
    };
    platformIssuesByOs.set(platform.os, issues);
    platformReports.push({
      os: platform.os, required: requiredPlatforms.includes(platform.os), recordFound: true,
      architecture: platform.architecture, native: platform.native, live: platform.live,
      webview: platform.webview, webviewVersion: platform.webviewVersion, osVersion: platform.osVersion,
      driver: platform.driver, hardware: platform.hardware, commit: platform.commit,
      inputHashes: platform.inputHashes, buildFlags: platform.buildFlags,
      checks: platform.checks, measurements: platform.measurements, metrics,
      issues, passed: issues.length === 0, equivalent: issues.length === 0,
    });
  }
  for (const platform of rawPlatforms) {
    if (requiredPlatforms.includes(platform.os)) continue;
    platformReports.push({
      os: platform.os, required: false, recordFound: true, architecture: platform.architecture,
      native: platform.native, live: platform.live, webview: platform.webview, webviewVersion: platform.webviewVersion,
      osVersion: platform.osVersion, driver: platform.driver, hardware: platform.hardware, commit: platform.commit,
      inputHashes: platform.inputHashes, buildFlags: platform.buildFlags, checks: platform.checks,
      measurements: platform.measurements, metrics: null, issues: [], passed: true, equivalent: true,
    });
  }
  platformReports.sort((a, b) => OSES.indexOf(a.os as ProbeOs) - OSES.indexOf(b.os as ProbeOs));

  const missingPlatforms = requiredPlatforms.filter(os => !rawPlatforms.some(platform => platform.os === os));
  const failingPlatforms = requiredPlatforms.filter(os => rawPlatforms.some(platform => platform.os === os) && (platformIssuesByOs.get(os) ?? []).length > 0);
  const equivalentPlatforms = requiredPlatforms.filter(os => !failingPlatforms.includes(os) && !missingPlatforms.includes(os));
  const allPlatformsEquivalent = requiredPlatforms.length === OSES.length && requiredPlatforms.every(os => !missingPlatforms.includes(os) && !failingPlatforms.includes(os));

  // Decision and phased plan.
  if (!isObject(opts.decision)) throw new Error("decision must be an object.");
  const decisionRaw = opts.decision;
  if (!OUTCOMES.includes(decisionRaw.outcome as ProbeOutcome)) throw new Error("decision.outcome must be pass, partial or fail.");
  const outcome = decisionRaw.outcome as ProbeOutcome;
  const rationale = nonEmpty(decisionRaw.rationale, "decision.rationale", 2000);
  const failingOsRaw = decisionRaw.failingOs;
  let failingOs: ProbeOs | null = null;
  if (failingOsRaw !== undefined && failingOsRaw !== null) {
    if (!OSES.includes(failingOsRaw as ProbeOs)) throw new Error("decision.failingOs must be linux, macos, windows or null.");
    failingOs = failingOsRaw as ProbeOs;
  }
  const failingCases = decisionRaw.failingCases === undefined ? [] : parseStringArray(decisionRaw.failingCases, "decision.failingCases", 100, 500, 0);
  const failingVersions = decisionRaw.failingVersions === undefined ? [] : parseStringArray(decisionRaw.failingVersions, "decision.failingVersions", 100, 300, 0);
  const repeatProbeYearly = decisionRaw.repeatProbeYearly === undefined ? false : boolean(decisionRaw.repeatProbeYearly, "decision.repeatProbeYearly");
  const moveToNonGoals = decisionRaw.moveToNonGoals === undefined ? false : boolean(decisionRaw.moveToNonGoals, "decision.moveToNonGoals");
  const reopeningConditions = decisionRaw.reopeningConditions === undefined ? [] : parseStringArray(decisionRaw.reopeningConditions, "decision.reopeningConditions", 100, 1000, 0);

  let phasedPlan: Array<{ phase: PhasedPlanPhase; effort: string; deliverable: string }> | null = null;
  if (opts.phasedPlan !== undefined && opts.phasedPlan !== null) {
    if (!Array.isArray(opts.phasedPlan) || opts.phasedPlan.length > 20) throw new Error("phasedPlan must be an array of up to 20 entries or null.");
    const seenPhases = new Set<string>();
    const parsedPlan = opts.phasedPlan.map((raw, index) => {
      const path = `phasedPlan[${index}]`;
      if (!isObject(raw)) throw new Error(`${path} must be an object.`);
      if (!PHASES.includes(raw.phase as PhasedPlanPhase)) throw new Error(`${path}.phase must be feasibility, desktop-abstraction, desktop-migration, production-readiness or selective-native-services.`);
      if (seenPhases.has(raw.phase as string)) throw new Error(`Duplicate phasedPlan phase "${raw.phase}".`);
      seenPhases.add(raw.phase as string);
      return {
        phase: raw.phase as PhasedPlanPhase,
        effort: nonEmpty(raw.effort, `${path}.effort`, 200),
        deliverable: nonEmpty(raw.deliverable, `${path}.deliverable`, 1000),
      };
    });
    phasedPlan = parsedPlan.length > 0 ? parsedPlan : null;
  }

  const decisionIssues: string[] = [];
  if (outcome === "pass") {
    if (!allPlatformsEquivalent) decisionIssues.push("Pass decision requires all three required platforms (Linux, macOS, Windows) with live native records and every acceptance check/measurement target passing.");
    for (const os of failedPlatformsForDecision(requiredPlatforms, platformIssuesByOs)) {
      decisionIssues.push(`Pass decision cannot ignore gaps on "${os}": ${(platformIssuesByOs.get(os) ?? []).join(" ")}`);
    }
    if (failingOs !== null) decisionIssues.push("Pass decision must not name a failingOs.");
    if (phasedPlan === null) decisionIssues.push("Pass decision requires a non-empty phasedPlan (a phased port may be planned only after equivalent behavior on Linux, macOS and Windows).");
    if (moveToNonGoals) decisionIssues.push("Pass decision must not move the proposal to non-goals.");
  } else if (outcome === "partial") {
    if (missingPlatforms.length > 0) decisionIssues.push(`Partial outcome requires all required platforms to have records; missing [${missingPlatforms.join(", ")}].`);
    if (failingPlatforms.length !== 1) decisionIssues.push(`Partial outcome requires gaps confined to one OS webview, but failing platforms are [${failingPlatforms.join(", ")}].`);
    if (failingOs === null) decisionIssues.push("Partial outcome requires decision.failingOs naming the one failing OS.");
    else if (!requiredPlatforms.includes(failingOs)) decisionIssues.push(`Partial outcome failingOs "${failingOs}" is not a required platform.`);
    else if (!failingPlatforms.includes(failingOs)) decisionIssues.push(`Partial outcome names failingOs "${failingOs}" but that platform recorded no gaps.`);
    if (failingCases.length === 0) decisionIssues.push("Partial outcome requires recorded failingCases.");
    if (failingVersions.length === 0) decisionIssues.push("Partial outcome requires recorded failingVersions.");
    if (!repeatProbeYearly) decisionIssues.push("Partial outcome requires repeatProbeYearly=true (keep Electron and repeat the probe yearly).");
    if (phasedPlan !== null) decisionIssues.push("A phasedPlan is only allowed after a pass decision.");
    if (moveToNonGoals) decisionIssues.push("Partial outcome must not move the proposal to non-goals.");
  } else {
    if (!moveToNonGoals) decisionIssues.push("Fail outcome requires moveToNonGoals=true with the measurements and conditions that would justify reopening.");
    if (reopeningConditions.length === 0) decisionIssues.push("Fail outcome requires non-empty reopeningConditions naming what would justify reopening the proposal.");
    if (failingOs !== null) decisionIssues.push("Fail outcome must not use failingOs; record failingCases/failingVersions or rationale instead.");
    if (phasedPlan !== null) decisionIssues.push("A phasedPlan is only allowed after a pass decision.");
  }
  // Platform gaps become blockers only for a pass; partial/fail gaps are evidence of the selected outcome.
  if (outcome === "pass") {
    for (const os of requiredPlatforms) {
      for (const issue of platformIssuesByOs.get(os) ?? []) blockers.push(`Platform ${os}: ${issue}`);
    }
  }
  for (const issue of decisionIssues) blockers.push(`Decision: ${issue}`);

  const phasedPortAllowed = outcome === "pass" && allPlatformsEquivalent && blockers.length === 0 && phasedPlan !== null;
  const summary = {
    requiredPlatforms, platformRecords: rawPlatforms.length, equivalentPlatforms,
    failingPlatforms, missingPlatforms, allPlatformsEquivalent,
    outcome, failingOs, failingCases: failingCases.length, failingVersions: failingVersions.length,
    phasedPlanPhases: phasedPlan?.map(entry => entry.phase) ?? [],
    phasedPortAllowed, blockersCount: blockers.length,
  };
  const status = blockers.length === 0 ? "verified" : "gaps";

  const findings: string[] = [];
  findings.push(`Tauri host feasibility probe audit (assessment "doc/tauri-migration.md", source inspection ${sourceInspectionVersion}): required platforms [${requiredPlatforms.join(", ")}], ${rawPlatforms.length} platform record(s); equivalent [${equivalentPlatforms.join(", ")}], failing [${failingPlatforms.join(", ")}], missing [${missingPlatforms.join(", ")}], allPlatformsEquivalent=${allPlatformsEquivalent}; outcome ${outcome}, phasedPortAllowed=${phasedPortAllowed}, blockers ${blockers.length}, status ${status}.`);
  findings.push(`Assessment/precondition: present=${assessmentPresent}, electronRemainsReleaseTarget=${electronRemainsReleaseTarget}, disposableSrcTauri=${disposableSrcTauri}, electronBuildKeptWorking=${electronBuildKeptWorking}.`);
  for (const report of platformReports) {
    if (report.recordFound !== true) {
      findings.push(`Platform ${report.os}: no record (required=${report.required}). Issues: ${(report.issues as string[]).join(" ")}`);
      continue;
    }
    const m = report.measurements as PlatformMeasurements;
    findings.push(`Platform ${report.os} (${report.architecture}, ${report.webview} ${report.webviewVersion}, OS ${report.osVersion}, driver ${report.driver}, hardware ${report.hardware}, commit ${report.commit}): native=${report.native}, live=${report.live}, inputHashes=${(report.inputHashes as string[]).length}, buildFlags=${(report.buildFlags as string[]).length}, STEP open ratio ${m.stepOpenRatio}, large MDPA ratio ${m.largeMdpaOpenRatio}, VTK FPS ratio ${m.vtkFpsRatio}, camera regression=${m.cameraRegression}, camera frame times recorded=${m.cameraFrameTimesRecorded}, stateLosses=${m.stateLosses}, idle memory reduction ${m.idleMemoryReductionPercent}% vs variation ${m.runToRunVariationPercent}%, installer saving ${m.installerSizeSavingBytes} B (${m.installerSizeSavingPercent}%), installed saving ${m.installedSizeSavingBytes} B (${m.installedSizeSavingPercent}%), passed=${report.passed}.${(report.issues as string[]).length > 0 ? ` Issues: ${(report.issues as string[]).join(" ")}` : ""}`);
  }
  findings.push(`Decision: outcome ${outcome}, rationale "${rationale}", failingOs=${failingOs ?? "none"}, failingCases=${failingCases.length}, failingVersions=${failingVersions.length}, repeatProbeYearly=${repeatProbeYearly}, moveToNonGoals=${moveToNonGoals}, reopeningConditions=${reopeningConditions.length}.`);
  if (phasedPlan === null) findings.push("Phased port plan: none (not allowed unless the decision is a complete pass across Linux, macOS and Windows).");
  else {
    for (const phase of phasedPlan) findings.push(`Phased port plan (review only): ${phase.phase} — ${phase.effort}: ${phase.deliverable}.`);
  }
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only decision gate: no Tauri/Electron build, Node sidecar, platform runner, webview, GPU/WebGL/WASM probe, benchmark, installer, signing or migration ran; all assessment, platform records, measurements and decision fields are supplied declarations and any phased plan requires review (requiresReview=true, applied=false, executionAllowed=false).");

  return {
    version: 1,
    assessment: { path: assessmentPath, present: assessmentPresent, sourceInspectionVersion, electronRemainsReleaseTarget, passed: assessmentIssues.length === 0, issues: assessmentIssues },
    prototype: {
      disposableSrcTauri, electronBuildKeptWorking, requiredPlatforms,
      platforms: platformReports, passed: protoIssues.length === 0, issues: protoIssues,
    },
    metricsLimits: { maxOpenRatio: MAX_OPEN_RATIO, minVtkFpsRatio: MIN_VTK_FPS_RATIO },
    decision: {
      outcome, rationale, failingOs, failingCases, failingVersions, repeatProbeYearly,
      moveToNonGoals, reopeningConditions, passed: decisionIssues.length === 0, issues: decisionIssues,
    },
    phasedPlan, phasedPlanPhases: phasedPlan?.map(entry => entry.phase) ?? [],
    phasedPortAllowed, summary, status, blockers,
    requiresReview: true, applied: false, executionAllowed: false,
    findings,
    formula: `assessment requires path "doc/tauri-migration.md", present=true, sourceInspectionVersion non-empty and electronRemainsReleaseTarget=true (Electron stays the release target during probing and review). prototype requires disposableSrcTauri=true and electronBuildKeptWorking=true. requiredPlatforms defaults to [linux, macos, windows] (1..3 unique OS values). platforms <=10 unique OS records: os linux|macos|windows, architecture, native=true, live=true, webview, webviewVersion, osVersion, driver, hardware, commit, inputHashes (1..100 strings), buildFlags (0..200 strings), checks {launchHomeAndViewers, sidecarHost, stepMeshMdpaVtkWorkflow, splitModesStateHistory, graphicsComputation, securityResources, desktopIntegration, automation, linuxWaylandAndX11 optional (required true on Linux)}, measurements {stepOpenRatio >0 and <=1.10, largeMdpaOpenRatio >0 and <=1.10, vtkFpsRatio >0 and >=0.90, cameraRegression false, cameraFrameTimesRecorded true, stateLosses integer 0, idleMemoryReductionPercent > runToRunVariationPercent, installerSizeSavingBytes/installedSizeSavingBytes non-negative integers, installerSizeSavingPercent/installedSizeSavingPercent finite and >=0}. Every required platform needs a record; allPlatformsEquivalent requires all three OS platforms present with no issues. decision {outcome pass|partial|fail, rationale, failingOs?, failingCases?, failingVersions?, repeatProbeYearly?, moveToNonGoals?, reopeningConditions?} and optional phasedPlan <=20 unique entries {phase feasibility|desktop-abstraction|desktop-migration|production-readiness|selective-native-services, effort, deliverable}. pass requires allPlatformsEquivalent, no failingOs/moveToNonGoals, a non-empty phasedPlan and adds every platform issue as a blocker; partial requires exactly one failing required platform, failingOs matching that failing platform, non-empty failingCases and failingVersions, repeatProbeYearly=true, no phasedPlan/moveToNonGoals; fail requires moveToNonGoals=true, non-empty reopeningConditions, no failingOs, no phasedPlan. phasedPortAllowed is true only for outcome pass with allPlatformsEquivalent, blockers empty and a non-empty plan; all plans are review-only. blockers collect assessment/prototype issues, pass platform issues and decision issues; status is verified only when blockers is empty else gaps. Nothing is executed.`,
    assumptions: [
      "Assessment metadata, source-inspection version, prototype precondition flags, per-platform records (architecture/native/live, webview/version, OS, driver, hardware, commit, input hashes, build flags, all workflow/graphics/security/desktop/automation checks and measured ratios/counts/savings), decision fields and any phased plan are explicit caller-supplied declarations; the tool runs no Tauri/Electron build, Node sidecar, platform packaged app, webview, GPU/WebGL/WASM/JSPI probe, benchmark, installer or network request and writes no files.",
      "The migration assessment reference is fixed to doc/tauri-migration.md as linked from the roadmap item; presence and source-inspection version are declarations only and no file is read or checked. Electron is required to remain the release target throughout the probe and decision review even when the outcome is pass; no port is admitted automatically.",
      "Per-platform acceptance checks mirror the assessment's rounded capabilities (Home/viewers, sidecar host incl. CadHost/MeshHost/shim/McpHub and off-UI-thread OCCT/Gmsh worker, STEP/mesh/MDPA/VTK workflow, split/modes/camera/selection/edit/undo/close state, WebGL/WASM/graphics parity, protocol/security/CSP, associations/updater/drops/recovery/Kratos job, automated smoke/e2e/perf); each is a boolean supplied by the caller, and actual fidelity/context loss/pixel parity is not independently inspected.",
      "Measurement targets are fixed from the assessment document: STEP and large MDPA open ratio <= 1.10 of Electron, VTK FPS ratio >= 0.90, no camera regression with recorded frame times, zero split/hide/restore/close state losses, idle memory reduction strictly above run-to-run variation, and recorded installer/installed absolute and percentage savings. Ratios/savings are supplied numbers without raw timing traces, hardware calibration or statistical verification; Linux requires a separate Wayland+X11 success declaration.",
      "Input-hash and build-flag lists are validated as non-empty strings (inputHashes at least one; buildFlags may be empty) but are not recomputed against actual files or builds. The records can represent more than one architecture/build only as separate platform entries, which are rejected as duplicates in this audit; the caller snapshots one representative record per OS.",
      "Decision outcomes follow the assessment's pass/partial/fail branches: pass requires all three OS platforms equivalent and a phased plan; partial requires gaps confined to exactly one failing OS with recorded failing cases/versions and yearly repeat while keeping Electron; fail requires moving to non-goals with reopening conditions. Platform gaps are treated as evidence rather than decision blockers for partial/fail, while a pass turns every gap into a blocker; any plan is review-only and phasedPortAllowed is false for partial/fail or incomplete evidence.",
      "The phased plan phase names/efforts/deliverables are caller-supplied strings from the assessment's rough ranges; the tool does not estimate schedule feasibility, schedule work, implement src-tauri/ or migrate any service.",
    ],
    exclusions: [
      "No disposable src-tauri/ prototype creation, Tauri CLI/config, Node.js sidecar bundling/supervision, Electron build, packaged installer, artifact execution or network call occurs; no actual Linux/macOS/Windows runner, webview (WebKitGTK/WKWebView/WebView2), display server, GPU or hardware is probed.",
      "No graphics/computation tests (WebGL 2 extensions, shaders, picking, simultaneous contexts, GPU memory, WASM limits, blob workers, JSPI, rendered fields/mesh counts), security/protocol/CSP path tests, association/external-link/updater/drop/session-recovery tests, Kratos job streaming/stopping tests or ported smoke/e2e/perf automation is executed or compared against Electron.",
      "No benchmark/timing/memory/size measurement is run: open ratios, VTK FPS ratio, camera frame times/regression, state losses, idle memory variation/reduction, installer/installed size savings, OS/webview/driver/hardware/commit identity, input hashes and build flags are trusted supplied values.",
      "No decision is enforced beyond this report: the roadmap, non-goals, Electron release target, assessment status, repository files or issues are not modified; phasedPortAllowed only marks a reviewable pass plan, and requiresReview=true/applied=false/executionAllowed=false always apply.",
      "No OS scheduling, phased-port admission, architecture/runtime adapter (desktopRuntime.ts/electronRuntime.ts/tauriRuntime.ts), Rust native services or cross-platform CI is created, scheduled or launched.",
    ],
  };
}

function failedPlatformsForDecision(requiredPlatforms: ProbeOs[], issuesByOs: Map<ProbeOs, string[]>): ProbeOs[] {
  return requiredPlatforms.filter(os => (issuesByOs.get(os) ?? []).length > 0);
}

export function tauriProbeTool(): AppTool {
  return {
    name: "app__run_tauri_feasibility_probe",
    description:
      "Read-only decision-gate audit for the Electron-to-Tauri 2 host feasibility probe. Checks the migration assessment reference, disposable src-tauri/ prototype and working Electron comparison, Linux/macOS/Windows packaged-build acceptance checks and measurement targets (open ratio <=110% of Electron, VTK FPS >=90%, camera/state/memory/size records, Wayland+X11), and the pass/partial/fail decision: a phased plan is allowed only for a complete pass across all three platforms and stays review-only. Never builds Tauri/Electron, starts sidecars/webviews/runners or runs benchmarks.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["assessment", "prototype", "decision"],
      properties: {
        assessment: {
          type: "object", additionalProperties: false, required: ["path", "present", "sourceInspectionVersion", "electronRemainsReleaseTarget"],
          properties: {
            path: { type: "string", minLength: 1 }, present: { type: "boolean" },
            sourceInspectionVersion: { type: "string", minLength: 1 }, electronRemainsReleaseTarget: { type: "boolean" },
          },
        },
        prototype: {
          type: "object", additionalProperties: false, required: ["disposableSrcTauri", "electronBuildKeptWorking", "platforms"],
          properties: {
            disposableSrcTauri: { type: "boolean" }, electronBuildKeptWorking: { type: "boolean" },
            requiredPlatforms: { type: "array", minItems: 1, maxItems: 3, items: { type: "string", enum: ["linux", "macos", "windows"] } },
            platforms: {
              type: "array", maxItems: 10,
              items: {
                type: "object", additionalProperties: false,
                required: ["os", "architecture", "native", "live", "webview", "webviewVersion", "osVersion", "driver", "hardware", "commit", "inputHashes", "buildFlags", "checks", "measurements"],
                properties: {
                  os: { type: "string", enum: ["linux", "macos", "windows"] }, architecture: { type: "string", minLength: 1 },
                  native: { type: "boolean" }, live: { type: "boolean" }, webview: { type: "string", minLength: 1 },
                  webviewVersion: { type: "string", minLength: 1 }, osVersion: { type: "string", minLength: 1 },
                  driver: { type: "string", minLength: 1 }, hardware: { type: "string", minLength: 1 },
                  commit: { type: "string", minLength: 1 },
                  inputHashes: { type: "array", minItems: 1, maxItems: 100, items: { type: "string", minLength: 1 } },
                  buildFlags: { type: "array", maxItems: 200, items: { type: "string", minLength: 1 } },
                  checks: {
                    type: "object", additionalProperties: false,
                    required: ["launchHomeAndViewers", "sidecarHost", "stepMeshMdpaVtkWorkflow", "splitModesStateHistory", "graphicsComputation", "securityResources", "desktopIntegration", "automation"],
                    properties: {
                      launchHomeAndViewers: { type: "boolean" }, sidecarHost: { type: "boolean" },
                      stepMeshMdpaVtkWorkflow: { type: "boolean" }, splitModesStateHistory: { type: "boolean" },
                      graphicsComputation: { type: "boolean" }, securityResources: { type: "boolean" },
                      desktopIntegration: { type: "boolean" }, automation: { type: "boolean" },
                      linuxWaylandAndX11: { type: ["boolean", "null"] },
                    },
                  },
                  measurements: {
                    type: "object", additionalProperties: false,
                    required: ["stepOpenRatio", "largeMdpaOpenRatio", "vtkFpsRatio", "cameraRegression", "cameraFrameTimesRecorded", "stateLosses", "idleMemoryReductionPercent", "runToRunVariationPercent", "installerSizeSavingBytes", "installerSizeSavingPercent", "installedSizeSavingBytes", "installedSizeSavingPercent"],
                    properties: {
                      stepOpenRatio: { type: "number" }, largeMdpaOpenRatio: { type: "number" }, vtkFpsRatio: { type: "number" },
                      cameraRegression: { type: "boolean" }, cameraFrameTimesRecorded: { type: "boolean" },
                      stateLosses: { type: "integer", minimum: 0 },
                      idleMemoryReductionPercent: { type: "number" }, runToRunVariationPercent: { type: "number" },
                      installerSizeSavingBytes: { type: "integer", minimum: 0 }, installerSizeSavingPercent: { type: "number" },
                      installedSizeSavingBytes: { type: "integer", minimum: 0 }, installedSizeSavingPercent: { type: "number" },
                    },
                  },
                },
              },
            },
          },
        },
        decision: {
          type: "object", additionalProperties: false, required: ["outcome", "rationale"],
          properties: {
            outcome: { type: "string", enum: ["pass", "partial", "fail"] }, rationale: { type: "string", minLength: 1 },
            failingOs: { type: ["string", "null"], enum: ["linux", "macos", "windows", null] },
            failingCases: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } },
            failingVersions: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } },
            repeatProbeYearly: { type: "boolean" }, moveToNonGoals: { type: "boolean" },
            reopeningConditions: { type: "array", maxItems: 100, items: { type: "string", minLength: 1 } },
          },
        },
        phasedPlan: {
          type: ["array", "null"], maxItems: 20,
          items: {
            type: "object", additionalProperties: false, required: ["phase", "effort", "deliverable"],
            properties: {
              phase: { type: "string", enum: ["feasibility", "desktop-abstraction", "desktop-migration", "production-readiness", "selective-native-services"] },
              effort: { type: "string", minLength: 1 }, deliverable: { type: "string", minLength: 1 },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateTauriProbe(args as unknown as TauriProbeOptions),
  };
}
