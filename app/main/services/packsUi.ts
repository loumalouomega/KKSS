/** File ▸ Packs…: install, export, turn on scripts and remove, without the assistant. */
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { dialog, shell } from "electron";
import { t } from "../../shared/i18n";
import { showOpenDialog, showSaveDialog } from "./dialogs";
import { toast } from "./notifications";
import { showQuickPick } from "./quickPick";
import { enablePackScripts, exportPack, installedPacks, installPack, packPath, packScripts, removePack } from "./workflows/packs";

export { packTools } from "./workflows/packs";
export { turnRuns } from "./workflows/turnRuns";

/** Every project file a pack can carry. */
async function packable(root: string): Promise<string[]> {
  const found: string[] = [];
  for (const top of [".kratos/materials", ".kratos/problemtypes", "cad-preview-mesh-presets.json", "cad-preview-macros.json"]) {
    const full = path.join(root, top);
    const stat = await fs.stat(full).catch(() => undefined);
    const files = !stat ? [] : stat.isFile() ? [top]
      : (await fs.readdir(full, { recursive: true, withFileTypes: true })).filter(e => e.isFile())
        .map(e => path.relative(root, path.join(e.parentPath, e.name)).split(path.sep).join("/"));
    found.push(...files.filter(packPath));
  }
  return found;
}

const pickInstalled = async (root: string): Promise<string | undefined> => {
  const packs = await installedPacks(root);
  if (!packs.length) { toast("info", t("No pack is installed in this project.")); return undefined; }
  return (await showQuickPick(packs.map(p => ({ label: p.name, description: `${p.version} · ${p.licence}` })), { title: t("Choose a pack") }))?.label;
};

/** Shows what would run and turns it on only when the user says so. */
async function offerScripts(root: string, name: string): Promise<void> {
  const state = await packScripts(root, name);
  if (!state.scripts.length) return void toast("info", t("This pack holds no problemtypes or macros."));
  if (state.on) return void toast("info", t("The scripts of this pack are already on."));
  for (;;) {
    const { response } = await dialog.showMessageBox({
      type: "warning", defaultId: 2, cancelId: 2,
      buttons: [t("Turn on"), t("Show files"), t("Keep off")],
      message: t("{0} holds problemtypes or macros that can run code. Review them before you turn them on.", { 0: name }),
      detail: state.scripts.join("\n"),
    });
    if (response === 1) { await shell.openPath(state.folder); continue; }
    if (response === 0) { await enablePackScripts(root, name); toast("info", t("Scripts turned on. Previews opened from now on can use them.")); }
    return;
  }
}

export async function managePacks(root: string | undefined, version: string): Promise<void> {
  try {
    if (!root) throw new Error(t("Choose a project folder on Home first."));
    const actions = [
      { id: "install", label: t("Install a pack…") },
      { id: "export", label: t("Export a pack…") },
      { id: "scripts", label: t("Turn on a pack's scripts…") },
      { id: "remove", label: t("Remove a pack…") },
    ];
    const action = (await showQuickPick(actions, { title: t("Packs") }))?.id;
    if (action === "install") {
      const picked = await showOpenDialog({ title: t("Install a pack…"), filters: [{ name: "Zip", extensions: ["zip"] }] });
      if (!picked?.[0]) return;
      const pack = await installPack(root, await fs.readFile(picked[0]), version);
      toast("info", t("Installed {0} {1}.", { 0: pack.name, 1: pack.version }));
      if ((await packScripts(root, pack.name)).scripts.length) await offerScripts(root, pack.name);
    } else if (action === "export") {
      const files = await packable(root);
      if (!files.length) return void toast("info", t("This project holds no materials, presets, problemtypes or macros to pack."));
      const chosen = await showQuickPick(files.map(label => ({ label })), { title: t("Files to pack"), canPickMany: true });
      if (!chosen?.length) return;
      const licence = (await showQuickPick(["CC0-1.0", "CC-BY-4.0", "MIT", "GPL-3.0-or-later", t("All rights reserved")].map(label => ({ label })), { title: t("Licence of these files") }))?.label;
      if (!licence) return;
      const out = await showSaveDialog({ title: t("Export a pack…"), defaultPath: "team-pack.zip", filters: [{ name: "Zip", extensions: ["zip"] }] });
      if (!out) return;
      const name = path.basename(out, ".zip").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64) || "pack";
      await exportPack(root, { name, version: "1.0.0", licence, minimumKkss: version.split("-")[0]!, requires: [] }, chosen.map(c => c.label), out);
      toast("info", t("Pack written to {0}.", { 0: path.basename(out) }));
    } else if (action === "scripts") {
      const name = await pickInstalled(root);
      if (name) await offerScripts(root, name);
    } else if (action === "remove") {
      const name = await pickInstalled(root);
      if (!name) return;
      const result = await removePack(root, name);
      toast("info", t("Removed {0}: {1} files deleted, {2} changed files kept.", { 0: name, 1: result.removed.length, 2: result.kept.length }));
    }
  } catch (error) {
    toast("error", (error as Error).message);
  }
}
