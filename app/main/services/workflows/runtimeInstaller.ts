/**
 * Kratos runtime installer verification audit over explicit runner records
 * (pure, Electron-free; no downloads, installs, runners, Kratos or network).
 *
 * Audits the app-local uv bootstrap and managed solver runtime verification
 * matrix for explicit native Windows/macOS/Linux targets: checks native/live
 * runner identity, uv executable/checksum/version evidence, managed solver
 * runtime hash-locked vs pinned-unhashed strategy by platform, Python import
 * verification, failed-install cleanup, startup e2e and live-solver opt-in
 * records. Nothing is installed, executed or fetched.
 */
import type { AppTool } from "../chat/appTools";

export type InstallerPlatform = "linux" | "windows" | "macos";
export type InstallerArch = "x64" | "arm64";
const PLATFORMS: InstallerPlatform[] = ["linux", "windows", "macos"];
const ARCHES: InstallerArch[] = ["x64", "arm64"];
const STATUSES = ["passed", "failed", "skipped"] as const;
type TestStatus = (typeof STATUSES)[number];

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
function parseTarget(value: unknown, path: string): { platform: InstallerPlatform; arch: InstallerArch; label: string } {
  if (!isObject(value)) throw new Error(`${path} must be an object.`);
  if (!PLATFORMS.includes(value.platform as InstallerPlatform)) throw new Error(`${path}.platform must be linux, windows or macos.`);
  if (!ARCHES.includes(value.arch as InstallerArch)) throw new Error(`${path}.arch must be x64 or arm64.`);
  const platform = value.platform as InstallerPlatform;
  const arch = value.arch as InstallerArch;
  return { platform, arch, label: optionalString(value.label, `${path}.label`, 100) ?? `${platform}/${arch}` };
}
function parseIssues(value: unknown, path: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 200) throw new Error(`${path} must be an array of up to 200 strings.`);
  return value.map((item, index) => nonEmpty(item, `${path}[${index}]`, 1000));
}

interface Target { platform: InstallerPlatform; arch: InstallerArch; label: string; pythonVersion: string | null; }
interface UvRecord { status: TestStatus; executableVerified: boolean; checksumVerified: boolean; installedVersion: string | null; issues: string[]; }
interface SolverRecord {
  status: TestStatus; strategy: "require-hashes" | "pinned-unhashed"; pythonVersion: string | null;
  verifiedImport: boolean; cleanupOnFailureVerified: boolean; issues: string[];
}
interface StartupRecord { status: TestStatus; issues: string[]; }
interface LiveRecord { status: TestStatus; liveOptIn: boolean; issues: string[]; }
interface RunRecord {
  id: string; target: { platform: InstallerPlatform; arch: InstallerArch }; native: boolean; live: boolean;
  runnerKind: string; uvBootstrap: UvRecord; solverRuntime: SolverRecord; e2eKratosStartup: StartupRecord; liveSolverTest: LiveRecord;
  issues: string[];
}

export interface RuntimeInstallerOptions {
  targets: Array<{ platform: InstallerPlatform; arch: InstallerArch; label?: string; pythonVersion?: string }>;
  runs: Array<{
    id?: string;
    platform: InstallerPlatform;
    arch: InstallerArch;
    native: boolean;
    live: boolean;
    runnerKind?: string;
    uvBootstrap: { status: TestStatus; executableVerified: boolean; checksumVerified: boolean; installedVersion?: string; issues?: string[] };
    solverRuntime: {
      status: TestStatus; strategy: "require-hashes" | "pinned-unhashed"; pythonVersion?: string;
      verifiedImport: boolean; cleanupOnFailureVerified: boolean; issues?: string[];
    };
    e2eKratosStartup: { status: TestStatus; issues?: string[] };
    liveSolverTest: { status: TestStatus; liveOptIn: boolean; issues?: string[] };
    issues?: string[];
  }>;
  expectedUvVersion?: string;
}

export interface RuntimeTargetAudit {
  platform: InstallerPlatform;
  arch: InstallerArch;
  label: string;
  required: true;
  recordFound: boolean;
  runId: string | null;
  runner: { native: boolean; live: boolean; kind: string; accepted: boolean };
  uvBootstrap: {
    present: boolean; status: TestStatus | null; executed: boolean; passed: boolean;
    executableVerified: boolean; checksumVerified: boolean; installedVersion: string | null;
    expectedUvVersion: string | null; versionMatches: boolean | null; issues: string[];
  };
  solverRuntime: {
    present: boolean; status: TestStatus | null; passed: boolean;
    strategy: "require-hashes" | "pinned-unhashed" | null; expectedStrategy: "require-hashes" | "pinned-unhashed";
    hashLockApplies: boolean; weakerGuarantee: boolean;
    pythonVersion: string | null; expectedPythonVersion: string | null; pythonVersionMatches: boolean | null;
    verifiedImport: boolean; cleanupOnFailureVerified: boolean; issues: string[];
  };
  e2eKratosStartup: { present: boolean; status: TestStatus | null; passed: boolean; issues: string[] };
  liveSolverTest: { present: boolean; status: TestStatus | null; passed: boolean; liveOptIn: boolean; issues: string[] };
  issues: string[];
  passed: boolean;
}

export interface RuntimeInstallerReport {
  version: 1;
  targets: Array<{ platform: InstallerPlatform; arch: InstallerArch; label: string; pythonVersion: string | null }>;
  expectedUvVersion: string | null;
  audits: RuntimeTargetAudit[];
  unmatchedRuns: Array<{ id: string; platform: InstallerPlatform; arch: InstallerArch }>;
  summary: {
    targets: number; runs: number; matched: number; passed: number; failed: number; missing: number;
    linuxX64Hashed: boolean | null; nonHashedGuaranteeTargets: number; mockedOrEmulatedRuns: number; liveSolverOptInRuns: number;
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

export function evaluateRuntimeInstaller(options: RuntimeInstallerOptions): RuntimeInstallerReport {
  if (!isObject(options)) throw new Error("Runtime-installer arguments must be an object.");
  const opts = options as unknown as Record<string, unknown>;
  if (!Array.isArray(opts.targets) || opts.targets.length < 1 || opts.targets.length > 12) throw new Error("targets must be an array of 1 to 12 entries.");
  const targets: Target[] = [];
  const targetKeys = new Set<string>();
  for (let index = 0; index < opts.targets.length; index++) {
    const path = `targets[${index}]`;
    const raw = opts.targets[index];
    const parsed = parseTarget(raw, path);
    const key = `${parsed.platform}/${parsed.arch}`;
    if (targetKeys.has(key)) throw new Error(`Duplicate target ${key}.`);
    targetKeys.add(key);
    const pythonVersion = optionalString((raw as Record<string, unknown>).pythonVersion, `${path}.pythonVersion`, 50);
    targets.push({ ...parsed, pythonVersion });
  }
  const expectedUvVersion = optionalString(opts.expectedUvVersion, "expectedUvVersion", 100);

  if (!Array.isArray(opts.runs) || opts.runs.length > 24) throw new Error("runs must be an array of up to 24 entries.");
  const runs: RunRecord[] = [];
  const runKeys = new Set<string>();
  for (let index = 0; index < opts.runs.length; index++) {
    const raw = opts.runs[index];
    const path = `runs[${index}]`;
    if (!isObject(raw)) throw new Error(`${path} must be an object.`);
    if (!PLATFORMS.includes(raw.platform as InstallerPlatform)) throw new Error(`${path}.platform must be linux, windows or macos.`);
    if (!ARCHES.includes(raw.arch as InstallerArch)) throw new Error(`${path}.arch must be x64 or arm64.`);
    const platform = raw.platform as InstallerPlatform;
    const arch = raw.arch as InstallerArch;
    const key = `${platform}/${arch}`;
    if (runKeys.has(key)) throw new Error(`Duplicate verification run for ${key}.`);
    runKeys.add(key);
    if (!isObject(raw.uvBootstrap)) throw new Error(`${path}.uvBootstrap must be an object.`);
    const uv = raw.uvBootstrap;
    if (!isObject(raw.solverRuntime)) throw new Error(`${path}.solverRuntime must be an object.`);
    const solver = raw.solverRuntime;
    if (!isObject(raw.e2eKratosStartup)) throw new Error(`${path}.e2eKratosStartup must be an object.`);
    if (!isObject(raw.liveSolverTest)) throw new Error(`${path}.liveSolverTest must be an object.`);
    if (solver.strategy !== "require-hashes" && solver.strategy !== "pinned-unhashed") throw new Error(`${path}.solverRuntime.strategy must be require-hashes or pinned-unhashed.`);
    runs.push({
      id: optionalString(raw.id, `${path}.id`, 200) ?? `${platform}-${arch}`,
      target: { platform, arch }, native: boolean(raw.native, `${path}.native`), live: boolean(raw.live, `${path}.live`),
      runnerKind: nonEmpty(raw.runnerKind ?? (raw.native === true ? "native" : "unknown"), `${path}.runnerKind`, 100),
      uvBootstrap: {
        status: parseStatus(uv.status, `${path}.uvBootstrap.status`),
        executableVerified: boolean(uv.executableVerified, `${path}.uvBootstrap.executableVerified`),
        checksumVerified: boolean(uv.checksumVerified, `${path}.uvBootstrap.checksumVerified`),
        installedVersion: optionalString(uv.installedVersion, `${path}.uvBootstrap.installedVersion`, 100),
        issues: parseIssues(uv.issues, `${path}.uvBootstrap.issues`),
      },
      solverRuntime: {
        status: parseStatus(solver.status, `${path}.solverRuntime.status`),
        strategy: solver.strategy, pythonVersion: optionalString(solver.pythonVersion, `${path}.solverRuntime.pythonVersion`, 50),
        verifiedImport: boolean(solver.verifiedImport, `${path}.solverRuntime.verifiedImport`),
        cleanupOnFailureVerified: boolean(solver.cleanupOnFailureVerified, `${path}.solverRuntime.cleanupOnFailureVerified`),
        issues: parseIssues(solver.issues, `${path}.solverRuntime.issues`),
      },
      e2eKratosStartup: { status: parseStatus(raw.e2eKratosStartup.status, `${path}.e2eKratosStartup.status`), issues: parseIssues(raw.e2eKratosStartup.issues, `${path}.e2eKratosStartup.issues`) },
      liveSolverTest: {
        status: parseStatus(raw.liveSolverTest.status, `${path}.liveSolverTest.status`),
        liveOptIn: boolean(raw.liveSolverTest.liveOptIn, `${path}.liveSolverTest.liveOptIn`),
        issues: parseIssues(raw.liveSolverTest.issues, `${path}.liveSolverTest.issues`),
      },
      issues: parseIssues(raw.issues, `${path}.issues`),
    });
  }

  const runByKey = new Map(runs.map(run => [`${run.target.platform}/${run.target.arch}`, run]));
  const audits: RuntimeTargetAudit[] = [];
  const blockers: string[] = [];
  for (const target of targets) {
    const key = `${target.platform}/${target.arch}`;
    const run = runByKey.get(key) ?? null;
    const hashLockApplies = target.platform === "linux" && target.arch === "x64";
    const expectedStrategy: "require-hashes" | "pinned-unhashed" = hashLockApplies ? "require-hashes" : "pinned-unhashed";
    if (run === null) {
      audits.push({
        platform: target.platform, arch: target.arch, label: target.label, required: true, recordFound: false, runId: null,
        runner: { native: false, live: false, kind: "missing", accepted: false },
        uvBootstrap: { present: false, status: null, executed: false, passed: false, executableVerified: false, checksumVerified: false, installedVersion: null, expectedUvVersion, versionMatches: null, issues: [] },
        solverRuntime: { present: false, status: null, passed: false, strategy: null, expectedStrategy, hashLockApplies, weakerGuarantee: false, pythonVersion: null, expectedPythonVersion: target.pythonVersion, pythonVersionMatches: null, verifiedImport: false, cleanupOnFailureVerified: false, issues: [] },
        e2eKratosStartup: { present: false, status: null, passed: false, issues: [] },
        liveSolverTest: { present: false, status: null, passed: false, liveOptIn: false, issues: [] },
        issues: [`No verification run recorded for required target "${target.label}".`],
        passed: false,
      });
      continue;
    }
    const issues: string[] = [];
    if (!run.native) issues.push(`Runner for "${target.label}" is not a native runner (kind "${run.runnerKind}").`);
    if (!run.live) issues.push(`Runner for "${target.label}" did not record a live run (mocked coverage does not close the installer gap).`);
    if (run.runnerKind !== "native") issues.push(`Runner kind for "${target.label}" is "${run.runnerKind}" not "native".`);

    const uvIssues: string[] = [...run.uvBootstrap.issues];
    if (run.uvBootstrap.status !== "passed") uvIssues.push(`UV bootstrap status is "${run.uvBootstrap.status}" not passed.`);
    if (!run.uvBootstrap.executableVerified) uvIssues.push("UV bootstrap executable was not verified.");
    if (!run.uvBootstrap.checksumVerified) uvIssues.push("UV bootstrap checksum was not verified.");
    let versionMatches: boolean | null = null;
    if (expectedUvVersion !== null && run.uvBootstrap.installedVersion !== null) {
      versionMatches = run.uvBootstrap.installedVersion === expectedUvVersion;
      if (!versionMatches) uvIssues.push(`UV bootstrap version "${run.uvBootstrap.installedVersion}" does not match expected "${expectedUvVersion}".`);
    } else if (expectedUvVersion !== null && run.uvBootstrap.installedVersion === null) {
      uvIssues.push(`UV bootstrap did not report an installed version (expected "${expectedUvVersion}").`);
    }
    const uvPassed = uvIssues.length === 0;

    const solverIssues: string[] = [...run.solverRuntime.issues];
    if (run.solverRuntime.status !== "passed") solverIssues.push(`Solver runtime status is "${run.solverRuntime.status}" not passed.`);
    if (!run.solverRuntime.verifiedImport) solverIssues.push("Solver runtime import verification failed or was not recorded.");
    if (!run.solverRuntime.cleanupOnFailureVerified) solverIssues.push("Failed/cancelled install cleanup (no setting touched) was not verified.");
    if (run.solverRuntime.strategy !== expectedStrategy) {
      solverIssues.push(`Solver runtime strategy is "${run.solverRuntime.strategy}" but ${target.platform}/${target.arch} requires "${expectedStrategy}"${hashLockApplies ? " (hash-locked install is x86-64 glibc Linux CPython 3.12 only)" : " (pins are unhashed outside x86-64 Linux)"}.`);
    }
    let pythonVersionMatches: boolean | null = null;
    if (target.pythonVersion !== null && run.solverRuntime.pythonVersion !== null) {
      pythonVersionMatches = run.solverRuntime.pythonVersion === target.pythonVersion;
      if (!pythonVersionMatches) solverIssues.push(`Solver runtime Python version "${run.solverRuntime.pythonVersion}" does not match expected "${target.pythonVersion}".`);
    } else if (target.pythonVersion !== null && run.solverRuntime.pythonVersion === null) {
      solverIssues.push(`Solver runtime did not report a Python version (expected "${target.pythonVersion}").`);
    }
    const solverPassed = solverIssues.length === 0;

    const e2eIssues: string[] = [...run.e2eKratosStartup.issues];
    if (run.e2eKratosStartup.status !== "passed") e2eIssues.push(`e2e Kratos startup status is "${run.e2eKratosStartup.status}" not passed.`);
    const e2ePassed = e2eIssues.length === 0;

    const liveIssues: string[] = [...run.liveSolverTest.issues];
    if (run.liveSolverTest.status !== "passed") liveIssues.push(`Live solver test status is "${run.liveSolverTest.status}" not passed.`);
    if (!run.liveSolverTest.liveOptIn) liveIssues.push("Live solver test did not record the KKSS_LIVE_SOLVER opt-in.");
    const livePassed = liveIssues.length === 0;

    for (const extra of run.issues) issues.push(`Recorded issue: ${extra}`);
    issues.push(...uvIssues, ...solverIssues, ...e2eIssues, ...liveIssues);
    const passed = issues.length === 0;
    const audit: RuntimeTargetAudit = {
      platform: target.platform, arch: target.arch, label: target.label, required: true, recordFound: true, runId: run.id,
      runner: { native: run.native, live: run.live, kind: run.runnerKind, accepted: run.native && run.live && run.runnerKind === "native" },
      uvBootstrap: {
        present: true, status: run.uvBootstrap.status, executed: true, passed: uvPassed,
        executableVerified: run.uvBootstrap.executableVerified, checksumVerified: run.uvBootstrap.checksumVerified,
        installedVersion: run.uvBootstrap.installedVersion, expectedUvVersion, versionMatches, issues: uvIssues,
      },
      solverRuntime: {
        present: true, status: run.solverRuntime.status, passed: solverPassed, strategy: run.solverRuntime.strategy,
        expectedStrategy, hashLockApplies, weakerGuarantee: run.solverRuntime.strategy === "pinned-unhashed",
        pythonVersion: run.solverRuntime.pythonVersion, expectedPythonVersion: target.pythonVersion, pythonVersionMatches,
        verifiedImport: run.solverRuntime.verifiedImport, cleanupOnFailureVerified: run.solverRuntime.cleanupOnFailureVerified, issues: solverIssues,
      },
      e2eKratosStartup: { present: true, status: run.e2eKratosStartup.status, passed: e2ePassed, issues: e2eIssues },
      liveSolverTest: { present: true, status: run.liveSolverTest.status, passed: livePassed, liveOptIn: run.liveSolverTest.liveOptIn, issues: liveIssues },
      issues, passed,
    };
    audits.push(audit);
  }
  const unmatchedRuns = runs.filter(run => !targetKeys.has(`${run.target.platform}/${run.target.arch}`)).map(run => ({ id: run.id, platform: run.target.platform, arch: run.target.arch }));

  for (const audit of audits) {
    if (audit.passed) continue;
    for (const issue of audit.issues) blockers.push(`${audit.label}: ${issue}`);
  }
  const passedCount = audits.filter(audit => audit.passed).length;
  const missingCount = audits.filter(audit => !audit.recordFound).length;
  const status: RuntimeInstallerReport["status"] = blockers.length === 0 ? "verified" : "gaps";
  const linuxX64Audit = audits.find(audit => audit.platform === "linux" && audit.arch === "x64") ?? null;
  const summary = {
    targets: targets.length, runs: runs.length, matched: audits.filter(audit => audit.recordFound).length,
    passed: passedCount, failed: targets.length - passedCount, missing: missingCount,
    linuxX64Hashed: linuxX64Audit === null ? null : linuxX64Audit.solverRuntime.strategy === "require-hashes" && linuxX64Audit.passed,
    nonHashedGuaranteeTargets: audits.filter(audit => audit.solverRuntime.weakerGuarantee).length,
    mockedOrEmulatedRuns: runs.filter(run => !run.native || !run.live || run.runnerKind !== "native").length,
    liveSolverOptInRuns: runs.filter(run => run.liveSolverTest.liveOptIn).length,
  };

  const findings: string[] = [];
  findings.push(`Kratos runtime installer audit: ${targets.length} target(s), ${runs.length} run(s); ${passedCount} passed, ${targets.length - passedCount} failed/missing; status ${status}. Hash-locked uv/solver strategy applies only to x86-64 glibc Linux CPython 3.12; ${summary.nonHashedGuaranteeTargets} target(s) use weaker pinned-unhashed guarantees.`);
  for (const audit of audits) {
    findings.push(`Target "${audit.label}" (${audit.platform}/${audit.arch}): ${audit.passed ? "passed" : "failed"}${audit.recordFound ? ` run "${audit.runId}" runner ${audit.runner.kind} native=${audit.runner.native} live=${audit.runner.live}` : " (no run recorded)"}; uv bootstrap ${audit.uvBootstrap.status ?? "missing"} (executableVerified=${audit.uvBootstrap.executableVerified}, checksumVerified=${audit.uvBootstrap.checksumVerified}, version=${audit.uvBootstrap.installedVersion ?? "unknown"}), solver runtime ${audit.solverRuntime.status ?? "missing"} strategy=${audit.solverRuntime.strategy ?? "none"} expectedStrategy=${audit.solverRuntime.expectedStrategy} hashLockApplies=${audit.solverRuntime.hashLockApplies} weakerGuarantee=${audit.solverRuntime.weakerGuarantee} verifiedImport=${audit.solverRuntime.verifiedImport} cleanupOnFailureVerified=${audit.solverRuntime.cleanupOnFailureVerified}, e2e=${audit.e2eKratosStartup.status ?? "missing"}, liveSolverTest=${audit.liveSolverTest.status ?? "missing"} liveOptIn=${audit.liveSolverTest.liveOptIn}.`);
    for (const issue of audit.issues) findings.push(`Issue for "${audit.label}": ${issue}`);
  }
  for (const run of unmatchedRuns) findings.push(`Unmatched verification run "${run.id}" for ${run.platform}/${run.arch} (not in required targets).`);
  for (const blocker of blockers) findings.push(`Blocker: ${blocker}`);
  if (expectedUvVersion !== null) findings.push(`Expected uv bootstrap version "${expectedUvVersion}" checked where installedVersion was reported.`);
  findings.push("Read-only audit: no uv installer, solver runtime, e2e startup or live solver test was downloaded, installed or executed (requiresReview=true, applied=false, executionAllowed=false).");

  return {
    version: 1,
    targets: targets.map(target => ({ platform: target.platform, arch: target.arch, label: target.label, pythonVersion: target.pythonVersion })),
    expectedUvVersion,
    audits,
    unmatchedRuns,
    summary,
    status,
    blockers,
    requiresReview: true,
    applied: false,
    executionAllowed: false,
    findings,
    formula: `Each required target is identified by unique (platform, arch) in {linux, windows, macos} x {x64, arm64}; optional target.pythonVersion is compared when supplied. Runs are matched to targets by platform/arch (duplicates refused); a run is a live native pass only when native=true, live=true and runnerKind (default native when native=true else unknown) is "native". uvBootstrap passes when status=passed, executableVerified=true, checksumVerified=true, its supplied issues list is empty, and installedVersion (when compared against expectedUvVersion) equals the expected version (missing installedVersion with an expected version fails). solverRuntime passes when status=passed, verifiedImport=true, cleanupOnFailureVerified=true, its issues are empty, Python version matches target.pythonVersion when both/required, and strategy equals expectedStrategy: "require-hashes" only for linux/x64 (the hash-locked x86-64 glibc Linux CPython 3.12 lock) and "pinned-unhashed" for every other target (weakerGuarantee=true records the weaker guarantee). e2eKratosStartup passes when status=passed with no issues; liveSolverTest passes when status=passed, liveOptIn=true and no issues. Run-level issues are collected as failures. A target passes with zero issues; blockers list each failed target/issue; status is verified only when every required target passes (blockers empty) else gaps. Unmatched runs are listed but do not repair missing targets. Nothing is downloaded, installed or run.`,
    assumptions: [
      "Required targets, verification run records (runner native/live flags and kind, uv bootstrap/checksum/version evidence, solver strategy/import/cleanup/Python evidence, e2e startup and live-solver opt-in statuses/issues), optional target Python versions and expected uv version are explicit caller-supplied records; the tool downloads, installs, spawns no runners, imports no Kratos and contacts no network.",
      "The hash-locked installer requirement is treated as x86-64 glibc Linux CPython 3.12 only; all other targets are expected to use pinned unhashed pins and are marked weakerGuarantee. A linux/x64 record with pinned-unhashed strategy fails the target rather than silently accepting weaker guarantees.",
      "Runner evidence is accepted as declared booleans/strings; native=true and live=true with runnerKind native are necessary but cannot prove the operating system/kernel, runner isolation or absence of mocks beyond the recorded fields. Emulated/mocked runs that set native=false/live=false fail required targets and are counted in mockedOrEmulatedRuns.",
      "Expected uv version is optional: when omitted only executable and checksum verification are checked; when supplied each run must report a matching installedVersion. e2e/live-solver commands and KKSS_LIVE_SOLVER opt-in are represented by status and liveOptIn declarations, not command output parsing.",
      "Python version matching is enforced only when target.pythonVersion is declared; linux/x64 hash-lock compatibility still assumes CPython 3.12 and glibc as documented, not inferred from arbitrary version strings.",
      "Unmatched runs are reported separately and never satisfy a target; duplicate verified runs per platform/arch are refused structurally so one record must summarize the latest evidence for that target.",
    ],
    exclusions: [
      "No actual tool/tests installation, uv download, Kratos package resolution, hash verification, subprocess execution, network access or runner provisioning occurs; checksums, executable verification, cleanup behavior and live solver results are trusted declarations, not independently recomputed or observed.",
      "No automatic retry, version resolution, rollback, cache inspection or package-lock parsing is performed; pin drift, wheel availability and glibc/kernel compatibility are outside this audit.",
      "No solver physics validation is performed by liveSolverTest beyond its declared status/opt-in; hardware/GPU/MPI support and GUI behavior are outside scope.",
      "The audit does not inspect development.md/AGENTS.md, run CI runners, download `tools/kratosStartup.e2e.mjs` results or validate command-line syntax; callers must supply truthful run records per target.",
    ],
  };
}

export function runtimeInstallerTool(): AppTool {
  return {
    name: "app__run_runtime_installer_audit",
    description:
      "Read-only audit of Kratos runtime installer verification records across explicit native platform/architecture targets. Checks live native runner evidence, uv bootstrap executable/checksum/version verification, managed solver runtime hash-locked (x86-64 Linux only) vs pinned-unhashed strategy, Python import verification, failed-install cleanup evidence, startup e2e and live-solver opt-in status; reports gaps, blockers and weaker-guarantee targets. Never downloads, installs, runs runners, imports Kratos or contacts the network.",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["targets", "runs"],
      properties: {
        targets: {
          type: "array", minItems: 1, maxItems: 12,
          items: {
            type: "object", additionalProperties: false, required: ["platform", "arch"],
            properties: {
              platform: { type: "string", enum: ["linux", "windows", "macos"] },
              arch: { type: "string", enum: ["x64", "arm64"] },
              label: { type: "string", minLength: 1 }, pythonVersion: { type: "string", minLength: 1 },
            },
          },
        },
        expectedUvVersion: { type: "string", minLength: 1 },
        runs: {
          type: "array", maxItems: 24,
          items: {
            type: "object", additionalProperties: false, required: ["platform", "arch", "native", "live", "uvBootstrap", "solverRuntime", "e2eKratosStartup", "liveSolverTest"],
            properties: {
              id: { type: "string", minLength: 1 }, platform: { type: "string", enum: ["linux", "windows", "macos"] },
              arch: { type: "string", enum: ["x64", "arm64"] }, native: { type: "boolean" }, live: { type: "boolean" },
              runnerKind: { type: "string", minLength: 1 },
              uvBootstrap: {
                type: "object", additionalProperties: false, required: ["status", "executableVerified", "checksumVerified"],
                properties: {
                  status: { type: "string", enum: ["passed", "failed", "skipped"] },
                  executableVerified: { type: "boolean" }, checksumVerified: { type: "boolean" },
                  installedVersion: { type: "string", minLength: 1 },
                  issues: { type: "array", maxItems: 200, items: { type: "string", minLength: 1 } },
                },
              },
              solverRuntime: {
                type: "object", additionalProperties: false, required: ["status", "strategy", "verifiedImport", "cleanupOnFailureVerified"],
                properties: {
                  status: { type: "string", enum: ["passed", "failed", "skipped"] },
                  strategy: { type: "string", enum: ["require-hashes", "pinned-unhashed"] },
                  pythonVersion: { type: "string", minLength: 1 }, verifiedImport: { type: "boolean" },
                  cleanupOnFailureVerified: { type: "boolean" },
                  issues: { type: "array", maxItems: 200, items: { type: "string", minLength: 1 } },
                },
              },
              e2eKratosStartup: {
                type: "object", additionalProperties: false, required: ["status"],
                properties: {
                  status: { type: "string", enum: ["passed", "failed", "skipped"] },
                  issues: { type: "array", maxItems: 200, items: { type: "string", minLength: 1 } },
                },
              },
              liveSolverTest: {
                type: "object", additionalProperties: false, required: ["status", "liveOptIn"],
                properties: {
                  status: { type: "string", enum: ["passed", "failed", "skipped"] },
                  liveOptIn: { type: "boolean" },
                  issues: { type: "array", maxItems: 200, items: { type: "string", minLength: 1 } },
                },
              },
              issues: { type: "array", maxItems: 200, items: { type: "string", minLength: 1 } },
            },
          },
        },
      },
    },
    invoke: async (args) => evaluateRuntimeInstaller(args as unknown as RuntimeInstallerOptions),
  };
}
