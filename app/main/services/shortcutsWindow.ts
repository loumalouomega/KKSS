/**
 * Help ▸ Keyboard Shortcuts… — a singleton window (the About pattern) listing
 * every accelerator in the built application menu, grouped by menu, so it
 * cannot drift from menu.ts. Customisation itself is keybindings.json in the
 * user data folder, validated at startup by services/keybindingsCore.ts and
 * applied by menu.ts; this window only shows the effective bindings, any
 * problems found in that file, and a button that opens it in the editor.
 */
import { BrowserWindow, ipcMain, Menu } from "electron";
import * as path from "node:path";
import type { MenuItem } from "electron";
import type { ShortcutsInit, ShortcutsToHost } from "../ipc";

export interface ShortcutsDeps {
  /** Fresh data at every open (the built menu may have been rebuilt). */
  getInit(): ShortcutsInit;
  /** Viewer single-key shortcuts (the CAD viewer's keymap-resolved table). */
  viewerRows(): ShortcutsInit["rows"];
  /** Create keybindings.json when missing and open it in the text editor. */
  openKeybindings(): void;
}

let outDir = "";
let deps: ShortcutsDeps | undefined;
let win: BrowserWindow | null = null;

export function configureShortcutsWindow(dir: string, d: ShortcutsDeps): void {
  outDir = dir;
  deps = d;
  ipcMain.on("shortcuts:toHost", (event, raw) => {
    if (!win || event.sender !== win.webContents) return;
    const msg = raw as ShortcutsToHost;
    if (msg.type === "openKeybindings") deps?.openKeybindings();
    else if (msg.type === "close") win.close();
  });
}

function cleanLabel(label: string): string {
  return label.replace(/^&/, "").replace(/&/g, "");
}

function collectRows(): ShortcutsInit["rows"] {
  const menu = Menu.getApplicationMenu();
  if (!menu) return [];
  const rows: ShortcutsInit["rows"] = [];
  const walk = (items: readonly MenuItem[], group: string): void => {
    for (const item of items) {
      if (item.submenu) walk(item.submenu.items, cleanLabel(item.label) || group);
      else if (item.accelerator) rows.push({ group, label: cleanLabel(item.label), accelerator: item.accelerator });
    }
  };
  walk(menu.items, "");
  try {
    rows.push(...(deps?.viewerRows() ?? []));
  } catch { /* a viewer catalogue failure never empties the menu list */ }
  return rows;
}

export function showShortcuts(): void {
  if (!deps) return;
  if (win && !win.isDestroyed()) {
    win.focus();
    return;
  }
  win = new BrowserWindow({
    width: 620,
    height: 680,
    minWidth: 440,
    minHeight: 360,
    title: "Keyboard Shortcuts",
    autoHideMenuBar: true,
    icon: path.join(outDir, "icon.png"),
    webPreferences: {
      preload: path.join(outDir, "preload", "shortcutsPreload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.on("closed", () => {
    win = null;
  });
  win.webContents.once("did-finish-load", () => {
    if (win && !win.isDestroyed()) {
      win.webContents.send("shortcuts:init", { ...deps!.getInit(), rows: collectRows() });
    }
  });
  void win.loadURL("kkss://app/renderer/shortcuts/shortcuts.html");
}
