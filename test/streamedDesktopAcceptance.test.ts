import { describe, expect, it } from "vitest";
import {
  evaluateStreamedDesktopAcceptance,
  REQUIRED_STREAMED_DESKTOP_FLAGS,
  streamedDesktopAcceptanceTool,
  type StreamedDesktopAcceptanceOptions,
  type StreamedDesktopAcceptanceRecordInput,
  type StreamedDesktopArch,
  type StreamedDesktopBackend,
} from "../app/main/services/workflows/streamedDesktopAcceptance";

const REQUIRED_FLAGS = [...REQUIRED_STREAMED_DESKTOP_FLAGS];

function passingRecord(
  backend: StreamedDesktopBackend,
  arch: StreamedDesktopArch,
  overrides: Partial<StreamedDesktopAcceptanceRecordInput> = {},
): StreamedDesktopAcceptanceRecordInput {
  return {
    backend,
    arch,
    native: true,
    live: true,
    secondClientRejected: true,
    firstConnectionPreserved: true,
    reconnectPassed: true,
    cadRenderingPassed: true,
    meshRenderingPassed: true,
    ...(backend === "tigervnc" ? { resizePassed: true } : {}),
    ...overrides,
  };
}

function baseOptions(): StreamedDesktopAcceptanceOptions {
  return {
    records: [
      passingRecord("x11vnc", "amd64"),
      passingRecord("x11vnc", "arm64"),
      passingRecord("tigervnc", "amd64"),
      passingRecord("tigervnc", "arm64"),
    ],
    defaults: { backend: "xvfb", renderer: "swiftshader", verified: true },
    electronFlags: {
      entrypoint: [...REQUIRED_FLAGS],
      // Order is ignored: a reversed requirement list is the same flag set.
      smoke: [...REQUIRED_FLAGS].reverse(),
      e2eShared: [
        REQUIRED_FLAGS[2],
        REQUIRED_FLAGS[0],
        ...REQUIRED_FLAGS.slice(3),
        REQUIRED_FLAGS[1],
      ],
    },
  };
}

describe("streamed-desktop acceptance audit", () => {
  it("verifies the full x11vnc/TigerVNC amd64/arm64 matrix, exclusive sharing, reconnect, rendering, TigerVNC resize, defaults and synchronized Electron flags", () => {
    const report = evaluateStreamedDesktopAcceptance(baseOptions());

    expect(report.version).toBe(1);
    expect(report.backends).toEqual(["x11vnc", "tigervnc"]);
    expect(report.arches).toEqual(["amd64", "arm64"]);
    expect(report.records).toHaveLength(4);
    expect(report.records[0]).toMatchObject({
      backend: "x11vnc",
      arch: "amd64",
      key: "x11vnc/amd64",
      native: true,
      live: true,
      secondClientRejected: true,
      firstConnectionPreserved: true,
      reconnectPassed: true,
      cadRenderingPassed: true,
      meshRenderingPassed: true,
      resizeApplicable: false,
      resizePassed: null,
      duplicate: false,
      issues: [],
      passed: true,
    });
    expect(report.records[2]).toMatchObject({
      backend: "tigervnc",
      arch: "amd64",
      key: "tigervnc/amd64",
      resizeApplicable: true,
      resizePassed: true,
      duplicate: false,
      issues: [],
      passed: true,
    });
    expect(report.matrix).toHaveLength(4);
    expect(report.matrix.map(entry => entry.key)).toEqual([
      "x11vnc/amd64",
      "x11vnc/arm64",
      "tigervnc/amd64",
      "tigervnc/arm64",
    ]);
    for (const entry of report.matrix) {
      expect(entry).toMatchObject({ required: true, recordFound: true, duplicate: false, passed: true, issues: [] });
    }
    expect(report.missingCombos).toEqual([]);
    expect(report.duplicates).toEqual([]);

    expect(report.defaults).toEqual({
      backend: "xvfb",
      renderer: "swiftshader",
      verified: true,
      xvfbDefault: true,
      swiftshaderDefault: true,
      testedDefault: true,
      passed: true,
      issues: [],
    });

    expect(report.electronFlags.required).toEqual(REQUIRED_FLAGS);
    expect(report.electronFlags.entrypoint).toMatchObject({
      flags: REQUIRED_FLAGS,
      uniqueFlags: REQUIRED_FLAGS,
      duplicates: [],
      missing: [],
      extra: [],
      matchesRequired: true,
      issues: [],
    });
    expect(report.electronFlags.smoke.flags).toEqual([...REQUIRED_FLAGS].reverse());
    expect(report.electronFlags.smoke.matchesRequired).toBe(true);
    expect(report.electronFlags.e2eShared.matchesRequired).toBe(true);
    expect(report.electronFlags.consistent).toBe(true);
    expect(report.electronFlags.matchesRequired).toBe(true);
    expect(report.electronFlags.passed).toBe(true);
    expect(report.electronFlags.issues).toEqual([]);

    expect(report.summary).toEqual({
      records: 4,
      expectedCombos: 4,
      matchedCombos: 4,
      passedCombos: 4,
      failedCombos: 0,
      missingCombos: 0,
      duplicateCombos: 0,
      nativeRecords: 4,
      liveRecords: 4,
      backendsVerified: 2,
      archesVerified: 2,
      defaultsPassed: true,
      electronFlagsConsistent: true,
      electronFlagsPassed: true,
      blockerCount: 0,
    });
    expect(report.status).toBe("verified");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);

    expect(report.findings[0]).toBe(
      "Streamed-desktop acceptance audit: 4 record(s); 4/4 required backend/architecture combos passed, 0 failed, 0 missing; defaults passed, Electron flags passed (consistent=true); status verified.",
    );
    expect(report.findings).toContain(
      'Record "tigervnc/amd64": passed native=true live=true secondClientRejected=true firstConnectionPreserved=true reconnectPassed=true cadRenderingPassed=true meshRenderingPassed=true resizeApplicable=true resizePassed=true.',
    );
    expect(report.findings).toContain(
      'Record "x11vnc/amd64": passed native=true live=true secondClientRejected=true firstConnectionPreserved=true reconnectPassed=true cadRenderingPassed=true meshRenderingPassed=true resizeApplicable=false resizePassed=null.',
    );
    expect(report.findings).toContain(
      'Default display: backend="xvfb" (xvfbDefault=true) renderer="swiftshader" (swiftshaderDefault=true) verified=true (testedDefault=true) passed=true.',
    );
    expect(report.findings.some(line => line.startsWith("Electron flags (smoke): [") && line.includes("matchesRequired=true"))).toBe(true);
    expect(report.findings[report.findings.length - 1]).toBe(
      "Read-only audit: no Xvfb, SwiftShader, x11vnc, TigerVNC, Docker session, VNC client or Electron process was started, connected, resized, signalled or inspected (requiresReview=true, applied=false, executionAllowed=false).",
    );
    expect(report.formula).toMatch(/2x2 Cartesian product/);
    expect(report.formula).toMatch(/Nothing is started, connected, resized or inspected/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied records/);
    expect(report.assumptions.join(" ")).toMatch(/x11vnc has no resize requirement/);
    expect(report.exclusions.join(" ")).toMatch(/No actual Docker build\/run/);
    expect(report.exclusions.join(" ")).toMatch(/docker\/entrypoint\.sh/);

    // x11vnc tolerates an explicit null resize field.
    const withNullResize = evaluateStreamedDesktopAcceptance({
      ...baseOptions(),
      records: [
        passingRecord("x11vnc", "amd64", { resizePassed: null }),
        passingRecord("x11vnc", "arm64"),
        passingRecord("tigervnc", "amd64"),
        passingRecord("tigervnc", "arm64"),
      ],
    });
    expect(withNullResize.status).toBe("verified");
    expect(withNullResize.records[0]).toMatchObject({ resizeApplicable: false, resizePassed: null, passed: true });
  });

  it("flags missing required combos and duplicate combos as blockers", () => {
    const missing = evaluateStreamedDesktopAcceptance({
      ...baseOptions(),
      records: [
        passingRecord("x11vnc", "amd64"),
        passingRecord("x11vnc", "arm64"),
        passingRecord("tigervnc", "amd64"),
      ],
    });
    expect(missing.status).toBe("gaps");
    expect(missing.missingCombos).toEqual(["tigervnc/arm64"]);
    expect(missing.matrix[3]).toEqual({
      key: "tigervnc/arm64",
      backend: "tigervnc",
      arch: "arm64",
      required: true,
      recordFound: false,
      duplicate: false,
      passed: false,
      issues: ['No streamed-desktop validation record found for required combo "tigervnc/arm64".'],
    });
    expect(missing.blockers).toEqual([
      'tigervnc/arm64: No streamed-desktop validation record found for required combo "tigervnc/arm64".',
    ]);
    expect(missing.summary).toMatchObject({
      records: 3,
      matchedCombos: 3,
      passedCombos: 3,
      failedCombos: 0,
      missingCombos: 1,
      backendsVerified: 1,
      archesVerified: 1,
      blockerCount: 1,
    });
    expect(missing.findings).toContain(
      'Missing required combo "tigervnc/arm64": No streamed-desktop validation record found for required combo "tigervnc/arm64".',
    );

    const duplicate = evaluateStreamedDesktopAcceptance({
      ...baseOptions(),
      records: [...baseOptions().records, passingRecord("x11vnc", "amd64")],
    });
    expect(duplicate.status).toBe("gaps");
    expect(duplicate.duplicates).toEqual(["x11vnc/amd64"]);
    expect(duplicate.missingCombos).toEqual([]);
    expect(duplicate.blockers).toEqual([
      'Duplicate validation record for required combo "x11vnc/amd64".',
    ]);
    expect(duplicate.matrix[0]).toMatchObject({
      key: "x11vnc/amd64",
      recordFound: true,
      duplicate: true,
      passed: false,
      issues: ['Duplicate validation record for required combo "x11vnc/amd64".'],
    });
    expect(duplicate.records[0]).toMatchObject({
      duplicate: true,
      passed: false,
      issues: ['Duplicate validation record for required combo "x11vnc/amd64".'],
    });
    expect(duplicate.records[4]).toMatchObject({
      duplicate: true,
      passed: false,
      issues: ['Duplicate validation record for required combo "x11vnc/amd64".'],
    });
    expect(duplicate.summary).toMatchObject({
      records: 5,
      matchedCombos: 4,
      passedCombos: 3,
      failedCombos: 1,
      duplicateCombos: 1,
      blockerCount: 1,
    });
    expect(duplicate.findings).toContain('Duplicate combo "x11vnc/amd64" has 2 validation records.');
  });

  it("flags non-native/non-live records, sharing failures, reconnect/rendering failures and TigerVNC resize failures", () => {
    const report = evaluateStreamedDesktopAcceptance({
      ...baseOptions(),
      records: [
        passingRecord("x11vnc", "amd64", { native: false, live: false }),
        passingRecord("x11vnc", "arm64", { secondClientRejected: false, firstConnectionPreserved: false }),
        passingRecord("tigervnc", "amd64", {
          reconnectPassed: false,
          cadRenderingPassed: false,
          meshRenderingPassed: false,
          resizePassed: false,
        }),
        passingRecord("tigervnc", "arm64", { resizePassed: null }),
      ],
    });
    expect(report.status).toBe("gaps");
    expect(report.records[0].issues).toEqual([
      'Record "x11vnc/amd64" is not marked as a native architecture run.',
      'Record "x11vnc/amd64" did not record a live streamed-desktop run.',
    ]);
    expect(report.records[1].issues).toEqual([
      'Record "x11vnc/arm64" did not reject a second concurrent client.',
      'Record "x11vnc/arm64" did not preserve the first client connection when the second client was rejected.',
    ]);
    expect(report.records[2].issues).toEqual([
      'Record "tigervnc/amd64" did not pass reconnect validation.',
      'Record "tigervnc/amd64" did not pass CAD rendering validation.',
      'Record "tigervnc/amd64" did not pass mesh rendering validation.',
      'TigerVNC resize validation did not pass for "tigervnc/amd64" (resizePassed=false).',
    ]);
    expect(report.records[3].issues).toEqual([
      'TigerVNC resize validation did not pass for "tigervnc/arm64" (resizePassed=missing).',
    ]);
    expect(report.blockers).toContain(
      'x11vnc/amd64: Record "x11vnc/amd64" is not marked as a native architecture run.',
    );
    expect(report.blockers).toContain(
      'x11vnc/arm64: Record "x11vnc/arm64" did not reject a second concurrent client.',
    );
    expect(report.blockers).toContain(
      'tigervnc/arm64: TigerVNC resize validation did not pass for "tigervnc/arm64" (resizePassed=missing).',
    );
    expect(report.blockers).toHaveLength(9);
    expect(report.summary).toMatchObject({
      records: 4,
      matchedCombos: 4,
      passedCombos: 0,
      failedCombos: 4,
      nativeRecords: 3,
      liveRecords: 3,
      backendsVerified: 0,
      archesVerified: 0,
      blockerCount: 9,
    });
    expect(report.findings).toContain(
      'Issue for "tigervnc/amd64": TigerVNC resize validation did not pass for "tigervnc/amd64" (resizePassed=false).',
    );
    expect(report.findings).toContain(
      'Blocker: x11vnc/arm64: Record "x11vnc/arm64" did not preserve the first client connection when the second client was rejected.',
    );
  });

  it("flags wrong default display records and Electron flag missing/extra/duplicate/mismatch issues", () => {
    const wrongDefaults = evaluateStreamedDesktopAcceptance({
      ...baseOptions(),
      defaults: { backend: "xorg", renderer: "llvmpipe", verified: false },
    });
    expect(wrongDefaults.status).toBe("gaps");
    expect(wrongDefaults.defaults).toEqual({
      backend: "xorg",
      renderer: "llvmpipe",
      verified: false,
      xvfbDefault: false,
      swiftshaderDefault: false,
      testedDefault: false,
      passed: false,
      issues: [
        'Default display backend is "xorg" not "xvfb".',
        'Default renderer is "llvmpipe" not "swiftshader".',
        'Default Xvfb + SwiftShader display combination was not verified as tested.',
      ],
    });
    expect(wrongDefaults.blockers).toEqual([
      'Defaults: Default display backend is "xorg" not "xvfb".',
      'Defaults: Default renderer is "llvmpipe" not "swiftshader".',
      'Defaults: Default Xvfb + SwiftShader display combination was not verified as tested.',
    ]);
    expect(wrongDefaults.summary).toMatchObject({
      passedCombos: 4,
      defaultsPassed: false,
      electronFlagsPassed: true,
      blockerCount: 3,
    });
    expect(wrongDefaults.findings).toContain(
      'Default display: backend="xorg" (xvfbDefault=false) renderer="llvmpipe" (swiftshaderDefault=false) verified=false (testedDefault=false) passed=false.',
    );

    const flagReport = evaluateStreamedDesktopAcceptance({
      ...baseOptions(),
      electronFlags: {
        entrypoint: [...REQUIRED_FLAGS, "--no-sandbox"],
        smoke: REQUIRED_FLAGS.filter(flag => flag !== "--use-angle=swiftshader"),
        e2eShared: [...REQUIRED_FLAGS, "--legacy-vnc"],
      },
    });
    expect(flagReport.status).toBe("gaps");
    expect(flagReport.electronFlags.consistent).toBe(false);
    expect(flagReport.electronFlags.matchesRequired).toBe(false);
    expect(flagReport.electronFlags.passed).toBe(false);
    expect(flagReport.electronFlags.entrypoint.duplicates).toEqual(["--no-sandbox"]);
    expect(flagReport.electronFlags.entrypoint.matchesRequired).toBe(false);
    expect(flagReport.electronFlags.smoke.missing).toEqual(["--use-angle=swiftshader"]);
    expect(flagReport.electronFlags.smoke.matchesRequired).toBe(false);
    expect(flagReport.electronFlags.e2eShared.extra).toEqual(["--legacy-vnc"]);
    expect(flagReport.electronFlags.e2eShared.matchesRequired).toBe(false);
    expect(flagReport.electronFlags.issues).toContain('entrypoint: Duplicate flag "--no-sandbox".');
    expect(flagReport.electronFlags.issues).toContain('smoke: Missing required flag "--use-angle=swiftshader".');
    expect(flagReport.electronFlags.issues).toContain('e2eShared: Unexpected flag "--legacy-vnc" not in the required set.');
    expect(flagReport.electronFlags.issues).toContain(
      "Flag set mismatch between entrypoint and smoke: entrypoint only [--use-angle=swiftshader], smoke only [].",
    );
    expect(flagReport.blockers).toContain('Electron flags (entrypoint): Duplicate flag "--no-sandbox".');
    expect(flagReport.blockers).toContain('Electron flags (smoke): Missing required flag "--use-angle=swiftshader".');
    expect(flagReport.blockers).toContain('Electron flags (e2eShared): Unexpected flag "--legacy-vnc" not in the required set.');
    expect(flagReport.blockers).toContain(
      "Electron flags: Flag set mismatch between smoke and e2eShared: smoke only [], e2eShared only [--use-angle=swiftshader, --legacy-vnc].",
    );
    expect(flagReport.blockers).toHaveLength(6);
    expect(flagReport.summary).toMatchObject({
      passedCombos: 4,
      defaultsPassed: true,
      electronFlagsConsistent: false,
      electronFlagsPassed: false,
      blockerCount: 6,
    });
    expect(flagReport.findings.some(
      line => line.startsWith("Electron flags (smoke): [")
        && line.includes("matchesRequired=false")
        && line.includes("missing=[--use-angle=swiftshader]"),
    )).toBe(true);
    expect(flagReport.findings).toContain(
      'Blocker: Electron flags (entrypoint): Duplicate flag "--no-sandbox".',
    );

    // All three sources using the same wrong set stays consistent but still fails required membership.
    const sameWrong = [...REQUIRED_FLAGS.filter(flag => flag !== "--disable-dev-shm-usage"), "--foo"];
    const sameWrongReport = evaluateStreamedDesktopAcceptance({
      ...baseOptions(),
      electronFlags: { entrypoint: sameWrong, smoke: sameWrong, e2eShared: sameWrong },
    });
    expect(sameWrongReport.electronFlags.consistent).toBe(true);
    expect(sameWrongReport.electronFlags.matchesRequired).toBe(false);
    expect(sameWrongReport.electronFlags.passed).toBe(false);
    expect(sameWrongReport.summary).toMatchObject({
      electronFlagsConsistent: true,
      electronFlagsPassed: false,
      blockerCount: 6,
    });
    expect(sameWrongReport.blockers).toEqual([
      'Electron flags (entrypoint): Missing required flag "--disable-dev-shm-usage".',
      'Electron flags (entrypoint): Unexpected flag "--foo" not in the required set.',
      'Electron flags (smoke): Missing required flag "--disable-dev-shm-usage".',
      'Electron flags (smoke): Unexpected flag "--foo" not in the required set.',
      'Electron flags (e2eShared): Missing required flag "--disable-dev-shm-usage".',
      'Electron flags (e2eShared): Unexpected flag "--foo" not in the required set.',
    ]);
  });

  it("validates arguments, record/default/flag structures and exposes the read-only tool", async () => {
    const valid = (): StreamedDesktopAcceptanceOptions => baseOptions();
    const record = baseOptions().records[0] as unknown as Record<string, unknown>;
    const withRecord = (overrides: Record<string, unknown>): (() => unknown) => () =>
      evaluateStreamedDesktopAcceptance({
        ...valid(),
        records: [{ ...record, ...overrides } as never],
      });
    const withDefaults = (overrides: Record<string, unknown>): (() => unknown) => () =>
      evaluateStreamedDesktopAcceptance({
        ...valid(),
        defaults: { ...valid().defaults, ...overrides } as never,
      });
    const withFlags = (electronFlags: unknown): (() => unknown) => () =>
      evaluateStreamedDesktopAcceptance({ ...valid(), electronFlags: electronFlags as never });

    expect(() => evaluateStreamedDesktopAcceptance(null as never)).toThrow(/must be an object/);
    expect(() => evaluateStreamedDesktopAcceptance({ ...valid(), records: "x" as never })).toThrow(/records must be an array of up to 24/);
    expect(() => evaluateStreamedDesktopAcceptance({ ...valid(), records: Array(25).fill(record) as never })).toThrow(/records must be an array of up to 24/);
    expect(() => evaluateStreamedDesktopAcceptance({ ...valid(), records: [null] as never })).toThrow(/records\[0\] must be an object/);
    expect(withRecord({ backend: "xorg" })).toThrow(/records\[0\]\.backend must be x11vnc or tigervnc/);
    expect(withRecord({ arch: "riscv" })).toThrow(/records\[0\]\.arch must be amd64 or arm64/);
    expect(withRecord({ native: "yes" })).toThrow(/records\[0\]\.native must be a boolean/);
    expect(withRecord({ live: 1 })).toThrow(/records\[0\]\.live must be a boolean/);
    expect(withRecord({ secondClientRejected: "yes" })).toThrow(/records\[0\]\.secondClientRejected must be a boolean/);
    expect(withRecord({ firstConnectionPreserved: "yes" })).toThrow(/records\[0\]\.firstConnectionPreserved must be a boolean/);
    expect(withRecord({ reconnectPassed: "yes" })).toThrow(/records\[0\]\.reconnectPassed must be a boolean/);
    expect(withRecord({ cadRenderingPassed: "yes" })).toThrow(/records\[0\]\.cadRenderingPassed must be a boolean/);
    expect(withRecord({ meshRenderingPassed: "yes" })).toThrow(/records\[0\]\.meshRenderingPassed must be a boolean/);
    expect(withRecord({ resizePassed: "yes" })).toThrow(/records\[0\]\.resizePassed must be a boolean or null/);

    expect(() => evaluateStreamedDesktopAcceptance({ ...valid(), defaults: null as never })).toThrow(/defaults must be an object/);
    expect(withDefaults({ backend: "" })).toThrow(/defaults\.backend/);
    expect(withDefaults({ renderer: " " })).toThrow(/defaults\.renderer/);
    expect(withDefaults({ verified: "yes" })).toThrow(/defaults\.verified must be a boolean/);

    expect(withFlags(null)).toThrow(/electronFlags must be an object/);
    expect(withFlags({ entrypoint: "x", smoke: REQUIRED_FLAGS, e2eShared: REQUIRED_FLAGS })).toThrow(/electronFlags\.entrypoint must be an array/);
    expect(withFlags({ entrypoint: REQUIRED_FLAGS, smoke: Array(101).fill("--no-sandbox"), e2eShared: REQUIRED_FLAGS })).toThrow(/electronFlags\.smoke must be an array of up to 100/);
    expect(withFlags({ entrypoint: REQUIRED_FLAGS, smoke: REQUIRED_FLAGS, e2eShared: [""] })).toThrow(/electronFlags\.e2eShared\[0\] must be a non-empty string/);
    expect(withFlags({ entrypoint: REQUIRED_FLAGS, smoke: REQUIRED_FLAGS, e2eShared: [1] })).toThrow(/electronFlags\.e2eShared\[0\] must be a non-empty string/);
    expect(withFlags({ entrypoint: REQUIRED_FLAGS, e2eShared: REQUIRED_FLAGS })).toThrow(/electronFlags\.smoke must be an array/);

    const tool = streamedDesktopAcceptanceTool();
    expect(tool.name).toBe("app__run_streamed_desktop_acceptance");
    expect(tool.description).toMatch(/Never starts VNC, Xvfb, SwiftShader, containers or Electron/);
    expect(tool.inputSchema).toMatchObject({
      type: "object",
      additionalProperties: false,
      required: ["records", "defaults", "electronFlags"],
    });
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as {
      status: string;
      summary: { passedCombos: number; blockerCount: number };
      requiresReview: boolean;
      applied: boolean;
      executionAllowed: boolean;
    };
    expect(output.status).toBe("verified");
    expect(output.summary).toMatchObject({ passedCombos: 4, blockerCount: 0 });
    expect(output.requiresReview).toBe(true);
    expect(output.applied).toBe(false);
    expect(output.executionAllowed).toBe(false);
    await expect(tool.invoke({} as Record<string, unknown>)).rejects.toThrow(/records must be an array/);
  });
});
