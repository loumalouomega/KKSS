/**
 * Export, import and backup of the settings. Pure: the caller supplies the
 * registry, the store reads, the file system checks and the writes.
 *
 * Only registry settings travel, so nothing else in state.json (encrypted
 * keys and tokens, cloud accounts, recent files) can leak into a file.
 * Settings that decide what may run or be reached are left out as well: a
 * file someone sent must not turn them on or off.
 */
import type { SettingEntry, SettingValue } from "./settings/registry";
import { toStored } from "./settings/registry";

export const SETTINGS_FORMAT = "kkss-settings";
export const SETTINGS_FORMAT_VERSION = 1;
export const BACKUP_KEEP = 7;

/** Registry ids never exported or imported. */
const GUARDED = new Set(["llm.toolApproval", "llm.hooks"]);

export function isTransferable(entry: SettingEntry): boolean {
  return !!entry.storeKey && entry.type !== "secret" && entry.type !== "action" &&
    entry.category !== "Cloud Accounts" && entry.category !== "MCP Server" && !GUARDED.has(entry.id);
}

export interface SettingsFile {
  format: typeof SETTINGS_FORMAT;
  version: number;
  appVersion: string;
  exportedAt: string;
  settings: Record<string, SettingValue>;
  /** keybindings.json as text, when the user has one. */
  keybindings?: string;
  omitted: string[];
}

export function buildSettingsFile(input: {
  entries: readonly SettingEntry[];
  stored: (key: string) => unknown;
  keybindings?: string;
  appVersion: string;
  now: Date;
}): SettingsFile {
  const settings: Record<string, SettingValue> = {};
  const omitted = ["API keys, tokens and passwords", "cloud accounts", "the MCP server settings", "recent files and window layout"];
  for (const entry of input.entries) {
    if (GUARDED.has(entry.id)) { omitted.push(entry.id); continue; }
    if (!isTransferable(entry)) continue;
    const value = input.stored(entry.storeKey!);
    // Unset settings stay unset, so a restore returns them to the default.
    const result = value === undefined ? undefined : toStored(entry, value);
    if (result?.ok && result.value !== undefined) settings[entry.id] = result.value;
  }
  return {
    format: SETTINGS_FORMAT, version: SETTINGS_FORMAT_VERSION, appVersion: input.appVersion, exportedAt: input.now.toISOString(),
    settings, ...(input.keybindings ? { keybindings: input.keybindings } : {}), omitted,
  };
}

/** Compares dotted release numbers, ignoring any prerelease suffix. */
function isNewer(a: string, b: string): boolean {
  const parts = (v: string) => v.split("-", 1)[0]!.split(".").map(Number);
  const x = parts(a), y = parts(b);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

export function parseSettingsFile(text: string, appVersion: string): SettingsFile {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error("This is not a KKSS settings file."); }
  const file = raw as Partial<SettingsFile> | null;
  if (!file || file.format !== SETTINGS_FORMAT || typeof file.settings !== "object" || !file.settings || Array.isArray(file.settings)) throw new Error("This is not a KKSS settings file.");
  if (file.version !== SETTINGS_FORMAT_VERSION || (typeof file.appVersion === "string" && isNewer(file.appVersion, appVersion))) {
    throw new Error(`These settings come from a newer KKSS (${file.appVersion ?? "unknown"}). Update KKSS first.`);
  }
  return file as SettingsFile;
}

export interface SettingsChange { id: string; label: string; from: SettingValue | undefined; to: SettingValue | undefined }
export interface SettingsPlan { changes: SettingsChange[]; skipped: { id: string; reason: string }[]; keybindings?: string }

/**
 * What importing would change. A setting the file does not name goes back to
 * its default, so the result matches the exporting computer.
 */
export function planSettingsImport(file: SettingsFile, input: {
  entries: readonly SettingEntry[];
  stored: (key: string) => unknown;
  isManaged: (key: string) => boolean;
  pathExists: (path: string) => boolean;
  keybindings?: string;
}): SettingsPlan {
  const changes: SettingsChange[] = [], skipped: SettingsPlan["skipped"] = [];
  const known = new Set<string>();
  for (const entry of input.entries) {
    if (!isTransferable(entry)) continue;
    known.add(entry.id);
    const present = Object.prototype.hasOwnProperty.call(file.settings, entry.id);
    const next = present ? toStored(entry, file.settings[entry.id]) : { ok: true as const, value: undefined };
    if (!next.ok) { skipped.push({ id: entry.id, reason: "the value is not valid here" }); continue; }
    const current = input.stored(entry.storeKey!);
    const currentStored = current === undefined ? { ok: true as const, value: undefined } : toStored(entry, current);
    const from = currentStored.ok ? currentStored.value : undefined;
    if (JSON.stringify(from) === JSON.stringify(next.value)) continue;
    if (input.isManaged(entry.storeKey!)) { skipped.push({ id: entry.id, reason: "managed by your administrator" }); continue; }
    if (entry.type === "path" && typeof next.value === "string" && /^([A-Za-z]:[\\/]|[\\/])/.test(next.value) && !input.pathExists(next.value)) {
      skipped.push({ id: entry.id, reason: `${next.value} does not exist on this computer` });
      continue;
    }
    changes.push({ id: entry.id, label: entry.label, from, to: next.value });
  }
  for (const id of Object.keys(file.settings)) if (!known.has(id)) skipped.push({ id, reason: "not a setting this version imports" });
  const keybindings = typeof file.keybindings === "string" && file.keybindings !== input.keybindings ? file.keybindings : undefined;
  return { changes, skipped, ...(keybindings !== undefined ? { keybindings } : {}) };
}

/** The confirmation text: what changes, and what stays. */
export function describePlan(plan: SettingsPlan, limit = 20): string {
  const show = (v: SettingValue | undefined) => v === undefined ? "default" : typeof v === "string" ? v : JSON.stringify(v);
  const lines = plan.changes.slice(0, limit).map(c => `${c.label}: ${show(c.from)} → ${show(c.to)}`);
  if (plan.changes.length > limit) lines.push(`… ${plan.changes.length - limit} more`);
  if (plan.keybindings !== undefined) lines.push("Keyboard shortcuts (apply after a restart)");
  if (plan.skipped.length) lines.push("", "Not applied:", ...plan.skipped.slice(0, limit).map(s => `${s.id}: ${s.reason}`));
  return lines.join("\n");
}

export const backupName = (now: Date): string => `settings-${now.toISOString().slice(0, 10)}.json`;

/** Backup files beyond the newest `BACKUP_KEEP`. */
export function staleBackups(names: readonly string[]): string[] {
  return names.filter(n => /^settings-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().reverse().slice(BACKUP_KEEP);
}
