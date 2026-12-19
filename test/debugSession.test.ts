import { describe, expect, it } from "vitest";
import {
  evaluateDebugSession,
  debugSessionTool,
  type DebugSessionOptions,
} from "../app/main/services/workflows/debugSession";

function baseOptions(): DebugSessionOptions {
  return {
    sessionId: "debug-1",
    attach: { method: "local-attach", userApproved: true, host: "127.0.0.1", port: 5678 },
    process: {
      owner: "user-owned", driverPid: 100, python: "/usr/bin/python3", script: "solve.py",
      nativePid: 200, nativeLoaded: true, nativeModulePath: "/opt/kratos/libKratos.so",
      nativeBuildId: "build-abc", symbolsPath: "/opt/kratos/libKratos.so.debug", symbolsDigest: "sha256:deadbeef",
    },
    expected: { modulePath: "/opt/kratos/libKratos.so", buildId: "build-abc", symbolsDigest: "sha256:deadbeef" },
    breakpoints: [
      { id: "py-line", adapter: "debugpy", file: "driver.py", line: 3, sourceRevision: "rev-a" },
      { id: "cpp-line", adapter: "lldb", file: "native.cpp", line: 2 },
      { id: "cpp-fn", adapter: "lldb", kind: "function", function: "Kratos::Solve" },
      { id: "cpp-pending", adapter: "lldb", kind: "pending-library", function: "Kratos::Assembly", library: "libKratos.so" },
    ],
    sources: [
      {
        file: "driver.py", beforeRevision: "rev-a", afterRevision: "rev-b",
        beforeText: "a\nb\nc\nd", afterText: "x\na\nb\nc\nd",
      },
    ],
    stops: [
      {
        sequence: 1, process: "python-driver", pid: 100, thread: "MainThread",
        frames: [
          { function: "solve", file: "solve.py", line: 10, language: "python" },
          { function: "Kratos::Solve", module: "/opt/kratos/libKratos.so", buildId: "build-abc", address: "0x1000", language: "cpp", nativeFrameId: "f-1" },
        ],
      },
      {
        sequence: 2, process: "native-extension", pid: 200, thread: "MainThread",
        frames: [
          { function: "Kratos::Assembly", module: "/opt/kratos/libKratos.so", buildId: "build-abc", address: "0x2000", language: "cpp" },
          { function: "Kratos::Solve", module: "/opt/kratos/libKratos.so", buildId: "build-abc", address: "0x1000", language: "cpp", nativeFrameId: "f-1" },
        ],
      },
    ],
    expressions: [{ expression: "u[0]", language: "python", userApproved: true }],
    detach: { requested: true, userApproved: true, killOnDetach: false },
  };
}

describe("Python/native debug session planner", () => {
  it("plans user-approved local attach, verifies symbol identity, maps breakpoints, shares native frames, gates expressions and detaches without killing", () => {
    const report = evaluateDebugSession(baseOptions());
    expect(report.version).toBe(1);
    expect(report.sessionId).toBe("debug-1");
    expect(report.attachPlan).toEqual({
      method: "local-attach", host: "127.0.0.1", port: 5678, targetOwner: "user-owned",
      driverPid: 100, nativePid: 200, python: "/usr/bin/python3", script: "solve.py",
      requiresUserApproval: true, userApproved: true, readyForUserApproval: true,
      attached: false, executed: false,
      note: "User approved local attach; attach remains a user-controlled action and was not executed by this planner.",
    });
    expect(report.symbolCheck).toEqual({
      expected: { modulePath: "/opt/kratos/libKratos.so", buildId: "build-abc", symbolsDigest: "sha256:deadbeef" },
      observed: {
        nativeLoaded: true, modulePath: "/opt/kratos/libKratos.so", buildId: "build-abc",
        symbolsPath: "/opt/kratos/libKratos.so.debug", symbolsDigest: "sha256:deadbeef",
      },
      state: "verified", matched: true, modulePathMatches: true, buildIdMatches: true, symbolsDigestMatches: true, issues: [],
    });
    expect(report.breakpoints).toHaveLength(4);
    const [pyLine, cppLine, cppFn, cppPending] = report.breakpoints;
    expect(pyLine).toMatchObject({
      id: "py-line", adapter: "debugpy", kind: "line", file: "driver.py", originalLine: 3, newLine: 4,
      function: null, library: null, symbol: null, moved: true, pendingLibrary: false, pendingReason: null,
      readyToSet: true, resolved: false, status: "moved", issues: [],
      sourceMapping: {
        available: true, file: "driver.py", beforeRevision: "rev-a", afterRevision: "rev-b",
        oldLine: 3, newLine: 4, moved: true, changed: false, deleted: false, oldText: "c", newText: "c",
        sourceRevisionMatchesBefore: true, reason: null,
      },
    });
    expect(cppLine).toMatchObject({
      id: "cpp-line", adapter: "lldb", kind: "line", file: "native.cpp", originalLine: 2, newLine: 2,
      function: null, library: null, symbol: null, moved: false, pendingLibrary: false, pendingReason: null,
      readyToSet: true, resolved: false, status: "ready", issues: [],
    });
    expect(cppLine.sourceMapping).toMatchObject({
      available: false, file: "native.cpp", beforeRevision: null, afterRevision: null, oldLine: 2, newLine: 2,
      moved: false, changed: null, deleted: null, oldText: null, newText: null, sourceRevisionMatchesBefore: null,
      reason: 'No before/after source snapshot supplied for "native.cpp"; line mapping not performed.',
    });
    expect(cppFn).toMatchObject({
      id: "cpp-fn", adapter: "lldb", kind: "function", file: null, originalLine: null, newLine: null,
      function: "Kratos::Solve", library: null, symbol: "Kratos::Solve", sourceMapping: null,
      moved: false, pendingLibrary: false, pendingReason: null, readyToSet: true, resolved: false, status: "ready", issues: [],
    });
    expect(cppPending).toMatchObject({
      id: "cpp-pending", adapter: "lldb", kind: "pending-library", file: null, originalLine: null, newLine: null,
      function: "Kratos::Assembly", library: "libKratos.so", symbol: "Kratos::Assembly", sourceMapping: null,
      moved: false, pendingLibrary: false, pendingReason: null, readyToSet: true, resolved: false, status: "ready", issues: [],
    });
    expect(report.stops).not.toBeNull();
    expect(report.stops!.ordered).toEqual([
      { sequence: 1, process: "python-driver", pid: 100, thread: "MainThread", frameCount: 2 },
      { sequence: 2, process: "native-extension", pid: 200, thread: "MainThread", frameCount: 2 },
    ]);
    expect(report.stops!.firstProcess).toBe("python-driver");
    expect(report.stops!.driverFirst).toBe(true);
    expect(report.stops!.driverStopSequences).toEqual([1]);
    expect(report.stops!.nativeStopSequences).toEqual([2]);
    expect(report.stops!.nativeStoppedAfterDriver).toBe(true);
    expect(report.stops!.issues).toEqual([]);
    expect(report.stops!.sharedFrames).toEqual([
      {
        key: "id:f-1", function: "Kratos::Solve", module: "/opt/kratos/libKratos.so", buildId: "build-abc",
        address: "0x1000", nativeFrameId: "f-1", driverStopSequence: 1, nativeStopSequence: 2,
        explanation: 'Explicit shared native stack frame "Kratos::Solve" in module "/opt/kratos/libKratos.so" (buildId "build-abc") at address 0x1000 [frame f-1]: debugpy reports it at Python-driver stop #1 and LLDB reports the same loaded frame at bound-process stop #2; both debuggers observe one loaded library frame, not duplicate copies.',
      },
    ]);
    expect(report.expressions).toEqual([
      {
        expression: "u[0]", language: "python", requiresUserApproval: true, userApproved: true,
        allowed: true, evaluated: false, state: "awaiting-user-execution",
        reason: "Expression evaluation is under user control and was not executed by this planner.",
      },
    ]);
    expect(report.detachPlan).toEqual({
      requested: true, userApproved: true, requiresUserApproval: true, readyToDetach: true,
      processOwner: "user-owned", target: { driverPid: 100, nativePid: 200 },
      killOnDetachRequested: false, wouldKillUserOwnedProcess: false, killProcess: false, executed: false,
      note: "Detach leaves the user-owned process running; the planner never kills or attaches to processes.",
      issues: [],
    });
    expect(report.summary).toEqual({
      breakpoints: 4, readyBreakpoints: 4, movedBreakpoints: 1, pendingLibraryBreakpoints: 0, deletedBreakpoints: 0,
      expressions: 1, approvedExpressions: 1, sharedFrameCount: 1, stopCount: 2, blockerCount: 0,
    });
    expect(report.status).toBe("ready");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executed).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe('Debug session "debug-1" (user-owned, python driver pid 100, native pid 200): attach local-attach to 127.0.0.1:5678 userApproved=true; symbol identity verified (module path true, buildId true, symbols digest true); 4 breakpoint(s) (4 ready, 1 moved, 0 pending-library, 0 deleted); 1 shared frame(s); status ready.');
    expect(report.findings).toContain('Attach plan: target owner user-owned, driver pid 100, native pid 200, python "/usr/bin/python3", script "solve.py", host "127.0.0.1", port 5678; requiresUserApproval=true, userApproved=true, attached=false, executed=false. User approved local attach; attach remains a user-controlled action and was not executed by this planner.');
    expect(report.findings).toContain('Source edit moved breakpoint "py-line" in "driver.py" from line 3 to line 4 (before "rev-a" -> after "rev-b").');
    expect(report.findings).toContain('Stops: #1:python-driver@pid100, #2:native-extension@pid200; driverFirst=true, nativeStoppedAfterDriver=true, sharedFrames=1.');
    expect(report.findings).toContain('Shared frame: ' + report.stops!.sharedFrames[0].explanation);
    expect(report.findings).toContain('Expression (python) "u[0]": userApproved=true, allowed=true, evaluated=false, state awaiting-user-execution. Expression evaluation is under user control and was not executed by this planner.');
    expect(report.findings).toContain('Detach plan: requested=true, userApproved=true, readyToDetach=true, processOwner=user-owned, target driver pid 100 / native pid 200, killOnDetachRequested=false, wouldKillUserOwnedProcess=false, killProcess=false, executed=false. Detach leaves the user-owned process running; the planner never kills or attaches to processes.');
    expect(report.findings).toContain("Read-only plan: attach, breakpoint setting, expression evaluation, detach and process control remain user actions; nothing was attached, resolved, evaluated, detached or killed (requiresReview=true, applied=false, executed=false, executionAllowed=false).");
    expect(report.formula).toMatch(/Local attach requires method/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied values/);
    expect(report.exclusions.join(" ")).toMatch(/No debugpy\/LLDB adapter handshake/);
  });

  it("flags symbol mismatch, deleted/out-of-range lines, pending and mismatched native breakpoints, stop ordering/pid problems, unapproved expressions and killing user-owned detach", () => {
    const options = baseOptions();
    options.attach.userApproved = false;
    options.process = {
      ...options.process, nativeLoaded: true, nativeModulePath: "/old/libKratos.so", nativeBuildId: "old-build", symbolsDigest: "sha256:old",
    };
    options.expected = { modulePath: "/opt/kratos/libKratos.so", buildId: "build-abc", symbolsDigest: "sha256:deadbeef" };
    options.breakpoints = [
      { id: "deleted", adapter: "debugpy", file: "driver.py", line: 2, sourceRevision: "rev-old" },
      { id: "outside", adapter: "debugpy", file: "driver.py", line: 99 },
      { id: "other-lib", adapter: "lldb", kind: "pending-library", function: "Kratos::Assembly", library: "libOther.so" },
      { id: "fn-mismatch", adapter: "lldb", kind: "function", function: "Kratos::Solve" },
    ];
    options.sources = [
      {
        file: "driver.py", beforeRevision: "rev-a", afterRevision: "rev-b",
        beforeText: "a\nb\nc", afterText: "a\nc",
      },
    ];
    options.stops = [
      {
        sequence: 1, process: "native-extension", pid: 200,
        frames: [{ function: "Kratos::Assembly", module: "/old/libKratos.so", buildId: "old-build", address: "0x2000", language: "cpp" }],
      },
      {
        sequence: 2, process: "python-driver", pid: 999,
        frames: [{ function: "solve", file: "solve.py", line: 10, language: "python" }],
      },
    ];
    options.expressions = [{ expression: "u[0] + 1", language: "cpp", userApproved: false }];
    options.detach = { requested: true, userApproved: false, killOnDetach: true };

    const report = evaluateDebugSession(options);
    expect(report.symbolCheck.state).toBe("mismatch");
    expect(report.symbolCheck.matched).toBe(false);
    expect(report.symbolCheck.modulePathMatches).toBe(false);
    expect(report.symbolCheck.buildIdMatches).toBe(false);
    expect(report.symbolCheck.symbolsDigestMatches).toBe(false);
    expect(report.symbolCheck.issues).toEqual([
      'Native symbols digest "sha256:old" does not match expected "sha256:deadbeef".',
      'Loaded module path "/old/libKratos.so" does not match expected "/opt/kratos/libKratos.so".',
      'Loaded module buildId "old-build" does not match expected "build-abc".',
    ]);
    const [deleted, outside, otherLib, fnMismatch] = report.breakpoints;
    expect(deleted).toMatchObject({
      id: "deleted", originalLine: 2, newLine: 2, moved: true, status: "conflict", readyToSet: false, issues: ["Breakpoint line 2 was deleted in the source edit; re-anchor the breakpoint."],
    });
    expect(deleted.sourceMapping).toEqual({
      available: true, file: "driver.py", beforeRevision: "rev-a", afterRevision: "rev-b",
      oldLine: 2, newLine: 2, moved: true, changed: false, deleted: true, oldText: "b", newText: "",
      sourceRevisionMatchesBefore: false, reason: "Line was deleted in the after source snapshot.",
    });
    expect(outside).toMatchObject({
      id: "outside", originalLine: 99, newLine: null, moved: false, status: "conflict", readyToSet: false,
      issues: ['Breakpoint line 99 is outside the source snapshot "driver.py" (3 line(s)).'],
    });
    expect(outside.sourceMapping).toEqual({
      available: false, file: "driver.py", beforeRevision: "rev-a", afterRevision: "rev-b",
      oldLine: 99, newLine: null, moved: false, changed: null, deleted: null, oldText: null, newText: null,
      sourceRevisionMatchesBefore: null, reason: 'Line 99 is outside source snapshot "driver.py".',
    });
    expect(otherLib).toMatchObject({
      id: "other-lib", adapter: "lldb", kind: "pending-library", pendingLibrary: true, readyToSet: true, status: "pending-library", issues: [],
      pendingReason: 'Loaded module "libKratos.so" does not match requested library "libOther.so"; pending library breakpoint awaits that library.',
    });
    expect(fnMismatch).toMatchObject({
      id: "fn-mismatch", status: "conflict", readyToSet: false, issues: [
        'Symbol identity mismatch for native breakpoint "fn-mismatch": Native symbols digest "sha256:old" does not match expected "sha256:deadbeef". Loaded module path "/old/libKratos.so" does not match expected "/opt/kratos/libKratos.so". Loaded module buildId "old-build" does not match expected "build-abc".',
      ],
    });
    expect(report.stops!.ordered).toEqual([
      { sequence: 1, process: "native-extension", pid: 200, thread: null, frameCount: 1 },
      { sequence: 2, process: "python-driver", pid: 999, thread: null, frameCount: 1 },
    ]);
    expect(report.stops!.firstProcess).toBe("native-extension");
    expect(report.stops!.driverFirst).toBe(false);
    expect(report.stops!.driverStopSequences).toEqual([2]);
    expect(report.stops!.nativeStopSequences).toEqual([1]);
    expect(report.stops!.nativeStoppedAfterDriver).toBe(false);
    expect(report.stops!.sharedFrames).toEqual([]);
    expect(report.stops!.issues).toEqual([
      "First stop is in native-extension; stop first in the Python driver before the bound native process.",
      "Bound native process stop was not recorded after the Python driver stop.",
      "Stop sequence 2 reports pid 999 for python-driver, expected 100.",
    ]);
    expect(report.expressions).toEqual([
      {
        expression: "u[0] + 1", language: "cpp", requiresUserApproval: true, userApproved: false,
        allowed: false, evaluated: false, state: "awaiting-user-approval",
        reason: "Expression evaluation awaits explicit user approval before any debugger evaluates it.",
      },
    ]);
    expect(report.detachPlan).toMatchObject({
      requested: true, userApproved: false, readyToDetach: false, killOnDetachRequested: true,
      wouldKillUserOwnedProcess: false, killProcess: false, executed: false,
      issues: ["Detach must not kill a user-owned process; killOnDetach is refused for owner user-owned."],
    });
    expect(report.summary).toEqual({
      breakpoints: 4, readyBreakpoints: 1, movedBreakpoints: 1, pendingLibraryBreakpoints: 1, deletedBreakpoints: 1,
      expressions: 1, approvedExpressions: 0, sharedFrameCount: 0, stopCount: 2, blockerCount: 7,
    });
    expect(report.status).toBe("conflicts");
    expect(report.findings).toContain('Attach note: Local attach awaits explicit user approval.');
    expect(report.findings).toContain('Symbol check: Loaded module path "/old/libKratos.so" does not match expected "/opt/kratos/libKratos.so".');
    expect(report.findings).toContain('Source edit removed breakpoint "deleted" line 2 ("b") in "driver.py"; re-anchor required.');
    expect(report.findings).toContain('Pending library breakpoint "other-lib": Loaded module "libKratos.so" does not match requested library "libOther.so"; pending library breakpoint awaits that library.');
    expect(report.findings).toContain('Stop issue: First stop is in native-extension; stop first in the Python driver before the bound native process.');
    expect(report.findings).toContain('Expression (cpp) "u[0] + 1": userApproved=false, allowed=false, evaluated=false, state awaiting-user-approval. Expression evaluation awaits explicit user approval before any debugger evaluates it.');
    expect(report.findings).toContain('Detach issue: Detach must not kill a user-owned process; killOnDetach is refused for owner user-owned.');
    expect(report.blockers).toContain('Detach: Detach must not kill a user-owned process; killOnDetach is refused for owner user-owned.');
    expect(report.blockers).toContain('Breakpoint "fn-mismatch": ' + fnMismatch.issues[0]);
  });

  it("reports awaiting-library-load with pending native breakpoints and awaiting-user-control with unapproved attach/expressions, and uses shared frame keys", () => {
    const pending = baseOptions();
    pending.attach.userApproved = true;
    pending.process = { ...pending.process, nativeLoaded: false };
    pending.expected = { modulePath: "/opt/kratos/libKratos.so", buildId: "build-abc" };
    pending.breakpoints = [
      { id: "load-pending", adapter: "lldb", kind: "pending-library", function: "Kratos::Assembly", library: "libKratos.so" },
    ];
    pending.sources = [];
    pending.stops = undefined;
    pending.expressions = [];
    pending.detach = undefined;
    const pendingReport = evaluateDebugSession(pending);
    expect(pendingReport.symbolCheck).toMatchObject({
      state: "pending-load", matched: false, modulePathMatches: null, buildIdMatches: null, symbolsDigestMatches: null,
      issues: ['Native extension library is not loaded yet; symbol identity verification for "/opt/kratos/libKratos.so" is pending.'],
    });
    expect(pendingReport.breakpoints[0]).toMatchObject({
      id: "load-pending", pendingLibrary: true, readyToSet: true, status: "pending-library", issues: [],
      pendingReason: 'Native extension is not loaded yet; LLDB pending library breakpoint for "libKratos.so" awaits load.',
    });
    expect(pendingReport.status).toBe("awaiting-library-load");
    expect(pendingReport.blockers).toEqual([]);
    expect(pendingReport.stops).toBeNull();
    expect(pendingReport.detachPlan).toBeNull();
    expect(pendingReport.summary).toEqual({
      breakpoints: 1, readyBreakpoints: 1, movedBreakpoints: 0, pendingLibraryBreakpoints: 1, deletedBreakpoints: 0,
      expressions: 0, approvedExpressions: 0, sharedFrameCount: 0, stopCount: 0, blockerCount: 0,
    });

    const control = baseOptions();
    control.attach.userApproved = false;
    control.breakpoints = [];
    control.sources = [];
    control.stops = [
      {
        sequence: 1, process: "python-driver", pid: 100,
        frames: [{ function: "solve", language: "python" }],
      },
      {
        sequence: 2, process: "native-extension", pid: 200,
        frames: [
          { function: "Kratos::Solve", module: "/opt/kratos/libKratos.so", buildId: "build-abc", address: "0x1000", language: "cpp" },
        ],
      },
      {
        sequence: 3, process: "python-driver", pid: 100,
        frames: [
          { function: "Kratos::Solve", module: "/opt/kratos/libKratos.so", buildId: "build-abc", address: "0x1000", language: "cpp" },
        ],
      },
    ];
    control.expressions = [{ expression: "x", language: "python", userApproved: false }];
    control.detach = undefined;
    const controlReport = evaluateDebugSession(control);
    expect(controlReport.status).toBe("awaiting-user-control");
    expect(controlReport.blockers).toEqual([]);
    expect(controlReport.stops!.sharedFrames).toHaveLength(1);
    expect(controlReport.stops!.sharedFrames[0]).toMatchObject({
      key: "frame:/opt/kratos/libKratos.so\u0000build-abc\u0000Kratos::Solve\u00000x1000",
      module: "/opt/kratos/libKratos.so", buildId: "build-abc", address: "0x1000", nativeFrameId: null,
      driverStopSequence: 3, nativeStopSequence: 2,
    });
    expect(controlReport.stops!.nativeStoppedAfterDriver).toBe(true);

    const withDigestPending = baseOptions();
    withDigestPending.process = { ...withDigestPending.process, nativeLoaded: false, symbolsDigest: undefined };
    const digestPending = evaluateDebugSession(withDigestPending);
    expect(digestPending.symbolCheck.symbolsDigestMatches).toBe(false);
    expect(digestPending.symbolCheck.issues).toContain('Native symbols digest "sha256:deadbeef" cannot be checked until the extension loads.');
    expect(digestPending.blockers.some(issue => issue.includes('Native symbols digest'))).toBe(false);

    const lldbLineMismatch = baseOptions();
    lldbLineMismatch.process = { ...lldbLineMismatch.process, nativeBuildId: "other" };
    lldbLineMismatch.breakpoints = [{ id: "line", adapter: "lldb", file: "native.cpp", line: 1 }];
    lldbLineMismatch.sources = [];
    lldbLineMismatch.stops = undefined;
    lldbLineMismatch.expressions = [];
    lldbLineMismatch.detach = undefined;
    const lineMismatchReport = evaluateDebugSession(lldbLineMismatch);
    expect(lineMismatchReport.breakpoints[0].status).toBe("conflict");
    expect(lineMismatchReport.breakpoints[0].issues[0]).toMatch(/Symbol identity mismatch for native breakpoint "line"/);

    const pendingFunction = baseOptions();
    pendingFunction.process = { ...pendingFunction.process, nativeLoaded: false };
    pendingFunction.expected = { modulePath: "/opt/kratos/libKratos.so", buildId: "build-abc" };
    pendingFunction.breakpoints = [{ id: "fn", adapter: "lldb", kind: "function", function: "Kratos::Solve" }];
    pendingFunction.sources = [];
    pendingFunction.stops = undefined;
    pendingFunction.expressions = [];
    pendingFunction.detach = undefined;
    const pendingFnReport = evaluateDebugSession(pendingFunction);
    expect(pendingFnReport.breakpoints[0].status).toBe("conflict");
    expect(pendingFnReport.breakpoints[0].issues).toEqual(['Native module is not loaded yet; native breakpoint "fn" cannot be resolved.']);
  });

  it("validates arguments, breakpoint shapes, source snapshots, stops/frames, expressions, detach and exposes the read-class tool", async () => {
    const valid = (): DebugSessionOptions => baseOptions();
    const withOpt = (patch: Record<string, unknown>): (() => unknown) => () => evaluateDebugSession({ ...valid(), ...patch } as never);
    const withBp = (bp: unknown): (() => unknown) => () => evaluateDebugSession({ ...valid(), breakpoints: [bp] } as never);
    const withSource = (source: unknown): (() => unknown) => () => evaluateDebugSession({ ...valid(), sources: [source] } as never);
    const withStop = (stop: unknown): (() => unknown) => () => evaluateDebugSession({ ...valid(), stops: [stop] } as never);
    const withExpression = (expression: unknown): (() => unknown) => () => evaluateDebugSession({ ...valid(), expressions: [expression] } as never);

    expect(() => evaluateDebugSession(null as never)).toThrow(/must be an object/);
    expect(() => evaluateDebugSession({ ...valid(), sessionId: "" })).toThrow(/sessionId/);
    expect(withOpt({ attach: null })).toThrow(/attach must be an object/);
    expect(withOpt({ attach: { method: "ssh", userApproved: true, host: "h" } })).toThrow(/attach\.method must be "local-attach"/);
    expect(withOpt({ attach: { method: "local-attach", userApproved: "yes", host: "h" } })).toThrow(/attach\.userApproved must be a boolean/);
    expect(withOpt({ attach: { method: "local-attach", userApproved: true, host: "" } })).toThrow(/attach\.host/);
    expect(withOpt({ attach: { method: "local-attach", userApproved: true, host: "h", port: 0 } })).toThrow(/attach\.port must be a positive integer/);
    expect(withOpt({ process: null })).toThrow(/process must be an object/);
    expect(withOpt({ process: { ...valid().process, owner: "other" } })).toThrow(/process\.owner must be/);
    expect(withOpt({ process: { ...valid().process, driverPid: 0 } })).toThrow(/process\.driverPid must be a positive integer/);
    expect(withOpt({ process: { ...valid().process, python: "" } })).toThrow(/process\.python/);
    expect(withOpt({ process: { ...valid().process, script: "" } })).toThrow(/process\.script/);
    expect(withOpt({ process: { ...valid().process, nativePid: 0 } })).toThrow(/process\.nativePid/);
    expect(withOpt({ process: { ...valid().process, nativeLoaded: "yes" } })).toThrow(/process\.nativeLoaded must be a boolean/);
    expect(withOpt({ process: { ...valid().process, nativeModulePath: "" } })).toThrow(/process\.nativeModulePath/);
    expect(withOpt({ process: { ...valid().process, nativeBuildId: "" } })).toThrow(/process\.nativeBuildId/);
    expect(withOpt({ process: { ...valid().process, symbolsPath: "" } })).toThrow(/process\.symbolsPath/);
    expect(withOpt({ process: { ...valid().process, symbolsDigest: "" } })).toThrow(/process\.symbolsDigest/);
    expect(withOpt({ expected: null })).toThrow(/expected must be an object/);
    expect(withOpt({ expected: { modulePath: "", buildId: "b" } })).toThrow(/expected\.modulePath/);
    expect(withOpt({ expected: { modulePath: "m", buildId: "" } })).toThrow(/expected\.buildId/);
    expect(withOpt({ expected: { modulePath: "m", buildId: "b", symbolsDigest: "" } })).toThrow(/expected\.symbolsDigest/);
    expect(withOpt({ breakpoints: "x" })).toThrow(/breakpoints must be an array/);
    expect(withOpt({ breakpoints: Array(201).fill({ id: "a", adapter: "debugpy", file: "f", line: 1 }) })).toThrow(/breakpoints must be an array/);
    expect(withBp(null)).toThrow(/breakpoints\[0\] must be an object/);
    expect(withBp({ id: "", adapter: "debugpy" })).toThrow(/breakpoints\[0\]\.id/);
    expect(() => evaluateDebugSession({ ...valid(), breakpoints: [valid().breakpoints[0], valid().breakpoints[0]] })).toThrow(/Duplicate breakpoint id "py-line"/);
    expect(withBp({ id: "b", adapter: "gdb" })).toThrow(/breakpoints\[0\]\.adapter must be debugpy or lldb/);
    expect(withBp({ id: "b", adapter: "debugpy", kind: "line", file: "f", line: 0 })).toThrow(/breakpoints\[0\]\.line must be a positive integer/);
    expect(withBp({ id: "b", adapter: "debugpy", kind: "function", file: "f", line: 1 })).toThrow(/debugpy breakpoint kind must be line/);
    expect(withBp({ id: "b", adapter: "debugpy", kind: "line", line: 1 })).toThrow(/debugpy line breakpoint requires file and line/);
    expect(withBp({ id: "b", adapter: "debugpy", kind: "line", file: "f", line: 1, function: "fn" })).toThrow(/debugpy breakpoint must not declare function or library/);
    expect(withBp({ id: "b", adapter: "lldb", kind: "line", line: 2 })).toThrow(/lldb line breakpoint requires file and line/);
    expect(withBp({ id: "b", adapter: "lldb", kind: "function" })).toThrow(/lldb function breakpoint requires function/);
    expect(withBp({ id: "b", adapter: "lldb", kind: "pending-library", function: "f" })).toThrow(/lldb pending-library breakpoint requires function and library/);
    expect(withBp({ id: "b", adapter: "lldb", kind: "bad" })).toThrow(/breakpoints\[0\]\.kind must be line, function or pending-library/);
    expect(withBp({ id: "b", adapter: "lldb" })).toThrow(/lldb breakpoint requires line\/file, function or pending-library details/);
    expect(withOpt({ sources: "x" })).toThrow(/sources must be an array/);
    expect(withOpt({ sources: Array(201).fill({}) })).toThrow(/sources must be an array/);
    expect(withSource(null)).toThrow(/sources\[0\] must be an object/);
    expect(() => evaluateDebugSession({ ...valid(), sources: [valid().sources![0], valid().sources![0]] })).toThrow(/Duplicate source snapshot file "driver.py"/);
    expect(withSource({ file: "f", beforeRevision: "a", afterRevision: "b", beforeText: 1, afterText: "" })).toThrow(/beforeText must be a string/);
    expect(withSource({ file: "f", beforeRevision: "a", afterRevision: "b", beforeText: "x".repeat(2_000_001), afterText: "" })).toThrow(/beforeText is limited to 2000000 characters/);
    expect(withSource({ file: "f", beforeRevision: "a", afterRevision: "b", beforeText: "", afterText: 1 })).toThrow(/afterText must be a string/);
    expect(withSource({ file: "f", beforeRevision: "a", afterRevision: "b", beforeText: "", afterText: "x".repeat(2_000_001) })).toThrow(/afterText is limited to 2000000 characters/);
    expect(withOpt({ stops: "x" })).toThrow(/stops must be an array of 1 to 100/);
    expect(withOpt({ stops: [] })).toThrow(/stops must be an array of 1 to 100/);
    expect(withStop(null)).toThrow(/stops\[0\] must be an object/);
    expect(() => evaluateDebugSession({ ...valid(), stops: [valid().stops![0], valid().stops![0]] })).toThrow(/Duplicate stop sequence 1/);
    expect(withStop({ ...valid().stops![0], sequence: 0 })).toThrow(/stops\[0\]\.sequence/);
    expect(withStop({ ...valid().stops![0], process: "bad" })).toThrow(/stops\[0\]\.process must be python-driver or native-extension/);
    expect(withStop({ ...valid().stops![0], pid: 0 })).toThrow(/stops\[0\]\.pid/);
    expect(withStop({ ...valid().stops![0], frames: "x" })).toThrow(/frames must be an array of 1 to 2000/);
    expect(withStop({ ...valid().stops![0], frames: [] })).toThrow(/frames must be an array of 1 to 2000/);
    expect(withStop({ ...valid().stops![0], frames: [null] })).toThrow(/frames\[0\] must be an object/);
    expect(withStop({ ...valid().stops![0], frames: [{ function: "f", language: "rust" }] })).toThrow(/language must be python or cpp/);
    expect(withStop({ ...valid().stops![0], frames: [{ function: "", language: "python" }] })).toThrow(/function/);
    expect(withStop({ ...valid().stops![0], frames: [{ function: "f", language: "python", line: 0 }] })).toThrow(/line must be a positive integer/);
    expect(withOpt({ expressions: "x" })).toThrow(/expressions must be an array/);
    expect(withOpt({ expressions: Array(201).fill({}) })).toThrow(/expressions must be an array/);
    expect(withExpression(null)).toThrow(/expressions\[0\] must be an object/);
    expect(withExpression({ expression: "", language: "python", userApproved: true })).toThrow(/expressions\[0\]\.expression/);
    expect(withExpression({ expression: "x", language: "rust", userApproved: true })).toThrow(/language must be python or cpp/);
    expect(withExpression({ expression: "x", language: "python", userApproved: "yes" })).toThrow(/userApproved must be a boolean/);
    expect(withOpt({ detach: null })).toThrow(/detach must be an object/);
    expect(withOpt({ detach: { requested: "yes", userApproved: true } })).toThrow(/detach\.requested must be a boolean/);
    expect(withOpt({ detach: { requested: true, userApproved: "yes" } })).toThrow(/detach\.userApproved must be a boolean/);
    expect(withOpt({ detach: { requested: true, userApproved: true, killOnDetach: "yes" } })).toThrow(/detach\.killOnDetach must be a boolean/);

    const tool = debugSessionTool();
    expect(tool.name).toBe("app__plan_debug_session");
    expect(tool.description).toMatch(/Never attaches, launches debuggers, sets breakpoints, evaluates expressions, detaches or kills processes/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; summary: { breakpoints: number } };
    expect(output.status).toBe("ready");
    expect(output.summary.breakpoints).toBe(4);
  });
});
