import { describe, expect, it } from "vitest";
import { registry } from "../app/main/services/settings/registry";
import { buildSettingsFile, describePlan, isTransferable, parseSettingsFile, planSettingsImport, staleBackups } from "../app/main/services/settingsTransferCore";

const entries = registry();
const reader = (values: Record<string, unknown>) => (key: string) => values[key];
const build = (values: Record<string, unknown>, keybindings?: string) =>
  buildSettingsFile({ entries, stored: reader(values), keybindings, appVersion: "4.1.0", now: new Date("2026-01-02T00:00:00Z") });
const plan = (file: ReturnType<typeof build>, values: Record<string, unknown> = {}, exists = true) =>
  planSettingsImport(file, { entries, stored: reader(values), isManaged: () => false, pathExists: () => exists });

describe("settings transfer", () => {
  it("never carries secrets, accounts, the MCP server or approval settings", () => {
    const guarded = entries.filter(e => e.type === "secret" || e.category === "Cloud Accounts" || e.category === "MCP Server");
    expect(guarded.length).toBeGreaterThan(0);
    expect(guarded.some(isTransferable)).toBe(false);
    const file = build({ llmKeyAnthropic: "secret", llmToolApproval: "never", uiTheme: "dark", recentFiles: ["x"] });
    expect(Object.keys(file.settings)).toEqual(["appearance.uiTheme"]);
    expect(file.omitted).toContain("llm.toolApproval");
    expect(JSON.stringify(file)).not.toContain("secret");
    const forged = { ...file, settings: { "llm.toolApproval": "never" } };
    expect(plan(forged).changes).toEqual([]);
    expect(plan(forged).skipped[0]?.id).toBe("llm.toolApproval");
  });
  it("round-trips into defaults and lists what would change", () => {
    const file = parseSettingsFile(JSON.stringify(build({ uiTheme: "dark" }, "{}")), "4.1.0");
    const result = plan(file, { uiColorScheme: "jade" });
    expect(result.changes.map(c => [c.id, c.from, c.to])).toEqual([["appearance.uiTheme", undefined, "dark"], ["appearance.colorScheme", "jade", undefined]]);
    expect(result.keybindings).toBe("{}");
    expect(describePlan(result)).toContain("default → dark");
    expect(plan(build({ uiTheme: "dark" }), { uiTheme: "dark" }).changes).toEqual([]);
  });
  it("skips missing paths and invalid values, and refuses newer files", () => {
    const path = entries.find(e => e.type === "path" && isTransferable(e))!;
    const file = build({ [path.storeKey!]: "/opt/kratos" });
    expect(plan(file, {}, false)).toMatchObject({ changes: [], skipped: [{ id: path.id }] });
    expect(plan({ ...file, settings: { "appearance.uiTheme": "pink" } }).skipped[0]?.reason).toContain("not valid");
    expect(() => parseSettingsFile(JSON.stringify({ ...file, appVersion: "99.0.0" }), "4.1.0")).toThrow(/newer/);
    expect(() => parseSettingsFile("{}", "4.1.0")).toThrow(/not a KKSS/);
  });
  it("keeps seven dated copies", () => {
    const names = Array.from({ length: 9 }, (_, i) => `settings-2026-01-0${i + 1}.json`);
    expect(staleBackups([...names, "settings-before-import.json"])).toEqual(["settings-2026-01-02.json", "settings-2026-01-01.json"]);
  });
});
