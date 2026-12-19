import { describe, expect, it } from "vitest";
import {
  evaluateRuntimeInstaller,
  runtimeInstallerTool,
  type RuntimeInstallerOptions,
} from "../app/main/services/workflows/runtimeInstaller";

type Platform = "linux" | "windows" | "macos";
type Arch = "x64" | "arm64";

function passingRun(platform: Platform, arch: Arch, overrides: Record<string, unknown> = {}): RuntimeInstallerOptions["runs"][number] {
  const strategy = platform === "linux" && arch === "x64" ? "require-hashes" : "pinned-unhashed";
  return {
    id: `${platform}-${arch}-live`,
    platform, arch, native: true, live: true, runnerKind: "native",
    uvBootstrap: { status: "passed", executableVerified: true, checksumVerified: true, installedVersion: "0.12.10" },
    solverRuntime: { status: "passed", strategy, pythonVersion: "3.12.14", verifiedImport: true, cleanupOnFailureVerified: true },
    e2eKratosStartup: { status: "passed" },
    liveSolverTest: { status: "passed", liveOptIn: true },
    ...overrides,
  } as RuntimeInstallerOptions["runs"][number];
}

function baseOptions(): RuntimeInstallerOptions {
  const targets: RuntimeInstallerOptions["targets"] = [
    { platform: "windows", arch: "x64", label: "Windows x64", pythonVersion: "3.12.14" },
    { platform: "windows", arch: "arm64", label: "Windows arm64", pythonVersion: "3.12.14" },
    { platform: "macos", arch: "x64", label: "macOS x64", pythonVersion: "3.12.14" },
    { platform: "macos", arch: "arm64", label: "macOS arm64", pythonVersion: "3.12.14" },
  ];
  return {
    targets,
    expectedUvVersion: "0.12.10",
    runs: targets.map(target => passingRun(target.platform, target.arch)),
  };
}

describe("Kratos runtime installer verification audit", () => {
  it("verifies native live Windows/macOS x64/arm64 targets with uv checksum/version, consistent strategy, verified imports, cleanup, e2e and live opt-in evidence", () => {
    const report = evaluateRuntimeInstaller(baseOptions());
    expect(report.version).toBe(1);
    expect(report.expectedUvVersion).toBe("0.12.10");
    expect(report.targets).toHaveLength(4);
    expect(report.audits).toHaveLength(4);
    expect(report.unmatchedRuns).toEqual([]);
    expect(report.summary).toEqual({
      targets: 4, runs: 4, matched: 4, passed: 4, failed: 0, missing: 0,
      linuxX64Hashed: null, nonHashedGuaranteeTargets: 4, mockedOrEmulatedRuns: 0, liveSolverOptInRuns: 4,
    });
    expect(report.status).toBe("verified");
    expect(report.blockers).toEqual([]);
    expect(report.audits[0]).toEqual({
      platform: "windows", arch: "x64", label: "Windows x64", required: true, recordFound: true, runId: "windows-x64-live",
      runner: { native: true, live: true, kind: "native", accepted: true },
      uvBootstrap: {
        present: true, status: "passed", executed: true, passed: true, executableVerified: true, checksumVerified: true,
        installedVersion: "0.12.10", expectedUvVersion: "0.12.10", versionMatches: true, issues: [],
      },
      solverRuntime: {
        present: true, status: "passed", passed: true, strategy: "pinned-unhashed", expectedStrategy: "pinned-unhashed",
        hashLockApplies: false, weakerGuarantee: true, pythonVersion: "3.12.14", expectedPythonVersion: "3.12.14",
        pythonVersionMatches: true, verifiedImport: true, cleanupOnFailureVerified: true, issues: [],
      },
      e2eKratosStartup: { present: true, status: "passed", passed: true, issues: [] },
      liveSolverTest: { present: true, status: "passed", passed: true, liveOptIn: true, issues: [] },
      issues: [], passed: true,
    });
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toContain("Kratos runtime installer audit: 4 target(s), 4 run(s); 4 passed, 0 failed/missing; status verified.");
    expect(report.findings[0]).toContain("4 target(s) use weaker pinned-unhashed guarantees.");
    expect(report.findings).toContain('Target "Windows x64" (windows/x64): passed run "windows-x64-live" runner native native=true live=true; uv bootstrap passed (executableVerified=true, checksumVerified=true, version=0.12.10), solver runtime passed strategy=pinned-unhashed expectedStrategy=pinned-unhashed hashLockApplies=false weakerGuarantee=true verifiedImport=true cleanupOnFailureVerified=true, e2e=passed, liveSolverTest=passed liveOptIn=true.');
    expect(report.findings).toContain("Read-only audit: no uv installer, solver runtime, e2e startup or live solver test was downloaded, installed or executed (requiresReview=true, applied=false, executionAllowed=false).");
    expect(report.formula).toMatch(/Each required target is identified/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied records/);
    expect(report.exclusions.join(" ")).toMatch(/No actual tool\/tests installation/);
  });

  it("requires hash-locked strategy only for linux/x64 and flags mocked/non-live runners, failed uv/solver/e2e/live evidence, version mismatches, issues and missing/unmatched targets", () => {
    const linuxOptions: RuntimeInstallerOptions = {
      targets: [{ platform: "linux", arch: "x64", label: "Linux x64", pythonVersion: "3.12.14" }],
      expectedUvVersion: "0.12.10",
      runs: [passingRun("linux", "x64")],
    };
    const linux = evaluateRuntimeInstaller(linuxOptions);
    expect(linux.status).toBe("verified");
    expect(linux.summary).toMatchObject({ linuxX64Hashed: true, nonHashedGuaranteeTargets: 0 });
    expect(linux.audits[0].solverRuntime).toMatchObject({
      strategy: "require-hashes", expectedStrategy: "require-hashes", hashLockApplies: true, weakerGuarantee: false,
    });

    const wrongLinuxStrategy = evaluateRuntimeInstaller({
      ...linuxOptions,
      runs: [passingRun("linux", "x64", { solverRuntime: { status: "passed", strategy: "pinned-unhashed", pythonVersion: "3.12.14", verifiedImport: true, cleanupOnFailureVerified: true } })],
    });
    expect(wrongLinuxStrategy.status).toBe("gaps");
    expect(wrongLinuxStrategy.summary.linuxX64Hashed).toBe(false);
    expect(wrongLinuxStrategy.audits[0].solverRuntime.status).toBe("passed");
    expect(wrongLinuxStrategy.audits[0].solverRuntime.passed).toBe(false);
    expect(wrongLinuxStrategy.audits[0].solverRuntime.issues).toEqual([
      'Solver runtime strategy is "pinned-unhashed" but linux/x64 requires "require-hashes" (hash-locked install is x86-64 glibc Linux CPython 3.12 only).',
    ]);
    expect(wrongLinuxStrategy.blockers[0]).toBe('Linux x64: Solver runtime strategy is "pinned-unhashed" but linux/x64 requires "require-hashes" (hash-locked install is x86-64 glibc Linux CPython 3.12 only).');

    // Mocked/non-live runner, uv failures and solver cleanup/import failures.
    const mocked = evaluateRuntimeInstaller({
      ...baseOptions(),
      runs: [
        passingRun("windows", "x64", { native: false, live: false, runnerKind: "mocked" }),
        passingRun("windows", "arm64", {
          uvBootstrap: { status: "failed", executableVerified: false, checksumVerified: false, installedVersion: "0.11.0", issues: ["checksum mismatch"] },
          solverRuntime: { status: "failed", strategy: "pinned-unhashed", pythonVersion: "3.11.0", verifiedImport: false, cleanupOnFailureVerified: false, issues: ["import failed"] },
          e2eKratosStartup: { status: "failed", issues: ["timeout"] },
          liveSolverTest: { status: "skipped", liveOptIn: false, issues: ["opt-in missing"] },
          issues: ["runner note"],
        }),
        passingRun("macos", "x64"),
        passingRun("macos", "arm64", { runnerKind: "emulated" }),
      ],
    });
    expect(mocked.summary).toMatchObject({ matched: 4, passed: 1, failed: 3, mockedOrEmulatedRuns: 2, liveSolverOptInRuns: 3 });
    expect(mocked.status).toBe("gaps");
    const winX64 = mocked.audits[0];
    expect(winX64.runner).toEqual({ native: false, live: false, kind: "mocked", accepted: false });
    expect(winX64.issues).toEqual([
      'Runner for "Windows x64" is not a native runner (kind "mocked").',
      'Runner for "Windows x64" did not record a live run (mocked coverage does not close the installer gap).',
      'Runner kind for "Windows x64" is "mocked" not "native".',
    ]);
    expect(winX64.passed).toBe(false);
    const winArm = mocked.audits[1];
    expect(winArm.uvBootstrap.issues).toEqual([
      "checksum mismatch",
      'UV bootstrap status is "failed" not passed.',
      "UV bootstrap executable was not verified.",
      "UV bootstrap checksum was not verified.",
      'UV bootstrap version "0.11.0" does not match expected "0.12.10".',
    ]);
    expect(winArm.uvBootstrap.versionMatches).toBe(false);
    expect(winArm.solverRuntime.issues).toEqual([
      "import failed",
      'Solver runtime status is "failed" not passed.',
      "Solver runtime import verification failed or was not recorded.",
      "Failed/cancelled install cleanup (no setting touched) was not verified.",
      'Solver runtime Python version "3.11.0" does not match expected "3.12.14".',
    ]);
    expect(winArm.solverRuntime.pythonVersionMatches).toBe(false);
    expect(winArm.e2eKratosStartup.issues).toEqual(["timeout", 'e2e Kratos startup status is "failed" not passed.']);
    expect(winArm.liveSolverTest.issues).toEqual(["opt-in missing", 'Live solver test status is "skipped" not passed.', "Live solver test did not record the KKSS_LIVE_SOLVER opt-in."]);
    expect(winArm.issues).toContain("Recorded issue: runner note");
    expect(mocked.audits[3].issues).toEqual([
      'Runner kind for "macOS arm64" is "emulated" not "native".',
    ]);

    // Missing target and unmatched run.
    const missing = evaluateRuntimeInstaller({
      targets: baseOptions().targets,
      runs: [
        passingRun("windows", "x64"),
        passingRun("windows", "arm64"),
        passingRun("macos", "x64"),
        passingRun("linux", "x64"),
      ],
    });
    expect(missing.summary).toMatchObject({ targets: 4, runs: 4, matched: 3, passed: 3, failed: 1, missing: 1 });
    expect(missing.audits[3]).toMatchObject({ platform: "macos", arch: "arm64", recordFound: false, passed: false, runId: null });
    expect(missing.audits[3].issues).toEqual(['No verification run recorded for required target "macOS arm64".']);
    expect(missing.unmatchedRuns).toEqual([{ id: "linux-x64-live", platform: "linux", arch: "x64" }]);
    expect(missing.blockers).toEqual(['macOS arm64: No verification run recorded for required target "macOS arm64".']);

    // Version and Python required-but-unreported failures.
    const unreported = evaluateRuntimeInstaller({
      targets: [{ platform: "windows", arch: "x64", pythonVersion: "3.12.14" }],
      expectedUvVersion: "0.12.10",
      runs: [passingRun("windows", "x64", {
        uvBootstrap: { status: "passed", executableVerified: true, checksumVerified: true },
        solverRuntime: { status: "passed", strategy: "pinned-unhashed", verifiedImport: true, cleanupOnFailureVerified: true },
      })],
    });
    expect(unreported.audits[0].uvBootstrap.issues).toEqual(['UV bootstrap did not report an installed version (expected "0.12.10").']);
    expect(unreported.audits[0].solverRuntime.issues).toEqual(['Solver runtime did not report a Python version (expected "3.12.14").']);
    expect(unreported.status).toBe("gaps");
  });

  it("validates arguments, targets, run structures, statuses and exposes the read-class tool", async () => {
    const valid = (): RuntimeInstallerOptions => baseOptions();
    const target = baseOptions().targets[0];
    const run = baseOptions().runs[0] as unknown as Record<string, unknown>;
    const withTargets = (value: unknown): (() => unknown) => () => evaluateRuntimeInstaller({ ...valid(), targets: value as never });
    const withRun = (overrides: Record<string, unknown>): (() => unknown) => () => evaluateRuntimeInstaller({ ...valid(), runs: [{ ...run, ...overrides } as never] });
    const withRuns = (value: unknown): (() => unknown) => () => evaluateRuntimeInstaller({ ...valid(), runs: value as never });

    expect(() => evaluateRuntimeInstaller(null as never)).toThrow(/must be an object/);
    expect(withTargets([])).toThrow(/targets must be an array/);
    expect(withTargets(Array(13).fill(target) as never)).toThrow(/targets must be an array/);
    expect(withTargets([null])).toThrow(/targets\[0\] must be an object/);
    expect(withTargets([{ platform: "bsd", arch: "x64" }])).toThrow(/platform must be linux, windows or macos/);
    expect(withTargets([{ platform: "linux", arch: "riscv" }])).toThrow(/arch must be x64 or arm64/);
    expect(withTargets([target, target])).toThrow(/Duplicate target windows\/x64/);
    expect(withTargets([{ ...target, label: "" }])).toThrow(/targets\[0\]\.label/);
    expect(withTargets([{ ...target, pythonVersion: "" }])).toThrow(/targets\[0\]\.pythonVersion/);
    expect(() => evaluateRuntimeInstaller({ ...valid(), expectedUvVersion: "" })).toThrow(/expectedUvVersion/);
    expect(withRuns("x")).toThrow(/runs must be an array/);
    expect(withRuns(Array(25).fill(run) as never)).toThrow(/runs must be an array/);
    expect(withRuns([null])).toThrow(/runs\[0\] must be an object/);
    expect(withRun({ platform: "bad" })).toThrow(/runs\[0\]\.platform must be linux, windows or macos/);
    expect(withRun({ arch: "bad" })).toThrow(/runs\[0\]\.arch must be x64 or arm64/);
    expect(() => evaluateRuntimeInstaller({ ...valid(), runs: [baseOptions().runs[0], baseOptions().runs[0]] })).toThrow(/Duplicate verification run for windows\/x64/);
    expect(withRun({ id: "" })).toThrow(/runs\[0\]\.id/);
    expect(withRun({ native: "yes" })).toThrow(/runs\[0\]\.native must be a boolean/);
    expect(withRun({ live: 1 })).toThrow(/runs\[0\]\.live must be a boolean/);
    expect(withRun({ runnerKind: "" })).toThrow(/runs\[0\]\.runnerKind/);
    expect(withRun({ uvBootstrap: null })).toThrow(/runs\[0\]\.uvBootstrap must be an object/);
    expect(withRun({ uvBootstrap: { status: "ok", executableVerified: true, checksumVerified: true } })).toThrow(/uvBootstrap\.status must be passed, failed or skipped/);
    expect(withRun({ uvBootstrap: { status: "passed", executableVerified: "yes", checksumVerified: true } })).toThrow(/uvBootstrap\.executableVerified must be a boolean/);
    expect(withRun({ uvBootstrap: { status: "passed", executableVerified: true, checksumVerified: false, installedVersion: "" } })).toThrow(/uvBootstrap\.installedVersion/);
    expect(withRun({ uvBootstrap: { status: "passed", executableVerified: true, checksumVerified: true, issues: "x" } })).toThrow(/uvBootstrap\.issues must be an array/);
    expect(withRun({ uvBootstrap: { status: "passed", executableVerified: true, checksumVerified: true, issues: [""] } })).toThrow(/uvBootstrap\.issues\[0\]/);
    expect(withRun({ solverRuntime: null })).toThrow(/runs\[0\]\.solverRuntime must be an object/);
    expect(withRun({ solverRuntime: { status: "passed", strategy: "bad", verifiedImport: true, cleanupOnFailureVerified: true } })).toThrow(/solverRuntime\.strategy must be require-hashes or pinned-unhashed/);
    expect(withRun({ solverRuntime: { status: "bad", strategy: "pinned-unhashed", verifiedImport: true, cleanupOnFailureVerified: true } })).toThrow(/solverRuntime\.status/);
    expect(withRun({ solverRuntime: { status: "passed", strategy: "pinned-unhashed", verifiedImport: "yes", cleanupOnFailureVerified: true } })).toThrow(/solverRuntime\.verifiedImport must be a boolean/);
    expect(withRun({ solverRuntime: { status: "passed", strategy: "pinned-unhashed", verifiedImport: true, cleanupOnFailureVerified: "no" } })).toThrow(/cleanupOnFailureVerified must be a boolean/);
    expect(withRun({ e2eKratosStartup: null })).toThrow(/e2eKratosStartup must be an object/);
    expect(withRun({ e2eKratosStartup: { status: "bad" } })).toThrow(/e2eKratosStartup\.status/);
    expect(withRun({ liveSolverTest: null })).toThrow(/liveSolverTest must be an object/);
    expect(withRun({ liveSolverTest: { status: "passed", liveOptIn: "yes" } })).toThrow(/liveSolverTest\.liveOptIn must be a boolean/);
    expect(withRun({ liveSolverTest: { status: "bad", liveOptIn: true } })).toThrow(/liveSolverTest\.status/);
    expect(withRun({ issues: "x" })).toThrow(/runs\[0\]\.issues must be an array/);

    const tool = runtimeInstallerTool();
    expect(tool.name).toBe("app__run_runtime_installer_audit");
    expect(tool.description).toMatch(/Never downloads, installs, runs runners, imports Kratos or contacts the network/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; summary: { passed: number } };
    expect(output.status).toBe("verified");
    expect(output.summary.passed).toBe(4);
  });
});
