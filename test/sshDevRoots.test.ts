import { describe, expect, it } from "vitest";
import {
  evaluateSshDevRoots,
  sshDevRootsTool,
  type SshDevRootsOptions,
} from "../app/main/services/workflows/sshDevRoots";

const tipDiff = 1.002 - 1.0;
const tipRel = (tipDiff / Math.max(1.002, 1.0)) * 100;
const localBuild = {
  sourceRevision: "abc123",
  compiler: { id: "gcc", version: "13.2.0", target: "x86_64-linux-gnu", generator: "Unix Makefiles" },
  cmakeCache: { CMAKE_BUILD_TYPE: "Release", KRATOS_SOURCE_DIR: "/home/dev/kratos" },
  enabledApplications: ["KratosCore", "StructuralMechanicsApplication"],
  pythonAbi: "cpython-312-x86_64-linux-gnu",
  loadedLibraries: [{ name: "KratosCore", path: "/home/dev/kratos/bin/Release/libKratosCore.so", sha256: "aaa" }],
  platform: "linux" as const,
  customApplication: "MyApp",
};
const remoteBuild = {
  sourceRevision: "abc123",
  compiler: { id: "gcc", version: "13.2.0", target: "x86_64-linux-gnu", generator: "Unix Makefiles" },
  cmakeCache: { CMAKE_BUILD_TYPE: "Release", KRATOS_SOURCE_DIR: "/scratch/dev/kratos" },
  enabledApplications: ["KratosCore", "StructuralMechanicsApplication"],
  pythonAbi: "cpython-312-x86_64-linux-gnu",
  loadedLibraries: [{ name: "KratosCore", path: "/scratch/dev/kratos/bin/Release/libKratosCore.so", sha256: "aaa" }],
  platform: "linux" as const,
  customApplication: "MyApp",
};
const allTools = {
  compilers: {
    c: { path: "/usr/bin/gcc", version: "13.2.0" },
    cxx: { path: "/usr/bin/g++", version: "13.2.0" },
    cmake: { path: "/usr/bin/cmake", version: "3.29.0" },
  },
  adapters: {
    languageServer: { path: "/usr/bin/clangd", version: "18.1.0" },
    debugAdapter: { path: "/usr/bin/lldb-dap", version: "18.1.0" },
  },
};
function baseOptions(): SshDevRootsOptions {
  return {
    host: { alias: "devbox", trust: { trusted: true } },
    roots: [{ name: "kratos", localPath: "/home/dev/kratos", remotePath: "/scratch/dev/kratos" }],
    paths: [
      { id: "build-local", path: "/home/dev/kratos/build" },
      { id: "build-remote", path: "/scratch/dev/kratos/build" },
    ],
    remoteProbe: { host: "devbox", connected: true, ...allTools },
    operations: [
      { id: "configure", kind: "cmake-configure", workingDirectory: "/home/dev/kratos/build", command: "cmake", args: ["-S", "..", "-B", "."] },
      { id: "build", kind: "cmake-build", workingDirectory: "/scratch/dev/kratos/build", command: "cmake", args: ["--build", "."] },
      { id: "ls", kind: "language-server", workingDirectory: "/home/dev/kratos/src", command: "clangd" },
      { id: "debug", kind: "debug-adapter", workingDirectory: "/scratch/dev/kratos/src", command: "lldb-dap" },
    ],
    executionApproval: { targetHost: "devbox", approved: true },
    builds: { local: localBuild, remote: remoteBuild },
    referenceResults: [
      { id: "tip", name: "Tip displacement", local: { value: 1.0, unit: "mm" }, remote: { value: 1.002, unit: "mm" }, tolerance: { relativePercent: 0.5 } },
    ],
  };
}
function shQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

describe("trusted SSH development roots planner", () => {
  it("maps local/remote roots, reports remote discovery, requires separate host-bound approval, compares redacted build identities and reference results", () => {
    const report = evaluateSshDevRoots(baseOptions());
    expect(report.version).toBe(1);
    expect(report.targetHost).toEqual({
      alias: "devbox", user: null, port: null, configSource: "~/.ssh/config",
      trust: { trusted: true, fingerprint: null, expectedFingerprint: null, fingerprintVerified: null, trustAccepted: true, issues: [] },
    });
    expect(report.roots).toEqual([{ name: "kratos", localPath: "/home/dev/kratos", remotePath: "/scratch/dev/kratos" }]);
    expect(report.pathMappings).toEqual([
      {
        id: "build-local", inputPath: "/home/dev/kratos/build", mapped: true, ambiguous: false, direction: "local-to-remote",
        rootName: "kratos", localPath: "/home/dev/kratos/build", remotePath: "/scratch/dev/kratos/build", candidates: [], issues: [],
      },
      {
        id: "build-remote", inputPath: "/scratch/dev/kratos/build", mapped: true, ambiguous: false, direction: "remote-to-local",
        rootName: "kratos", localPath: "/home/dev/kratos/build", remotePath: "/scratch/dev/kratos/build", candidates: [], issues: [],
      },
    ]);
    expect(report.discovery).toEqual({
      host: "devbox", selectedHostMatches: true, connected: true,
      compilers: {
        c: { path: "/usr/bin/gcc", version: "13.2.0" }, cxx: { path: "/usr/bin/g++", version: "13.2.0" },
        cmake: { path: "/usr/bin/cmake", version: "3.29.0" },
      },
      adapters: {
        languageServer: { path: "/usr/bin/clangd", version: "18.1.0" },
        debugAdapter: { path: "/usr/bin/lldb-dap", version: "18.1.0" },
      },
      availableCapabilities: ["compiler:c", "compiler:cxx", "compiler:cmake", "language-server", "debug-adapter"],
      missingCapabilities: [], issues: [],
    });
    expect(report.executionApproval).toEqual({
      targetHost: "devbox", selectedHost: "devbox", approved: true, state: "approved",
      separateFromFileTrust: true, executionAllowed: false, issues: [],
    });
    expect(report.operations).toHaveLength(4);
    const [configure, build, ls, debug] = report.operations;
    expect(configure).toMatchObject({
      id: "configure", kind: "cmake-configure", targetHost: "devbox", hostMatches: true,
      command: "cmake", args: ["-S", "..", "-B", "."], commandLine: "'cmake' '-S' '..' '-B' '.'",
      requiredCapabilities: ["compiler:c", "compiler:cxx", "compiler:cmake"], missingCapabilities: [],
      planningStatus: "ready", approval: "approved", requiresSeparateExecutionApproval: true,
      executionApprovedForHost: true, ready: true, mayExecute: false, executed: false, issues: [],
      workingDirectory: {
        mapped: true, ambiguous: false, direction: "local-to-remote", rootName: "kratos",
        inputPath: "/home/dev/kratos/build", localPath: "/home/dev/kratos/build", remotePath: "/scratch/dev/kratos/build",
        candidates: [], issues: [],
      },
    });
    expect(configure.sshPreview).toBe(`ssh -o BatchMode=yes 'devbox' -- ${shQuote("cd '/scratch/dev/kratos/build' && 'cmake' '-S' '..' '-B' '.'")}`);
    expect(build.workingDirectory).toMatchObject({ direction: "remote-to-local", localPath: "/home/dev/kratos/build", remotePath: "/scratch/dev/kratos/build" });
    expect(build.sshPreview).toBe(`ssh -o BatchMode=yes 'devbox' -- ${shQuote("cd '/scratch/dev/kratos/build' && 'cmake' '--build' '.'")}`);
    expect(ls.requiredCapabilities).toEqual(["language-server"]);
    expect(ls.sshPreview).toBe(`ssh -o BatchMode=yes 'devbox' -- ${shQuote("cd '/scratch/dev/kratos/src' && 'clangd'")}`);
    expect(debug.requiredCapabilities).toEqual(["debug-adapter"]);

    expect(report.buildComparison.localIdentityDigest).not.toBe(report.buildComparison.remoteIdentityDigest);
    expect(report.buildComparison.identitiesMatch).toBe(true);
    expect(report.buildComparison.expectedMatches).toBe(true);
    expect(report.buildComparison.localComparableDigest).toBe(report.buildComparison.remoteComparableDigest);
    expect(report.buildComparison.differences).toEqual([]);
    expect(report.buildComparison.mismatches).toEqual([]);
    expect(report.buildComparison.localCompleteness).toEqual({ complete: true, gaps: [] });
    expect(report.buildComparison.remoteCompleteness).toEqual({ complete: true, gaps: [] });

    expect(report.referenceResults).toEqual([
      {
        id: "tip", name: "Tip displacement", local: { value: 1.0, unit: "mm" }, remote: { value: 1.002, unit: "mm" },
        tolerance: { absolute: null, relativePercent: 0.5 },
        signedDifference: tipDiff, absoluteDifference: tipDiff, relativeDifferencePercent: tipRel,
        withinAbsolute: null, withinRelative: true, withinTolerance: true, status: "within-tolerance", reasons: [],
      },
    ]);
    expect(report.interruption).toBeNull();
    expect(report.summary).toEqual({
      roots: 1, pathMappings: 2, mappedPaths: 2, unmappedPaths: 0, ambiguousPaths: 0,
      operations: 4, readyOperations: 4, blockedOperations: 0,
      connected: true, approvalState: "approved", identitiesMatch: true, referencePassed: 1, referenceFailed: 0,
      interruptionOutcome: null, retryOffered: null, blockerCount: 0,
    });
    expect(report.status).toBe("ready");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe('SSH development roots plan for host "devbox" (default user, config ~/.ssh/config): trust accepted=true; 1 root(s), 2 path mapping(s) (2 mapped, 0 unmapped, 0 ambiguous); 4/4 operation(s) ready; connected=true; execution approval state approved; build identities match=true; reference results 1/1 within tolerance; status ready.');
    expect(report.findings).toContain('Trust: trusted=true, fingerprint=none, expectedFingerprint=none, verified=n/a, accepted=true.');
    expect(report.findings).toContain('Root "kratos": local "/home/dev/kratos" <-> remote "/scratch/dev/kratos".');
    expect(report.findings).toContain('Path mapping "build-local" for "/home/dev/kratos/build": mapped=true direction local-to-remote via root "kratos" -> local "/home/dev/kratos/build", remote "/scratch/dev/kratos/build".');
    expect(report.findings).toContain('Remote discovery (probe host "devbox", selected "devbox", connected=true): C=/usr/bin/gcc (13.2.0), CXX=/usr/bin/g++ (13.2.0), CMake=/usr/bin/cmake (3.29.0), language server=/usr/bin/clangd (18.1.0), debug adapter=/usr/bin/lldb-dap (18.1.0); available [compiler:c, compiler:cxx, compiler:cmake, language-server, debug-adapter], missing [none].');
    expect(report.findings).toContain('Execution approval: targetHost "devbox", selected host "devbox", approved=true, state approved (separate from host/file trust; executionAllowed=false).');
    expect(report.findings).toContain('Operation "configure" (cmake-configure): target host "devbox" (matches=true), working directory "/home/dev/kratos/build" -> local "/home/dev/kratos/build", remote "/scratch/dev/kratos/build" via root "kratos"; command line \'cmake\' \'-S\' \'..\' \'-B\' \'.\'; required capabilities [compiler:c, compiler:cxx, compiler:cmake] missing [none]; planning ready, approval approved, ready=true, mayExecute=false, executed=false. SSH preview: ' + configure.sshPreview);
    expect(report.findings).toContain('Cross-host build identity: local digest ' + report.buildComparison.localIdentityDigest + ', remote digest ' + report.buildComparison.remoteIdentityDigest + '; comparable (root-redacted) digests local ' + report.buildComparison.localComparableDigest + ' remote ' + report.buildComparison.remoteComparableDigest + ', identitiesMatch=true; expected-vs-local matches=true; local record complete=true, remote record complete=true.');
    expect(report.findings).toContain('Reference result "tip" (Tip displacement): local 1 mm, remote 1.002 mm, signed difference ' + String(tipDiff) + ', absolute difference ' + String(tipDiff) + ', relative ' + String(tipRel) + '%; tolerance absolute=none, relativePercent=0.5; withinAbsolute=n/a, withinRelative=true, withinTolerance=true, status within-tolerance.');
    expect(report.findings).toContain("No connection interruption recorded; retry reconciliation was not evaluated.");
    expect(report.findings).toContain("Read-only plan: no SSH connection, host-key trust change, path mounting, compiler/CMake/language-server/debug-adapter invocation, build, process reconciliation, retry or transfer ran; host-bound execution approval is requested separately and nothing is executed (requiresReview=true, applied=false, executionAllowed=false).");
    expect(report.formula).toMatch(/Host alias, user, port, config source and trust declarations are validated/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied snapshots/);
    expect(report.exclusions.join(" ")).toMatch(/No actual SSH connection/);
  });

  it("flags untrusted host, probe host/connectivity gaps, unmapped paths, host-mismatched approval, build and reference differences and a still-running interrupted build", () => {
    const options = baseOptions();
    options.host = { alias: "devbox", trust: { trusted: true, fingerprint: "SHA256:aaa", expectedFingerprint: "SHA256:bbb" } };
    options.remoteProbe = { host: "otherbox", connected: false, compilers: { c: { path: "/usr/bin/gcc", version: "13.2.0" } } };
    options.operations = [
      { id: "bad-build", kind: "cmake-build", workingDirectory: "/home/dev/kratos/build", host: "otherbox", command: "cmake", args: ["--build", "."] },
      { id: "outside", kind: "language-server", workingDirectory: "/tmp/outside", command: "clangd" },
    ];
    options.paths = [{ id: "outside-path", path: "/tmp/other" }];
    options.executionApproval = { targetHost: "staging", approved: true };
    options.builds = {
      local: localBuild,
      remote: {
        ...remoteBuild, sourceRevision: "def456",
        compiler: { ...remoteBuild.compiler, version: "12.2.0" },
        enabledApplications: ["KratosCore"],
        pythonAbi: undefined as never,
        loadedLibraries: [{ name: "KratosCore", path: "/elsewhere/libKratosCore.so", sha256: "bbb" }],
      },
    };
    options.referenceResults = [
      { id: "abs-fail", name: "Tip", local: { value: 1.0, unit: "mm" }, remote: { value: 1.05, unit: "mm" }, tolerance: { absolute: 0.01, relativePercent: 10 } },
      { id: "missing", name: "Reaction", local: { value: null, unit: "N" }, remote: { value: 2.0, unit: "N" }, tolerance: { absolute: 0.1 } },
      { id: "units", name: "Load", local: { value: 1.0, unit: "mm" }, remote: { value: 0.1, unit: "cm" }, tolerance: { relativePercent: 1 } },
    ];
    options.interruption = {
      attempt: { id: "build-77", kind: "cmake-build", host: "devbox", pid: 4242, command: "cmake --build .", startedAt: "2026-12-19T10:00:00Z" },
      reconnected: true,
      observed: [{ pid: 4242, host: "devbox", command: "cmake --build .", alive: true, startedAt: "2026-12-19T10:00:00Z" }],
      buildOutput: { present: false, succeeded: false },
    };
    const report = evaluateSshDevRoots(options);
    expect(report.targetHost.trust).toEqual({
      trusted: true, fingerprint: "SHA256:aaa", expectedFingerprint: "SHA256:bbb",
      fingerprintVerified: false, trustAccepted: false,
      issues: ['Host key fingerprint "SHA256:aaa" does not match expected "SHA256:bbb".'],
    });
    expect(report.discovery).toMatchObject({
      host: "otherbox", selectedHostMatches: false, connected: false,
      availableCapabilities: [], missingCapabilities: ["compiler:c", "compiler:cxx", "compiler:cmake", "language-server", "debug-adapter"],
      issues: ['Remote probe targets host "otherbox", not selected host "devbox".', 'Host "otherbox" is not connected; compiler, CMake, language-server and debug-adapter discovery is unavailable.'],
    });
    expect(report.executionApproval.state).toBe("host-mismatch");
    expect(report.executionApproval.issues).toEqual(['Execution approval names host "staging", not selected host "devbox"; separate approval for "devbox" is required.']);
    expect(report.pathMappings[0]).toMatchObject({ mapped: false, ambiguous: false, localPath: null, remotePath: null });
    expect(report.pathMappings[0].issues).toEqual(['Path "/tmp/other" is outside every trusted local/remote root pair.']);
    const [badBuild, outside] = report.operations;
    expect(badBuild.planningStatus).toBe("blocked");
    expect(badBuild.approval).toBe("host-mismatch");
    expect(badBuild.ready).toBe(false);
    expect(badBuild.issues).toEqual([
      'Operation targets host "otherbox", not selected host "devbox".',
      'Host "devbox" is not trusted; this operation cannot target its remote root.',
      'Required capability/capabilities unavailable on selected host "devbox": compiler:c, compiler:cxx, compiler:cmake.',
    ]);
    expect(outside.issues).toEqual([
      'Host "devbox" is not trusted; this operation cannot target its remote root.',
      'Path "/tmp/outside" is outside every trusted local/remote root pair.',
      'Required capability/capabilities unavailable on selected host "devbox": language-server.',
    ]);
    expect(outside.sshPreview).toBeNull();
    expect(report.buildComparison.identitiesMatch).toBe(false);
    expect(report.buildComparison.expectedMatches).toBe(false);
    expect(report.buildComparison.differences).toEqual(["sourceRevision", "compiler", "enabledApplications", "pythonAbi", "loadedLibraries"]);
    expect(report.buildComparison.mismatches).toEqual([
      { field: "sourceRevision", expected: "abc123", recorded: "def456", reason: "Recorded source revision differs from the expected checkout revision." },
      { field: "pythonAbi", expected: "cpython-312-x86_64-linux-gnu", recorded: "missing", reason: "Recorded Python ABI differs from the expected ABI." },
      { field: "compiler.version", expected: "13.2.0", recorded: "12.2.0", reason: "Recorded compiler version differs from the expected compiler." },
      { field: "enabledApplications", expected: "KratosCore, StructuralMechanicsApplication", recorded: "KratosCore", reason: "Enabled applications differ; missing: StructuralMechanicsApplication." },
    ]);
    expect(report.buildComparison.remoteCompleteness).toEqual({ complete: false, gaps: ["Python ABI is not recorded."] });
    const [absFail, missing, units] = report.referenceResults;
    expect(absFail).toMatchObject({
      signedDifference: 0.050000000000000044, absoluteDifference: 0.050000000000000044,
      withinAbsolute: false, withinRelative: true, withinTolerance: false, status: "outside-tolerance",
    });
    expect(absFail.reasons).toEqual(["Absolute difference 0.050000000000000044 exceeds absolute tolerance 0.01."]);
    expect(missing).toMatchObject({
      signedDifference: null, absoluteDifference: null, relativeDifferencePercent: null,
      withinAbsolute: null, withinRelative: null, withinTolerance: null, status: "unavailable",
      reasons: ["Local reference value is missing (null); no comparison was invented."],
    });
    expect(units).toMatchObject({
      signedDifference: null, absoluteDifference: null, relativeDifferencePercent: null,
      withinAbsolute: null, withinRelative: null, withinTolerance: null, status: "unit-mismatch",
      reasons: ['Local unit "mm" differs from remote unit "cm"; no unit conversion is inferred.'],
    });
    expect(report.interruption).toMatchObject({
      reconnected: true, observedCount: 1, outcome: "existing-process-running", recommendation: "reconcile-existing-process",
      retryOffered: false, issues: ["Existing build process pid 4242 is still running after reconnect; reconcile/observe it instead of starting a duplicate build."],
      matchedProcesses: [{ pid: 4242, host: "devbox", command: "cmake --build .", alive: true, startedAt: "2026-12-19T10:00:00Z", startTimeVerified: true }],
      buildOutput: { present: false, succeeded: false, path: null },
      retryPlan: {
        offered: false, requiresConfirmation: true, requiresSeparateExecutionApproval: true,
        executionApprovedForHost: false, executionAllowed: false,
        note: "Retry is not offered: reconcile-existing-process. Reconcile the existing process, output or connection first; nothing was executed.",
      },
    });
    expect(report.status).toBe("blocked");
    expect(report.summary).toMatchObject({
      pathMappings: 1, mappedPaths: 0, unmappedPaths: 1, ambiguousPaths: 0,
      operations: 2, readyOperations: 0, blockedOperations: 2, connected: false,
      approvalState: "host-mismatch", identitiesMatch: false, referencePassed: 0, referenceFailed: 3,
      interruptionOutcome: "existing-process-running", retryOffered: false,
    });
    expect(report.summary.blockerCount).toBe(report.blockers.length);
    expect(report.blockers).toContain('Host trust: Host key fingerprint "SHA256:aaa" does not match expected "SHA256:bbb".');
    expect(report.blockers).toContain('Remote probe: Remote probe targets host "otherbox", not selected host "devbox".');
    expect(report.blockers).toContain('Remote probe: Host "otherbox" is not connected; compiler, CMake, language-server and debug-adapter discovery is unavailable.');
    expect(report.blockers).toContain('Path "outside-path": Path "/tmp/other" is outside every trusted local/remote root pair.');
    expect(report.blockers).toContain('Execution approval: Execution approval names host "staging", not selected host "devbox"; separate approval for "devbox" is required.');
    expect(report.blockers).toContain('Operation "bad-build": Operation targets host "otherbox", not selected host "devbox".');
    expect(report.blockers).toContain('Build identity differs between local and remote host after root redaction (differences: sourceRevision, compiler, enabledApplications, pythonAbi, loadedLibraries).');
    expect(report.blockers).toContain('Build identity mismatch (sourceRevision): Recorded source revision differs from the expected checkout revision. Expected abc123, recorded def456.');
    expect(report.blockers).toContain('Reference result "abs-fail" (Tip): Absolute difference 0.050000000000000044 exceeds absolute tolerance 0.01.');
    expect(report.blockers).toContain('Reference result "missing" (Reaction): Local reference value is missing (null); no comparison was invented.');
    expect(report.blockers).toContain('Reference result "units" (Load): Local unit "mm" differs from remote unit "cm"; no unit conversion is inferred.');
    expect(report.blockers).toContain('Interruption: Existing build process pid 4242 is still running after reconnect; reconcile/observe it instead of starting a duplicate build.');
    expect(report.findings).toContain('Blocker: ' + report.blockers[report.blockers.length - 1]);
    expect(report.findings.some(line => line.includes('Cross-host build identity:') && line.includes('remote record complete=false (Python ABI is not recorded.)'))).toBe(true);
    expect(report.findings.some(line => line.includes('Build mismatch (sourceRevision):'))).toBe(true);
    expect(report.findings.some(line => line.includes('Interruption attempt "build-77"') && line.includes('outcome existing-process-running'))).toBe(true);
  });

  it("uses longest-prefix root mapping, reports ambiguous equal-depth mappings, awaits separate approval and reconciles interruption outcomes", () => {
    const awaiting = baseOptions();
    awaiting.host = { alias: "devbox", user: "alice", port: 2222, configSource: "/home/alice/.ssh/config", trust: { trusted: true, fingerprint: "SHA256:ok", expectedFingerprint: "SHA256:ok" } };
    awaiting.roots = [
      { name: "base", localPath: "/home/dev/kratos", remotePath: "/scratch/dev/kratos" },
      { name: "out", localPath: "/home/dev/kratos/build", remotePath: "/scratch/buildout" },
    ];
    awaiting.paths = [{ id: "src", path: "/scratch/dev/kratos/src/main.cpp" }];
    awaiting.operations = [
      { id: "configure", kind: "cmake-configure", workingDirectory: "/home/dev/kratos/build/sub", command: "cmake", args: ["-S", "..", "-B", "."] },
    ];
    awaiting.executionApproval = { targetHost: "devbox", approved: false };
    awaiting.builds = { local: localBuild, remote: remoteBuild };
    const awaitingReport = evaluateSshDevRoots(awaiting);
    expect(awaitingReport.targetHost).toMatchObject({ user: "alice", port: 2222, configSource: "/home/alice/.ssh/config" });
    expect(awaitingReport.targetHost.trust).toMatchObject({ fingerprintVerified: true, trustAccepted: true });
    expect(awaitingReport.pathMappings[0]).toMatchObject({
      mapped: true, direction: "remote-to-local", rootName: "base",
      localPath: "/home/dev/kratos/src/main.cpp", remotePath: "/scratch/dev/kratos/src/main.cpp",
    });
    expect(awaitingReport.operations[0].workingDirectory).toMatchObject({
      mapped: true, direction: "local-to-remote", rootName: "out",
      localPath: "/home/dev/kratos/build/sub", remotePath: "/scratch/buildout/sub",
    });
    expect(awaitingReport.operations[0].sshPreview).toBe(`ssh -o BatchMode=yes 'devbox' -- ${shQuote("cd '/scratch/buildout/sub' && 'cmake' '-S' '..' '-B' '.'")}`);
    expect(awaitingReport.operations[0].planningStatus).toBe("ready");
    expect(awaitingReport.operations[0].approval).toBe("awaiting-approval");
    expect(awaitingReport.operations[0].executionApprovedForHost).toBe(false);
    expect(awaitingReport.executionApproval.state).toBe("awaiting-approval");
    expect(awaitingReport.executionApproval.issues).toEqual(['Execution on host "devbox" awaits separate user approval bound to that host.']);
    expect(awaitingReport.status).toBe("awaiting-approval");
    expect(awaitingReport.blockers).toEqual([]);

    const ambiguous = evaluateSshDevRoots({
      ...baseOptions(),
      roots: [
        { name: "local-first", localPath: "/a/x", remotePath: "/r/one" },
        { name: "remote-first", localPath: "/r/two", remotePath: "/a/x" },
      ],
      paths: [{ id: "both", path: "/a/x" }],
      operations: [{ id: "op", kind: "cmake-configure", workingDirectory: "/r/one/none", command: "cmake" }],
      builds: { local: localBuild, remote: remoteBuild },
    });
    expect(ambiguous.pathMappings[0]).toMatchObject({
      mapped: false, ambiguous: true, direction: null, rootName: null, localPath: null, remotePath: null,
      candidates: [
        "local-first (local-to-remote: /a/x <-> /r/one)",
        "remote-first (remote-to-local: /r/two <-> /a/x)",
      ],
      issues: ['Path "/a/x" matches more than one root mapping at the same depth: local-first (local-to-remote: /a/x <-> /r/one); remote-first (remote-to-local: /r/two <-> /a/x).'],
    });
    expect(ambiguous.summary).toMatchObject({ ambiguousPaths: 1, unmappedPaths: 0 });
    expect(ambiguous.blockers).toContain('Path "both": Path "/a/x" matches more than one root mapping at the same depth: local-first (local-to-remote: /a/x <-> /r/one); remote-first (remote-to-local: /r/two <-> /a/x).');

    const trustNoFingerprint = evaluateSshDevRoots({ ...baseOptions(), host: { alias: "devbox", trust: { trusted: true, expectedFingerprint: "SHA256:req" } } });
    expect(trustNoFingerprint.targetHost.trust).toMatchObject({
      fingerprintVerified: false, trustAccepted: false,
      issues: ['Host key fingerprint was not recorded; expected "SHA256:req" could not be verified.'],
    });
    const untrusted = evaluateSshDevRoots({ ...baseOptions(), host: { alias: "devbox", trust: { trusted: false } } });
    expect(untrusted.targetHost.trust.issues).toEqual(['Host "devbox" is not trusted; trust its host key before mapping roots or running operations.']);
    expect(untrusted.blockers).toContain('Host trust: Host "devbox" is not trusted; trust its host key before mapping roots or running operations.');

    const withInterruption = (interruption: SshDevRootsOptions["interruption"]) => evaluateSshDevRoots({ ...baseOptions(), executionApproval: { targetHost: "devbox", approved: false }, interruption });
    const attempt = { id: "b1", kind: "cmake-build" as const, host: "devbox", command: "cmake --build ." };

    const disconnected = withInterruption({ attempt, reconnected: false, observed: [] });
    expect(disconnected.interruption).toMatchObject({
      outcome: "disconnected", recommendation: "reconnect-and-reconcile", retryOffered: false,
      issues: ["Connection is still down; reconnect and reconcile the existing build process before offering a retry."],
      retryPlan: { offered: false, requiresConfirmation: true, requiresSeparateExecutionApproval: true, executionApprovedForHost: false, executionAllowed: false },
    });
    expect(disconnected.status).toBe("blocked");

    const noProcess = withInterruption({ attempt, reconnected: true, observed: [{ pid: 1, host: "other", command: "unrelated", alive: true }] });
    expect(noProcess.interruption).toMatchObject({
      outcome: "no-existing-process", recommendation: "offer-reviewed-retry", retryOffered: true, issues: [],
      retryPlan: {
        offered: true, requiresConfirmation: true, requiresSeparateExecutionApproval: true,
        executionApprovedForHost: false, executionAllowed: false,
        note: "Reconnect reconciled the interrupted attempt: no existing process and no existing build output. A retry may be offered only after explicit user confirmation and separate host-bound execution approval; nothing was executed.",
      },
    });
    expect(noProcess.status).toBe("awaiting-approval");
    expect(noProcess.summary).toMatchObject({ interruptionOutcome: "no-existing-process", retryOffered: true, blockerCount: 0 });

    const ambiguousMatch = withInterruption({
      attempt, reconnected: true,
      observed: [
        { pid: 10, host: "devbox", command: "cmake --build .", alive: true },
        { pid: 11, host: "devbox", command: "cmake --build .", alive: false },
      ],
    });
    expect(ambiguousMatch.interruption).toMatchObject({
      outcome: "ambiguous-process-match", recommendation: "resolve-process-identity", retryOffered: false,
      issues: ["Reconnect observed 2 candidate processes matching the interrupted build; resolve process identity before offering a retry."],
    });

    const uncertainMatch = withInterruption({
      attempt: { ...attempt, pid: 10, startedAt: "2026-12-19T10:00:00Z" },
      reconnected: true,
      observed: [{ pid: 10, host: "devbox", command: "cmake --build .", alive: true }],
    });
    expect(uncertainMatch.interruption).toMatchObject({
      outcome: "uncertain-process-match", recommendation: "verify-process-start-time", retryOffered: false,
      issues: ["Observed matching process lacks the attempt's recorded start time; process identity cannot be verified and no retry is offered."],
      matchedProcesses: [{ pid: 10, host: "devbox", command: "cmake --build .", alive: true, startedAt: null, startTimeVerified: false }],
    });

    const finished = withInterruption({
      attempt: { ...attempt, pid: 10, startedAt: "2026-12-19T10:00:00Z" },
      reconnected: true,
      observed: [{ pid: 10, host: "devbox", command: "cmake --build .", alive: false, startedAt: "2026-12-19T10:00:00Z" }],
    });
    expect(finished.interruption).toMatchObject({
      outcome: "existing-process-finished", recommendation: "collect-finished-result", retryOffered: false,
      issues: ["Existing build process pid 10 finished during the disconnect; inspect its result/log before any retry."],
    });

    const outputPresent = withInterruption({
      attempt, reconnected: true, observed: [],
      buildOutput: { present: true, succeeded: true, path: "/scratch/kratos/build/bin/KratosCore" },
    });
    expect(outputPresent.interruption).toMatchObject({
      outcome: "build-result-present", recommendation: "review-existing-build-output", retryOffered: false,
      issues: ["Reconnect found no existing build process, but a build output is already present; reconcile that output instead of retrying."],
      buildOutput: { present: true, succeeded: true, path: "/scratch/kratos/build/bin/KratosCore" },
    });

    const hostMismatch = withInterruption({ attempt: { ...attempt, host: "otherbox" }, reconnected: true, observed: [] });
    expect(hostMismatch.interruption).toMatchObject({
      outcome: "host-mismatch", recommendation: "select-the-target-host", retryOffered: false,
      issues: ['Interrupted build attempt targets host "otherbox", not selected host "devbox"; its process cannot be reconciled from this plan.'],
    });
  });

  it("validates arguments, roots, paths, probe, operations, approval, builds, reference results, interruption and exposes the read-class tool", async () => {
    const valid = (): SshDevRootsOptions => baseOptions();
    const withOpt = (patch: Record<string, unknown>): (() => unknown) => () => evaluateSshDevRoots({ ...valid(), ...patch } as never);
    const withHost = (patch: Record<string, unknown>): (() => unknown) => () => evaluateSshDevRoots({ ...valid(), host: { ...valid().host, ...patch } } as never);
    const withTrust = (patch: Record<string, unknown>): (() => unknown) => () => evaluateSshDevRoots({ ...valid(), host: { ...valid().host, trust: { ...valid().host.trust, ...patch } } } as never);
    const withRoots = (roots: unknown): (() => unknown) => () => evaluateSshDevRoots({ ...valid(), roots: roots as never });
    const withProbe = (patch: Record<string, unknown>): (() => unknown) => () => evaluateSshDevRoots({ ...valid(), remoteProbe: { ...valid().remoteProbe, ...patch } } as never);
    const withOp = (op: unknown): (() => unknown) => () => evaluateSshDevRoots({ ...valid(), operations: [op] } as never);
    const withBuild = (which: "local" | "remote", patch: Record<string, unknown>): (() => unknown) => () => evaluateSshDevRoots({ ...valid(), builds: { ...valid().builds, [which]: { ...valid().builds[which], ...patch } } } as never);
    const withRef = (ref: unknown): (() => unknown) => () => evaluateSshDevRoots({ ...valid(), referenceResults: [ref] } as never);
    const withInterruption = (interruption: unknown): (() => unknown) => () => evaluateSshDevRoots({ ...valid(), interruption: interruption as never });

    expect(() => evaluateSshDevRoots(null as never)).toThrow(/must be an object/);
    expect(withOpt({ host: null })).toThrow(/host must be an object/);
    expect(withHost({ alias: "" })).toThrow(/host\.alias/);
    expect(withHost({ user: "" })).toThrow(/host\.user/);
    expect(withHost({ port: 0 })).toThrow(/host\.port must be a positive integer/);
    expect(withHost({ port: 65536 })).toThrow(/between 1 and 65535/);
    expect(withHost({ configSource: "" })).toThrow(/host\.configSource/);
    expect(withOpt({ host: { alias: "devbox", trust: null } })).toThrow(/host\.trust must be an object/);
    expect(withTrust({ trusted: "yes" })).toThrow(/host\.trust\.trusted must be a boolean/);
    expect(withTrust({ fingerprint: "" })).toThrow(/host\.trust\.fingerprint/);
    expect(withTrust({ expectedFingerprint: "" })).toThrow(/host\.trust\.expectedFingerprint/);
    expect(withRoots("x")).toThrow(/roots must be an array of 1 to 50/);
    expect(withRoots([])).toThrow(/roots must be an array of 1 to 50/);
    expect(withRoots(Array(51).fill({ name: "a", localPath: "/a", remotePath: "/b" }))).toThrow(/roots must be an array of 1 to 50/);
    expect(withRoots([null])).toThrow(/roots\[0\] must be an object/);
    expect(withRoots([{ name: "", localPath: "/a", remotePath: "/b" }])).toThrow(/roots\[0\]\.name/);
    expect(withRoots([{ name: "a", localPath: "rel", remotePath: "/b" }])).toThrow(/absolute POSIX path/);
    expect(withRoots([{ name: "a", localPath: "/a/../b", remotePath: "/b" }])).toThrow(/must not contain "\." or "\.\." segments/);
    expect(withRoots([{ name: "a", localPath: "/a", remotePath: "/b\0c" }])).toThrow(/must not contain NUL/);
    expect(withRoots([{ name: "a", localPath: "/a", remotePath: "/b" }, { name: "a", localPath: "/c", remotePath: "/d" }])).toThrow(/Duplicate root name "a"/);
    expect(withRoots([{ name: "a", localPath: "/a", remotePath: "/b" }, { name: "b", localPath: "/a/", remotePath: "/d" }])).toThrow(/Duplicate root localPath "\/a"/);
    expect(withRoots([{ name: "a", localPath: "/a", remotePath: "/b" }, { name: "b", localPath: "/c", remotePath: "/b/" }])).toThrow(/Duplicate root remotePath "\/b"/);
    expect(withOpt({ paths: "x" })).toThrow(/paths must be an array of up to 200 entries/);
    expect(withOpt({ paths: Array(201).fill({ id: "a", path: "/a" }) })).toThrow(/paths must be an array of up to 200 entries/);
    expect(withOpt({ paths: [null] })).toThrow(/paths\[0\] must be an object/);
    expect(withOpt({ paths: [{ id: "", path: "/a" }] })).toThrow(/paths\[0\]\.id/);
    expect(withOpt({ paths: [{ id: "a", path: "/a" }, { id: "a", path: "/b" }] })).toThrow(/Duplicate path query id "a"/);
    expect(withOpt({ paths: [{ id: "a", path: "rel" }] })).toThrow(/absolute POSIX path/);
    expect(withOpt({ remoteProbe: null })).toThrow(/remoteProbe must be an object/);
    expect(withProbe({ host: "" })).toThrow(/remoteProbe\.host/);
    expect(withProbe({ connected: "yes" })).toThrow(/remoteProbe\.connected must be a boolean/);
    expect(withProbe({ compilers: [] })).toThrow(/remoteProbe\.compilers must be an object/);
    expect(withProbe({ compilers: { rust: {} } })).toThrow(/remoteProbe\.compilers\.rust is not supported/);
    expect(withProbe({ compilers: { c: null } })).toThrow(/remoteProbe\.compilers\.c must be an object/);
    expect(withProbe({ compilers: { c: { path: "", version: "1" } } })).toThrow(/compilers\.c\.path/);
    expect(withProbe({ compilers: { c: { path: "/c", version: "" } } })).toThrow(/compilers\.c\.version/);
    expect(withProbe({ adapters: [] })).toThrow(/remoteProbe\.adapters must be an object/);
    expect(withProbe({ adapters: { bad: {} } })).toThrow(/remoteProbe\.adapters\.bad is not supported/);
    expect(withProbe({ adapters: { languageServer: null } })).toThrow(/languageServer must be an object/);
    expect(withProbe({ adapters: { debugAdapter: { path: "" } } })).toThrow(/debugAdapter\.path/);
    expect(withProbe({ adapters: { debugAdapter: { path: "/d", version: "" } } })).toThrow(/debugAdapter\.version/);
    expect(withOpt({ executionApproval: null })).toThrow(/executionApproval must be an object/);
    expect(withOpt({ executionApproval: { targetHost: "", approved: true } })).toThrow(/executionApproval\.targetHost/);
    expect(withOpt({ executionApproval: { targetHost: "devbox", approved: "yes" } })).toThrow(/executionApproval\.approved must be a boolean/);
    expect(withOpt({ operations: "x" })).toThrow(/operations must be an array of 1 to 200/);
    expect(withOpt({ operations: [] })).toThrow(/operations must be an array of 1 to 200/);
    expect(withOpt({ operations: Array(201).fill({ id: "a", kind: "cmake-configure", workingDirectory: "/a", command: "c" }) })).toThrow(/operations must be an array of 1 to 200/);
    expect(withOp(null)).toThrow(/operations\[0\] must be an object/);
    expect(() => evaluateSshDevRoots({ ...valid(), operations: [valid().operations[0], valid().operations[0]] })).toThrow(/Duplicate operation id "configure"/);
    expect(withOp({ id: "", kind: "cmake-configure", workingDirectory: "/a", command: "c" })).toThrow(/operations\[0\]\.id/);
    expect(withOp({ id: "a", kind: "bad", workingDirectory: "/a", command: "c" })).toThrow(/operations\[0\]\.kind must be/);
    expect(withOp({ id: "a", kind: "cmake-configure", workingDirectory: "rel", command: "c" })).toThrow(/absolute POSIX path/);
    expect(withOp({ id: "a", kind: "cmake-configure", workingDirectory: "/a", host: "", command: "c" })).toThrow(/operations\[0\]\.host/);
    expect(withOp({ id: "a", kind: "cmake-configure", workingDirectory: "/a", command: "" })).toThrow(/operations\[0\]\.command/);
    expect(withOp({ id: "a", kind: "cmake-configure", workingDirectory: "/a", command: "c", args: "x" })).toThrow(/args must be an array of up to 1000 strings/);
    expect(withOp({ id: "a", kind: "cmake-configure", workingDirectory: "/a", command: "c", args: Array(1001).fill("x") })).toThrow(/args must be an array of up to 1000 strings/);
    expect(withOp({ id: "a", kind: "cmake-configure", workingDirectory: "/a", command: "c", args: [1] })).toThrow(/args\[0\] must be a string up to 2000 characters/);
    expect(withOpt({ builds: null })).toThrow(/builds must be an object/);
    expect(withOpt({ builds: { local: null, remote: remoteBuild } })).toThrow(/builds\.local must be an object/);
    expect(withOpt({ builds: { local: localBuild, remote: null } })).toThrow(/builds\.remote must be an object/);
    expect(withBuild("local", { sourceRevision: "" })).toThrow(/record\.sourceRevision/);
    expect(withBuild("remote", { platform: "bsd" })).toThrow(/record\.platform must be linux, macos or windows/);
    expect(withBuild("remote", { cmakeCache: [] })).toThrow(/record\.cmakeCache must be an object/);
    expect(withOpt({ referenceResults: "x" })).toThrow(/referenceResults must be an array of 1 to 100/);
    expect(withOpt({ referenceResults: [] })).toThrow(/referenceResults must be an array of 1 to 100/);
    expect(withOpt({ referenceResults: Array(101).fill({}) })).toThrow(/referenceResults must be an array of 1 to 100/);
    expect(withRef(null)).toThrow(/referenceResults\[0\] must be an object/);
    expect(withRef({ id: "a", name: "n", local: { value: 1, unit: "mm" }, remote: { value: 1, unit: "mm" }, tolerance: { absolute: 1 } })).not.toThrow();
    const dupRef = evaluateSshDevRoots as unknown as (o: unknown) => unknown;
    expect(() => dupRef({ ...valid(), referenceResults: [valid().referenceResults[0], valid().referenceResults[0]] })).toThrow(/Duplicate reference result id "tip"/);
    expect(withRef({ id: "", name: "n", local: { value: 1, unit: "mm" }, remote: { value: 1, unit: "mm" }, tolerance: { absolute: 1 } })).toThrow(/referenceResults\[0\]\.id/);
    expect(withRef({ id: "r", name: "", local: { value: 1, unit: "mm" }, remote: { value: 1, unit: "mm" }, tolerance: { absolute: 1 } })).toThrow(/referenceResults\[0\]\.name/);
    expect(withRef({ id: "r", name: "n", local: null, remote: { value: 1, unit: "mm" }, tolerance: { absolute: 1 } })).toThrow(/local must be an object/);
    expect(withRef({ id: "r", name: "n", local: { value: 1, unit: "mm" }, remote: null, tolerance: { absolute: 1 } })).toThrow(/remote must be an object/);
    expect(withRef({ id: "r", name: "n", local: { value: "x", unit: "mm" }, remote: { value: 1, unit: "mm" }, tolerance: { absolute: 1 } })).toThrow(/local\.value must be a finite number/);
    expect(withRef({ id: "r", name: "n", local: { value: 1, unit: "" }, remote: { value: 1, unit: "mm" }, tolerance: { absolute: 1 } })).toThrow(/local\.unit/);
    expect(withRef({ id: "r", name: "n", local: { value: 1, unit: "mm" }, remote: { value: 1, unit: "" }, tolerance: { absolute: 1 } })).toThrow(/remote\.unit/);
    expect(withRef({ id: "r", name: "n", local: { value: 1, unit: "mm" }, remote: { value: 1, unit: "mm" }, tolerance: null })).toThrow(/tolerance must be an object/);
    expect(withRef({ id: "r", name: "n", local: { value: 1, unit: "mm" }, remote: { value: 1, unit: "mm" }, tolerance: {} })).toThrow(/must declare absolute and\/or relativePercent/);
    expect(withRef({ id: "r", name: "n", local: { value: 1, unit: "mm" }, remote: { value: 1, unit: "mm" }, tolerance: { absolute: -1 } })).toThrow(/must be non-negative/);
    expect(withRef({ id: "r", name: "n", local: { value: 1, unit: "mm" }, remote: { value: 1, unit: "mm" }, tolerance: { relativePercent: -1 } })).toThrow(/must be non-negative/);
    expect(withRef({ id: "r", name: "n", local: { value: null, unit: "mm" }, remote: { value: 1, unit: "mm" }, tolerance: { absolute: 1 } })).not.toThrow();

    expect(withOpt({ interruption: null })).toThrow(/interruption must be an object/);
    const baseIntr = {
      attempt: { id: "b1", kind: "cmake-build", host: "devbox", command: "cmake --build ." },
      reconnected: true, observed: [],
    };
    expect(withInterruption({ ...baseIntr, attempt: null })).toThrow(/interruption\.attempt must be an object/);
    const withAttempt = (patch: Record<string, unknown>): (() => unknown) => withInterruption({ ...baseIntr, attempt: { ...baseIntr.attempt, ...patch } });
    expect(withAttempt({ id: "" })).toThrow(/interruption\.attempt\.id/);
    expect(withAttempt({ kind: "bad" })).toThrow(/interruption\.attempt\.kind must be cmake-configure or cmake-build/);
    expect(withAttempt({ host: "" })).toThrow(/interruption\.attempt\.host/);
    expect(withAttempt({ pid: 0 })).toThrow(/interruption\.attempt\.pid must be a positive integer/);
    expect(withAttempt({ command: "" })).toThrow(/interruption\.attempt\.command/);
    expect(withAttempt({ startedAt: "" })).toThrow(/interruption\.attempt\.startedAt/);
    expect(withInterruption({ ...baseIntr, reconnected: "yes" })).toThrow(/interruption\.reconnected must be a boolean/);
    expect(withInterruption({ ...baseIntr, observed: "x" })).toThrow(/interruption\.observed must be an array of up to 500 entries/);
    expect(withInterruption({ ...baseIntr, observed: Array(501).fill({ pid: 1, host: "h", command: "c", alive: true }) })).toThrow(/interruption\.observed must be an array of up to 500 entries/);
    expect(withInterruption({ ...baseIntr, observed: [null] })).toThrow(/interruption\.observed\[0\] must be an object/);
    const obs = { pid: 1, host: "h", command: "c", alive: true };
    const withObs = (patch: Record<string, unknown>): (() => unknown) => withInterruption({ ...baseIntr, observed: [{ ...obs, ...patch }] });
    expect(withObs({ pid: 0 })).toThrow(/interruption\.observed\[0\]\.pid must be a positive integer/);
    expect(withObs({ host: "" })).toThrow(/interruption\.observed\[0\]\.host/);
    expect(withObs({ command: "" })).toThrow(/interruption\.observed\[0\]\.command/);
    expect(withObs({ alive: "yes" })).toThrow(/interruption\.observed\[0\]\.alive must be a boolean/);
    expect(withObs({ startedAt: "" })).toThrow(/interruption\.observed\[0\]\.startedAt/);
    expect(withInterruption({ ...baseIntr, buildOutput: "x" })).toThrow(/interruption\.buildOutput must be an object/);
    expect(withInterruption({ ...baseIntr, buildOutput: { present: "yes", succeeded: true } })).toThrow(/buildOutput\.present must be a boolean/);
    expect(withInterruption({ ...baseIntr, buildOutput: { present: true, succeeded: "yes" } })).toThrow(/buildOutput\.succeeded must be a boolean/);
    expect(withInterruption({ ...baseIntr, buildOutput: { present: true, succeeded: true, path: "" } })).toThrow(/buildOutput\.path/);
    expect(withInterruption({ ...baseIntr, observed: [], buildOutput: { present: false, succeeded: false, path: "/out" } })).not.toThrow();

    const tool = sshDevRootsTool();
    expect(tool.name).toBe("app__plan_ssh_dev_roots");
    expect(tool.description).toMatch(/Never connects, builds, probes, executes or retries anything/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; summary: { operations: number } };
    expect(output.status).toBe("ready");
    expect(output.summary.operations).toBe(4);
  });
});
