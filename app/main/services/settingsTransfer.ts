/** The dialogs and files behind Settings ▸ Advanced ▸ Back up and move settings. */
import { app, dialog, type BrowserWindow } from "electron";
import * as fs from "node:fs";
import * as path from "node:path";
import { t } from "../../shared/i18n";
import { registry, entryById, type SettingEntry } from "./settings/registry";
import { stateStore } from "./stateStore";
import { writeFileAtomic } from "./atomicWrite";
import { showOpenDialog, showSaveDialog } from "./dialogs";
import { backupName, buildSettingsFile, describePlan, parseSettingsFile, planSettingsImport, staleBackups } from "./settingsTransferCore";

const backupDir = () => path.join(app.getPath("userData"), "settings-backups");
const keybindingsFile = () => path.join(app.getPath("userData"), "keybindings.json");
const readText = (file: string): string | undefined => { try { return fs.readFileSync(file, "utf8"); } catch { return undefined; } };

function currentFile() {
  return buildSettingsFile({ entries: registry(), stored: key => stateStore.get(key), keybindings: readText(keybindingsFile()), appVersion: app.getVersion(), now: new Date() });
}

/** One dated copy per day, the newest seven kept. Never throws. */
export async function backupSettings(): Promise<void> {
  try {
    const dir = backupDir();
    await fs.promises.mkdir(dir, { recursive: true });
    const target = path.join(dir, backupName(new Date()));
    if (!fs.existsSync(target)) await writeFileAtomic(target, JSON.stringify(currentFile(), null, 2));
    for (const name of staleBackups(await fs.promises.readdir(dir))) await fs.promises.unlink(path.join(dir, name));
  } catch (error) {
    console.warn("[settings backup]", error);
  }
}

export async function exportSettings(): Promise<void> {
  const target = await showSaveDialog({ title: t("Export Settings"), defaultPath: "kkss-settings.json", filters: [{ name: "JSON", extensions: ["json"] }] });
  if (target) await writeFileAtomic(target, JSON.stringify(currentFile(), null, 2));
}

/** Shows what would change and applies it only on confirmation. */
export async function importSettings(parent: BrowserWindow, apply: (entry: SettingEntry, value: unknown) => Promise<void>, fromBackup = false): Promise<void> {
  const picked = await showOpenDialog({
    title: fromBackup ? t("Restore Settings Backup") : t("Import Settings"),
    ...(fromBackup ? { defaultPath: backupDir() } : {}),
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (!picked?.[0]) return;
  try {
    const plan = planSettingsImport(parseSettingsFile(fs.readFileSync(picked[0], "utf8"), app.getVersion()), {
      entries: registry(), stored: key => stateStore.get(key), isManaged: key => stateStore.isManaged(key),
      pathExists: p => fs.existsSync(p), keybindings: readText(keybindingsFile()),
    });
    if (!plan.changes.length && plan.keybindings === undefined) {
      await dialog.showMessageBox(parent, { type: "info", message: t("Nothing would change."), detail: describePlan(plan), buttons: ["OK"] });
      return;
    }
    const answer = await dialog.showMessageBox(parent, { type: "question", message: t("Apply these settings?"), detail: describePlan(plan), buttons: [t("Apply"), t("Cancel")], defaultId: 1, cancelId: 1 });
    if (answer.response !== 0) return;
    // A copy of what is about to be replaced.
    await fs.promises.mkdir(backupDir(), { recursive: true });
    await writeFileAtomic(path.join(backupDir(), "settings-before-import.json"), JSON.stringify(currentFile(), null, 2));
    for (const change of plan.changes) await apply(entryById(change.id)!, change.to);
    if (plan.keybindings !== undefined) await writeFileAtomic(keybindingsFile(), plan.keybindings);
  } catch (error) {
    await dialog.showMessageBox(parent, { type: "error", message: t("Settings could not be imported."), detail: error instanceof Error ? error.message : String(error), buttons: ["OK"] });
  }
}
