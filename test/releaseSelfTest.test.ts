import { describe, expect, it } from "vitest";
import {
  evaluateReleaseSelfTest,
  releaseSelfTestTool,
  type ReleaseSelfTestOptions,
  type ReleasePlatform,
  type ReleaseArch,
  type ReleaseInstallerKind,
} from "../app/main/services/workflows/releaseSelfTest";

const defaultInstallers: Record<ReleasePlatform, ReleaseInstallerKind[]> = {
  windows: ["nsis"], macos: ["dmg"], linux: ["deb", "rpm", "appimage"],
};
function installer(kind: ReleaseInstallerKind, overrides: Record<string, unknown> = {}): NonNullable<ReleaseSelfTestOptions["runs"][number]["installers"]>[number] {
  return { kind, executed: true, status: "passed", continueOnError: false, launchAfterInstall: true, installedVersion: "3.13.0", ...overrides } as NonNullable<ReleaseSelfTestOptions["runs"][number]["installers"]>[number];
}
function passingRun(platform: ReleasePlatform, arch: ReleaseArch, overrides: Record<string, unknown> = {}): ReleaseSelfTestOptions["runs"][number] {
  const kinds = defaultInstallers[platform];
  return {
    id: `${platform}-${arch}-self-test`,
    platform, arch,
    runner: { kind: "native", live: true },
    selfTest: {
      status: "passed", isPackaged: true, openedCad: true, openedMesh: true,
      nativeMenuComplete: true, menuReasonsPresent: true, naturalQuit: true,
      layoutAudit: {
        auditPassed: true, injectedOffPageDetected: true,
        widths: [{ width: 720, clipped: false, unnamed: false }, { width: 1280, clipped: false, unnamed: false }, { width: 1920, clipped: false, unnamed: false }],
      },
    },
    installers: kinds.map(kind => installer(kind)),
    ...overrides,
  } as ReleaseSelfTestOptions["runs"][number];
}
function baseOptions(): ReleaseSelfTestOptions {
  const targets: ReleaseSelfTestOptions["targets"] = [
    { platform: "windows", arch: "x64", label: "Windows x64" },
    { platform: "macos", arch: "arm64", label: "macOS arm64" },
    { platform: "linux", arch: "x64", label: "Linux x64" },
    { platform: "linux", arch: "arm64", label: "Linux arm64" },
  ];
  return {
    releaseTag: "v3.13.0",
    targets,
    runs: targets.map(target => passingRun(target.platform, target.arch)),
    kratosImage: { imageTag: "ghcr.io/loumalouomega/kkss:3.13.0-kratos", status: "passed", solvedTutorial: true, tutorialCaseId: "structural" },
  };
}

describe("release-artifact self-test audit", () => {
  it("verifies packaged self-tests, layout widths, required installers with cleared AppImage gate and the -kratos tutorial solve", () => {
    const report = evaluateReleaseSelfTest(baseOptions());
    expect(report.version).toBe(1);
    expect(report.releaseTag).toBe("v3.13.0");
    expect(report.expectedVersion).toBe("3.13.0");
    expect(report.audits).toHaveLength(4);
    expect(report.unmatchedRuns).toEqual([]);
    expect(report.summary).toEqual({
      targets: 4, runs: 4, matched: 4, passed: 4, failed: 0, missing: 0,
      installersRequired: 8, installersPassed: 8, appImageGateCleared: true, kratosImagePassed: true,
      layoutWidthsChecked: 12, layoutWidthsPassed: 12, injectedControlsDetected: 4,
    });
    expect(report.status).toBe("verified");
    expect(report.blockers).toEqual([]);
    expect(report.kratosImageAudit).toEqual({
      present: true, passed: true, imageTag: "ghcr.io/loumalouomega/kkss:3.13.0-kratos", status: "passed",
      solvedTutorial: true, tutorialCaseId: "structural", issues: [],
    });
    const win = report.audits[0];
    expect(win).toMatchObject({
      platform: "windows", arch: "x64", label: "Windows x64", required: true, recordFound: true, runId: "windows-x64-self-test",
      runner: { kind: "native", live: true, accepted: true },
      requiredInstallers: ["nsis"], issues: [], passed: true,
    });
    expect(win.selfTest).toMatchObject({
      present: true, status: "passed", passed: true, isPackaged: true, openedCad: true, openedMesh: true,
      nativeMenuComplete: true, menuReasonsPresent: true, naturalQuit: true,
      layoutAudit: {
        auditPassed: true, injectedOffPageDetected: true, missingWidths: [], passed: true,
        widths: [
          { width: 720, present: true, clipped: false, unnamed: false, passed: true },
          { width: 1280, present: true, clipped: false, unnamed: false, passed: true },
          { width: 1920, present: true, clipped: false, unnamed: false, passed: true },
        ],
      },
      issues: [],
    });
    expect(win.installers).toEqual([{
      kind: "nsis", required: true, present: true, executed: true, status: "passed", continueOnError: false,
      launchAfterInstall: true, installedVersion: "3.13.0", expectedVersion: "3.13.0", versionMatches: true, issues: [], passed: true,
    }]);
    const linux = report.audits[2];
    expect(linux.requiredInstallers).toEqual(["deb", "rpm", "appimage"]);
    expect(linux.installers.map(item => [item.kind, item.passed])).toEqual([["deb", true], ["rpm", true], ["appimage", true]]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe('Release self-test audit for "v3.13.0" (expected version "3.13.0"): 4 target(s), 4 run(s); 4 passed, 0 failed/missing; installers 8/8 passed, AppImage gate cleared=true, Kratos image solve passed=true; status verified.');
    expect(report.findings).toContain('Target "Windows x64" (windows/x64): passed run "windows-x64-self-test" runner native live=true; selfTest passed packaged=true cad=true mesh=true menu=true reasons=true naturalQuit=true layoutPassed=true injectedControl=true requiredInstallers [nsis].');
    expect(report.findings).toContain('Installer "nsis" for "Windows x64": required=true present=true executed=true status=passed continueOnError=false launchAfterInstall=true version=3.13.0 passed=true.');
    expect(report.findings).toContain('Layout width 720px for "Windows x64": present=true clipped=false unnamed=false passed=true.');
    expect(report.findings).toContain('Kratos image audit: present=true passed=true imageTag=ghcr.io/loumalouomega/kkss:3.13.0-kratos status=passed tutorialCaseId=structural solvedTutorial=true.');
    expect(report.findings).toContain("Read-only audit: no packaged app, installer, AppImage, mount, container image or solver tutorial was launched, mounted, installed, cleaned up or solved (requiresReview=true, applied=false, executionAllowed=false).");
    expect(report.formula).toMatch(/releaseTag's expectedVersion strips/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied values/);
    expect(report.exclusions.join(" ")).toMatch(/No actual packaged app launch/);
  });

  it("flags mocked/missing runners, self-test/layout failures, installer issues and continued-on-error AppImage gate, version mismatch, missing/failed Kratos solve and unmatched runs", () => {
    const failed = evaluateReleaseSelfTest({
      releaseTag: "3.13.0",
      targets: [
        { platform: "windows", arch: "x64", label: "Windows x64" },
        { platform: "windows", arch: "arm64", label: "Windows arm64" },
        { platform: "macos", arch: "x64", label: "macOS x64" },
        { platform: "linux", arch: "x64", label: "Linux x64" },
      ],
      runs: [
        passingRun("windows", "x64", {
          runner: { kind: "mocked", live: false },
          selfTest: {
            status: "failed", isPackaged: false, openedCad: true, openedMesh: false, nativeMenuComplete: false,
            menuReasonsPresent: false, naturalQuit: false,
            layoutAudit: {
              auditPassed: false, injectedOffPageDetected: false,
              widths: [
                { width: 720, clipped: true, unnamed: false },
                { width: 1280, clipped: false, unnamed: true },
                { width: 1920, clipped: false, unnamed: false },
              ],
            },
            issues: ["app crashed"],
          },
          installers: [installer("nsis", { executed: false, status: "failed", launchAfterInstall: false, installedVersion: "3.12.0", continueOnError: true, issues: ["install failed"] })],
          issues: ["runner note"],
        }),
        passingRun("macos", "x64", {
          selfTest: {
            status: "passed", isPackaged: true, openedCad: true, openedMesh: true,
            nativeMenuComplete: true, menuReasonsPresent: true, naturalQuit: true,
            layoutAudit: { auditPassed: true, injectedOffPageDetected: true, widths: [{ width: 720, clipped: false, unnamed: false }, { width: 1280, clipped: false, unnamed: false }] },
          },
        }),
        passingRun("linux", "x64", {
          installers: [
            installer("deb"), installer("rpm"),
            installer("appimage", { continueOnError: true }),
          ],
        }),
        passingRun("linux", "arm64"),
      ],
      kratosImage: { imageTag: "kkss:kratos", status: "failed", solvedTutorial: false, tutorialCaseId: "structural", issues: ["solver failed"] },
    });
    expect(failed.status).toBe("gaps");
    expect(failed.summary).toMatchObject({
      targets: 4, runs: 4, matched: 3, passed: 0, failed: 4, missing: 1,
      installersRequired: 6, installersPassed: 3, appImageGateCleared: false, kratosImagePassed: false,
      layoutWidthsChecked: 8, layoutWidthsPassed: 6, injectedControlsDetected: 2,
    });
    expect(failed.unmatchedRuns).toEqual([{ id: "linux-arm64-self-test", platform: "linux", arch: "arm64" }]);
    const winX64 = failed.audits[0];
    expect(winX64.runner).toEqual({ kind: "mocked", live: false, accepted: false });
    expect(winX64.selfTest.layoutAudit.widths[0]).toEqual({ width: 720, present: true, clipped: true, unnamed: false, passed: false });
    expect(winX64.selfTest.layoutAudit.widths[1]).toEqual({ width: 1280, present: true, clipped: false, unnamed: true, passed: false });
    expect(winX64.installers[0]).toEqual({
      kind: "nsis", required: true, present: true, executed: false, status: "failed", continueOnError: true,
      launchAfterInstall: false, installedVersion: "3.12.0", expectedVersion: "3.13.0", versionMatches: false,
      issues: [
        "install failed",
        'Installer "nsis" was not executed.',
        'Installer "nsis" status is "failed" not passed.',
        'Installer "nsis" gate is still continue-on-error; demote it only after it passes on a tag.',
        'Installer "nsis" did not record launching the installed app.',
        'Installer "nsis" installed version "3.12.0" does not match expected "3.13.0".',
      ],
      passed: false,
    });
    expect(winX64.issues).toEqual([
      'Runner for "Windows x64" is "mocked", not a native runner.',
      'Runner for "Windows x64" did not record a live self-test run.',
      'Installer "nsis": install failed',
      'Installer "nsis": Installer "nsis" was not executed.',
      'Installer "nsis": Installer "nsis" status is "failed" not passed.',
      'Installer "nsis": Installer "nsis" gate is still continue-on-error; demote it only after it passes on a tag.',
      'Installer "nsis": Installer "nsis" did not record launching the installed app.',
      'Installer "nsis": Installer "nsis" installed version "3.12.0" does not match expected "3.13.0".',
      "app crashed",
      'Packaged self-test status is "failed" not passed.',
      "Self-test was not run on a packaged app (app.isPackaged expected true).",
      "Packaged self-test did not open a fixture in mesh mode.",
      "Native menu is incomplete.",
      "Native menu disabled-item reasons were not present.",
      "Packaged self-test did not record a clean natural quit.",
      "Layout audit did not pass.",
      "Layout audit did not detect its injected off-page negative control.",
      "Layout audit at 720px reported clipped controls.",
      "Layout audit at 1280px reported unnamed controls.",
      "Recorded issue: runner note",
    ]);
    expect(winX64.selfTest.issues).toContain("app crashed");
    const mac = failed.audits[2];
    expect(mac.selfTest.layoutAudit.missingWidths).toEqual([1920]);
    expect(mac.selfTest.layoutAudit.passed).toBe(false);
    expect(mac.selfTest.layoutAudit.widths[2]).toEqual({ width: 1920, present: false, clipped: false, unnamed: false, passed: false });
    expect(mac.issues).toEqual(["Layout audit width 1920px was not recorded."]);
    const linux = failed.audits[3];
    expect(linux.installers.find(item => item.kind === "appimage")).toMatchObject({ passed: false, continueOnError: true, required: true });
    expect(linux.installers.find(item => item.kind === "appimage")?.issues).toEqual(['Installer "appimage" gate is still continue-on-error; demote it only after it passes on a tag.']);
    expect(linux.installers.find(item => item.kind === "deb")?.passed).toBe(true);
    const missingTarget = failed.audits[1];
    expect(missingTarget).toMatchObject({ platform: "windows", arch: "arm64", recordFound: false, passed: false, runId: null });
    expect(missingTarget.issues).toContain('No self-test run recorded for required target "Windows arm64".');
    expect(missingTarget.installers[0]).toMatchObject({ kind: "nsis", required: true, present: false, passed: false, issues: ['Required installer "nsis" was not recorded for this target.'] });
    expect(missingTarget.issues).toContain('Required installer "nsis" was not recorded for target "Windows arm64".');
    expect(missingTarget.issues).toContain('Layout audit width 720px was not recorded for target "Windows arm64".');
    expect(failed.kratosImageAudit).toMatchObject({
      present: true, passed: false, imageTag: "kkss:kratos", status: "failed", solvedTutorial: false, tutorialCaseId: "structural",
      issues: ["solver failed", 'Kratos image solve status is "failed" not passed.', "Kratos image did not record solving one tutorial case."],
    });
    expect(failed.blockers).toContain("Windows x64: Runner for \"Windows x64\" is \"mocked\", not a native runner.");
    expect(failed.blockers).toContain("Kratos image: solver failed");

    const missingImage = evaluateReleaseSelfTest({ ...baseOptions(), kratosImage: undefined });
    expect(missingImage.status).toBe("gaps");
    expect(missingImage.kratosImageAudit).toEqual({
      present: false, passed: false, imageTag: null, status: null, solvedTutorial: false, tutorialCaseId: null,
      issues: ["No -kratos image tutorial solve recorded; the release self-test must solve one tutorial case on the -kratos image."],
    });
    expect(missingImage.summary.kratosImagePassed).toBe(false);
    expect(missingImage.blockers).toEqual(["Kratos image: No -kratos image tutorial solve recorded; the release self-test must solve one tutorial case on the -kratos image."]);
  });

  it("validates arguments, targets, runs, self-test/layout/installer records, kratosImage and exposes the read-class tool", async () => {
    const valid = (): ReleaseSelfTestOptions => baseOptions();
    const target = baseOptions().targets[0];
    const run = baseOptions().runs[0] as unknown as Record<string, unknown>;
    const withTargets = (value: unknown): (() => unknown) => () => evaluateReleaseSelfTest({ ...valid(), targets: value as never });
    const withRun = (overrides: Record<string, unknown>): (() => unknown) => () => evaluateReleaseSelfTest({ ...valid(), runs: [{ ...run, ...overrides } as never] });
    const withRuns = (value: unknown): (() => unknown) => () => evaluateReleaseSelfTest({ ...valid(), runs: value as never });
    const withImage = (value: unknown): (() => unknown) => () => evaluateReleaseSelfTest({ ...valid(), kratosImage: value as never });

    expect(() => evaluateReleaseSelfTest(null as never)).toThrow(/must be an object/);
    expect(() => evaluateReleaseSelfTest({ ...valid(), releaseTag: "" })).toThrow(/releaseTag/);
    expect(withTargets([])).toThrow(/targets must be an array/);
    expect(withTargets(Array(13).fill(target) as never)).toThrow(/targets must be an array/);
    expect(withTargets([null])).toThrow(/targets\[0\] must be an object/);
    expect(withTargets([{ platform: "bsd", arch: "x64" }])).toThrow(/platform must be linux, windows or macos/);
    expect(withTargets([{ platform: "linux", arch: "riscv" }])).toThrow(/arch must be x64 or arm64/);
    expect(withTargets([target, target])).toThrow(/Duplicate target windows\/x64/);
    expect(withTargets([{ ...target, label: "" }])).toThrow(/targets\[0\]\.label/);
    expect(withTargets([{ ...target, requiredInstallers: "nsis" }])).toThrow(/requiredInstallers must be an array/);
    expect(withTargets([{ ...target, requiredInstallers: Array(6).fill("nsis") }])).toThrow(/requiredInstallers must be an array/);
    expect(withTargets([{ ...target, requiredInstallers: ["bad"] }])).toThrow(/requiredInstallers\[0\] must be nsis, dmg, deb, rpm or appimage/);
    expect(withTargets([{ ...target, requiredInstallers: ["nsis", "nsis"] }])).toThrow(/Duplicate required installer/);
    expect(withRuns("x")).toThrow(/runs must be an array/);
    expect(withRuns(Array(25).fill(run) as never)).toThrow(/runs must be an array/);
    expect(withRuns([null])).toThrow(/runs\[0\] must be an object/);
    expect(withRun({ platform: "bad" })).toThrow(/platform must be linux, windows or macos/);
    expect(withRun({ arch: "bad" })).toThrow(/arch must be x64 or arm64/);
    expect(() => evaluateReleaseSelfTest({ ...valid(), runs: [baseOptions().runs[0], baseOptions().runs[0]] })).toThrow(/Duplicate self-test run for windows\/x64/);
    expect(withRun({ id: "" })).toThrow(/runs\[0\]\.id/);
    expect(withRun({ runner: null })).toThrow(/runner must be an object/);
    expect(withRun({ runner: { kind: "bad", live: true } })).toThrow(/runner\.kind must be native, emulated or mocked/);
    expect(withRun({ runner: { kind: "native", live: "yes" } })).toThrow(/runner\.live must be a boolean/);
    expect(withRun({ selfTest: null })).toThrow(/selfTest must be an object/);
    expect(withRun({ selfTest: { ...(run.selfTest as Record<string, unknown>), status: "ok" } })).toThrow(/selfTest\.status/);
    expect(withRun({ selfTest: { ...(run.selfTest as Record<string, unknown>), isPackaged: "yes" } })).toThrow(/selfTest\.isPackaged must be a boolean/);
    expect(withRun({ selfTest: { ...(run.selfTest as Record<string, unknown>), openedCad: 1 } })).toThrow(/openedCad must be a boolean/);
    expect(withRun({ selfTest: { ...(run.selfTest as Record<string, unknown>), openedMesh: 1 } })).toThrow(/openedMesh must be a boolean/);
    expect(withRun({ selfTest: { ...(run.selfTest as Record<string, unknown>), nativeMenuComplete: 1 } })).toThrow(/nativeMenuComplete must be a boolean/);
    expect(withRun({ selfTest: { ...(run.selfTest as Record<string, unknown>), menuReasonsPresent: 1 } })).toThrow(/menuReasonsPresent must be a boolean/);
    expect(withRun({ selfTest: { ...(run.selfTest as Record<string, unknown>), naturalQuit: 1 } })).toThrow(/naturalQuit must be a boolean/);
    expect(withRun({ selfTest: { ...(run.selfTest as Record<string, unknown>), layoutAudit: null } })).toThrow(/layoutAudit must be an object/);
    expect(withRun({ selfTest: { ...(run.selfTest as Record<string, unknown>), layoutAudit: { auditPassed: true, injectedOffPageDetected: true, widths: "x" } } })).toThrow(/widths must be an array/);
    expect(withRun({ selfTest: { ...(run.selfTest as Record<string, unknown>), layoutAudit: { auditPassed: true, injectedOffPageDetected: true, widths: Array(51).fill({ width: 1, clipped: false, unnamed: false }) } } })).toThrow(/widths must be an array/);
    expect(withRun({ selfTest: { ...(run.selfTest as Record<string, unknown>), layoutAudit: { auditPassed: true, injectedOffPageDetected: true, widths: [null] } } })).toThrow(/widths\[0\] must be an object/);
    expect(withRun({ selfTest: { ...(run.selfTest as Record<string, unknown>), layoutAudit: { auditPassed: true, injectedOffPageDetected: true, widths: [{ width: 0, clipped: false, unnamed: false }] } } })).toThrow(/widths\[0\]\.width must be a positive integer/);
    expect(withRun({ selfTest: { ...(run.selfTest as Record<string, unknown>), layoutAudit: { auditPassed: true, injectedOffPageDetected: true, widths: [{ width: 720, clipped: "no", unnamed: false }] } } })).toThrow(/widths\[0\]\.clipped must be a boolean/);
    expect(withRun({ selfTest: { ...(run.selfTest as Record<string, unknown>), layoutAudit: { auditPassed: true, injectedOffPageDetected: true, widths: [{ width: 720, clipped: false, unnamed: 1 }] } } })).toThrow(/widths\[0\]\.unnamed must be a boolean/);
    expect(withRun({ selfTest: { ...(run.selfTest as Record<string, unknown>), issues: "x" } })).toThrow(/selfTest\.issues must be an array/);
    expect(withRun({ installers: "x" })).toThrow(/installers must be an array/);
    expect(withRun({ installers: Array(21).fill({}) })).toThrow(/installers must be an array/);
    expect(withRun({ installers: [null] })).toThrow(/installers\[0\] must be an object/);
    expect(withRun({ installers: [{ kind: "bad", executed: true, status: "passed", continueOnError: false, launchAfterInstall: true }] })).toThrow(/installers\[0\]\.kind must be nsis, dmg, deb, rpm or appimage/);
    expect(withRun({ installers: [installer("nsis"), installer("nsis")] })).toThrow(/Duplicate installer "nsis"/);
    expect(withRun({ installers: [installer("nsis", { executed: "yes" })] })).toThrow(/executed must be a boolean/);
    expect(withRun({ installers: [installer("nsis", { status: "bad" })] })).toThrow(/status must be passed, failed or skipped/);
    expect(withRun({ installers: [installer("nsis", { continueOnError: "no" })] })).toThrow(/continueOnError must be a boolean/);
    expect(withRun({ installers: [installer("nsis", { launchAfterInstall: "no" })] })).toThrow(/launchAfterInstall must be a boolean/);
    expect(withRun({ installers: [installer("nsis", { installedVersion: "" })] })).toThrow(/installedVersion/);
    expect(withRun({ installers: [installer("nsis", { issues: "x" })] })).toThrow(/issues must be an array/);
    expect(withRun({ issues: "x" })).toThrow(/runs\[0\]\.issues must be an array/);
    expect(withImage(null)).toThrow(/kratosImage must be an object/);
    expect(withImage({ imageTag: "", status: "passed", solvedTutorial: true, tutorialCaseId: "x" })).toThrow(/kratosImage\.imageTag/);
    expect(withImage({ imageTag: "tag", status: "bad", solvedTutorial: true, tutorialCaseId: "x" })).toThrow(/kratosImage\.status/);
    expect(withImage({ imageTag: "tag", status: "passed", solvedTutorial: "yes", tutorialCaseId: "x" })).toThrow(/kratosImage\.solvedTutorial must be a boolean/);
    expect(withImage({ imageTag: "tag", status: "passed", solvedTutorial: true, tutorialCaseId: "" })).toThrow(/kratosImage\.tutorialCaseId/);
    expect(withImage({ imageTag: "tag", status: "passed", solvedTutorial: true, tutorialCaseId: "x", issues: "x" })).toThrow(/kratosImage\.issues must be an array/);

    const tool = releaseSelfTestTool();
    expect(tool.name).toBe("app__run_release_self_test_audit");
    expect(tool.description).toMatch(/Never launches packages, installers, AppImages, containers or solver runs/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; summary: { passed: number } };
    expect(output.status).toBe("verified");
    expect(output.summary.passed).toBe(4);
  });
});
