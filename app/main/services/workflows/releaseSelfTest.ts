/**
 * Release-artifact self-test audit over explicit runner/installer records
 * (pure, Electron-free; no packaged binary, installer, AppImage, Docker/Kratos
 * solve, runner or network is launched).
 *
 * Checks required platform/arch targets: live native packaged self-test (both
 * CAD and mesh modes open a fixture, complete native menu with reasons,
 * layout audit at 720/1280/1920 px with an injected-off-page negative control,
 * natural quit), required installer execution (NSIS, DMG, deb, rpm and the
 * AppImage gate no longer continue-on-error) and the -kratos image tutorial
 * solve. Nothing is launched, mounted, installed or solved.
 */
import type { AppTool } from "../chat/appTools";

export type ReleasePlatform = "linux" | "windows" | "macos";
export type ReleaseArch = "x64" | "arm64";
export type ReleaseInstallerKind = "nsis" | "dmg" | "deb" | "rpm" | "appimage";
export type TestStatus = "passed" | "failed" | "skipped";
export type RunnerKind = "native" | "emulated" | "mocked";

const PLATFORMS: ReleasePlatform[] = ["linux", "windows", "macos"];
const ARCHES: ReleaseArch[] = ["x64", "arm64"];
const INSTALLER_KINDS: ReleaseInstallerKind[] = ["nsis", "dmg", "deb", "rpm", "appimage"];
const DEFAULT_INSTALLERS: Record<ReleasePlatform, ReleaseInstallerKind[]> = {
  windows: ["nsis"], macos: ["dmg"], linux: ["deb", "rpm", "appimage"],
};
const STATUSES: TestStatus[] = ["passed", "failed", "skipped"];
const RUNNER_KINDS: RunnerKind[] = ["native", "emulated", "mocked"];
const REQUIRED_WIDTHS = [720, 1280, 1920];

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
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function parseStatus(value: unknown, path: string): TestStatus {
  if (!STATUSES.includes(value as TestStatus)) throw new Error(`${path} must be passed, failed or skipped.`);
  return value as TestStatus;
}
function parseIssues(value: unknown, path: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 200) throw new Error(`${path} must be an array of up to 200 strings.`);
  return value.map((item, index) => nonEmpty(item, `${path}[${index}]`, 1000));
}
function parseWidth(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) throw new Error(`${path} must be a positive integer.`);
  return value;
}

interface ParsedTarget { platform: ReleasePlatform; arch: ReleaseArch; label: string; requiredInstallers: ReleaseInstallerKind[]; }
interface ParsedLayoutWidth { width: number; clipped: boolean; unnamed: boolean; }
interface ParsedSelfTest {
  status: TestStatus; isPackaged: boolean; openedCad: boolean; openedMesh: boolean;
  nativeMenuComplete: boolean; menuReasonsPresent: boolean; naturalQuit: boolean;
  layoutAudit: { auditPassed: boolean; injectedOffPageDetected: boolean; widths: ParsedLayoutWidth[] };
  issues: string[];
}
interface ParsedInstaller {
  kind: ReleaseInstallerKind; executed: boolean; status: TestStatus; continueOnError: boolean;
  launchAfterInstall: boolean; installedVersion: string | null; issues: string[];
}
interface ParsedRun {
  id: string; platform: ReleasePlatform; arch: ReleaseArch; runner: { kind: RunnerKind; live: boolean };
  selfTest: ParsedSelfTest; installers: ParsedInstaller[]; issues: string[];
}

export interface ReleaseSelfTestOptions {
  releaseTag: string;
  targets: Array<{ platform: ReleasePlatform; arch: ReleaseArch; label?: string; requiredInstallers?: ReleaseInstallerKind[] }>;
  runs: Array<{
    id?: string;
    platform: ReleasePlatform;
    arch: ReleaseArch;
    runner: { kind: RunnerKind; live: boolean };
    selfTest: {
      status: TestStatus;
      isPackaged: boolean;
      openedCad: boolean;
      openedMesh: boolean;
      nativeMenuComplete: boolean;
      menuReasonsPresent: boolean;
      naturalQuit: boolean;
      layoutAudit: {
        auditPassed: boolean;
        injectedOffPageDetected: boolean;
        widths: Array<{ width: number; clipped: boolean; unnamed: boolean }>;
      };
      issues?: string[];
    };
    installers?: Array<{
      kind: ReleaseInstallerKind;
      executed: boolean;
      status: TestStatus;
      continueOnError: boolean;
      launchAfterInstall: boolean;
      installedVersion?: string;
      issues?: string[];
    }>;
    issues?: string[];
  }>;
  kratosImage?: {
    imageTag: string;
    status: TestStatus;
    solvedTutorial: boolean;
    tutorialCaseId: string;
    issues?: string[];
  };
}

export interface ReleaseInstallerReport {
  kind: ReleaseInstallerKind;
  required: boolean;
  present: boolean;
  executed: boolean;
  status: TestStatus | null;
  continueOnError: boolean;
  launchAfterInstall: boolean;
  installedVersion: string | null;
  expectedVersion: string;
  versionMatches: boolean | null;
  issues: string[];
  passed: boolean;
}

export interface ReleaseTargetAudit {
  platform: ReleasePlatform; arch: ReleaseArch; label: string; required: true;
  recordFound: boolean; runId: string | null;
  runner: { kind: RunnerKind; live: boolean; accepted: boolean };
  selfTest: {
    present: boolean; status: TestStatus | null; passed: boolean; isPackaged: boolean;
    openedCad: boolean; openedMesh: boolean; nativeMenuComplete: boolean; menuReasonsPresent: boolean; naturalQuit: boolean;
    layoutAudit: {
      auditPassed: boolean; injectedOffPageDetected: boolean;
      widths: Array<{ width: number; present: boolean; clipped: boolean; unnamed: boolean; passed: boolean }>;
      missingWidths: number[]; passed: boolean;
    };
    issues: string[];
  };
  requiredInstallers: ReleaseInstallerKind[];
  installers: ReleaseInstallerReport[];
  issues: string[];
  passed: boolean;
}

export interface ReleaseSelfTestReport {
  version: 1;
  releaseTag: string;
  expectedVersion: string;
  targets: Array<{ platform: ReleasePlatform; arch: ReleaseArch; label: string; requiredInstallers: ReleaseInstallerKind[] }>;
  audits: ReleaseTargetAudit[];
  unmatchedRuns: Array<{ id: string; platform: ReleasePlatform; arch: ReleaseArch }>;
  kratosImageAudit: {
    present: boolean; passed: boolean; imageTag: string | null; status: TestStatus | null;
    solvedTutorial: boolean; tutorialCaseId: string | null; issues: string[];
  };
  summary: {
    targets: number; runs: number; matched: number; passed: number; failed: number; missing: number;
    installersRequired: number; installersPassed: number; appImageGateCleared: boolean; kratosImagePassed: boolean;
    layoutWidthsChecked: number; layoutWidthsPassed: number; injectedControlsDetected: number;
  };
  status: "verified" | "gaps";
  blockers: string[];
  requiresReview: true; applied: false; executionAllowed: false;
  findings: string[];
  formula: string;
  assumptions: string[];
  exclusions: string[];
}

export function evaluateReleaseSelfTest(options: ReleaseSelfTestOptions): ReleaseSelfTestReport {
  if (!isObject(options)) throw new Error("Release self-test arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  const releaseTag = nonEmpty(opts.releaseTag, "releaseTag", 100);
  const expectedVersion = releaseTag.replace(/^v/i, "");

  if (!Array.isArray(opts.targets) || opts.targets.length < 1 || opts.targets.length > 12) throw new Error("targets must be an array of 1 to 12 entries.");
  const targets: ParsedTarget[] = [];
  const targetKeys = new Set<string>();
  for (let index = 0; index < opts.targets.length; index++) {
    const raw = opts.targets[index];
    const path = `targets[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    if (!PLATFORMS.includes(raw.platform as ReleasePlatform)) throw new Error(`${path}.platform must be linux, windows or macos.`);
    if (!ARCHES.includes(raw.arch as ReleaseArch)) throw new Error(`${path}.arch must be x64 or arm64.`);
    const platform = raw.platform as ReleasePlatform;
    const arch = raw.arch as ReleaseArch;
    const key = `${platform}/${arch}`;
    if (targetKeys.has(key)) throw new Error(`Duplicate target ${key}.`);
    targetKeys.add(key);
    let requiredInstallers: ReleaseInstallerKind[];
    if (raw.requiredInstallers === undefined) requiredInstallers = [...DEFAULT_INSTALLERS[platform]];
    else {
      if (!Array.isArray(raw.requiredInstallers) || raw.requiredInstallers.length > INSTALLER_KINDS.length) throw new Error(`${path}.requiredInstallers must be an array of installer kinds.`);
      const seen = new Set<ReleaseInstallerKind>();
      requiredInstallers = raw.requiredInstallers.map((item, itemIndex) => {
        if (!INSTALLER_KINDS.includes(item as ReleaseInstallerKind)) throw new Error(`${path}.requiredInstallers[${itemIndex}] must be nsis, dmg, deb, rpm or appimage.`);
        if (seen.has(item as ReleaseInstallerKind)) throw new Error(`Duplicate required installer "${item}" in ${path}.requiredInstallers.`);
        seen.add(item as ReleaseInstallerKind);
        return item as ReleaseInstallerKind;
      });
    }
    targets.push({ platform, arch, label: optionalString(raw.label, `${path}.label`, 100) ?? `${platform}/${arch}`, requiredInstallers });
  }

  if (!Array.isArray(opts.runs) || opts.runs.length > 24) throw new Error("runs must be an array of up to 24 entries.");
  const runs: ParsedRun[] = [];
  const runKeys = new Set<string>();
  for (let index = 0; index < opts.runs.length; index++) {
    const raw = opts.runs[index];
    const path = `runs[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    if (!PLATFORMS.includes(raw.platform as ReleasePlatform)) throw new Error(`${path}.platform must be linux, windows or macos.`);
    if (!ARCHES.includes(raw.arch as ReleaseArch)) throw new Error(`${path}.arch must be x64 or arm64.`);
    const platform = raw.platform as ReleasePlatform;
    const arch = raw.arch as ReleaseArch;
    const key = `${platform}/${arch}`;
    if (runKeys.has(key)) throw new Error(`Duplicate self-test run for ${key}.`);
    runKeys.add(key);
    if (!isObject(raw.runner)) throw new Error(`${path}.runner must be an object.`);
    if (!RUNNER_KINDS.includes(raw.runner.kind as RunnerKind)) throw new Error(`${path}.runner.kind must be native, emulated or mocked.`);
    if (!isObject(raw.selfTest)) throw new Error(`${path}.selfTest must be an object.`);
    const st = raw.selfTest;
    if (!isObject(st.layoutAudit)) throw new Error(`${path}.selfTest.layoutAudit must be an object.`);
    const la = st.layoutAudit;
    if (!Array.isArray(la.widths) || la.widths.length > 50) throw new Error(`${path}.selfTest.layoutAudit.widths must be an array of up to 50 width records.`);
    const widths = la.widths.map((item, widthIndex) => {
      const widthPath = `${path}.selfTest.layoutAudit.widths[${widthIndex}]`;
      if (!isObject(item)) throw new Error(`${widthPath} must be an object.`);
      return {
        width: parseWidth(item.width, `${widthPath}.width`),
        clipped: boolean(item.clipped, `${widthPath}.clipped`),
        unnamed: boolean(item.unnamed, `${widthPath}.unnamed`),
      };
    });
    const installers: ParsedInstaller[] = [];
    const installerKinds = new Set<ReleaseInstallerKind>();
    if (raw.installers !== undefined) {
      if (!Array.isArray(raw.installers) || raw.installers.length > 20) throw new Error(`${path}.installers must be an array of up to 20 entries.`);
      for (let installerIndex = 0; installerIndex < raw.installers.length; installerIndex++) {
        const inst = raw.installers[installerIndex];
        const instPath = `${path}.installers[${installerIndex}]`;
        if (!isObject(inst)) throw new Error(`${instPath} must be an object.`);
        if (!INSTALLER_KINDS.includes(inst.kind as ReleaseInstallerKind)) throw new Error(`${instPath}.kind must be nsis, dmg, deb, rpm or appimage.`);
        const kind = inst.kind as ReleaseInstallerKind;
        if (installerKinds.has(kind)) throw new Error(`Duplicate installer "${kind}" in ${path}.installers.`);
        installerKinds.add(kind);
        installers.push({
          kind, executed: boolean(inst.executed, `${instPath}.executed`), status: parseStatus(inst.status, `${instPath}.status`),
          continueOnError: boolean(inst.continueOnError, `${instPath}.continueOnError`),
          launchAfterInstall: boolean(inst.launchAfterInstall, `${instPath}.launchAfterInstall`),
          installedVersion: optionalString(inst.installedVersion, `${instPath}.installedVersion`, 100),
          issues: parseIssues(inst.issues, `${instPath}.issues`),
        });
      }
    }
    runs.push({
      id: optionalString(raw.id, `${path}.id`, 200) ?? `${platform}-${arch}-selftest`, platform, arch,
      runner: { kind: raw.runner.kind as RunnerKind, live: boolean(raw.runner.live, `${path}.runner.live`) },
      selfTest: {
        status: parseStatus(st.status, `${path}.selfTest.status`), isPackaged: boolean(st.isPackaged, `${path}.selfTest.isPackaged`),
        openedCad: boolean(st.openedCad, `${path}.selfTest.openedCad`), openedMesh: boolean(st.openedMesh, `${path}.selfTest.openedMesh`),
        nativeMenuComplete: boolean(st.nativeMenuComplete, `${path}.selfTest.nativeMenuComplete`),
        menuReasonsPresent: boolean(st.menuReasonsPresent, `${path}.selfTest.menuReasonsPresent`),
        naturalQuit: boolean(st.naturalQuit, `${path}.selfTest.naturalQuit`),
        layoutAudit: {
          auditPassed: boolean(la.auditPassed, `${path}.selfTest.layoutAudit.auditPassed`),
          injectedOffPageDetected: boolean(la.injectedOffPageDetected, `${path}.selfTest.layoutAudit.injectedOffPageDetected`),
          widths,
        },
        issues: parseIssues(st.issues, `${path}.selfTest.issues`),
      },
      installers, issues: parseIssues(raw.issues, `${path}.issues`),
    });
  }

  let kratosImageRaw: {
    imageTag: string; status: TestStatus; solvedTutorial: boolean; tutorialCaseId: string; issues: string[];
  } | null = null;
  if (opts.kratosImage !== undefined) {
    if (!isObject(opts.kratosImage)) throw new Error("kratosImage must be an object.");
    const ki = opts.kratosImage;
    kratosImageRaw = {
      imageTag: nonEmpty(ki.imageTag, "kratosImage.imageTag", 300),
      status: parseStatus(ki.status, "kratosImage.status"),
      solvedTutorial: boolean(ki.solvedTutorial, "kratosImage.solvedTutorial"),
      tutorialCaseId: nonEmpty(ki.tutorialCaseId, "kratosImage.tutorialCaseId", 200),
      issues: parseIssues(ki.issues, "kratosImage.issues"),
    };
  }

  const runByKey = new Map(runs.map(run => [`${run.platform}/${run.arch}`, run]));
  const audits: ReleaseTargetAudit[] = [];
  const blockers: string[] = [];
  let totalRequiredInstallers = 0;
  let totalPassedInstallers = 0;
  let appImageGateCleared = false;
  let layoutWidthsChecked = 0;
  let layoutWidthsPassed = 0;
  let injectedControlsDetected = 0;

  const missingInstallerReport = (kind: ReleaseInstallerKind, required: boolean): ReleaseInstallerReport => ({
    kind, required, present: false, executed: false, status: null, continueOnError: false, launchAfterInstall: false,
    installedVersion: null, expectedVersion, versionMatches: null,
    issues: [`Required installer "${kind}" was not recorded for this target.`], passed: false,
  });

  for (const target of targets) {
    const key = `${target.platform}/${target.arch}`;
    const run = runByKey.get(key) ?? null;
    const requiredInstallers = target.requiredInstallers;
    if (run === null) {
      const installers = requiredInstallers.map(kind => missingInstallerReport(kind, true));
      const missingWidths = [...REQUIRED_WIDTHS];
      const issues = [
        `No self-test run recorded for required target "${target.label}".`,
        ...installers.filter(item => item.present === false).map(item => `Required installer "${item.kind}" was not recorded for target "${target.label}".`),
        ...missingWidths.map(width => `Layout audit width ${width}px was not recorded for target "${target.label}".`),
      ];
      totalRequiredInstallers += requiredInstallers.length;
      audits.push({
        platform: target.platform, arch: target.arch, label: target.label, required: true, recordFound: false, runId: null,
        runner: { kind: "mocked", live: false, accepted: false },
        selfTest: {
          present: false, status: null, passed: false, isPackaged: false, openedCad: false, openedMesh: false,
          nativeMenuComplete: false, menuReasonsPresent: false, naturalQuit: false,
          layoutAudit: {
            auditPassed: false, injectedOffPageDetected: false,
            widths: REQUIRED_WIDTHS.map(width => ({ width, present: false, clipped: false, unnamed: false, passed: false })),
            missingWidths, passed: false,
          },
          issues: [issues[0]],
        },
        requiredInstallers, installers, issues, passed: false,
      });
      continue;
    }
    const issues: string[] = [];
    if (run.runner.kind !== "native") issues.push(`Runner for "${target.label}" is "${run.runner.kind}", not a native runner.`);
    if (!run.runner.live) issues.push(`Runner for "${target.label}" did not record a live self-test run.`);
    const selfTestIssues: string[] = [...run.selfTest.issues];
    const st = run.selfTest;
    if (st.status !== "passed") selfTestIssues.push(`Packaged self-test status is "${st.status}" not passed.`);
    if (!st.isPackaged) selfTestIssues.push("Self-test was not run on a packaged app (app.isPackaged expected true).");
    if (!st.openedCad) selfTestIssues.push("Packaged self-test did not open a fixture in CAD mode.");
    if (!st.openedMesh) selfTestIssues.push("Packaged self-test did not open a fixture in mesh mode.");
    if (!st.nativeMenuComplete) selfTestIssues.push("Native menu is incomplete.");
    if (!st.menuReasonsPresent) selfTestIssues.push("Native menu disabled-item reasons were not present.");
    if (!st.naturalQuit) selfTestIssues.push("Packaged self-test did not record a clean natural quit.");
    if (!st.layoutAudit.auditPassed) selfTestIssues.push("Layout audit did not pass.");
    if (!st.layoutAudit.injectedOffPageDetected) selfTestIssues.push("Layout audit did not detect its injected off-page negative control.");
    const widthRows: ReleaseTargetAudit["selfTest"]["layoutAudit"]["widths"] = [];
    const missingWidths: number[] = [];
    for (const requiredWidth of REQUIRED_WIDTHS) {
      const matches = st.layoutAudit.widths.filter(entry => entry.width === requiredWidth);
      if (matches.length === 0) {
        missingWidths.push(requiredWidth);
        widthRows.push({ width: requiredWidth, present: false, clipped: false, unnamed: false, passed: false });
        selfTestIssues.push(`Layout audit width ${requiredWidth}px was not recorded.`);
      } else {
        const clipped = matches.some(entry => entry.clipped);
        const unnamed = matches.some(entry => entry.unnamed);
        const passed = !clipped && !unnamed;
        widthRows.push({ width: requiredWidth, present: true, clipped, unnamed, passed });
        if (clipped) selfTestIssues.push(`Layout audit at ${requiredWidth}px reported clipped controls.`);
        if (unnamed) selfTestIssues.push(`Layout audit at ${requiredWidth}px reported unnamed controls.`);
        layoutWidthsChecked++;
        if (passed) layoutWidthsPassed++;
      }
    }
    if (st.layoutAudit.injectedOffPageDetected) injectedControlsDetected++;
    const layoutPassed = st.layoutAudit.auditPassed && st.layoutAudit.injectedOffPageDetected && widthRows.every(row => row.passed) && missingWidths.length === 0;

    const installerReports: ReleaseInstallerReport[] = [];
    const reportedKinds = new Set<ReleaseInstallerKind>();
    for (const kind of requiredInstallers) reportedKinds.add(kind);
    for (const inst of run.installers) reportedKinds.add(inst.kind);
    for (const kind of INSTALLER_KINDS.filter(candidate => reportedKinds.has(candidate))) {
      const required = requiredInstallers.includes(kind);
      const supplied = run.installers.find(item => item.kind === kind) ?? null;
      if (supplied === null) {
        if (required) {
          const missing = missingInstallerReport(kind, true);
          installerReports.push(missing);
          totalRequiredInstallers++;
        }
        continue;
      }
      const instIssues: string[] = [...supplied.issues];
      if (!supplied.executed) instIssues.push(`Installer "${kind}" was not executed.`);
      if (supplied.status !== "passed") instIssues.push(`Installer "${kind}" status is "${supplied.status}" not passed.`);
      if (supplied.continueOnError) instIssues.push(`Installer "${kind}" gate is still continue-on-error; demote it only after it passes on a tag.`);
      if (!supplied.launchAfterInstall) instIssues.push(`Installer "${kind}" did not record launching the installed app.`);
      let versionMatches: boolean | null = null;
      if (supplied.installedVersion !== null) {
        versionMatches = supplied.installedVersion === expectedVersion;
        if (!versionMatches) instIssues.push(`Installer "${kind}" installed version "${supplied.installedVersion}" does not match expected "${expectedVersion}".`);
      }
      const passed = instIssues.length === 0;
      if (required) {
        totalRequiredInstallers++;
        if (passed) totalPassedInstallers++;
      }
      if (kind === "appimage" && required) appImageGateCleared = passed && !supplied.continueOnError && supplied.status === "passed";
      installerReports.push({
        kind, required, present: true, executed: supplied.executed, status: supplied.status,
        continueOnError: supplied.continueOnError, launchAfterInstall: supplied.launchAfterInstall,
        installedVersion: supplied.installedVersion, expectedVersion, versionMatches,
        issues: instIssues, passed,
      });
      if (required) issues.push(...instIssues.map(issue => `Installer "${kind}": ${issue}`));
    }
    issues.push(...selfTestIssues);
    for (const extra of run.issues) issues.push(`Recorded issue: ${extra}`);

    const layoutReport = {
      auditPassed: st.layoutAudit.auditPassed,
      injectedOffPageDetected: st.layoutAudit.injectedOffPageDetected,
      widths: widthRows, missingWidths, passed: layoutPassed,
    };
    const selfTestPassed = selfTestIssues.length === 0 && layoutPassed;
    const passed = issues.length === 0 && selfTestPassed && installerReports.every(item => !item.required || item.passed);
    const audit: ReleaseTargetAudit = {
      platform: target.platform, arch: target.arch, label: target.label, required: true, recordFound: true, runId: run.id,
      runner: { kind: run.runner.kind, live: run.runner.live, accepted: run.runner.kind === "native" && run.runner.live },
      selfTest: {
        present: true, status: st.status, passed: selfTestPassed, isPackaged: st.isPackaged,
        openedCad: st.openedCad, openedMesh: st.openedMesh, nativeMenuComplete: st.nativeMenuComplete,
        menuReasonsPresent: st.menuReasonsPresent, naturalQuit: st.naturalQuit,
        layoutAudit: layoutReport, issues: selfTestIssues,
      },
      requiredInstallers, installers: installerReports, issues, passed,
    };
    audits.push(audit);
  }

  let kratosImageAudit: ReleaseSelfTestReport["kratosImageAudit"];
  if (kratosImageRaw === null) {
    kratosImageAudit = {
      present: false, passed: false, imageTag: null, status: null, solvedTutorial: false, tutorialCaseId: null,
      issues: ["No -kratos image tutorial solve recorded; the release self-test must solve one tutorial case on the -kratos image."],
    };
  } else {
    const ki = kratosImageRaw;
    const issues: string[] = [...ki.issues];
    if (ki.status !== "passed") issues.push(`Kratos image solve status is "${ki.status}" not passed.`);
    if (!ki.solvedTutorial) issues.push("Kratos image did not record solving one tutorial case.");
    kratosImageAudit = {
      present: true, passed: issues.length === 0, imageTag: ki.imageTag, status: ki.status,
      solvedTutorial: ki.solvedTutorial, tutorialCaseId: ki.tutorialCaseId, issues,
    };
  }

  for (const audit of audits) {
    if (audit.passed) continue;
    for (const issue of audit.issues) blockers.push(`${audit.label}: ${issue}`);
  }
  for (const issue of kratosImageAudit.issues) blockers.push(`Kratos image: ${issue}`);

  const unmatchedRuns = runs.filter(run => !targetKeys.has(`${run.platform}/${run.arch}`)).map(run => ({ id: run.id, platform: run.platform, arch: run.arch }));
  const passedCount = audits.filter(audit => audit.passed).length;
  const summary = {
    targets: targets.length, runs: runs.length, matched: audits.filter(audit => audit.recordFound).length,
    passed: passedCount, failed: targets.length - passedCount, missing: audits.filter(audit => !audit.recordFound).length,
    installersRequired: totalRequiredInstallers, installersPassed: totalPassedInstallers,
    appImageGateCleared, kratosImagePassed: kratosImageAudit.passed,
    layoutWidthsChecked, layoutWidthsPassed, injectedControlsDetected,
  };
  const status: ReleaseSelfTestReport["status"] = blockers.length === 0 ? "verified" : "gaps";

  const findings: string[] = [];
  findings.push(`Release self-test audit for "${releaseTag}" (expected version "${expectedVersion}"): ${targets.length} target(s), ${runs.length} run(s); ${passedCount} passed, ${targets.length - passedCount} failed/missing; installers ${totalPassedInstallers}/${totalRequiredInstallers} passed, AppImage gate cleared=${appImageGateCleared}, Kratos image solve passed=${kratosImageAudit.passed}; status ${status}.`);
  for (const audit of audits) {
    findings.push(`Target "${audit.label}" (${audit.platform}/${audit.arch}): ${audit.passed ? "passed" : "failed"}${audit.recordFound ? ` run "${audit.runId}" runner ${audit.runner.kind} live=${audit.runner.live}` : " (no run recorded)"}; selfTest ${audit.selfTest.status ?? "missing"} packaged=${audit.selfTest.isPackaged} cad=${audit.selfTest.openedCad} mesh=${audit.selfTest.openedMesh} menu=${audit.selfTest.nativeMenuComplete} reasons=${audit.selfTest.menuReasonsPresent} naturalQuit=${audit.selfTest.naturalQuit} layoutPassed=${audit.selfTest.layoutAudit.passed} injectedControl=${audit.selfTest.layoutAudit.injectedOffPageDetected} requiredInstallers [${audit.requiredInstallers.join(", ")}].`);
    for (const installer of audit.installers) {
      findings.push(`Installer "${installer.kind}" for "${audit.label}": required=${installer.required} present=${installer.present} executed=${installer.executed} status=${installer.status ?? "missing"} continueOnError=${installer.continueOnError} launchAfterInstall=${installer.launchAfterInstall} version=${installer.installedVersion ?? "unknown"} passed=${installer.passed}.`);
    }
    for (const width of audit.selfTest.layoutAudit.widths) {
      findings.push(`Layout width ${width.width}px for "${audit.label}": present=${width.present} clipped=${width.clipped} unnamed=${width.unnamed} passed=${width.passed}.`);
    }
    for (const issue of audit.issues) findings.push(`Issue for "${audit.label}": ${issue}`);
  }
  findings.push(`Kratos image audit: present=${kratosImageAudit.present} passed=${kratosImageAudit.passed} imageTag=${kratosImageAudit.imageTag ?? "none"} status=${kratosImageAudit.status ?? "none"} tutorialCaseId=${kratosImageAudit.tutorialCaseId ?? "none"} solvedTutorial=${kratosImageAudit.solvedTutorial}.`);
  for (const issue of kratosImageAudit.issues) findings.push(`Kratos image issue: ${issue}`);
  for (const run of unmatchedRuns) findings.push(`Unmatched self-test run "${run.id}" for ${run.platform}/${run.arch} (not in required targets).`);
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  findings.push("Read-only audit: no packaged app, installer, AppImage, mount, container image or solver tutorial was launched, mounted, installed, cleaned up or solved (requiresReview=true, applied=false, executionAllowed=false).");

  return {
    version: 1, releaseTag, expectedVersion,
    targets: targets.map(target => ({ platform: target.platform, arch: target.arch, label: target.label, requiredInstallers: target.requiredInstallers })),
    audits, unmatchedRuns, kratosImageAudit, summary, status, blockers,
    requiresReview: true, applied: false, executionAllowed: false,
    findings,
    formula: `releaseTag's expectedVersion strips a leading v/V. Required targets are unique (platform, arch) pairs with requiredInstallers defaulting to windows ["nsis"], macos ["dmg"], linux ["deb","rpm","appimage"] unless explicitly supplied. Runs match targets by platform/arch (duplicates refused). A run passes only when its runner kind is "native" and live=true, and for selfTest: status=passed, isPackaged=true, openedCad=true, openedMesh=true, nativeMenuComplete=true, menuReasonsPresent=true, naturalQuit=true, layoutAudit.auditPassed=true, injectedOffPageDetected=true, no supplied issues, every required width 720/1280/1920 present with clipped=false and unnamed=false, and every required installer report passes. Required installers need a supplied entry with executed=true, status=passed, continueOnError=false, launchAfterInstall=true, no issues and installedVersion (when supplied) equal to expectedVersion; missing required kinds produce a report and issue. The AppImage gate is cleared only when linux target requires appimage and its entry passes with continueOnError=false; continue-on-error entries fail. kratosImage passes when present with status=passed, solvedTutorial=true, tutorialCaseId non-empty and no issues; missing kratosImage is always a blocker. Each failed target contributes its issues to blockers; status is verified only when blockers is empty else gaps. layoutWidthsChecked counts present required width records across found targets, layoutWidthsPassed counts those passing (not clipped/unnamed), and injectedControlsDetected counts targets whose layout audit detected its injected off-page negative control. Nothing is launched, installed or solved.`,
    assumptions: [
      "Release tag, required targets/installer kinds, run records with native/live runner declarations, packaged self-test/layout audit observations, installer execution records and kratosImage tutorial-solve record are explicit caller-supplied values; the tool launches no Electron app, runs no installer or AppImage, mounts no DMG, runs no Docker/Kratos solve and contacts no release host.",
      "The environment is trusted to supply real runner evidence per target; native/live flags and selfTest booleans are assertions and cannot independently prove binaries, operating system, arch, installer contents, layout screenshots or natural exit beyond what is recorded.",
      "Required layout widths are 720, 1280 and 1920 CSS pixels with clipped/unnamed flags plus an injected off-page negative control; widths outside that set are ignored for pass/fail but their fields are validated. Duplicate width entries for one target collapse by OR of clipped/unnamed and missing required widths fail.",
      "Installer requiredness follows platform defaults unless requiredInstallers is explicitly provided; NSIS/DMG/deb/rpm entries check executed/status/launchAfterInstall/continueOnError and optional installedVersion equality against releaseTag without v prefix. AppImage continue-on-error must be cleared to count; extra unrequired supplied installers are reported and their issues can still contribute to blockers only when they are present? documented formula evaluates supplied entries.",
      "Kratos image tutorial solving is always part of the release self-test audit: a missing kratosImage record is a gap/blocker, and present records need passed status, solvedTutorial=true, tutorialCaseId and no issues. Command output, solver convergence and image build internals are not inspected.",
      "Unmatched runs are listed but do not satisfy targets; duplicate runs per platform/arch are refused structurally. Summary counts matched/passed/failed/missing and installer totals over declared targets only.",
    ],
    exclusions: [
      "No actual packaged app launch, installer execution, DMG mount/unmount, deb/rpm installation, AppImage run, layout capture/axe check, natural-quit observation, container build, tutorial solve or release workflow publishing occurs; every observation is trusted from inputs.",
      "No binary signature/hash verification, installer artifact inspection, architecture emulation detection, screenshot comparison, menu-completeness parsing or process exit-code tracing is performed beyond declared booleans/records.",
      "No automatic demotion of continue-on-error gates, retry of failed installers, cleanup of installed packages, upload to release assets or promotion from prerelease/stable channel happens; status is advisory audit output only.",
      "Layout accessibility includes only the supplied clipped/unnamed flags at the three widths; focus order, keyboard traversal, theme appearance, long translations and visual regression are not validated.",
      "Kratos image tutorial solve evidence is declared only; solver logs, convergence, tutorial case correctness and image publication/pushing are outside scope.",
    ],
  };
}

export function releaseSelfTestTool(): AppTool {
  return {
    name: "app__run_release_self_test_audit",
    description:
      "Read-only audit of release-artifact self-test records across required platform/arch targets. Checks live native packaged self-test evidence (CAD and mesh fixtures opened, native menu complete with reasons, layout audit at 720/1280/1920 px with injected off-page control, natural quit), required installer execution (NSIS/DMG/deb/rpm/AppImage gate cleared from continue-on-error, launch-after-install, version) and the -kratos image tutorial solve; reports gaps and blockers. Never launches packages, installers, AppImages, containers or solver runs.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["releaseTag", "targets", "runs"],
      properties: {
        releaseTag: { type: "string", minLength: 1 },
        targets: {
          type: "array", minItems: 1, maxItems: 12,
          items: {
            type: "object", additionalProperties: false, required: ["platform", "arch"],
            properties: {
              platform: { type: "string", enum: ["linux", "windows", "macos"] },
              arch: { type: "string", enum: ["x64", "arm64"] }, label: { type: "string", minLength: 1 },
              requiredInstallers: { type: "array", maxItems: 5, items: { type: "string", enum: ["nsis", "dmg", "deb", "rpm", "appimage"] } },
            },
          },
        },
        runs: {
          type: "array", maxItems: 24,
          items: {
            type: "object", additionalProperties: false, required: ["platform", "arch", "runner", "selfTest"],
            properties: {
              id: { type: "string", minLength: 1 }, platform: { type: "string", enum: ["linux", "windows", "macos"] },
              arch: { type: "string", enum: ["x64", "arm64"] },
              runner: {
                type: "object", additionalProperties: false, required: ["kind", "live"],
                properties: { kind: { type: "string", enum: ["native", "emulated", "mocked"] }, live: { type: "boolean" } },
              },
              selfTest: {
                type: "object", additionalProperties: false, required: ["status", "isPackaged", "openedCad", "openedMesh", "nativeMenuComplete", "menuReasonsPresent", "naturalQuit", "layoutAudit"],
                properties: {
                  status: { type: "string", enum: ["passed", "failed", "skipped"] }, isPackaged: { type: "boolean" },
                  openedCad: { type: "boolean" }, openedMesh: { type: "boolean" }, nativeMenuComplete: { type: "boolean" },
                  menuReasonsPresent: { type: "boolean" }, naturalQuit: { type: "boolean" },
                  layoutAudit: {
                    type: "object", additionalProperties: false, required: ["auditPassed", "injectedOffPageDetected", "widths"],
                    properties: {
                      auditPassed: { type: "boolean" }, injectedOffPageDetected: { type: "boolean" },
                      widths: {
                        type: "array", maxItems: 50,
                        items: {
                          type: "object", additionalProperties: false, required: ["width", "clipped", "unnamed"],
                          properties: { width: { type: "integer", minimum: 1 }, clipped: { type: "boolean" }, unnamed: { type: "boolean" } },
                        },
                      },
                    },
                  },
                  issues: { type: "array", maxItems: 200, items: { type: "string", minLength: 1 } },
                },
              },
              installers: {
                type: "array", maxItems: 20,
                items: {
                  type: "object", additionalProperties: false, required: ["kind", "executed", "status", "continueOnError", "launchAfterInstall"],
                  properties: {
                    kind: { type: "string", enum: ["nsis", "dmg", "deb", "rpm", "appimage"] },
                    executed: { type: "boolean" }, status: { type: "string", enum: ["passed", "failed", "skipped"] },
                    continueOnError: { type: "boolean" }, launchAfterInstall: { type: "boolean" },
                    installedVersion: { type: "string", minLength: 1 },
                    issues: { type: "array", maxItems: 200, items: { type: "string", minLength: 1 } },
                  },
                },
              },
              issues: { type: "array", maxItems: 200, items: { type: "string", minLength: 1 } },
            },
          },
        },
        kratosImage: {
          type: "object", additionalProperties: false, required: ["imageTag", "status", "solvedTutorial", "tutorialCaseId"],
          properties: {
            imageTag: { type: "string", minLength: 1 }, status: { type: "string", enum: ["passed", "failed", "skipped"] },
            solvedTutorial: { type: "boolean" }, tutorialCaseId: { type: "string", minLength: 1 },
            issues: { type: "array", maxItems: 200, items: { type: "string", minLength: 1 } },
          },
        },
      },
    },
    invoke: async (args) => evaluateReleaseSelfTest(args as unknown as ReleaseSelfTestOptions),
  };
}
