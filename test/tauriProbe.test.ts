import { describe, expect, it } from "vitest";
import { evaluateTauriProbe, tauriProbeTool, type TauriProbeOptions } from "../app/main/services/workflows/tauriProbe";

function passingPlatform(os: "linux" | "macos" | "windows"): TauriProbeOptions["prototype"]["platforms"][number] {
  return {
    os,
    architecture: os === "macos" ? "arm64" : "x64",
    native: true,
    live: true,
    webview: os === "linux" ? "webkitgtk" : os === "macos" ? "wkwebview" : "webview2",
    webviewVersion: os === "linux" ? "2.48" : os === "macos" ? "Safari 18" : "Edge 131",
    osVersion: os === "linux" ? "Ubuntu 24.04" : os === "macos" ? "macOS 15" : "Windows 11 24H2",
    driver: os === "linux" ? "Mesa iris" : os === "macos" ? "Metal" : "D3D11",
    hardware: "reference workstation",
    commit: "abcdef1",
    inputHashes: ["sha256:model-1"],
    buildFlags: ["--release"],
    checks: {
      launchHomeAndViewers: true,
      sidecarHost: true,
      stepMeshMdpaVtkWorkflow: true,
      splitModesStateHistory: true,
      graphicsComputation: true,
      securityResources: true,
      desktopIntegration: true,
      automation: true,
      linuxWaylandAndX11: os === "linux" ? true : null,
    },
    measurements: {
      stepOpenRatio: 1.05,
      largeMdpaOpenRatio: 1.08,
      vtkFpsRatio: 0.95,
      cameraRegression: false,
      cameraFrameTimesRecorded: true,
      stateLosses: 0,
      idleMemoryReductionPercent: 30,
      runToRunVariationPercent: 5,
      installerSizeSavingBytes: 40_000_000,
      installerSizeSavingPercent: 35,
      installedSizeSavingBytes: 80_000_000,
      installedSizeSavingPercent: 30,
    },
  };
}

function phasedPlan(): NonNullable<TauriProbeOptions["phasedPlan"]> {
  return [
    { phase: "feasibility", effort: "1-2 weeks", deliverable: "Disposable prototype compared with Electron" },
    { phase: "desktop-abstraction", effort: "2-4 weeks", deliverable: "Shared interface with Electron and Tauri implementations" },
    { phase: "desktop-migration", effort: "4-8 weeks", deliverable: "Windows, tabs, menus, associations, settings, jobs, terminal, AI, MCP and watchers" },
    { phase: "production-readiness", effort: "3-6 weeks", deliverable: "Cross-platform CI, tests, installers, signing, updates and crash recovery" },
    { phase: "selective-native-services", effort: "ongoing", deliverable: "Replace services where measurements justify work" },
  ];
}

function baseOptions(): TauriProbeOptions {
  return {
    assessment: {
      path: "doc/tauri-migration.md", present: true, sourceInspectionVersion: "3.1.0", electronRemainsReleaseTarget: true,
    },
    prototype: {
      disposableSrcTauri: true, electronBuildKeptWorking: true,
      platforms: [passingPlatform("linux"), passingPlatform("macos"), passingPlatform("windows")],
    },
    decision: { outcome: "pass", rationale: "All three packaged builds satisfy the acceptance suite and measurement targets.", failingOs: null },
    phasedPlan: phasedPlan(),
  };
}

describe("Tauri host feasibility probe audit", () => {
  it("admits a review-only phased plan after a complete pass across Linux, macOS and Windows with acceptance checks and measurement targets", () => {
    const report = evaluateTauriProbe(baseOptions()) as any;
    expect(report.version).toBe(1);
    expect(report.assessment).toEqual({
      path: "doc/tauri-migration.md", present: true, sourceInspectionVersion: "3.1.0",
      electronRemainsReleaseTarget: true, passed: true, issues: [],
    });
    expect(report.prototype.passed).toBe(true);
    expect(report.prototype.issues).toEqual([]);
    expect(report.prototype.platforms).toHaveLength(3);
    expect(report.prototype.platforms[0]).toMatchObject({
      os: "linux", required: true, recordFound: true, architecture: "x64", native: true, live: true,
      webview: "webkitgtk", webviewVersion: "2.48", osVersion: "Ubuntu 24.04", driver: "Mesa iris",
      hardware: "reference workstation", commit: "abcdef1", inputHashes: ["sha256:model-1"], buildFlags: ["--release"],
      passed: true, equivalent: true, issues: [],
    });
    expect(report.prototype.platforms[0].checks.linuxWaylandAndX11).toBe(true);
    expect(report.prototype.platforms[0].metrics).toMatchObject({
      stepOpenLimitRatio: 1.1, stepOpenWithin: true, largeMdpaOpenWithin: true,
      vtkFpsRatioMinimum: 0.9, vtkFpsWithin: true, cameraFrameTimesRecorded: true,
      cameraRegression: false, stateLosses: 0, idleMemoryReductionAboveVariation: true,
      installerSizeSaving: { bytes: 40_000_000, percent: 35 },
      installedSizeSaving: { bytes: 80_000_000, percent: 30 },
    });
    expect(report.metricsLimits).toEqual({ maxOpenRatio: 1.1, minVtkFpsRatio: 0.9 });
    expect(report.decision).toMatchObject({
      outcome: "pass", rationale: "All three packaged builds satisfy the acceptance suite and measurement targets.",
      failingOs: null, failingCases: [], failingVersions: [], repeatProbeYearly: false, moveToNonGoals: false,
      reopeningConditions: [], passed: true, issues: [],
    });
    expect(report.phasedPlan).toHaveLength(5);
    expect(report.phasedPlanPhases).toEqual(["feasibility", "desktop-abstraction", "desktop-migration", "production-readiness", "selective-native-services"]);
    expect(report.phasedPortAllowed).toBe(true);
    expect(report.summary).toEqual({
      requiredPlatforms: ["linux", "macos", "windows"], platformRecords: 3,
      equivalentPlatforms: ["linux", "macos", "windows"], failingPlatforms: [], missingPlatforms: [],
      allPlatformsEquivalent: true, outcome: "pass", failingOs: null, failingCases: 0, failingVersions: 0,
      phasedPlanPhases: ["feasibility", "desktop-abstraction", "desktop-migration", "production-readiness", "selective-native-services"],
      phasedPortAllowed: true, blockersCount: 0,
    });
    expect(report.status).toBe("verified");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe("Tauri host feasibility probe audit (assessment \"doc/tauri-migration.md\", source inspection 3.1.0): required platforms [linux, macos, windows], 3 platform record(s); equivalent [linux, macos, windows], failing [], missing [], allPlatformsEquivalent=true; outcome pass, phasedPortAllowed=true, blockers 0, status verified.");
    expect(report.findings[1]).toBe("Assessment/precondition: present=true, electronRemainsReleaseTarget=true, disposableSrcTauri=true, electronBuildKeptWorking=true.");
    expect(report.findings[2]).toContain('Platform linux (x64, webkitgtk 2.48, OS Ubuntu 24.04, driver Mesa iris, hardware reference workstation, commit abcdef1): native=true, live=true, inputHashes=1, buildFlags=1, STEP open ratio 1.05, large MDPA ratio 1.08, VTK FPS ratio 0.95, camera regression=false, camera frame times recorded=true, stateLosses=0, idle memory reduction 30% vs variation 5%, installer saving 40000000 B (35%), installed saving 80000000 B (30%), passed=true.');
    expect(report.findings).toContain("Phased port plan (review only): feasibility — 1-2 weeks: Disposable prototype compared with Electron.");
    expect(report.findings).toContain("Read-only decision gate: no Tauri/Electron build, Node sidecar, platform runner, webview, GPU/WebGL/WASM probe, benchmark, installer, signing or migration ran; all assessment, platform records, measurements and decision fields are supplied declarations and any phased plan requires review (requiresReview=true, applied=false, executionAllowed=false).");
    expect(report.formula).toMatch(/assessment requires path/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied declarations/);
    expect(report.exclusions.join(" ")).toMatch(/No disposable src-tauri/);
  });

  it("blocks a pass with missing/failing acceptance checks, measurement misses or a missing phased plan, and treats those gaps as blockers", () => {
    const options = baseOptions();
    options.decision = { outcome: "pass", rationale: "Claimed pass without evidence." };
    options.phasedPlan = null;
    options.prototype.platforms = [
      { ...passingPlatform("linux"), checks: { ...passingPlatform("linux").checks, graphicsComputation: false, linuxWaylandAndX11: false }, measurements: { ...passingPlatform("linux").measurements, stepOpenRatio: 1.2, vtkFpsRatio: 0.8, cameraRegression: true, cameraFrameTimesRecorded: false, stateLosses: 2, idleMemoryReductionPercent: 5, runToRunVariationPercent: 5 } },
      { ...passingPlatform("macos"), native: false, live: false, measurements: { ...passingPlatform("macos").measurements, largeMdpaOpenRatio: 1.15, installerSizeSavingPercent: -1, installedSizeSavingPercent: -2 } },
    ];
    const report = evaluateTauriProbe(options) as any;
    expect(report.status).toBe("gaps");
    expect(report.summary.allPlatformsEquivalent).toBe(false);
    expect(report.summary.failingPlatforms).toEqual(["linux", "macos"]);
    expect(report.summary.missingPlatforms).toEqual(["windows"]);
    expect(report.phasedPortAllowed).toBe(false);
    const linux = report.prototype.platforms.find((platform: any) => platform.os === "linux");
    expect(linux.issues).toEqual(expect.arrayContaining([
      "Acceptance check did not pass: verify WebGL 2 extensions, shaders, picking, simultaneous contexts, GPU memory, WASM limits, blob workers, VTK-wasm JSPI and rendered fields/mesh counts against Electron.",
      "Linux rendering must be verified on both Wayland and X11.",
      "STEP opening ratio 1.2 exceeds 1.1 (110% of Electron).",
      "VTK playback FPS ratio 0.8 is below 0.9 (90% of Electron).",
      "Camera movement/picking recorded a noticeable regression.",
      "Camera frame times were not recorded.",
      "Split/hide/restore/close recorded 2 context/state loss(es).",
      "Idle memory reduction 5% is not larger than run-to-run variation 5%.",
    ]));
    const macos = report.prototype.platforms.find((platform: any) => platform.os === "macos");
    expect(macos.issues).toEqual(expect.arrayContaining([
      "Platform run is not marked native.",
      "Platform run is not marked live/packaged.",
      "Large MDPA opening ratio 1.15 exceeds 1.1 (110% of Electron).",
      "Installer/installed size percentage savings must be non-negative recordings.",
    ]));
    const windows = report.prototype.platforms.find((platform: any) => platform.os === "windows");
    expect(windows).toMatchObject({ recordFound: false, equivalent: false, passed: false, issues: ['No prototype record for required platform "windows".'] });
    expect(report.decision.issues).toContain("Pass decision requires all three required platforms (Linux, macOS, Windows) with live native records and every acceptance check/measurement target passing.");
    expect(report.decision.issues).toContain("Pass decision requires a non-empty phasedPlan (a phased port may be planned only after equivalent behavior on Linux, macOS and Windows).");
    expect(report.decision.issues.some((line: string) => line.startsWith("Pass decision cannot ignore gaps on \"linux\"") || line.startsWith("Pass decision cannot ignore gaps on \"macos\""))).toBe(true);
    expect(report.blockers.some((line: string) => line.startsWith('Platform linux: Acceptance check did not pass'))).toBe(true);
    expect(report.blockers.some((line: string) => line === 'Platform windows: No prototype record for required platform "windows".')).toBe(true);
    expect(report.blockers).toContain("Decision: Pass decision requires a non-empty phasedPlan (a phased port may be planned only after equivalent behavior on Linux, macOS and Windows).");
    expect(report.findings.some((line: string) => line.startsWith("Phased port plan: none"))).toBe(true);
  });

  it("accepts a valid partial outcome confined to one OS with failing cases/versions/yearly repeat and a valid fail outcome moved to non-goals with reopening conditions", () => {
    const partial = baseOptions();
    partial.phasedPlan = null;
    partial.prototype.platforms = partial.prototype.platforms.map(platform => platform.os === "windows"
      ? { ...platform, checks: { ...platform.checks, automation: false } }
      : platform);
    partial.decision = {
      outcome: "partial", rationale: "Gaps are confined to one Windows WebView2 automation case; Electron stays and the probe repeats yearly.",
      failingOs: "windows", failingCases: ["ported perf scenario"], failingVersions: ["WebView2 131.0.2903"], repeatProbeYearly: true,
    };
    const partialReport = evaluateTauriProbe(partial) as any;
    expect(partialReport.status).toBe("verified");
    expect(partialReport.blockers).toEqual([]);
    expect(partialReport.phasedPortAllowed).toBe(false);
    expect(partialReport.summary).toMatchObject({ outcome: "partial", failingOs: "windows", failingPlatforms: ["windows"], equivalentPlatforms: ["linux", "macos"], allPlatformsEquivalent: false, phasedPortAllowed: false });
    expect(partialReport.decision.failingCases).toEqual(["ported perf scenario"]);
    expect(partialReport.decision.failingVersions).toEqual(["WebView2 131.0.2903"]);
    expect(partialReport.decision.repeatProbeYearly).toBe(true);
    expect(partialReport.findings).toContain("Phased port plan: none (not allowed unless the decision is a complete pass across Linux, macOS and Windows).");

    const badPartial = { ...partial, decision: { outcome: "partial" as const, rationale: "not enough detail" } };
    const badPartialReport = evaluateTauriProbe(badPartial) as any;
    expect(badPartialReport.status).toBe("gaps");
    expect(badPartialReport.decision.issues).toEqual(expect.arrayContaining([
      "Partial outcome requires decision.failingOs naming the one failing OS.",
      "Partial outcome requires recorded failingCases.",
      "Partial outcome requires recorded failingVersions.",
      "Partial outcome requires repeatProbeYearly=true (keep Electron and repeat the probe yearly).",
    ]));

    const multiOsPartial = baseOptions();
    multiOsPartial.phasedPlan = null;
    multiOsPartial.prototype.platforms = multiOsPartial.prototype.platforms.map(platform => platform.os === "windows" || platform.os === "macos"
      ? { ...platform, checks: { ...platform.checks, automation: false } }
      : platform);
    multiOsPartial.decision = {
      outcome: "partial", rationale: "Two OS gaps.", failingOs: "windows", failingCases: ["perf"], failingVersions: ["v1"], repeatProbeYearly: true,
    };
    expect((evaluateTauriProbe(multiOsPartial) as any).decision.issues).toContain("Partial outcome requires gaps confined to one OS webview, but failing platforms are [macos, windows].");

    const fail = baseOptions();
    fail.phasedPlan = null;
    fail.decision = {
      outcome: "fail", rationale: "WebView differences cause unavoidable fidelity losses across two operating systems.",
      moveToNonGoals: true, reopeningConditions: ["A future system webview release matches rendering and WASM limits on all three platforms."],
    };
    const failReport = evaluateTauriProbe(fail) as any;
    expect(failReport.status).toBe("verified");
    expect(failReport.blockers).toEqual([]);
    expect(failReport.phasedPortAllowed).toBe(false);
    expect(failReport.summary.outcome).toBe("fail");
    expect(failReport.decision.reopeningConditions).toEqual(["A future system webview release matches rendering and WASM limits on all three platforms."]);

    const badFail = baseOptions();
    badFail.phasedPlan = phasedPlan();
    badFail.decision = { outcome: "fail", rationale: "No plan allowed.", failingOs: "windows" };
    const badFailReport = evaluateTauriProbe(badFail) as any;
    expect(badFailReport.status).toBe("gaps");
    expect(badFailReport.decision.issues).toEqual(expect.arrayContaining([
      "Fail outcome requires moveToNonGoals=true with the measurements and conditions that would justify reopening.",
      "Fail outcome requires non-empty reopeningConditions naming what would justify reopening the proposal.",
      "Fail outcome must not use failingOs; record failingCases/failingVersions or rationale instead.",
      "A phasedPlan is only allowed after a pass decision.",
    ]));
    expect(badFailReport.blockers.some((line: string) => line.startsWith("Decision: "))).toBe(true);
  });

  it("flags assessement/prototype precondition failures, missing/non-native platform records and phased-plan plans outside pass", () => {
    const options = baseOptions();
    options.assessment = { path: "doc/guide/tauri-migration.md", present: false, sourceInspectionVersion: "3.1.0", electronRemainsReleaseTarget: false };
    options.prototype.disposableSrcTauri = false;
    options.prototype.electronBuildKeptWorking = false;
    options.prototype.requiredPlatforms = ["linux", "windows"];
    options.prototype.platforms = [
      { ...passingPlatform("linux"), native: false, live: false },
      { ...passingPlatform("macos") },
    ];
    options.decision = { outcome: "partial", rationale: "Windows missing.", failingOs: "windows", failingCases: ["none"], failingVersions: ["n/a"], repeatProbeYearly: true };
    options.phasedPlan = [{ phase: "feasibility", effort: "1 week", deliverable: "Prototype" }];
    const report = evaluateTauriProbe(options) as any;
    expect(report.status).toBe("gaps");
    expect(report.assessment.issues).toEqual([
      'Assessment path is "doc/guide/tauri-migration.md", not "doc/tauri-migration.md".',
      "The Electron to Tauri 2 migration assessment document is not recorded as present.",
      "Electron must remain the release target while the probe is evaluated and reviewed.",
    ]);
    expect(report.prototype.issues).toEqual([
      "Probe must add a disposable src-tauri/ beside app/, cad/, mesh/ and crates/.",
      "The Electron build must keep working so the same revision and data can be compared side by side.",
    ]);
    expect(report.summary.missingPlatforms).toEqual(["windows"]);
    expect(report.summary.failingPlatforms).toEqual(["linux"]);
    expect(report.prototype.platforms.find((platform: any) => platform.os === "macos")).toMatchObject({ required: false, equivalent: true });
    expect(report.decision.issues).toEqual([
      "Partial outcome requires all required platforms to have records; missing [windows].",
      'Partial outcome names failingOs "windows" but that platform recorded no gaps.',
      "A phasedPlan is only allowed after a pass decision.",
    ]);
    expect(report.blockers).toContain('Assessment: Assessment path is "doc/guide/tauri-migration.md", not "doc/tauri-migration.md".');
    expect(report.blockers).toContain("Prototype: Probe must add a disposable src-tauri/ beside app/, cad/, mesh/ and crates/.");
    expect(report.phasedPortAllowed).toBe(false);
  });

  it("validates arguments and exposes the read-class tool", async () => {
    const valid = (): TauriProbeOptions => baseOptions();
    const withOpt = (patch: Record<string, unknown>): (() => unknown) => () => evaluateTauriProbe({ ...valid(), ...patch } as never);
    const baseAssessment = valid().assessment;
    const baseProto = valid().prototype;
    const basePlatform = valid().prototype.platforms[0];
    const baseDecision = valid().decision;
    const withAssessment = (patch: Record<string, unknown>): (() => unknown) => () => evaluateTauriProbe({ ...valid(), assessment: { ...baseAssessment, ...patch } } as never);
    const withProto = (patch: Record<string, unknown>): (() => unknown) => () => evaluateTauriProbe({ ...valid(), prototype: { ...baseProto, ...patch } } as never);
    const withPlatform = (patch: Record<string, unknown>): (() => unknown) => () => evaluateTauriProbe({ ...valid(), prototype: { ...baseProto, platforms: [{ ...basePlatform, ...patch }] } } as never);
    const withChecks = (patch: Record<string, unknown>): (() => unknown) => () => evaluateTauriProbe({ ...valid(), prototype: { ...baseProto, platforms: [{ ...basePlatform, checks: { ...basePlatform.checks, ...patch } }] } } as never);
    const withMeasurements = (patch: Record<string, unknown>): (() => unknown) => () => evaluateTauriProbe({ ...valid(), prototype: { ...baseProto, platforms: [{ ...basePlatform, measurements: { ...basePlatform.measurements, ...patch } }] } } as never);
    const withDecision = (patch: Record<string, unknown>): (() => unknown) => () => evaluateTauriProbe({ ...valid(), decision: { ...baseDecision, ...patch } } as never);
    const withPlan = (plan: unknown): (() => unknown) => () => evaluateTauriProbe({ ...valid(), phasedPlan: plan } as never);

    expect(() => evaluateTauriProbe(null as never)).toThrow(/must be an object/);
    expect(withOpt({ assessment: null })).toThrow(/assessment must be an object/);
    expect(withAssessment({ path: "" })).toThrow(/assessment\.path/);
    expect(withAssessment({ present: "yes" })).toThrow(/assessment\.present must be a boolean/);
    expect(withAssessment({ sourceInspectionVersion: "" })).toThrow(/assessment\.sourceInspectionVersion/);
    expect(withAssessment({ electronRemainsReleaseTarget: "yes" })).toThrow(/electronRemainsReleaseTarget must be a boolean/);
    expect(withOpt({ prototype: null })).toThrow(/prototype must be an object/);
    expect(withProto({ disposableSrcTauri: "yes" })).toThrow(/disposableSrcTauri must be a boolean/);
    expect(withProto({ electronBuildKeptWorking: "yes" })).toThrow(/electronBuildKeptWorking must be a boolean/);
    expect(withProto({ requiredPlatforms: "linux" })).toThrow(/requiredPlatforms must be an array of 1 to 3/);
    expect(withProto({ requiredPlatforms: ["beos"] })).toThrow(/requiredPlatforms\[0\] must be linux, macos or windows/);
    expect(withProto({ requiredPlatforms: ["linux", "linux"] })).toThrow(/Duplicate prototype\.requiredPlatforms entry "linux"/);
    expect(withProto({ platforms: "x" })).toThrow(/platforms must be an array of up to 10/);
    expect(withProto({ platforms: [null] })).toThrow(/prototype\.platforms\[0\] must be an object/);
    expect(withPlatform({ os: "beos" })).toThrow(/os must be linux, macos or windows/);
    expect(() => evaluateTauriProbe({ ...valid(), prototype: { ...baseProto, platforms: [basePlatform, basePlatform] } } as never)).toThrow(/Duplicate prototype platform record/);
    expect(withPlatform({ architecture: "" })).toThrow(/architecture/);
    expect(withPlatform({ native: "yes" })).toThrow(/native must be a boolean/);
    expect(withPlatform({ live: "yes" })).toThrow(/live must be a boolean/);
    expect(withPlatform({ webview: "" })).toThrow(/webview/);
    expect(withPlatform({ webviewVersion: "" })).toThrow(/webviewVersion/);
    expect(withPlatform({ osVersion: "" })).toThrow(/osVersion/);
    expect(withPlatform({ driver: "" })).toThrow(/driver/);
    expect(withPlatform({ hardware: "" })).toThrow(/hardware/);
    expect(withPlatform({ commit: "" })).toThrow(/commit/);
    expect(withPlatform({ inputHashes: [] })).toThrow(/inputHashes must be an array of 1 to 100/);
    expect(withPlatform({ inputHashes: [""] })).toThrow(/inputHashes\[0\]/);
    expect(withPlatform({ buildFlags: "x" })).toThrow(/buildFlags must be an array of 0 to 200/);
    expect(withPlatform({ buildFlags: [""] })).toThrow(/buildFlags\[0\]/);
    expect(withChecks({ launchHomeAndViewers: "yes" })).toThrow(/launchHomeAndViewers must be a boolean/);
    expect(withChecks({ sidecarHost: "yes" })).toThrow(/sidecarHost must be a boolean/);
    expect(withChecks({ stepMeshMdpaVtkWorkflow: "yes" })).toThrow(/stepMeshMdpaVtkWorkflow must be a boolean/);
    expect(withChecks({ splitModesStateHistory: "yes" })).toThrow(/splitModesStateHistory must be a boolean/);
    expect(withChecks({ graphicsComputation: "yes" })).toThrow(/graphicsComputation must be a boolean/);
    expect(withChecks({ securityResources: "yes" })).toThrow(/securityResources must be a boolean/);
    expect(withChecks({ desktopIntegration: "yes" })).toThrow(/desktopIntegration must be a boolean/);
    expect(withChecks({ automation: "yes" })).toThrow(/automation must be a boolean/);
    expect(withChecks({ linuxWaylandAndX11: "yes" })).toThrow(/linuxWaylandAndX11 must be a boolean/);
    expect(withMeasurements({ stepOpenRatio: "x" })).toThrow(/stepOpenRatio must be a finite number/);
    expect(withMeasurements({ largeMdpaOpenRatio: "x" })).toThrow(/largeMdpaOpenRatio must be a finite number/);
    expect(withMeasurements({ vtkFpsRatio: "x" })).toThrow(/vtkFpsRatio must be a finite number/);
    expect(withMeasurements({ cameraRegression: "yes" })).toThrow(/cameraRegression must be a boolean/);
    expect(withMeasurements({ cameraFrameTimesRecorded: "yes" })).toThrow(/cameraFrameTimesRecorded must be a boolean/);
    expect(withMeasurements({ stateLosses: -1 })).toThrow(/stateLosses must be a non-negative integer/);
    expect(withMeasurements({ idleMemoryReductionPercent: "x" })).toThrow(/idleMemoryReductionPercent must be a finite number/);
    expect(withMeasurements({ runToRunVariationPercent: "x" })).toThrow(/runToRunVariationPercent must be a finite number/);
    expect(withMeasurements({ installerSizeSavingBytes: -1 })).toThrow(/installerSizeSavingBytes must be a non-negative integer/);
    expect(withMeasurements({ installerSizeSavingPercent: "x" })).toThrow(/installerSizeSavingPercent must be a finite number/);
    expect(withMeasurements({ installedSizeSavingBytes: -1 })).toThrow(/installedSizeSavingBytes must be a non-negative integer/);
    expect(withMeasurements({ installedSizeSavingPercent: "x" })).toThrow(/installedSizeSavingPercent must be a finite number/);
    expect(withOpt({ decision: null })).toThrow(/decision must be an object/);
    expect(withDecision({ outcome: "indecisive" })).toThrow(/decision\.outcome must be pass, partial or fail/);
    expect(withDecision({ rationale: "" })).toThrow(/decision\.rationale/);
    expect(withDecision({ failingOs: "beos" })).toThrow(/decision\.failingOs must be linux, macos, windows or null/);
    expect(withDecision({ failingCases: "x" })).toThrow(/decision\.failingCases must be an array/);
    expect(withDecision({ failingVersions: "x" })).toThrow(/decision\.failingVersions must be an array/);
    expect(withDecision({ repeatProbeYearly: "yes" })).toThrow(/repeatProbeYearly must be a boolean/);
    expect(withDecision({ moveToNonGoals: "yes" })).toThrow(/moveToNonGoals must be a boolean/);
    expect(withDecision({ reopeningConditions: "x" })).toThrow(/decision\.reopeningConditions must be an array/);
    expect(withPlan("x")).toThrow(/phasedPlan must be an array of up to 20/);
    expect(withPlan([null])).toThrow(/phasedPlan\[0\] must be an object/);
    expect(withPlan([{ phase: "rewrite", effort: "1 week", deliverable: "x" }])).toThrow(/phasedPlan\[0\]\.phase must be feasibility/);
    expect(withPlan([{ phase: "feasibility", effort: "1 week", deliverable: "x" }, { phase: "feasibility", effort: "1 week", deliverable: "x" }])).toThrow(/Duplicate phasedPlan phase "feasibility"/);
    expect(withPlan([{ phase: "feasibility", effort: "", deliverable: "x" }])).toThrow(/effort/);
    expect(withPlan([{ phase: "feasibility", effort: "1 week", deliverable: "" }])).toThrow(/deliverable/);

    const tool = tauriProbeTool();
    expect(tool.name).toBe("app__run_tauri_feasibility_probe");
    expect(tool.description).toMatch(/Never builds Tauri\/Electron, starts sidecars\/webviews\/runners or runs benchmarks/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; summary: { phasedPortAllowed: boolean } };
    expect(output.status).toBe("verified");
    expect(output.summary.phasedPortAllowed).toBe(true);
  });
});
