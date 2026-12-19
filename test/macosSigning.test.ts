import { describe, expect, it } from "vitest";
import {
  evaluateMacosSigning,
  macosSigningTool,
  type MacosArtifactKind,
  type MacosSigningOptions,
} from "../app/main/services/workflows/macosSigning";

function passingArtifact(kind: MacosArtifactKind, overrides: Record<string, unknown> = {}): MacosSigningOptions["artifacts"][number] {
  return {
    kind,
    signingIdentity: "Developer ID Application: KKSS Release (ABCDE12345)",
    hardenedRuntime: true,
    notarized: true,
    stapled: true,
    codesignVerify: true,
    gatekeeperAssess: true,
    ...overrides,
  } as MacosSigningOptions["artifacts"][number];
}

function baseOptions(): MacosSigningOptions {
  return {
    workflow: {
      credentialGate: true,
      optionalSigningInputs: true,
      notarizationCredentials: true,
      hardenedRuntime: true,
      unsignedFallbackExplicit: true,
    },
    artifacts: [
      passingArtifact("dmg", { arch: "arm64" }),
      passingArtifact("zip"),
    ],
    updater: {
      signedBuildPathEnabled: true,
      signedBuildPathVerified: true,
      unsignedFallback: "releases-page",
    },
  };
}

describe("macOS signing, notarization and hardened-runtime audit", () => {
  it("verifies a complete release record with dmg and zip artifacts, hardened runtime, notarization, stapling, verification and updater fallback", () => {
    const report = evaluateMacosSigning(baseOptions());
    expect(report.version).toBe(1);
    expect(report.workflow).toEqual({
      credentialGate: true,
      optionalSigningInputs: true,
      notarizationCredentials: true,
      hardenedRuntime: true,
      unsignedFallbackExplicit: true,
      unsignedFallbackNote: "Unsigned fallback remains explicit until signing and notarization credentials are configured.",
      issues: [],
      passed: true,
    });
    expect(report.artifacts).toHaveLength(2);
    expect(report.artifacts[0]).toEqual({
      kind: "dmg",
      arch: "arm64",
      signingIdentity: "Developer ID Application: KKSS Release (ABCDE12345)",
      developerIdApplication: true,
      hardenedRuntime: true,
      notarized: true,
      stapled: true,
      codesignVerify: true,
      gatekeeperAssess: true,
      duplicateKind: false,
      issues: [],
      passed: true,
    });
    expect(report.artifacts[1]).toEqual({
      kind: "zip",
      arch: null,
      signingIdentity: "Developer ID Application: KKSS Release (ABCDE12345)",
      developerIdApplication: true,
      hardenedRuntime: true,
      notarized: true,
      stapled: true,
      codesignVerify: true,
      gatekeeperAssess: true,
      duplicateKind: false,
      issues: [],
      passed: true,
    });
    expect(report.updater).toEqual({
      signedBuildPathEnabled: true,
      signedBuildPathVerified: true,
      unsignedFallback: "releases-page",
      unsignedFallbackMatches: true,
      issues: [],
      passed: true,
    });
    expect(report.summary).toEqual({
      workflowPassed: true,
      artifacts: 2,
      artifactsPassed: 2,
      artifactsFailed: 0,
      dmgPresent: true,
      zipPresent: true,
      missingKinds: [],
      duplicateKinds: [],
      updaterPassed: true,
      blockerCount: 0,
    });
    expect(report.status).toBe("verified");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe("macOS signing audit: workflow passed, 2 of 2 artifact record(s) passed, updater passed; status verified (0 blocker(s)).");
    expect(report.findings).toContain("Unsigned fallback remains explicit until signing and notarization credentials are configured.");
    expect(report.findings).toContain("Release workflow records credential gate, optional signing inputs, notarization credentials, hardened runtime and explicit unsigned fallback.");
    expect(report.findings).toContain('Artifact 1 (dmg, arm64): passed signingIdentity="Developer ID Application: KKSS Release (ABCDE12345)" developerIdApplication=true hardenedRuntime=true notarized=true stapled=true codesignVerify=true gatekeeperAssess=true.');
    expect(report.findings).toContain('Artifact 2 (zip): passed signingIdentity="Developer ID Application: KKSS Release (ABCDE12345)" developerIdApplication=true hardenedRuntime=true notarized=true stapled=true codesignVerify=true gatekeeperAssess=true.');
    expect(report.findings).toContain('Updater: passed signedBuildPathEnabled=true signedBuildPathVerified=true unsignedFallback="releases-page" unsignedFallbackMatches=true.');
    expect(report.findings).toContain("Read-only audit: no code signing, notarization, stapling, codesign verification, Gatekeeper assessment, upload or Apple/network contact was performed; nothing was signed, notarized, stapled, verified or published (requiresReview=true, applied=false, executionAllowed=false).");
    expect(report.formula).toMatch(/status is verified only when blockers is empty/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied records/);
    expect(report.exclusions.join(" ")).toMatch(/No code signing, notarization submission/);
  });

  it("reports workflow gaps, missing required artifact kinds and duplicate artifact kinds as blockers", () => {
    const workflowCases: Array<{ field: keyof MacosSigningOptions["workflow"]; issue: string }> = [
      { field: "credentialGate", issue: "Release workflow does not record a credential gate for signing/notarization secrets." },
      { field: "optionalSigningInputs", issue: "Release workflow does not record signing inputs as optional." },
      { field: "notarizationCredentials", issue: "Notarization credentials configuration is not recorded." },
      { field: "hardenedRuntime", issue: "Hardened runtime is not recorded as enabled in the release workflow." },
      { field: "unsignedFallbackExplicit", issue: "Unsigned fallback is not explicit; it must remain explicit until credentials are configured." },
    ];
    for (const { field, issue } of workflowCases) {
      const base = baseOptions();
      const report = evaluateMacosSigning({
        ...base,
        workflow: { ...base.workflow, [field]: false },
      });
      expect(report.status).toBe("gaps");
      expect(report.workflow.passed).toBe(false);
      expect(report.workflow.issues).toEqual([issue]);
      expect(report.blockers).toEqual([`Workflow: ${issue}`]);
      expect(report.summary).toMatchObject({ workflowPassed: false, blockerCount: 1 });
      expect(report.findings).toContain(`Workflow issue: ${issue}`);
      expect(report.findings).toContain(`Blocker: Workflow: ${issue}`);
      if (field === "unsignedFallbackExplicit") {
        expect(report.workflow.unsignedFallbackNote).toBe("Unsigned fallback is not explicit; unsigned builds must remain an explicit fallback until signing and notarization credentials are configured.");
      } else {
        expect(report.workflow.unsignedFallbackNote).toBe("Unsigned fallback remains explicit until signing and notarization credentials are configured.");
      }
    }

    const missingBoth = evaluateMacosSigning({ ...baseOptions(), artifacts: [] });
    expect(missingBoth.status).toBe("gaps");
    expect(missingBoth.artifacts).toEqual([]);
    expect(missingBoth.summary).toMatchObject({
      workflowPassed: true,
      artifacts: 0,
      artifactsPassed: 0,
      artifactsFailed: 0,
      dmgPresent: false,
      zipPresent: false,
      missingKinds: ["dmg", "zip"],
      duplicateKinds: [],
      updaterPassed: true,
      blockerCount: 2,
    });
    expect(missingBoth.blockers).toEqual([
      'Required macOS artifact kind "dmg" is missing; both dmg and zip are required.',
      'Required macOS artifact kind "zip" is missing; both dmg and zip are required.',
    ]);
    expect(missingBoth.findings).toContain('Required artifact kind "dmg" is missing.');
    expect(missingBoth.findings).toContain('Required artifact kind "zip" is missing.');

    const onlyDmg = evaluateMacosSigning({ ...baseOptions(), artifacts: [passingArtifact("dmg")] });
    expect(onlyDmg.status).toBe("gaps");
    expect(onlyDmg.summary).toMatchObject({
      artifacts: 1,
      artifactsPassed: 1,
      artifactsFailed: 0,
      dmgPresent: true,
      zipPresent: false,
      missingKinds: ["zip"],
      duplicateKinds: [],
      blockerCount: 1,
    });
    expect(onlyDmg.artifacts[0].passed).toBe(true);
    expect(onlyDmg.blockers).toEqual(['Required macOS artifact kind "zip" is missing; both dmg and zip are required.']);

    const duplicateDmg = evaluateMacosSigning({
      ...baseOptions(),
      artifacts: [passingArtifact("dmg"), passingArtifact("dmg"), passingArtifact("zip")],
    });
    expect(duplicateDmg.status).toBe("gaps");
    expect(duplicateDmg.summary).toMatchObject({
      artifacts: 3,
      artifactsPassed: 1,
      artifactsFailed: 2,
      dmgPresent: true,
      zipPresent: true,
      missingKinds: [],
      duplicateKinds: ["dmg"],
      blockerCount: 2,
    });
    expect(duplicateDmg.artifacts[0]).toMatchObject({
      kind: "dmg",
      duplicateKind: true,
      passed: false,
      issues: ['Artifact kind "dmg" is duplicated (2 records); exactly one unique dmg is required.'],
    });
    expect(duplicateDmg.artifacts[1]).toMatchObject({
      kind: "dmg",
      duplicateKind: true,
      passed: false,
      issues: ['Artifact kind "dmg" is duplicated (2 records); exactly one unique dmg is required.'],
    });
    expect(duplicateDmg.artifacts[2]).toMatchObject({ kind: "zip", duplicateKind: false, passed: true, issues: [] });
    expect(duplicateDmg.blockers).toEqual([
      'Artifact 1 (dmg): Artifact kind "dmg" is duplicated (2 records); exactly one unique dmg is required.',
      'Artifact 2 (dmg): Artifact kind "dmg" is duplicated (2 records); exactly one unique dmg is required.',
    ]);
    expect(duplicateDmg.findings).toContain('Artifact 1 (dmg): failed signingIdentity="Developer ID Application: KKSS Release (ABCDE12345)" developerIdApplication=true hardenedRuntime=true notarized=true stapled=true codesignVerify=true gatekeeperAssess=true duplicateKind=true.');
  });

  it("reports insecure identity, hardened runtime, notarization, stapling, codesign, Gatekeeper and updater failures", () => {
    const failedArtifact = evaluateMacosSigning({
      ...baseOptions(),
      artifacts: [
        passingArtifact("dmg"),
        passingArtifact("zip", {
          signingIdentity: "Apple Development: Someone (TEAM1234567)",
          hardenedRuntime: false,
          notarized: false,
          stapled: false,
          codesignVerify: false,
          gatekeeperAssess: false,
        }),
      ],
    });
    expect(failedArtifact.status).toBe("gaps");
    expect(failedArtifact.artifacts[1]).toEqual({
      kind: "zip",
      arch: null,
      signingIdentity: "Apple Development: Someone (TEAM1234567)",
      developerIdApplication: false,
      hardenedRuntime: false,
      notarized: false,
      stapled: false,
      codesignVerify: false,
      gatekeeperAssess: false,
      duplicateKind: false,
      issues: [
        'Signing identity "Apple Development: Someone (TEAM1234567)" is not a "Developer ID Application:" identity.',
        "Hardened runtime is not enabled.",
        "Notarization is not recorded as completed.",
        "Notarization ticket is not recorded as stapled.",
        "codesign verification did not pass.",
        "Gatekeeper assessment did not pass.",
      ],
      passed: false,
    });
    expect(failedArtifact.summary).toMatchObject({
      workflowPassed: true,
      artifacts: 2,
      artifactsPassed: 1,
      artifactsFailed: 1,
      updaterPassed: true,
      blockerCount: 6,
    });
    expect(failedArtifact.blockers).toEqual([
      'Artifact 2 (zip): Signing identity "Apple Development: Someone (TEAM1234567)" is not a "Developer ID Application:" identity.',
      "Artifact 2 (zip): Hardened runtime is not enabled.",
      "Artifact 2 (zip): Notarization is not recorded as completed.",
      "Artifact 2 (zip): Notarization ticket is not recorded as stapled.",
      "Artifact 2 (zip): codesign verification did not pass.",
      "Artifact 2 (zip): Gatekeeper assessment did not pass.",
    ]);
    expect(failedArtifact.findings).toContain('Issue for artifact 2 (zip): Signing identity "Apple Development: Someone (TEAM1234567)" is not a "Developer ID Application:" identity.');
    expect(failedArtifact.findings).toContain("Issue for artifact 2 (zip): Gatekeeper assessment did not pass.");
    expect(failedArtifact.findings).toContain("Blocker: Artifact 2 (zip): codesign verification did not pass.");

    const prefixOnlyIdentity = evaluateMacosSigning({
      ...baseOptions(),
      artifacts: [passingArtifact("dmg", { signingIdentity: "Developer ID Application:" }), passingArtifact("zip")],
    });
    expect(prefixOnlyIdentity.artifacts[0].developerIdApplication).toBe(false);
    expect(prefixOnlyIdentity.blockers).toEqual([
      'Artifact 1 (dmg): Signing identity "Developer ID Application:" is not a "Developer ID Application:" identity.',
    ]);
    expect(prefixOnlyIdentity.status).toBe("gaps");

    const updaterCases: Array<{ override: Partial<MacosSigningOptions["updater"]>; issue: string; fallbackMatches: boolean }> = [
      { override: { signedBuildPathEnabled: false }, issue: "Updater signed build path is not enabled.", fallbackMatches: true },
      { override: { signedBuildPathVerified: false }, issue: "Updater signed build path was not verified.", fallbackMatches: true },
      { override: { unsignedFallback: "github-releases" }, issue: 'Updater unsigned fallback is "github-releases" not "releases-page".', fallbackMatches: false },
    ];
    for (const { override, issue, fallbackMatches } of updaterCases) {
      const base = baseOptions();
      const report = evaluateMacosSigning({ ...base, updater: { ...base.updater, ...override } });
      expect(report.status).toBe("gaps");
      expect(report.updater.passed).toBe(false);
      expect(report.updater.issues).toEqual([issue]);
      expect(report.updater.unsignedFallbackMatches).toBe(fallbackMatches);
      expect(report.blockers).toEqual([`Updater: ${issue}`]);
      expect(report.summary).toMatchObject({ updaterPassed: false, blockerCount: 1 });
      expect(report.findings).toContain(`Updater issue: ${issue}`);
      expect(report.findings).toContain(`Blocker: Updater: ${issue}`);
    }

    const allUpdaterFailures = evaluateMacosSigning({
      ...baseOptions(),
      updater: { signedBuildPathEnabled: false, signedBuildPathVerified: false, unsignedFallback: "direct-download" },
    });
    expect(allUpdaterFailures.updater.issues).toEqual([
      "Updater signed build path is not enabled.",
      "Updater signed build path was not verified.",
      'Updater unsigned fallback is "direct-download" not "releases-page".',
    ]);
    expect(allUpdaterFailures.blockers).toEqual([
      "Updater: Updater signed build path is not enabled.",
      "Updater: Updater signed build path was not verified.",
      'Updater: Updater unsigned fallback is "direct-download" not "releases-page".',
    ]);
    expect(allUpdaterFailures.status).toBe("gaps");
  });

  it("validates arguments strictly and exposes the read-only audit tool with a matching schema", async () => {
    const valid = (): MacosSigningOptions => baseOptions();
    const withWorkflow = (value: unknown): (() => unknown) => () => evaluateMacosSigning({ ...valid(), workflow: value as never });
    const withWorkflowField = (field: string, value: unknown): (() => unknown) => () => evaluateMacosSigning({ ...valid(), workflow: { ...valid().workflow, [field]: value } as never });
    const withArtifacts = (value: unknown): (() => unknown) => () => evaluateMacosSigning({ ...valid(), artifacts: value as never });
    const withArtifact = (overrides: Record<string, unknown>): (() => unknown) => () => evaluateMacosSigning({ ...valid(), artifacts: [{ ...passingArtifact("dmg"), ...overrides } as never, passingArtifact("zip")] });
    const withUpdater = (value: unknown): (() => unknown) => () => evaluateMacosSigning({ ...valid(), updater: value as never });
    const withUpdaterField = (field: string, value: unknown): (() => unknown) => () => evaluateMacosSigning({ ...valid(), updater: { ...valid().updater, [field]: value } as never });

    expect(() => evaluateMacosSigning(null as never)).toThrow(/macOS signing arguments must be an object/);
    expect(() => evaluateMacosSigning([] as never)).toThrow(/macOS signing arguments must be an object/);
    expect(withWorkflow(null)).toThrow(/workflow must be an object/);
    expect(withWorkflowField("credentialGate", "yes")).toThrow(/workflow\.credentialGate must be a boolean/);
    expect(withWorkflowField("optionalSigningInputs", 1)).toThrow(/workflow\.optionalSigningInputs must be a boolean/);
    expect(withWorkflowField("notarizationCredentials", null)).toThrow(/workflow\.notarizationCredentials must be a boolean/);
    expect(withWorkflowField("hardenedRuntime", "true")).toThrow(/workflow\.hardenedRuntime must be a boolean/);
    expect(withWorkflowField("unsignedFallbackExplicit", 0)).toThrow(/workflow\.unsignedFallbackExplicit must be a boolean/);
    expect(withArtifacts("x")).toThrow(/artifacts must be an array of up to 10 entries/);
    expect(withArtifacts(Array(11).fill(passingArtifact("dmg")))).toThrow(/artifacts must be an array of up to 10 entries/);
    expect(withArtifacts([null])).toThrow(/artifacts\[0\] must be an object/);
    expect(withArtifacts([{ ...passingArtifact("dmg"), kind: "pkg" }])).toThrow(/artifacts\[0\]\.kind must be dmg or zip/);
    expect(withArtifact({ signingIdentity: "" })).toThrow(/artifacts\[0\]\.signingIdentity must be a non-empty string/);
    expect(withArtifact({ signingIdentity: "   " })).toThrow(/artifacts\[0\]\.signingIdentity must be a non-empty string/);
    expect(withArtifact({ signingIdentity: 42 })).toThrow(/artifacts\[0\]\.signingIdentity must be a non-empty string/);
    expect(withArtifact({ arch: "" })).toThrow(/artifacts\[0\]\.arch must be a non-empty string/);
    expect(withArtifact({ hardenedRuntime: "yes" })).toThrow(/artifacts\[0\]\.hardenedRuntime must be a boolean/);
    expect(withArtifact({ notarized: 1 })).toThrow(/artifacts\[0\]\.notarized must be a boolean/);
    expect(withArtifact({ stapled: null })).toThrow(/artifacts\[0\]\.stapled must be a boolean/);
    expect(withArtifact({ codesignVerify: "true" })).toThrow(/artifacts\[0\]\.codesignVerify must be a boolean/);
    expect(withArtifact({ gatekeeperAssess: 0 })).toThrow(/artifacts\[0\]\.gatekeeperAssess must be a boolean/);
    expect(withUpdater(null)).toThrow(/updater must be an object/);
    expect(withUpdaterField("signedBuildPathEnabled", "yes")).toThrow(/updater\.signedBuildPathEnabled must be a boolean/);
    expect(withUpdaterField("signedBuildPathVerified", 1)).toThrow(/updater\.signedBuildPathVerified must be a boolean/);
    expect(withUpdaterField("unsignedFallback", "")).toThrow(/updater\.unsignedFallback must be a non-empty string/);
    expect(withUpdaterField("unsignedFallback", "   ")).toThrow(/updater\.unsignedFallback must be a non-empty string/);
    expect(withUpdaterField("unsignedFallback", 7)).toThrow(/updater\.unsignedFallback must be a non-empty string/);

    const tool = macosSigningTool();
    expect(tool.name).toBe("app__run_macos_signing_audit");
    expect(tool.description).toMatch(/Read-only audit/);
    expect(tool.description).toMatch(/Never signs, notarizes, staples, verifies signatures, runs codesign\/notarytool\/Gatekeeper or contacts Apple/);
    expect(tool.inputSchema).toMatchObject({
      type: "object",
      additionalProperties: false,
      required: ["workflow", "artifacts", "updater"],
      properties: {
        workflow: {
          type: "object",
          additionalProperties: false,
          required: ["credentialGate", "optionalSigningInputs", "notarizationCredentials", "hardenedRuntime", "unsignedFallbackExplicit"],
        },
        artifacts: {
          type: "array",
          maxItems: 10,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["kind", "signingIdentity", "hardenedRuntime", "notarized", "stapled", "codesignVerify", "gatekeeperAssess"],
            properties: {
              kind: { type: "string", enum: ["dmg", "zip"] },
              arch: { type: "string", minLength: 1 },
              signingIdentity: { type: "string", minLength: 1 },
            },
          },
        },
        updater: {
          type: "object",
          additionalProperties: false,
          required: ["signedBuildPathEnabled", "signedBuildPathVerified", "unsignedFallback"],
        },
      },
    });
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; summary: { artifacts: number; artifactsPassed: number; workflowPassed: boolean; updaterPassed: boolean } };
    expect(output.status).toBe("verified");
    expect(output.summary).toMatchObject({ artifacts: 2, artifactsPassed: 2, workflowPassed: true, updaterPassed: true });
    await expect(tool.invoke({} as never)).rejects.toThrow(/workflow must be an object/);
  });
});
