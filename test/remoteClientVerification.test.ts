import { describe, expect, it } from "vitest";
import {
  evaluateRemoteClientVerification,
  remoteClientVerificationTool,
  type RemoteClientFlows,
  type RemoteClientPlatform,
  type RemoteClientVerificationOptions,
} from "../app/main/services/workflows/remoteClientVerification";

const allFlows = (overrides: Partial<RemoteClientFlows> = {}): RemoteClientFlows => ({
  openFile: true,
  saveFile: true,
  remoteShell: true,
  queuedSolve: true,
  checksumVerified: true,
  cancel: true,
  ...overrides,
});

function sshdRecord(overrides: Partial<RemoteClientVerificationOptions["sshd"]> = {}): RemoteClientVerificationOptions["sshd"] {
  return {
    live: true,
    kind: "native",
    host: "127.0.0.1",
    loopback: true,
    flows: allFlows(),
    ...overrides,
  };
}

function clientRecord(
  platform: RemoteClientPlatform,
  overrides: Partial<RemoteClientVerificationOptions["clients"][number]> = {}
): RemoteClientVerificationOptions["clients"][number] {
  return {
    id: `${platform}-live`,
    platform,
    native: true,
    live: true,
    flows: allFlows(),
    ...overrides,
  };
}

function baseOptions(): RemoteClientVerificationOptions {
  return {
    sshd: sshdRecord(),
    clients: [clientRecord("windows"), clientRecord("macos")],
    connectionSharing: {
      windows: { supported: false, batchRelyOnSharing: false },
      macos: { supported: true, batchRelyOnSharing: true },
    },
    scope: { portForwardingRemoteUi: false, remoteWasmKernels: false },
  };
}

describe("remote guided-workflow client acceptance audit", () => {
  it("verifies native live Windows and macOS clients with a live loopback sshd and all flows, reporting detailed evidence", () => {
    const report = evaluateRemoteClientVerification(baseOptions());
    expect(Object.keys(report)).toEqual([
      "version",
      "sshd",
      "clients",
      "connectionSharing",
      "scope",
      "summary",
      "status",
      "blockers",
      "requiresReview",
      "applied",
      "executionAllowed",
      "findings",
      "formula",
      "assumptions",
      "exclusions",
    ]);
    expect(report.version).toBe(1);
    expect(report.sshd).toEqual({
      live: true,
      kind: "native",
      host: "127.0.0.1",
      loopback: true,
      flows: allFlows(),
      flowsPassed: true,
      passed: true,
      issues: [],
    });
    expect(report.clients).toEqual({
      requiredPlatforms: ["windows", "macos"],
      records: [
        {
          id: "windows-live",
          platform: "windows",
          required: true,
          native: true,
          live: true,
          flows: allFlows(),
          flowsPassed: true,
          passed: true,
          issues: [],
        },
        {
          id: "macos-live",
          platform: "macos",
          required: true,
          native: true,
          live: true,
          flows: allFlows(),
          flowsPassed: true,
          passed: true,
          issues: [],
        },
      ],
      missingPlatforms: [],
      optionalPlatforms: [],
      passed: true,
      issues: [],
    });
    expect(report.connectionSharing).toEqual({
      requiredPlatforms: ["windows", "macos"],
      records: [
        { platform: "windows", required: true, supported: false, batchRelyOnSharing: false, passed: true, issues: [] },
        { platform: "macos", required: true, supported: true, batchRelyOnSharing: true, passed: true, issues: [] },
      ],
      missingPlatforms: [],
      passed: true,
      issues: [],
    });
    expect(report.scope).toEqual({
      portForwardingRemoteUi: false,
      remoteWasmKernels: false,
      passed: true,
      issues: [],
    });
    expect(report.summary).toEqual({
      requiredPlatforms: 2,
      clientRecords: 2,
      clientsPassed: 2,
      clientsFailed: 0,
      missingPlatforms: 0,
      optionalClientRecords: 0,
      sshdPassed: true,
      loopbackSshd: true,
      connectionSharingRecords: 2,
      connectionSharingMissing: 0,
      connectionSharingPassed: true,
      scopePassed: true,
      blockers: 0,
    });
    expect(report.status).toBe("verified");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toContain("Remote guided-workflow client acceptance audit: sshd passed");
    expect(report.findings[0]).toContain("status verified.");
    expect(report.findings).toContain(
      'sshd host "127.0.0.1": passed kind=native live=true loopback=true flows openFile=true, saveFile=true, remoteShell=true, queuedSolve=true, checksumVerified=true, cancel=true.'
    );
    expect(report.findings).toContain(
      'Loopback note: sshd host "127.0.0.1" is loopback (loopback=true); loopback is informational and not a blocker, but a non-loopback real sshd is preferred for closing Windows/macOS client acceptance.'
    );
    expect(report.findings).toContain(
      "Windows OpenSSH implements no connection sharing; the Windows record confirms supported=false and batch calls do not rely on connection sharing (batchRelyOnSharing=false)."
    );
    expect(report.findings).toContain(
      "Read-only audit: no ssh connection, remote command, remote shell, solver run or remote file operation was opened, executed or modified (requiresReview=true, applied=false, executionAllowed=false)."
    );
    expect(report.formula).toMatch(/Required platforms default to \[windows, macos\]/);
    expect(report.formula).toMatch(/Windows OpenSSH implements no connection sharing and batch calls do not rely on it/);
    expect(report.assumptions.length).toBeGreaterThan(0);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied records/);
    expect(report.exclusions.length).toBeGreaterThan(0);
    expect(report.exclusions.join(" ")).toMatch(/No actual sshd/);
  });

  it("flags mocked/non-live sshd or clients, failed flows/checksum/cancel, missing required platforms and reports optional platform records", () => {
    const report = evaluateRemoteClientVerification({
      sshd: sshdRecord({
        live: false,
        kind: "mocked",
        flows: allFlows({ saveFile: false, checksumVerified: false, cancel: false }),
      }),
      clients: [
        clientRecord("windows", {
          native: false,
          live: false,
          flows: allFlows({
            openFile: false,
            saveFile: false,
            remoteShell: false,
            queuedSolve: false,
            checksumVerified: false,
            cancel: false,
          }),
        }),
        clientRecord("linux", { id: "linux-optional" }),
      ],
      connectionSharing: {
        windows: { supported: false, batchRelyOnSharing: false },
      },
      scope: { portForwardingRemoteUi: false, remoteWasmKernels: false },
    });
    expect(report.status).toBe("gaps");
    expect(report.sshd.passed).toBe(false);
    expect(report.sshd.flowsPassed).toBe(false);
    expect(report.sshd.issues).toEqual([
      'sshd record kind is "mocked" not "native" (only a real native sshd satisfies remote client acceptance).',
      "sshd record did not record a live run (mocked/stand-in coverage does not close the remote-client gap).",
      "Remote file save/write-back flow (saveFile) was not verified (saveFile=false).",
      "Downloaded solve output checksum verification (checksumVerified) was not verified (checksumVerified=false).",
      "Cancellation receipt cancelled check (cancel) was not verified (cancel=false).",
    ]);
    expect(report.clients.missingPlatforms).toEqual(["macos"]);
    expect(report.clients.optionalPlatforms).toEqual(["linux"]);
    expect(report.clients.passed).toBe(false);
    const windowsAudit = report.clients.records[0];
    expect(windowsAudit.required).toBe(true);
    expect(windowsAudit.passed).toBe(false);
    expect(windowsAudit.flowsPassed).toBe(false);
    expect(windowsAudit.issues).toHaveLength(8);
    expect(windowsAudit.issues).toContain(
      "Client record did not use a native client (native=false); a live run on the target operating system is required."
    );
    expect(windowsAudit.issues).toContain(
      "Client record did not record a live run (live=false); mocked or static coverage does not close the client gap."
    );
    expect(windowsAudit.issues).toContain("Remote file open/staging flow (openFile) was not verified (openFile=false).");
    expect(windowsAudit.issues).toContain(
      "Interactive remote shell flow with tty (remoteShell) was not verified (remoteShell=false)."
    );
    expect(windowsAudit.issues).toContain(
      "Queued remote solve with downloaded outputs flow (queuedSolve) was not verified (queuedSolve=false)."
    );
    expect(report.clients.records[1]).toMatchObject({
      id: "linux-optional",
      platform: "linux",
      required: false,
      passed: true,
      issues: [],
    });
    expect(report.blockers).toHaveLength(15);
    expect(report.blockers).toContain(
      'sshd: sshd record kind is "mocked" not "native" (only a real native sshd satisfies remote client acceptance).'
    );
    expect(report.blockers).toContain(
      "client windows: Interactive remote shell flow with tty (remoteShell) was not verified (remoteShell=false)."
    );
    expect(report.blockers).toContain(
      "client windows: Downloaded solve output checksum verification (checksumVerified) was not verified (checksumVerified=false)."
    );
    expect(report.blockers).toContain(
      "client windows: Cancellation receipt cancelled check (cancel) was not verified (cancel=false)."
    );
    expect(report.blockers).toContain(
      'client macos: No client verification record was supplied for required platform "macos".'
    );
    expect(report.blockers).toContain(
      'connectionSharing macos: No connection-sharing record was supplied for required platform "macos".'
    );
    expect(report.summary).toMatchObject({
      requiredPlatforms: 2,
      clientRecords: 2,
      clientsPassed: 1,
      clientsFailed: 1,
      missingPlatforms: 1,
      optionalClientRecords: 1,
      sshdPassed: false,
      connectionSharingRecords: 1,
      connectionSharingMissing: 1,
      connectionSharingPassed: false,
      scopePassed: true,
      blockers: 15,
    });
    expect(
      report.findings.some(finding =>
        finding.startsWith(
          'Informational: client record "linux-optional" is for non-required platform "linux" and does not satisfy required platforms [windows, macos].'
        )
      )
    ).toBe(true);
    expect(report.findings).toContain('Missing required client platform "macos": no client verification record was supplied.');
    expect(report.findings).toContain('Blocker: client macos: No client verification record was supplied for required platform "macos".');
  });

  it("enforces Windows OpenSSH connection-sharing limits and general unsupported-sharing batch reliance, including missing sharing records", () => {
    const claims = evaluateRemoteClientVerification({
      ...baseOptions(),
      connectionSharing: {
        windows: { supported: true, batchRelyOnSharing: true },
        macos: { supported: false, batchRelyOnSharing: true },
      },
    });
    expect(claims.status).toBe("gaps");
    expect(claims.connectionSharing.passed).toBe(false);
    expect(claims.connectionSharing.records[0]).toEqual({
      platform: "windows",
      required: true,
      supported: true,
      batchRelyOnSharing: true,
      passed: false,
      issues: [
        "Windows OpenSSH implements no connection sharing (ControlMaster/Multiplexing unsupported); supported must be false on windows.",
        "Windows OpenSSH implements no connection sharing; batch calls must not rely on connection sharing (batchRelyOnSharing must be false on windows).",
      ],
    });
    expect(claims.connectionSharing.records[1]).toEqual({
      platform: "macos",
      required: true,
      supported: false,
      batchRelyOnSharing: true,
      passed: false,
      issues: [
        "Batch ssh calls rely on connection sharing (batchRelyOnSharing=true) while support is reported false (supported=false); batch calls must not rely on unsupported connection sharing.",
      ],
    });
    expect(claims.blockers).toEqual([
      "connectionSharing windows: Windows OpenSSH implements no connection sharing (ControlMaster/Multiplexing unsupported); supported must be false on windows.",
      "connectionSharing windows: Windows OpenSSH implements no connection sharing; batch calls must not rely on connection sharing (batchRelyOnSharing must be false on windows).",
      "connectionSharing macos: Batch ssh calls rely on connection sharing (batchRelyOnSharing=true) while support is reported false (supported=false); batch calls must not rely on unsupported connection sharing.",
    ]);
    expect(claims.summary).toMatchObject({
      connectionSharingRecords: 2,
      connectionSharingMissing: 0,
      connectionSharingPassed: false,
      blockers: 3,
    });
    expect(claims.findings).toContain(
      "Windows OpenSSH implements no connection sharing; Windows batch ssh calls must not rely on connection sharing (supported must be false and batchRelyOnSharing must be false)."
    );
    expect(claims.findings).toContain(
      "Issue for connection sharing [windows]: Windows OpenSSH implements no connection sharing; batch calls must not rely on connection sharing (batchRelyOnSharing must be false on windows)."
    );

    const missing = evaluateRemoteClientVerification({
      ...baseOptions(),
      connectionSharing: {
        windows: { supported: false, batchRelyOnSharing: false },
      },
    });
    expect(missing.status).toBe("gaps");
    expect(missing.connectionSharing.missingPlatforms).toEqual(["macos"]);
    expect(missing.connectionSharing.passed).toBe(false);
    expect(missing.blockers).toEqual([
      'connectionSharing macos: No connection-sharing record was supplied for required platform "macos".',
    ]);
    expect(missing.summary).toMatchObject({
      connectionSharingRecords: 1,
      connectionSharingMissing: 1,
      connectionSharingPassed: false,
      blockers: 1,
    });
    expect(missing.findings).toContain('Missing connection-sharing record for required platform "macos".');

    const macOnlyNoSharing = evaluateRemoteClientVerification({
      requiredPlatforms: ["macos"],
      sshd: sshdRecord(),
      clients: [clientRecord("macos")],
      connectionSharing: {
        macos: { supported: false, batchRelyOnSharing: false },
      },
      scope: { portForwardingRemoteUi: false, remoteWasmKernels: false },
    });
    expect(macOnlyNoSharing.status).toBe("verified");
    expect(macOnlyNoSharing.blockers).toEqual([]);
    expect(macOnlyNoSharing.clients.requiredPlatforms).toEqual(["macos"]);
    expect(macOnlyNoSharing.connectionSharing.passed).toBe(true);

    const macOnlySupported = evaluateRemoteClientVerification({
      requiredPlatforms: ["macos"],
      sshd: sshdRecord(),
      clients: [clientRecord("macos")],
      connectionSharing: {
        macos: { supported: true, batchRelyOnSharing: true },
      },
      scope: { portForwardingRemoteUi: false, remoteWasmKernels: false },
    });
    expect(macOnlySupported.status).toBe("verified");
    expect(macOnlySupported.connectionSharing.records[0]).toMatchObject({
      platform: "macos",
      supported: true,
      batchRelyOnSharing: true,
      passed: true,
      issues: [],
    });
  });

  it("blocks claimed out-of-scope capabilities while treating loopback and non-loopback sshd hosts as informational", () => {
    const claimed = evaluateRemoteClientVerification({
      ...baseOptions(),
      scope: { portForwardingRemoteUi: true, remoteWasmKernels: true },
    });
    expect(claimed.status).toBe("gaps");
    expect(claimed.scope).toEqual({
      portForwardingRemoteUi: true,
      remoteWasmKernels: true,
      passed: false,
      issues: [
        "Port-forwarded remote UI is out of scope and must not be claimed (scope.portForwardingRemoteUi=true).",
        "Remote WASM kernel execution is out of scope and must not be claimed (scope.remoteWasmKernels=true).",
      ],
    });
    expect(claimed.blockers).toEqual([
      "scope: Port-forwarded remote UI is out of scope and must not be claimed (scope.portForwardingRemoteUi=true).",
      "scope: Remote WASM kernel execution is out of scope and must not be claimed (scope.remoteWasmKernels=true).",
    ]);
    expect(claimed.summary).toMatchObject({ scopePassed: false, blockers: 2 });
    expect(claimed.findings).toContain(
      "Out-of-scope flags: portForwardingRemoteUi=true, remoteWasmKernels=true; out-of-scope capabilities are claimed and must be withdrawn."
    );

    const loopback = evaluateRemoteClientVerification(baseOptions());
    expect(loopback.status).toBe("verified");
    expect(loopback.blockers).toEqual([]);
    expect(loopback.summary.loopbackSshd).toBe(true);
    expect(loopback.findings.some(finding => finding.startsWith("Loopback note:"))).toBe(true);

    const nonLoopback = evaluateRemoteClientVerification({
      ...baseOptions(),
      sshd: sshdRecord({ host: "ci-remote.example.test", loopback: false }),
    });
    expect(nonLoopback.status).toBe("verified");
    expect(nonLoopback.blockers).toEqual([]);
    expect(nonLoopback.summary.loopbackSshd).toBe(false);
    expect(nonLoopback.findings).toContain(
      'Non-loopback sshd: host "ci-remote.example.test" is not loopback (loopback=false), which is preferred for closing Windows/macOS client acceptance.'
    );
  });

  it("validates arguments, sshd/client/flow/connection-sharing/scope structures and exposes the read-only tool", async () => {
    const valid = baseOptions();
    const withSshd = (value: unknown): (() => unknown) => () =>
      evaluateRemoteClientVerification({ ...valid, sshd: value as never });
    const withSshdOverride = (overrides: Record<string, unknown>): (() => unknown) => () =>
      evaluateRemoteClientVerification({ ...valid, sshd: { ...valid.sshd, ...overrides } as never });
    const withClients = (value: unknown): (() => unknown) => () =>
      evaluateRemoteClientVerification({ ...valid, clients: value as never });
    const withClient = (overrides: Record<string, unknown>): (() => unknown) => () =>
      evaluateRemoteClientVerification({ ...valid, clients: [{ ...valid.clients[0], ...overrides } as never] });
    const withSharing = (value: unknown): (() => unknown) => () =>
      evaluateRemoteClientVerification({ ...valid, connectionSharing: value as never });
    const withScope = (value: unknown): (() => unknown) => () =>
      evaluateRemoteClientVerification({ ...valid, scope: value as never });

    expect(() => evaluateRemoteClientVerification(null as never)).toThrow(/must be an object/);
    expect(() => evaluateRemoteClientVerification({ ...valid, requiredPlatforms: "windows" as never })).toThrow(
      /requiredPlatforms must be an array of 1 to 3 unique platforms/
    );
    expect(() => evaluateRemoteClientVerification({ ...valid, requiredPlatforms: [] })).toThrow(
      /requiredPlatforms must be an array of 1 to 3 unique platforms/
    );
    expect(() => evaluateRemoteClientVerification({ ...valid, requiredPlatforms: ["windows", "windows"] })).toThrow(
      /Duplicate required platform "windows"/
    );
    expect(() => evaluateRemoteClientVerification({ ...valid, requiredPlatforms: ["bsd" as never] })).toThrow(
      /requiredPlatforms\[0\] must be windows, macos or linux/
    );
    expect(() => evaluateRemoteClientVerification({ ...valid, requiredPlatforms: ["windows", "macos", "linux", "windows"] })).toThrow(
      /requiredPlatforms must be an array of 1 to 3 unique platforms/
    );

    expect(withSshd(null)).toThrow(/sshd must be an object/);
    expect(withSshdOverride({ kind: "emulated" })).toThrow(/sshd\.kind must be native, stand-in or mocked/);
    expect(withSshdOverride({ live: "yes" })).toThrow(/sshd\.live must be a boolean/);
    expect(withSshdOverride({ host: "" })).toThrow(/sshd\.host must be a non-empty string/);
    expect(withSshdOverride({ loopback: 1 })).toThrow(/sshd\.loopback must be a boolean/);
    expect(withSshdOverride({ flows: null })).toThrow(/sshd\.flows must be an object/);
    expect(withSshdOverride({ flows: { ...allFlows(), openFile: "yes" } })).toThrow(/sshd\.flows\.openFile must be a boolean/);
    expect(withSshdOverride({ flows: { ...allFlows(), cancel: undefined } })).toThrow(/sshd\.flows\.cancel must be a boolean/);

    expect(withClients("x")).toThrow(/clients must be an array of up to 12 entries/);
    expect(withClients(Array(13).fill(clientRecord("windows")))).toThrow(/clients must be an array of up to 12 entries/);
    expect(withClients([null])).toThrow(/clients\[0\] must be an object/);
    expect(withClients([{ ...clientRecord("windows"), platform: "bsd" }])).toThrow(
      /clients\[0\]\.platform must be windows, macos or linux/
    );
    expect(withClients([clientRecord("windows"), clientRecord("windows")])).toThrow(
      /Duplicate client record for platform "windows"/
    );
    expect(withClient({ id: "" })).toThrow(/clients\[0\]\.id/);
    expect(withClient({ native: "yes" })).toThrow(/clients\[0\]\.native must be a boolean/);
    expect(withClient({ live: 1 })).toThrow(/clients\[0\]\.live must be a boolean/);
    expect(withClient({ flows: null })).toThrow(/clients\[0\]\.flows must be an object/);
    expect(withClient({ flows: { ...allFlows(), cancel: "no" } })).toThrow(/clients\[0\]\.flows\.cancel must be a boolean/);

    expect(withSharing(null)).toThrow(/connectionSharing must be an object/);
    expect(withSharing([])).toThrow(/connectionSharing must be an object/);
    expect(withSharing({ windows: null })).toThrow(/connectionSharing\.windows must be an object/);
    expect(withSharing({ windows: { supported: "no", batchRelyOnSharing: false } })).toThrow(
      /connectionSharing\.windows\.supported must be a boolean/
    );
    expect(withSharing({ macos: { supported: false, batchRelyOnSharing: 1 } })).toThrow(
      /connectionSharing\.macos\.batchRelyOnSharing must be a boolean/
    );
    expect(withSharing({ linux: "x" })).toThrow(/connectionSharing\.linux must be an object/);

    expect(withScope(null)).toThrow(/scope must be an object/);
    expect(withScope({ portForwardingRemoteUi: "no", remoteWasmKernels: false })).toThrow(
      /scope\.portForwardingRemoteUi must be a boolean/
    );
    expect(withScope({ portForwardingRemoteUi: false, remoteWasmKernels: undefined })).toThrow(
      /scope\.remoteWasmKernels must be a boolean/
    );

    const tool = remoteClientVerificationTool();
    expect(tool.name).toBe("app__run_remote_client_acceptance");
    expect(tool.description).toMatch(/Never opens ssh, runs commands or solves, or touches remote files/);
    const schema = tool.inputSchema as { required?: string[] };
    expect(schema.required).toEqual(["sshd", "clients", "connectionSharing", "scope"]);
    const output = (await tool.invoke(valid as unknown as Record<string, unknown>)) as {
      status: string;
      summary: { clientsPassed: number; sshdPassed: boolean };
    };
    expect(output.status).toBe("verified");
    expect(output.summary).toMatchObject({ clientsPassed: 2, sshdPassed: true });
    await expect(tool.invoke({})).rejects.toThrow(/sshd must be an object/);
  });
});
