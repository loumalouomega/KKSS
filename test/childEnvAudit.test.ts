import { describe, expect, it } from "vitest";
import {
  evaluateChildEnv,
  childEnvAuditTool,
  type ChildEnvOptions,
} from "../app/main/services/workflows/childEnvAudit";

const linuxExternal = {
  FOO: "bar", HOME: "/home/test", LANG: "C.UTF-8", PATH: "/usr/bin:/bin",
  SHELL: "/bin/bash", TERM: "xterm", USER: "tester",
};
function linuxParent(): Record<string, string> {
  return {
    APPDIR: "/tmp/.mount_kkssXXXX", APPIMAGE: "/tmp/Kkss.AppImage",
    ELECTRON_NO_ATTACH_CONSOLE: "1", ELECTRON_RUN_AS_NODE: "1",
    LD_LIBRARY_PATH: "/tmp/.mount_kkssXXXX/usr/lib", LD_PRELOAD: "/tmp/preload.so", PYTHONHOME: "/tmp/.mount_kkssXXXX/usr",
    PATH: "/tmp/.mount_kkssXXXX/usr/bin:/usr/bin:/bin",
    HOME: "/home/test", USER: "tester", SHELL: "/bin/bash", TERM: "xterm", LANG: "C.UTF-8", FOO: "bar",
  };
}
function linuxOptions(): ChildEnvOptions {
  return {
    packaged: true, platform: "linux", arch: "x64", parentEnv: linuxParent(),
    launches: [
      { id: "term", kind: "terminal", observation: { probe: "env-u", status: "passed", observedEnv: { ...linuxExternal, SHLVL: "1" } } },
      {
        id: "solve", kind: "localSolve", overrides: { KRATOS_PYTHONPATH: "/opt/kratos" },
        observation: { probe: "live-solve-receipt", status: "passed", liveSolve: true, observedEnv: { ...linuxExternal, KRATOS_PYTHONPATH: "/opt/kratos" } },
      },
      {
        id: "hook", kind: "hook", overrides: { KKSS_HOOK_EVENT: "PreToolUse", KKSS_PROJECT_ROOT: "/project" },
        observation: {
          probe: "recorded-keys", status: "passed",
          observedKeys: ["HOME", "KKSS_HOOK_EVENT", "KKSS_PROJECT_ROOT", "PATH", "SHELL", "TERM", "USER"],
        },
      },
      { id: "node", kind: "nodeMcp", observation: { probe: "recorded-keys", status: "passed", observedEnv: { ...linuxParent(), ELECTRON_RUN_AS_NODE: "1" } } },
    ],
  };
}

describe("child-process environment audit", () => {
  it("computes stripped external/nodeMcp/SDK-minimal environments, verifies observations and live-solve receipt, and plans the packaged self-test record", () => {
    const report = evaluateChildEnv(linuxOptions());
    expect(report.version).toBe(1);
    expect(report.packaged).toBe(true);
    expect(report.platform).toBe("linux");
    expect(report.arch).toBe("x64");
    expect(report.selfTestRecord).toEqual({
      file: "test-results/packaged-env-linux-x64.json", platform: "linux", arch: "x64",
      injectedVars: ["APPDIR", "APPIMAGE", "ELECTRON_NO_ATTACH_CONSOLE", "ELECTRON_RUN_AS_NODE", "LD_LIBRARY_PATH", "LD_PRELOAD", "PYTHONHOME"],
      strippedNames: ["APPDIR", "APPIMAGE", "ELECTRON_NO_ATTACH_CONSOLE", "ELECTRON_RUN_AS_NODE", "LD_LIBRARY_PATH", "LD_PRELOAD", "PYTHONHOME"],
      survivingNames: ["FOO", "HOME", "LANG", "PATH", "SHELL", "TERM", "USER"],
      recommendedProbe: "env-u",
      liveSolveAssertion: "A localSolve launch must be observed with a passed live-solve-receipt (liveSolve=true) and matching expected keys/values; a terminal-shell check alone is insufficient.",
    });
    expect(report.launches).toHaveLength(4);
    const [term, solve, hook, node] = report.launches;
    expect(term).toMatchObject({
      id: "term", kind: "terminal", category: "external-user-program", preservedByDesign: false,
      expectedEnv: linuxExternal,
      strippedFromParent: ["APPDIR", "APPIMAGE", "ELECTRON_NO_ATTACH_CONSOLE", "ELECTRON_RUN_AS_NODE", "LD_LIBRARY_PATH", "LD_PRELOAD", "PYTHONHOME"],
      expectedKeys: ["FOO", "HOME", "LANG", "PATH", "SHELL", "TERM", "USER"],
      overrides: {}, overrideIssues: [], issues: [], passed: true,
      observation: {
        present: true, probe: "env-u", status: "passed", liveSolve: null, valuesChecked: true, keysChecked: true,
        keysMatch: true, envMatch: true, missingExpectedKeys: [], valueMismatches: [], forbiddenPresent: [],
        unexpectedKeys: ["SHLVL"], issues: [],
      },
    });
    expect(term.expectedEnv.PATH).toBe("/usr/bin:/bin");
    expect(term.expectedEnv.LD_LIBRARY_PATH).toBeUndefined();
    expect(term.expectedEnv.APPDIR).toBeUndefined();

    expect(solve).toMatchObject({ id: "solve", kind: "localSolve", category: "external-user-program", passed: true, issues: [] });
    expect(solve.expectedEnv).toEqual({ ...linuxExternal, KRATOS_PYTHONPATH: "/opt/kratos" });
    expect(solve.observation).toMatchObject({ probe: "live-solve-receipt", liveSolve: true, keysMatch: true, envMatch: true, valuesChecked: true });
    expect(hook).toMatchObject({
      id: "hook", kind: "hook", category: "sdk-minimal", preservedByDesign: false, passed: true, issues: [],
      expectedEnv: {
        HOME: "/home/test", PATH: "/usr/bin:/bin", SHELL: "/bin/bash", TERM: "xterm", USER: "tester",
        KKSS_HOOK_EVENT: "PreToolUse", KKSS_PROJECT_ROOT: "/project",
      },
      expectedKeys: ["HOME", "KKSS_HOOK_EVENT", "KKSS_PROJECT_ROOT", "PATH", "SHELL", "TERM", "USER"],
      strippedFromParent: [
        "APPDIR", "APPIMAGE", "ELECTRON_NO_ATTACH_CONSOLE", "ELECTRON_RUN_AS_NODE", "FOO", "LANG",
        "LD_LIBRARY_PATH", "LD_PRELOAD", "PYTHONHOME",
      ],
    });
    expect(hook.observation).toMatchObject({ valuesChecked: false, keysChecked: true, keysMatch: true, envMatch: null, missingExpectedKeys: [], forbiddenPresent: [] });
    expect(node).toMatchObject({
      id: "node", kind: "nodeMcp", category: "node-mcp", preservedByDesign: true, passed: true,
      strippedFromParent: [], issues: [],
      expectedEnv: { ...linuxParent(), ELECTRON_RUN_AS_NODE: "1" },
    });
    expect(node.expectedEnv.APPDIR).toBe("/tmp/.mount_kkssXXXX");
    expect(node.expectedEnv.ELECTRON_RUN_AS_NODE).toBe("1");
    expect(node.observation).toMatchObject({ keysMatch: true, envMatch: true, valuesChecked: true, forbiddenPresent: [], missingExpectedKeys: [] });

    expect(report.summary).toEqual({
      launches: 4, passed: 4, failed: 0, liveSolveChecked: true, localSolveLaunchCount: 1,
      windowsProbeStrategy: "env-u-or-node-launch", passedLaunchIds: ["term", "solve", "hook", "node"], failedLaunchIds: [],
    });
    expect(report.status).toBe("verified");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe("Child-process environment audit (linux/x64, packaged=true): 4 launch(es), 4 passed, 0 failed; liveSolveChecked=true, localSolve launches=1; status verified. Windows-safe probe strategy: env-u-or-node-launch.");
    expect(report.findings[1]).toBe('Package self-test record plan: file "test-results/packaged-env-linux-x64.json", recommendedProbe "env-u", injectedVars [APPDIR, APPIMAGE, ELECTRON_NO_ATTACH_CONSOLE, ELECTRON_RUN_AS_NODE, LD_LIBRARY_PATH, LD_PRELOAD, PYTHONHOME], strippedNames [APPDIR, APPIMAGE, ELECTRON_NO_ATTACH_CONSOLE, ELECTRON_RUN_AS_NODE, LD_LIBRARY_PATH, LD_PRELOAD, PYTHONHOME], survivingNames [FOO, HOME, LANG, PATH, SHELL, TERM, USER].');
    expect(report.findings).toContain('Launch "term" (terminal, external-user-program): passed; expected keys [FOO, HOME, LANG, PATH, SHELL, TERM, USER], stripped from parent [APPDIR, APPIMAGE, ELECTRON_NO_ATTACH_CONSOLE, ELECTRON_RUN_AS_NODE, LD_LIBRARY_PATH, LD_PRELOAD, PYTHONHOME], overrides [none], observation probe=env-u status=passed liveSolve=none keysMatch=true envMatch=true missingExpectedKeys=[none] forbiddenPresent=[none] valueMismatches=0 unexpectedKeys=[SHLVL].');
    expect(report.findings).toContain("Read-only audit: no process, shell, solver, MCP server, installer or vendor CLI was launched; expected environments are computed from the supplied parent environment and recorded observations are verified as declarations (requiresReview=true, applied=false, executionAllowed=false).");
    expect(report.formula).toMatch(/parentEnv is copied per launch kind/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied snapshots/);
    expect(report.exclusions.join(" ")).toMatch(/No actual child process launch/);
  });

  it("handles Windows node-launch probes, semicolon PATH stripping and rejects Windows env-u, missing/mismatched keys, forbidden variables, unsafe overrides and missing live-solve assertions", () => {
    const parent: Record<string, string> = {
      APPDIR: "C:\\app", ELECTRON_RUN_AS_NODE: "1", LD_LIBRARY_PATH: "C:\\app\\lib", PYTHONHOME: "C:\\app\\py",
      PATH: "C:\\app\\bin;C:\\Windows\\System32", USERPROFILE: "C:\\Users\\test", USERNAME: "tester", APPDATA: "C:\\Users\\test\\AppData\\Roaming",
      TEMP: "C:\\Temp", SYSTEMROOT: "C:\\Windows", PROCESSOR_ARCHITECTURE: "AMD64", HOMEDRIVE: "C:", HOMEPATH: "\\Users\\test", LOCALAPPDATA: "C:\\Users\\test\\AppData\\Local", SYSTEMDRIVE: "C:",
    };
    const expectedExternal = {
      PATH: "C:\\Windows\\System32", USERPROFILE: "C:\\Users\\test", USERNAME: "tester", APPDATA: "C:\\Users\\test\\AppData\\Roaming",
      TEMP: "C:\\Temp", SYSTEMROOT: "C:\\Windows", PROCESSOR_ARCHITECTURE: "AMD64", HOMEDRIVE: "C:", HOMEPATH: "\\Users\\test", LOCALAPPDATA: "C:\\Users\\test\\AppData\\Local", SYSTEMDRIVE: "C:",
    };
    const options: ChildEnvOptions = {
      packaged: true, platform: "windows", arch: "arm64", parentEnv: parent,
      launches: [
        { id: "win-term", kind: "terminal", observation: { probe: "node-launch", status: "passed", observedKeys: Object.keys(expectedExternal) } },
        { id: "win-solve", kind: "localSolve", observation: { probe: "live-solve-receipt", status: "passed", liveSolve: true, observedEnv: expectedExternal } },
      ],
    };
    const report = evaluateChildEnv(options);
    expect(report.status).toBe("verified");
    expect(report.selfTestRecord.file).toBe("test-results/packaged-env-windows-arm64.json");
    expect(report.selfTestRecord.recommendedProbe).toBe("node-launch");
    expect(report.launches[0].expectedEnv.PATH).toBe("C:\\Windows\\System32");
    expect(report.launches[0].expectedEnv.APPDIR).toBeUndefined();
    expect(report.summary.windowsProbeStrategy).toBe("node-launch-or-recorded-keys");
    expect(report.summary.liveSolveChecked).toBe(true);

    const broken = evaluateChildEnv({
      packaged: true, platform: "windows", parentEnv: parent,
      launches: [
        {
          id: "win-env-u", kind: "terminal",
          overrides: { LD_LIBRARY_PATH: "/bad" },
          observation: {
            probe: "env-u", status: "failed",
            observedEnv: { ...expectedExternal, PATH: "C:\\app\\bin;C:\\Windows\\System32", APPDIR: "C:\\app", PYTHONHOME: "C:\\app\\py" },
          },
        },
        {
          id: "shell-only-solve", kind: "localSolve",
          observation: { probe: "env-u", status: "passed", liveSolve: false, observedKeys: ["PATH"] },
        },
        { id: "node-bad", kind: "nodeMcp", overrides: { ELECTRON_RUN_AS_NODE: "0" }, observation: { probe: "recorded-keys", status: "missing" } },
        { id: "hook-bad", kind: "hook", overrides: { ELECTRON_RUN_AS_NODE: "1" }, observation: { probe: "node-launch", status: "passed", observedKeys: [] } },
        { id: "no-observation", kind: "terminal" },
      ],
    });
    expect(broken.status).toBe("gaps");
    expect(broken.summary).toMatchObject({ launches: 5, passed: 0, failed: 5, liveSolveChecked: false, localSolveLaunchCount: 1 });
    const envU = broken.launches[0];
    expect(envU.overrideIssues).toEqual(['Overrides reintroduce stripped variable "LD_LIBRARY_PATH" for external-user-program launch.']);
    expect(envU.observation.missingExpectedKeys).toEqual(["LD_LIBRARY_PATH"]);
    expect(envU.observation.forbiddenPresent).toEqual(["APPDIR", "PYTHONHOME"]);
    expect(envU.observation.valueMismatches).toEqual([{ key: "PATH", expected: "C:\\Windows\\System32", observed: "C:\\app\\bin;C:\\Windows\\System32" }]);
    expect(envU.observation.keysMatch).toBe(false);
    expect(envU.observation.envMatch).toBe(false);
    expect(envU.observation.issues).toEqual([
      'Observation status is "failed" not passed.',
      "Windows has no POSIX env -u; assert absence with a node-launch probe or recorded observedKeys instead.",
      'Observed environment is missing expected key(s): LD_LIBRARY_PATH.',
      'Stripped variable(s) still present in observed environment: APPDIR, PYTHONHOME.',
      'Observed value for "PATH" ("C:\\app\\bin;C:\\Windows\\System32") differs from expected ("C:\\Windows\\System32").',
    ]);
    expect(envU.issues).toEqual([...envU.overrideIssues, ...envU.observation.issues]);
    const solve = broken.launches[1];
    expect(solve.observation.issues).toEqual([
      "Windows has no POSIX env -u; assert absence with a node-launch probe or recorded observedKeys instead.",
      "Live solve environment was not asserted; a terminal-shell check is insufficient for localSolve.",
      'localSolve observation must use probe "live-solve-receipt".',
      "Observed environment is missing expected key(s): " + solve.expectedKeys.filter(key => key !== "PATH").sort().join(", ") + ".",
    ]);
    expect(broken.launches[2].overrideIssues).toEqual(['nodeMcp override sets ELECTRON_RUN_AS_NODE to "0" instead of "1".']);
    expect(broken.launches[2].observation.issues).toEqual(['Observation status is "missing" not passed.', 'Observation has neither observedEnv nor observedKeys; cannot verify.']);
    expect(broken.launches[3].overrideIssues).toEqual(['Overrides reintroduce stripped variable "ELECTRON_RUN_AS_NODE" for sdk-minimal launch.']);
    expect(broken.launches[3].observation.missingExpectedKeys.length).toBeGreaterThan(0);
    expect(broken.launches[4].observation.issues).toEqual(['No recorded observation for launch "no-observation"; expected environment is planned only.']);
    expect(broken.blockers[0]).toBe('win-env-u: Overrides reintroduce stripped variable "LD_LIBRARY_PATH" for external-user-program launch.');
    expect(broken.findings).toContain('Blocker: shell-only-solve: Live solve environment was not asserted; a terminal-shell check is insufficient for localSolve.');

    const noSolve = evaluateChildEnv({
      packaged: false, platform: "linux",
      parentEnv: { HOME: "/home/test", PATH: "/usr/bin", ELECTRON_RUN_AS_NODE: "1", LD_LIBRARY_PATH: "/dev/lib", APPDIR: "/dev/app" },
      launches: [{ id: "dev-term", kind: "terminal", observation: { probe: "env-u", status: "passed", observedEnv: { HOME: "/home/test", PATH: "/usr/bin", LD_LIBRARY_PATH: "/dev/lib", APPDIR: "/dev/app" } } }],
    });
    expect(noSolve.status).toBe("gaps");
    expect(noSolve.launches[0].passed).toBe(true);
    expect(noSolve.launches[0].expectedEnv).toEqual({ HOME: "/home/test", PATH: "/usr/bin", LD_LIBRARY_PATH: "/dev/lib", APPDIR: "/dev/app" });
    expect(noSolve.launches[0].strippedFromParent).toEqual(["ELECTRON_RUN_AS_NODE"]);
    expect(noSolve.blockers).toEqual(["No localSolve launch recorded; the audit must assert the environment handed to a live solve, not only a terminal shell."]);
    expect(noSolve.selfTestRecord.recommendedProbe).toBe("env-u");
    expect(noSolve.selfTestRecord.injectedVars).toEqual(["APPDIR", "ELECTRON_RUN_AS_NODE", "LD_LIBRARY_PATH"]);
    expect(noSolve.findings).toContain('Launch "dev-term" (terminal, external-user-program): passed; expected keys [APPDIR, HOME, LD_LIBRARY_PATH, PATH], stripped from parent [ELECTRON_RUN_AS_NODE], overrides [none], observation probe=env-u status=passed liveSolve=none keysMatch=true envMatch=true missingExpectedKeys=[none] forbiddenPresent=[none] valueMismatches=0 unexpectedKeys=[none].');
  });

  it("validates arguments, parentEnv/overrides/launches/observations and exposes the read-class tool", async () => {
    const valid = (): ChildEnvOptions => linuxOptions();
    const launch = linuxOptions().launches[0];
    const withLaunch = (overrides: Record<string, unknown>): (() => unknown) => () => evaluateChildEnv({ ...valid(), launches: [{ ...launch, ...overrides } as never] });
    const withObs = (overrides: Record<string, unknown>): (() => unknown) => () => evaluateChildEnv({ ...valid(), launches: [{ ...launch, observation: { ...(launch.observation as Record<string, unknown>), ...overrides } } as never] });

    expect(() => evaluateChildEnv(null as never)).toThrow(/must be an object/);
    expect(() => evaluateChildEnv({ ...valid(), packaged: "yes" as never })).toThrow(/packaged must be a boolean/);
    expect(() => evaluateChildEnv({ ...valid(), platform: "bsd" as never })).toThrow(/platform must be linux, windows or macos/);
    expect(() => evaluateChildEnv({ ...valid(), arch: "" })).toThrow(/arch/);
    expect(() => evaluateChildEnv({ ...valid(), parentEnv: [] as never })).toThrow(/parentEnv must be an object/);
    expect(() => evaluateChildEnv({ ...valid(), parentEnv: { "": "x" } })).toThrow(/invalid environment variable name/);
    expect(() => evaluateChildEnv({ ...valid(), parentEnv: { "BAD=NAME": "x" } })).not.toThrow();
    expect(() => evaluateChildEnv({ ...valid(), parentEnv: { A: 1 } as never })).toThrow(/parentEnv\.A must be a string/);
    expect(() => evaluateChildEnv({ ...valid(), parentEnv: { A: "x".repeat(100_001) } })).toThrow(/up to 100000 characters/);
    expect(() => evaluateChildEnv({ ...valid(), parentEnv: Object.fromEntries(Array.from({ length: 2001 }, (_v, i) => [`K${i}`, "x"])) })).toThrow(/limited to 2000 environment variables/);
    expect(() => evaluateChildEnv({ ...valid(), launches: [] })).toThrow(/launches must be an array/);
    expect(() => evaluateChildEnv({ ...valid(), launches: Array(51).fill(launch) as never })).toThrow(/launches must be an array/);
    expect(() => evaluateChildEnv({ ...valid(), launches: [null] as never })).toThrow(/launches\[0\] must be an object/);
    expect(withLaunch({ id: "" })).toThrow(/launches\[0\]\.id/);
    expect(() => evaluateChildEnv({ ...valid(), launches: [launch, launch] })).toThrow(/Duplicate launch id "term"/);
    expect(withLaunch({ kind: "bad" })).toThrow(/launches\[0\]\.kind must be one of/);
    expect(withLaunch({ overrides: [] })).toThrow(/launches\[0\]\.overrides must be an object/);
    expect(withLaunch({ overrides: { A: 1 } })).toThrow(/overrides\.A must be a string/);
    expect(withLaunch({ observation: null })).not.toThrow();
    expect(withLaunch({ observation: "yes" })).toThrow(/launches\[0\]\.observation must be an object/);
    expect(withObs({ probe: "bad" })).toThrow(/observation\.probe must be/);
    expect(withObs({ status: "bad" })).toThrow(/observation\.status must be/);
    expect(withObs({ liveSolve: "yes" })).toThrow(/observation\.liveSolve must be a boolean/);
    expect(withObs({ observedEnv: [] })).toThrow(/observedEnv must be an object/);
    expect(withObs({ observedEnv: { A: 1 } })).toThrow(/observedEnv\.A must be a string/);
    expect(withObs({ observedKeys: "x" })).toThrow(/observedKeys must be an array/);
    expect(withObs({ observedKeys: [""] })).toThrow(/observedKeys\[0\]/);
    expect(withObs({ observedKeys: ["A", "A"] })).not.toThrow();

    const tool = childEnvAuditTool();
    expect(tool.name).toBe("app__run_child_env_audit");
    expect(tool.description).toMatch(/Never spawns processes, runs solvers or writes files/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; summary: { passed: number } };
    expect(output.status).toBe("verified");
    expect(output.summary.passed).toBe(4);
  });
});
