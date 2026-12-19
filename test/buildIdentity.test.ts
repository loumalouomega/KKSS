import { describe, expect, it } from "vitest";
import {
  evaluateBuildIdentity,
  buildIdentityTool,
  type BuildAttemptInput,
  type BuildIdentityOptions,
} from "../app/main/services/workflows/buildIdentity";

function validAttempts(): BuildAttemptInput[] {
  const out: BuildAttemptInput[] = [];
  for (const platform of ["linux", "macos", "windows"] as const) {
    for (const kind of ["clean", "incremental"] as const) {
      out.push({
        id: `${platform}-${kind}`, kind, platform, sourceRevision: "rev-1", customApplication: "CustomApp",
        outcome: "succeeded", durationSeconds: 120,
        compilerEvidence: platform === "windows"
          ? { msvcDiscovery: { found: true, toolchain: "14.40", sdkVersion: "10.0.22621", vswherePath: "C:/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe" } }
          : { id: "gcc", version: "13.2" },
      });
    }
  }
  return out;
}

function baseOptions(): BuildIdentityOptions {
  return {
    record: {
      sourceRevision: "rev-1",
      localChanges: [{ path: "/home/alice/checkout/src/custom.cpp", digest: "sha-custom", summary: "custom app entry" }],
      compiler: { id: "gcc", version: "13.2", target: "x86_64-linux-gnu", generator: "Ninja" },
      cmakeCache: { CMAKE_BUILD_TYPE: "Release", "Kratos_USE_MPI:BOOL": "ON", CMAKE_PREFIX_PATH: "/home/alice/opt/kratos" },
      enabledApplications: ["KratosCore", "KratosFluid"],
      pythonAbi: "cp312-x86_64-linux-gnu",
      loadedLibraries: [
        { name: "KratosCore", path: "/home/alice/checkout/build/libKratosCore.so", sha256: "abc" },
        { name: "Other", path: "/tmp/other/KratosCore.so" },
      ],
      platform: "linux",
      customApplication: "CustomApp",
    },
    expected: {
      sourceRevision: "rev-1",
      compiler: { id: "gcc", version: "13.2" },
      cmakeCache: { CMAKE_BUILD_TYPE: "Release", "Kratos_USE_MPI:BOOL": "ON" },
      enabledApplications: ["KratosFluid", "KratosCore"],
      pythonAbi: "cp312-x86_64-linux-gnu",
      platform: "linux",
    },
    attempts: validAttempts(),
    shadow: {
      moduleName: "KratosMultiphysics",
      expectedModulePath: "/home/alice/checkout/KratosMultiphysics",
      observedModulePath: "/home/alice/checkout/KratosMultiphysics",
    },
    redaction: { homeDirectory: "/home/alice", roots: ["/home/alice/checkout"] },
  };
}

describe("build identity and full checkout acceptance", () => {
  it("records identity digest, redacts paths, and accepts clean+incremental builds everywhere with MSVC discovery and a matching shadow check", () => {
    const report = evaluateBuildIdentity(baseOptions());
    expect(report.version).toBe(1);
    expect(report.identity.identityDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(report.identity.sourceRevision).toBe("rev-1");
    expect(report.identity.localChanges).toEqual([
      { path: "<root>/src/custom.cpp", digest: "sha-custom", summary: "custom app entry", redacted: true },
    ]);
    expect(report.identity.localChangesCount).toBe(1);
    expect(report.identity.dirtySourceTree).toBe(true);
    expect(report.identity.compiler).toEqual({ id: "gcc", version: "13.2", target: "x86_64-linux-gnu", generator: "Ninja" });
    expect(report.identity.cmakeCache).toEqual({
      CMAKE_BUILD_TYPE: "Release",
      CMAKE_PREFIX_PATH: "~/opt/kratos",
      "Kratos_USE_MPI:BOOL": "ON",
    });
    expect(report.identity.enabledApplications).toEqual(["KratosCore", "KratosFluid"]);
    expect(report.identity.pythonAbi).toBe("cp312-x86_64-linux-gnu");
    expect(report.identity.platform).toBe("linux");
    expect(report.identity.customApplication).toBe("CustomApp");
    expect(report.identity.loadedLibraries).toEqual([
      { name: "KratosCore", path: "<root>/build/libKratosCore.so", redacted: true, sha256: "abc" },
      { name: "Other", path: "/tmp/other/KratosCore.so", redacted: false, sha256: null },
    ]);
    expect(report.recordCompleteness).toEqual({ complete: true, gaps: [] });
    expect(report.expectedComparison).toEqual({ expectedSupplied: true, matches: true, mismatches: [] });
    expect(report.shadow).toEqual({
      checked: true, moduleName: "KratosMultiphysics",
      expectedModulePath: "<root>/KratosMultiphysics", observedModulePath: "<root>/KratosMultiphysics",
      pathsEqual: true, detected: false, beforeSolveReady: true,
      reason: "Loaded module path matches the expected checkout path (<root>/KratosMultiphysics).",
    });
    expect(report.buildAcceptance).toMatchObject({
      required: true, platforms: ["linux", "macos", "windows"], customApplication: "CustomApp",
      requireMsvcDiscoveryOnWindows: true, attemptsSupplied: 6, allPlatformsPassed: true, satisfied: true, rejectedAttempts: [],
    });
    expect(report.buildAcceptance.perPlatform.map(item => [item.platform, item.clean.found, item.incremental.found, item.passed, item.reasons])).toEqual([
      ["linux", true, true, true, []], ["macos", true, true, true, []], ["windows", true, true, true, []],
    ]);
    const win = report.buildAcceptance.perPlatform.find(item => item.platform === "windows");
    expect(win?.msvcDiscovery).toEqual({
      required: true, found: true, toolchain: "14.40", sdkVersion: "10.0.22621", reason: null,
    });
    expect(report.acceptancePassed).toBe(true);
    expect(report.requiresConfirmedRebuild).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings).toContain(`Build identity ${report.identity.identityDigest.slice(0, 12)}… for source revision "rev-1" on linux: 1 local change(s) recorded (dirty source tree), compiler gcc 13.2, 2 enabled application(s), Python ABI cp312-x86_64-linux-gnu, 2 loaded library path(s).`);
    expect(report.findings).toContain("Build acceptance: 3/3 platform(s) satisfied clean+incremental acceptance; 0 attempt(s) rejected/ignored.");
    expect(report.findings).toContain("Build identity matches the expected checkout and full acceptance evidence (clean + incremental builds, custom application, MSVC discovery where required, shadow check) is complete; no rebuild is requested.");
    expect(report.findings.join("\n")).not.toContain("/home/alice");
    expect(report.formula).toMatch(/identityDigest = SHA-256 of the canonical JSON serialization/);
    expect(report.assumptions.join(" ")).toMatch(/MSVC discovery on Windows requires found=true and a non-empty toolchain/);
    expect(report.exclusions.join(" ")).toMatch(/No actual clean or incremental build is executed/);
  });

  it("flags expected mismatches, a shadowed module, missing/failed attempts and incomplete MSVC discovery, then requests a confirmed rebuild", () => {
    const base = baseOptions();
    const attempts: BuildAttemptInput[] = [
      { id: "linux-clean", kind: "clean", platform: "linux", sourceRevision: "rev-1", customApplication: "CustomApp", outcome: "succeeded" },
      { id: "linux-inc", kind: "incremental", platform: "linux", sourceRevision: "rev-1", customApplication: "CustomApp", outcome: "failed", notes: "compile error" },
      { id: "macos-clean", kind: "clean", platform: "macos", sourceRevision: "rev-1", customApplication: "CustomApp", outcome: "succeeded" },
      { id: "macos-inc", kind: "incremental", platform: "macos", sourceRevision: "rev-1", customApplication: "OtherApp", outcome: "succeeded" },
      { id: "win-clean", kind: "clean", platform: "windows", sourceRevision: "rev-1", customApplication: "CustomApp", outcome: "succeeded" },
      { id: "win-inc", kind: "incremental", platform: "windows", sourceRevision: "rev-1", customApplication: "CustomApp", outcome: "succeeded" },
    ];
    const report = evaluateBuildIdentity({
      ...base,
      expected: {
        sourceRevision: "rev-2",
        compiler: { id: "gcc", version: "14.1" },
        cmakeCache: { CMAKE_BUILD_TYPE: "Debug", CMAKE_PREFIX_PATH: "/home/alice/opt/old", MISSING_KEY: "x" },
        enabledApplications: ["KratosCore", "KratosThermal"],
        pythonAbi: "cp311-x86_64-linux-gnu",
        platform: "macos",
      },
      attempts,
      shadow: {
        moduleName: "KratosMultiphysics",
        expectedModulePath: "/home/alice/checkout/KratosMultiphysics",
        observedModulePath: "/home/alice/.local/lib/KratosMultiphysics",
      },
    });
    expect(report.expectedComparison.matches).toBe(false);
    expect(report.expectedComparison.mismatches.map(mismatch => mismatch.field)).toEqual([
      "sourceRevision", "platform", "pythonAbi", "compiler.version", "enabledApplications",
      "cmakeCache.CMAKE_BUILD_TYPE", "cmakeCache.CMAKE_PREFIX_PATH", "cmakeCache.MISSING_KEY",
    ]);
    expect(report.expectedComparison.mismatches.find(mismatch => mismatch.field === "enabledApplications")?.reason).toBe("Enabled applications differ; missing: KratosThermal; extra: KratosFluid.");
    const cacheMismatch = report.expectedComparison.mismatches.find(mismatch => mismatch.field === "cmakeCache.CMAKE_PREFIX_PATH");
    expect(cacheMismatch).toMatchObject({ expected: "~/opt/old", recorded: "~/opt/kratos" });
    expect(report.expectedComparison.mismatches.find(mismatch => mismatch.field === "cmakeCache.MISSING_KEY")).toMatchObject({ expected: "x", recorded: "missing" });

    expect(report.shadow).toMatchObject({
      checked: true, moduleName: "KratosMultiphysics",
      expectedModulePath: "<root>/KratosMultiphysics", observedModulePath: "~/.local/lib/KratosMultiphysics",
      pathsEqual: false, detected: true, beforeSolveReady: false,
    });
    expect(report.shadow.reason).toBe('Shadowed module "KratosMultiphysics" detected before solve: expected <root>/KratosMultiphysics but observed ~/.local/lib/KratosMultiphysics.');

    const perPlatform = Object.fromEntries(report.buildAcceptance.perPlatform.map(item => [item.platform, item]));
    expect(perPlatform.linux.passed).toBe(false);
    expect(perPlatform.linux.incremental).toMatchObject({ found: false, attemptId: null, outcome: null });
    expect(perPlatform.linux.reasons).toContain('No succeeded incremental build attempt for linux with custom application "CustomApp" on source revision "rev-1".');
    expect(perPlatform.macos.passed).toBe(false);
    expect(perPlatform.macos.reasons).toContain('No succeeded incremental build attempt for macos with custom application "CustomApp" on source revision "rev-1".');
    expect(perPlatform.windows.passed).toBe(false);
    expect(perPlatform.windows.msvcDiscovery).toEqual({
      required: true, found: false, toolchain: null, sdkVersion: null,
      reason: "Windows compiler evidence lacks a successful MSVC discovery (found=true with toolchain).",
    });
    expect(perPlatform.windows.reasons).toEqual([
      "Windows compiler evidence lacks a successful MSVC discovery (found=true with toolchain).",
      "clean Windows build attempt lacks successful MSVC discovery evidence (found=true with toolchain).",
      "incremental Windows build attempt lacks successful MSVC discovery evidence (found=true with toolchain).",
    ]);
    expect(report.buildAcceptance.allPlatformsPassed).toBe(false);
    expect(report.buildAcceptance.satisfied).toBe(false);
    expect(report.buildAcceptance.rejectedAttempts.map(item => item.attemptId)).toEqual(["linux-inc", "macos-inc"]);
    expect(report.acceptancePassed).toBe(false);
    expect(report.requiresConfirmedRebuild).toBe(true);
    expect(report.findings.some(finding => finding.startsWith("Request a confirmed rebuild before solving:"))).toBe(true);
    expect(report.findings.some(finding => finding.includes("Build identity mismatch (compiler.version)"))).toBe(true);
    expect(report.findings).toContain('Build acceptance (linux): No succeeded incremental build attempt for linux with custom application "CustomApp" on source revision "rev-1".');
    expect(report.findings.join("\n")).not.toContain("/home/alice");

    const shadowOnly = evaluateBuildIdentity({
      ...base,
      expected: undefined,
      shadow: {
        moduleName: "KratosMultiphysics",
        expectedModulePath: "/home/alice/checkout/KratosMultiphysics",
        observedModulePath: "/tmp/seen/KratosMultiphysics",
      },
    });
    expect(shadowOnly.expectedComparison).toEqual({ expectedSupplied: false, matches: null, mismatches: [] });
    expect(shadowOnly.shadow.detected).toBe(true);
    expect(shadowOnly.acceptancePassed).toBe(false);
    expect(shadowOnly.requiresConfirmedRebuild).toBe(true);
    expect(shadowOnly.findings.some(finding => finding.startsWith("Request a confirmed rebuild before solving: Shadowed module"))).toBe(true);
  });

  it("reports record gaps, allows disabling requirements, and validates inputs and tool invocation", async () => {
    const gaps = evaluateBuildIdentity({
      record: { sourceRevision: "rev-1" },
      acceptance: { requireCleanAndIncremental: false, requireCompleteRecord: false },
    });
    expect(gaps.recordCompleteness.complete).toBe(false);
    expect(gaps.recordCompleteness.gaps).toEqual([
      "compiler id is not recorded.",
      "compiler version is not recorded.",
      "CMake cache inputs are not recorded.",
      "enabled applications are not recorded.",
      "Python ABI is not recorded.",
      "loaded library paths are not recorded.",
      "platform is not recorded.",
    ]);
    expect(gaps.shadow).toMatchObject({ checked: false, detected: false, beforeSolveReady: true, pathsEqual: null });
    expect(gaps.acceptancePassed).toBe(true);
    expect(gaps.requiresConfirmedRebuild).toBe(false);
    expect(gaps.findings).toContain("Build identity record gap: compiler id is not recorded.");
    expect(gaps.findings).toContain("Build acceptance: 0/3 platform(s) satisfied clean+incremental acceptance (clean+incremental acceptance requirement disabled); 0 attempt(s) rejected/ignored.");
    expect(gaps.buildAcceptance.required).toBe(false);

    const strict = evaluateBuildIdentity({ record: { sourceRevision: "rev-1" } });
    expect(strict.acceptancePassed).toBe(false);
    expect(strict.requiresConfirmedRebuild).toBe(true);
    expect(strict.buildAcceptance.allPlatformsPassed).toBe(false);

    // No redaction config leaves paths untouched.
    const noRedaction = evaluateBuildIdentity({
      record: { sourceRevision: "rev-1", loadedLibraries: [{ path: "/workspace/lib.so" }] },
      acceptance: { requireCleanAndIncremental: false, requireCompleteRecord: false },
    });
    expect(noRedaction.identity.loadedLibraries[0]).toEqual({ name: null, path: "/workspace/lib.so", redacted: false, sha256: null });

    const base = baseOptions();
    expect(() => evaluateBuildIdentity(null as never)).toThrow(/must be an object/);
    expect(() => evaluateBuildIdentity({ record: null as never })).toThrow(/record must be an object/);
    expect(() => evaluateBuildIdentity({ record: { sourceRevision: "" } })).toThrow(/sourceRevision/);
    expect(() => evaluateBuildIdentity({ record: { sourceRevision: "r", localChanges: {} as never } })).toThrow(/localChanges must be an array/);
    expect(() => evaluateBuildIdentity({ record: { sourceRevision: "r", localChanges: [{ path: "" }] } })).toThrow(/localChanges\[0\]\.path/);
    expect(() => evaluateBuildIdentity({ record: { sourceRevision: "r", compiler: "gcc" as never } })).toThrow(/compiler must be an object/);
    expect(() => evaluateBuildIdentity({ record: { sourceRevision: "r", compiler: { id: "" } } })).toThrow(/compiler\.id/);
    expect(() => evaluateBuildIdentity({ record: { sourceRevision: "r", cmakeCache: "x" as never } })).toThrow(/cmakeCache must be an object/);
    expect(() => evaluateBuildIdentity({ record: { sourceRevision: "r", cmakeCache: { A: 1 as never } } })).toThrow(/must be a string/);
    expect(() => evaluateBuildIdentity({ record: { sourceRevision: "r", enabledApplications: "Kratos" as never } })).toThrow(/enabledApplications must be an array/);
    expect(() => evaluateBuildIdentity({ record: { sourceRevision: "r", enabledApplications: [""] } })).toThrow(/enabledApplications\[0\]/);
    expect(() => evaluateBuildIdentity({ record: { sourceRevision: "r", loadedLibraries: {} as never } })).toThrow(/loadedLibraries must be an array/);
    expect(() => evaluateBuildIdentity({ record: { sourceRevision: "r", loadedLibraries: [{ path: "" }] } })).toThrow(/loadedLibraries\[0\]\.path/);
    expect(() => evaluateBuildIdentity({ record: { sourceRevision: "r", platform: "bsd" as never } })).toThrow(/platform must be linux/);
    expect(() => evaluateBuildIdentity({ record: { sourceRevision: "r", customApplication: "" } })).toThrow(/customApplication/);
    expect(() => evaluateBuildIdentity({ ...base, expected: null as never })).toThrow(/expected must be an object/);
    expect(() => evaluateBuildIdentity({ ...base, expected: { platform: "bsd" as never } })).toThrow(/expected\.platform/);
    expect(() => evaluateBuildIdentity({ ...base, expected: { compiler: null as never } })).toThrow(/expected\.compiler must be an object/);
    expect(() => evaluateBuildIdentity({ ...base, expected: { compiler: { id: "" } } })).toThrow(/expected\.compiler\.id/);
    expect(() => evaluateBuildIdentity({ ...base, expected: { enabledApplications: [""] } })).toThrow(/expected\.enabledApplications\[0\]/);
    expect(() => evaluateBuildIdentity({ ...base, expected: { cmakeCache: { A: 1 as never } } })).toThrow(/expected\.cmakeCache\.A/);
    expect(() => evaluateBuildIdentity({ ...base, attempts: {} as never })).toThrow(/attempts must be an array/);
    expect(() => evaluateBuildIdentity({ ...base, attempts: [null as never] })).toThrow(/must be an object/);
    expect(() => evaluateBuildIdentity({ ...base, attempts: [{ ...validAttempts()[0], kind: "incremental" as never, outcome: "bad" as never }] })).toThrow(/outcome must be/);
    expect(() => evaluateBuildIdentity({ ...base, attempts: [{ ...validAttempts()[0], kind: "bad" as never }] })).toThrow(/kind must be clean or incremental/);
    expect(() => evaluateBuildIdentity({ ...base, attempts: [{ ...validAttempts()[0], platform: "bsd" as never }] })).toThrow(/platform must be linux/);
    expect(() => evaluateBuildIdentity({ ...base, attempts: [{ ...validAttempts()[0], sourceRevision: "" }] })).toThrow(/sourceRevision/);
    expect(() => evaluateBuildIdentity({ ...base, attempts: [{ ...validAttempts()[0], durationSeconds: -1 }] })).toThrow(/durationSeconds/);
    expect(() => evaluateBuildIdentity({ ...base, attempts: [{ ...validAttempts()[0], compilerEvidence: null as never }] })).toThrow(/compilerEvidence must be an object/);
    expect(() => evaluateBuildIdentity({ ...base, attempts: [{ ...validAttempts()[0], compilerEvidence: { msvcDiscovery: null as never } }] })).toThrow(/msvcDiscovery must be an object/);
    expect(() => evaluateBuildIdentity({ ...base, attempts: [{ ...validAttempts()[0], compilerEvidence: { msvcDiscovery: { found: "yes" as never } } }] })).toThrow(/found must be a boolean/);
    expect(() => evaluateBuildIdentity({ ...base, attempts: [validAttempts()[0], validAttempts()[0]] })).toThrow(/Duplicate attempt id/);
    expect(() => evaluateBuildIdentity({ ...base, shadow: null as never })).toThrow(/shadow must be an object/);
    expect(() => evaluateBuildIdentity({ ...base, shadow: { expectedModulePath: "", observedModulePath: "x" } })).toThrow(/expectedModulePath/);
    expect(() => evaluateBuildIdentity({ ...base, shadow: { expectedModulePath: "x", observedModulePath: "" } })).toThrow(/observedModulePath/);
    expect(() => evaluateBuildIdentity({ ...base, acceptance: null as never })).toThrow(/acceptance must be an object/);
    expect(() => evaluateBuildIdentity({ ...base, acceptance: { requireCleanAndIncremental: "yes" as never } })).toThrow(/requireCleanAndIncremental must be a boolean/);
    expect(() => evaluateBuildIdentity({ ...base, acceptance: { requireMsvcDiscoveryOnWindows: "yes" as never } })).toThrow(/requireMsvcDiscoveryOnWindows must be a boolean/);
    expect(() => evaluateBuildIdentity({ ...base, acceptance: { requireCompleteRecord: "yes" as never } })).toThrow(/requireCompleteRecord must be a boolean/);
    expect(() => evaluateBuildIdentity({ ...base, acceptance: { platforms: [] } })).toThrow(/must list 1-3 platforms/);
    expect(() => evaluateBuildIdentity({ ...base, acceptance: { platforms: ["linux", "linux"] } })).toThrow(/Duplicate acceptance platform/);
    expect(() => evaluateBuildIdentity({ ...base, acceptance: { platforms: ["bsd" as never] } })).toThrow(/platforms\[0\]/);
    expect(() => evaluateBuildIdentity({ ...base, redaction: null as never })).toThrow(/redaction/);
    // Unknown redaction fields are ignored; malformed roots are not silently accepted when passed through typed input.
    expect(() => evaluateBuildIdentity({ ...base, redaction: { homeDirectory: "" } })).toThrow(/homeDirectory/);

    const tool = buildIdentityTool();
    expect(tool.name).toBe("app__run_build_identity_check");
    const output = await tool.invoke(base as unknown as Record<string, unknown>) as { acceptancePassed: boolean; requiresConfirmedRebuild: boolean };
    expect(output.acceptancePassed).toBe(true);
    expect(output.requiresConfirmedRebuild).toBe(false);
  });
});
