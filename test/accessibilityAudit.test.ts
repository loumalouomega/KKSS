import { describe, expect, it } from "vitest";
import { evaluateAccessibilityAudit, accessibilityAuditTool, type AccessibilityAuditOptions } from "../app/main/services/workflows/accessibilityAudit";

const THEMES = ["vscode-dark", "vscode-light", "vscode-high-contrast", "vscode-high-contrast-light"] as const;
const LANGUAGES = ["en", "es"] as const;

function baseOptions(): AccessibilityAuditOptions {
  const appPages = THEMES.flatMap(theme => LANGUAGES.map(language => ({
    theme, language, status: "passed" as const, violationCount: 0, pagesChecked: 6,
  })));
  const viewers: AccessibilityAuditOptions["axe"]["viewers"] = [
    { viewer: "cad", languages: [...LANGUAGES], themes: [...THEMES], status: "passed", violationCount: 0 },
    { viewer: "mesh", languages: [...LANGUAGES], themes: [...THEMES], status: "passed", violationCount: 0 },
  ];
  return {
    axe: { appPages, viewers },
    manualSessions: [
      {
        id: "linux-nvda", platform: "linux", screenReader: "Orca 45", recordedAt: "2026-12-18T10:00:00Z", status: "issues-found",
        issues: [{ id: "ls-1", description: "Focus order skips project filter", filed: true, roadmapItemId: "display-scaling-acceptance", severity: "major" }],
      },
      { id: "windows-nvda", platform: "windows", screenReader: "NVDA 2026.1", recordedAt: "2026-12-18T11:00:00Z", status: "passed", issues: [] },
      { id: "macos-vo", platform: "macos", screenReader: "VoiceOver", recordedAt: "2026-12-18T12:00:00Z", status: "passed" },
    ],
    upstream: {
      meshForcedColors: { status: "implemented", evidence: "mesh PR forced-colours stylesheet verified 2026-12-18" },
      cadReducedMotion: { status: "implemented", evidence: "cad PR reduced-motion rule verified 2026-12-18" },
    },
  };
}

describe("accessibility acceptance audit", () => {
  it("verifies the axe app matrix, both viewer axe records, per-platform manual sessions with filed findings and implemented upstream rules", () => {
    const report = evaluateAccessibilityAudit(baseOptions()) as any;
    expect(report.version).toBe(1);
    expect(report.axe.appPages).toMatchObject({
      requiredThemes: [...THEMES], requiredLanguages: [...LANGUAGES], missingCombinations: [],
      passed: true, issues: [],
    });
    expect(report.axe.appPages.requiredCombinations).toHaveLength(8);
    expect(report.axe.appPages.records).toHaveLength(8);
    expect(report.axe.appPages.presentCombinations).toHaveLength(8);
    expect(report.axe.viewers.passed).toBe(true);
    expect(report.axe.viewers.issues).toEqual([]);
    expect(report.axe.viewers.records).toHaveLength(2);
    expect(report.axe.viewers.records[0]).toMatchObject({
      viewer: "cad", languages: ["en", "es"], themes: [...THEMES], status: "passed", violationCount: 0,
      upstreamIssueIds: [], missingLanguages: [], missingThemes: [], passed: true, issues: [],
    });
    expect(report.manualSessions.passed).toBe(true);
    expect(report.manualSessions.platformsCovered).toEqual(["linux", "windows", "macos"]);
    expect(report.manualSessions.platformsMissing).toEqual([]);
    expect(report.manualSessions.totalIssues).toBe(1);
    expect(report.manualSessions.filedIssues).toBe(1);
    expect(report.manualSessions.unfiledIssues).toBe(0);
    expect(report.manualSessions.records[0]).toMatchObject({
      id: "linux-nvda", platform: "linux", screenReader: "Orca 45", recordedAt: "2026-12-18T10:00:00Z", status: "issues-found",
      findingsTurnedIntoItems: true, passed: true, checks: [],
      issues: [{ id: "ls-1", description: "Focus order skips project filter", filed: true, roadmapItemId: "display-scaling-acceptance", severity: "major" }],
    });
    expect(report.manualSessions.records[2]).toMatchObject({ status: "passed", findingsTurnedIntoItems: false, passed: true, issues: [], checks: [] });
    expect(report.upstream).toEqual({
      meshForcedColors: { status: "implemented", evidence: "mesh PR forced-colours stylesheet verified 2026-12-18", passed: true, issues: [] },
      cadReducedMotion: { status: "implemented", evidence: "cad PR reduced-motion rule verified 2026-12-18", passed: true, issues: [] },
      passed: true, issues: [],
    });
    expect(report.summary).toEqual({
      appPageCombinations: 8, appPageRequiredCombinations: 8, appPagesPassed: true, viewerRecords: 2, viewersPassed: true,
      manualSessions: 3, manualPlatformsCovered: 3, manualTotalIssues: 1, manualFiledIssues: 1, manualPassed: true,
      upstreamImplemented: true, blockersCount: 0,
    });
    expect(report.status).toBe("verified");
    expect(report.blockers).toEqual([]);
    expect(report.requiresReview).toBe(true);
    expect(report.applied).toBe(false);
    expect(report.executionAllowed).toBe(false);
    expect(report.findings[0]).toBe("Accessibility acceptance audit: axe app-page records 8/8 (passed=true), viewer axe records 2/2 (passed=true), manual sessions 3 covering 3/3 platform(s) with 1/1 issue(s) filed (passed=true), upstream rules implemented=true, blockers 0, status verified.");
    expect(report.findings).toContain('Viewer axe "cad": languages [en, es], themes [vscode-dark, vscode-light, vscode-high-contrast, vscode-high-contrast-light], status passed, violations 0, upstream issues [], passed=true.');
    expect(report.findings).toContain('Manual session "linux-nvda" (linux, Orca 45, recorded 2026-12-18T10:00:00Z): status issues-found, findings 1, findingsTurnedIntoItems=true, passed=true. Findings: ls-1 -> display-scaling-acceptance [major] Focus order skips project filter');
    expect(report.findings).toContain("Read-only audit: no browser, Electron window, axe-core run, screen reader, viewer, DOM, screenshot, issue tracker or file was opened, run or modified; all axe results, manual session records and upstream rule evidence are supplied declarations (requiresReview=true, applied=false, executionAllowed=false).");
    expect(report.formula).toMatch(/axe\.appPages must contain one record/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied declarations/);
    expect(report.exclusions.join(" ")).toMatch(/No axe-core injection/);
  });

  it("flags missing/duplicate/failed axe app records, incomplete or violating viewer records, unfiled/unlinked/passed-with-issues manual sessions, missing platforms and pending/unevidenced upstream rules", () => {
    const options = baseOptions();
    options.axe.appPages = options.axe.appPages.slice(0, 6);
    options.axe.appPages.push({ ...options.axe.appPages[0] }); // duplicate, missing 2 combos
    const lightEn = options.axe.appPages.findIndex(entry => entry.theme === "vscode-light" && entry.language === "en");
    options.axe.appPages[lightEn] = { ...options.axe.appPages[lightEn], status: "failed", violationCount: 3 };
    options.axe.viewers = [
      { viewer: "cad", languages: ["en"], themes: ["vscode-dark", "vscode-light"], status: "failed", violationCount: 2, upstreamIssueIds: ["cad-1"] },
    ];
    options.manualSessions = [
      {
        id: "linux-bad", platform: "linux", screenReader: "Orca", recordedAt: "2026-12-18T10:00:00Z", status: "issues-found",
        issues: [
          { id: "ls-2", description: "Unlabelled button", filed: false, roadmapItemId: null },
          { id: "ls-3", description: "Focus trap", filed: true },
        ],
      },
      { id: "win-bad", platform: "windows", screenReader: "NVDA", recordedAt: "2026-12-18T11:00:00Z", status: "failed", issues: [] },
      { id: "mac-pass", platform: "macos", screenReader: "VoiceOver", recordedAt: "2026-12-18T12:00:00Z", status: "passed", issues: [{ id: "m-1", description: "Unexpected issue", filed: true, roadmapItemId: "x" }] },
      { id: "mac-empty", platform: "macos", screenReader: "VoiceOver", recordedAt: "2026-12-18T13:00:00Z", status: "issues-found", issues: [] },
    ];
    options.upstream = {
      meshForcedColors: { status: "pending" },
      cadReducedMotion: { status: "implemented", evidence: null },
    };
    const report = evaluateAccessibilityAudit(options) as any;
    expect(report.status).toBe("gaps");
    expect(report.axe.appPages.passed).toBe(false);
    expect(report.axe.appPages.missingCombinations).toHaveLength(2);
    expect(report.axe.appPages.issues).toEqual(expect.arrayContaining([
      'Axe run for vscode-light/en status is "failed".',
      "Axe run for vscode-light/en reported 3 violation(s).",
      "Duplicate axe app-page record for vscode-dark/en.",
      "Missing axe app-page record for vscode-high-contrast-light/en.",
      "Missing axe app-page record for vscode-high-contrast-light/es.",
    ]));
    expect(report.axe.viewers.issues).toEqual(expect.arrayContaining([
      'Missing axe viewer record for "mesh".',
      'Axe pass into the cad viewer is missing language(s): es.',
      "Axe pass into the cad viewer is missing theme(s): vscode-high-contrast, vscode-high-contrast-light.",
      'Axe pass into the cad viewer status is "failed".',
      'Axe pass into the cad viewer reports 2 violation(s).',
      'Axe pass into the cad viewer still depends on unresolved upstream issue(s): cad-1.',
    ]));
    expect(report.manualSessions.records.find((session: any) => session.id === "linux-bad").checks).toEqual([
      'Manual session issue "ls-2" is not filed.',
      'Manual session issue "ls-2" has no roadmap item id.',
      'Manual session issue "ls-3" has no roadmap item id.',
    ]);
    expect(report.manualSessions.records.find((session: any) => session.id === "linux-bad").issues[0]).toMatchObject({ id: "ls-2", severity: "major", filed: false, roadmapItemId: null });
    expect(report.manualSessions.records.find((session: any) => session.id === "win-bad").checks).toEqual(['Manual session "win-bad" on windows failed.']);
    expect(report.manualSessions.records.find((session: any) => session.id === "mac-pass").checks).toEqual(['Manual session "mac-pass" is marked passed but records 1 issue(s).']);
    expect(report.manualSessions.records.find((session: any) => session.id === "mac-empty").checks).toEqual(['Manual session "mac-empty" is marked issues-found but records no issues.']);
    expect(report.manualSessions.platformsCovered).toEqual([]);
    expect(report.manualSessions.platformsMissing).toEqual([]);
    expect(report.manualSessions.passed).toBe(false);
    expect(report.manualSessions.records.find((session: any) => session.id === "win-bad").passed).toBe(false);
    expect(report.manualSessions.records.find((session: any) => session.id === "mac-pass").passed).toBe(false);
    expect(report.upstream.issues).toEqual([
      "Mesh forced-colours rules: status is pending, not implemented.",
      "CAD reduced-motion rule: implemented status has no evidence.",
    ]);
    expect(report.blockers).toContain('Axe app pages: Axe run for vscode-light/en status is "failed".');
    expect(report.blockers).toContain('Axe viewers: Missing axe viewer record for "mesh".');
    expect(report.blockers).toContain('Manual sessions: Session "win-bad": Manual session "win-bad" on windows failed.');
    expect(report.blockers).toContain("Upstream accessibility: Mesh forced-colours rules: status is pending, not implemented.");
    expect(report.summary.blockersCount).toBe(report.blockers.length);
    expect(report.findings.some((line: string) => line.includes('Manual session "linux-bad"') && line.includes("ls-2 (unfiled) (no item) [major] Unlabelled button"))).toBe(true);
  });

  it("validates arguments and exposes the read-class tool", async () => {
    const valid = (): AccessibilityAuditOptions => baseOptions();
    const withOpt = (patch: Record<string, unknown>): (() => unknown) => () => evaluateAccessibilityAudit({ ...valid(), ...patch } as never);
    const baseApp = valid().axe.appPages[0];
    const baseViewer = valid().axe.viewers[0];
    const baseSession = valid().manualSessions[0];
    const baseIssue = baseSession.issues![0];
    const withApp = (app: unknown): (() => unknown) => () => evaluateAccessibilityAudit({ ...valid(), axe: { ...valid().axe, appPages: [app] } } as never);
    const withViewer = (viewer: unknown): (() => unknown) => () => evaluateAccessibilityAudit({ ...valid(), axe: { ...valid().axe, viewers: [viewer] } } as never);
    const withSession = (session: unknown): (() => unknown) => () => evaluateAccessibilityAudit({ ...valid(), manualSessions: [session] } as never);
    const withIssue = (issue: unknown): (() => unknown) => () => evaluateAccessibilityAudit({ ...valid(), manualSessions: [{ ...baseSession, issues: [issue] }] } as never);
    const withUpstream = (rule: "meshForcedColors" | "cadReducedMotion", value: unknown): (() => unknown) => () => evaluateAccessibilityAudit({ ...valid(), upstream: { ...valid().upstream, [rule]: value } } as never);

    expect(() => evaluateAccessibilityAudit(null as never)).toThrow(/must be an object/);
    expect(withOpt({ axe: null })).toThrow(/axe must be an object/);
    expect(withOpt({ axe: { ...valid().axe, appPages: "x" } })).toThrow(/axe\.appPages must be an array of up to 1000/);
    expect(withApp(null)).toThrow(/axe\.appPages\[0\] must be an object/);
    expect(withApp({ ...baseApp, theme: "dark" })).toThrow(/theme must be vscode-dark/);
    expect(withApp({ ...baseApp, language: "fr" })).toThrow(/language must be en or es/);
    expect(withApp({ ...baseApp, status: "ok" })).toThrow(/status must be passed, failed or skipped/);
    expect(withApp({ ...baseApp, violationCount: -1 })).toThrow(/violationCount must be a non-negative integer/);
    expect(withApp({ ...baseApp, pagesChecked: 1.5 })).toThrow(/pagesChecked must be a non-negative integer/);
    expect(withOpt({ axe: { ...valid().axe, viewers: "x" } })).toThrow(/axe\.viewers must be an array of up to 20/);
    expect(withViewer(null)).toThrow(/axe\.viewers\[0\] must be an object/);
    expect(withViewer({ ...baseViewer, viewer: "home" })).toThrow(/viewer must be cad or mesh/);
    expect(() => evaluateAccessibilityAudit({ ...valid(), axe: { ...valid().axe, viewers: [baseViewer, baseViewer] } })).toThrow(/Duplicate axe viewer record for "cad"/);
    expect(withViewer({ ...baseViewer, languages: "en" })).toThrow(/languages must be an array of up to 2/);
    expect(withViewer({ ...baseViewer, languages: ["en", "en"] })).toThrow(/languages must not contain duplicates/);
    expect(withViewer({ ...baseViewer, languages: ["fr"] })).toThrow(/languages\[0\] must be en or es/);
    expect(withViewer({ ...baseViewer, themes: "dark" })).toThrow(/themes must be an array of up to 4/);
    expect(withViewer({ ...baseViewer, themes: ["dark"] })).toThrow(/themes\[0\] must be a supported theme/);
    expect(withViewer({ ...baseViewer, themes: ["vscode-dark", "vscode-dark"] })).toThrow(/themes must not contain duplicates/);
    expect(withViewer({ ...baseViewer, status: "ok" })).toThrow(/status must be passed, failed or skipped/);
    expect(withViewer({ ...baseViewer, violationCount: -1 })).toThrow(/violationCount must be a non-negative integer/);
    expect(withViewer({ ...baseViewer, upstreamIssueIds: "x" })).toThrow(/upstreamIssueIds must be an array of up to 100/);
    expect(withViewer({ ...baseViewer, upstreamIssueIds: [""] })).toThrow(/upstreamIssueIds\[0\]/);
    expect(withOpt({ manualSessions: "x" })).toThrow(/manualSessions must be an array of up to 200/);
    expect(withSession(null)).toThrow(/manualSessions\[0\] must be an object/);
    expect(withSession({ ...baseSession, id: "" })).toThrow(/manualSessions\[0\]\.id/);
    expect(() => evaluateAccessibilityAudit({ ...valid(), manualSessions: [baseSession, baseSession] })).toThrow(/Duplicate manual session id "linux-nvda"/);
    expect(withSession({ ...baseSession, platform: "beos" })).toThrow(/platform must be linux, windows or macos/);
    expect(withSession({ ...baseSession, screenReader: "" })).toThrow(/screenReader/);
    expect(withSession({ ...baseSession, recordedAt: "bad" })).toThrow(/recordedAt must be an ISO-8601 timestamp/);
    expect(withSession({ ...baseSession, status: "ok" })).toThrow(/status must be passed, issues-found, failed or not-recorded/);
    expect(withSession({ ...baseSession, issues: "x" })).toThrow(/issues must be an array of up to 500/);
    expect(withIssue(null)).toThrow(/issues\[0\] must be an object/);
    expect(withIssue({ ...baseIssue, severity: "critical" })).toThrow(/severity must be blocker, major or minor/);
    expect(withIssue({ ...baseIssue, id: "" })).toThrow(/issues\[0\]\.id/);
    expect(withIssue({ ...baseIssue, description: "" })).toThrow(/issues\[0\]\.description/);
    expect(withIssue({ ...baseIssue, filed: "yes" })).toThrow(/issues\[0\]\.filed must be a boolean/);
    expect(withIssue({ ...baseIssue, roadmapItemId: "" })).toThrow(/issues\[0\]\.roadmapItemId/);
    expect(withOpt({ upstream: null })).toThrow(/upstream must be an object/);
    expect(withUpstream("meshForcedColors", null)).toThrow(/upstream\.meshForcedColors must be an object/);
    expect(withUpstream("meshForcedColors", { status: "in-progress" })).toThrow(/status must be implemented or pending/);
    expect(withUpstream("cadReducedMotion", { status: "implemented", evidence: "" })).toThrow(/upstream\.cadReducedMotion\.evidence/);
    expect(withIssue({ ...baseIssue, severity: "blocker" })).not.toThrow();

    const tool = accessibilityAuditTool();
    expect(tool.name).toBe("app__run_accessibility_acceptance_audit");
    expect(tool.description).toMatch(/Never runs axe, browsers, viewers, screen readers or issue trackers/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; summary: { manualPlatformsCovered: number } };
    expect(output.status).toBe("verified");
    expect(output.summary.manualPlatformsCovered).toBe(3);
  });
});
