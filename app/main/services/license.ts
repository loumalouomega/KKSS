/**
 * License dialog — a frameless singleton window (the About/What's-New
 * pattern from services/about.ts and services/whatsNew.ts) showing the
 * repo's LICENSE text. Help ▸ License… opens it; the renderer only posts a
 * close request back, so the contract is a tenth the size of About's.
 */
import { app, BrowserWindow, ipcMain } from "electron";
import * as fs from "fs";
import * as path from "path";
import type { LicenseInit, LicenseToHost, ThirdPartyNotice } from "../ipc";

let licenseOutDir = "";
let licenseWin: BrowserWindow | null = null;

export function configureLicense(outDir: string): void {
  licenseOutDir = outDir;

  ipcMain.on("license:toHost", (event, raw) => {
    if (!licenseWin || event.sender !== licenseWin.webContents) return;
    const msg = raw as LicenseToHost;
    if (msg.type === "close") licenseWin.close();
  });
}

export function showLicense(): void {
  if (licenseWin && !licenseWin.isDestroyed()) {
    licenseWin.focus();
    return;
  }

  const win = new BrowserWindow({
    width: 560,
    height: 720,
    frame: false,
    resizable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    minWidth: 380,
    minHeight: 300,
    webPreferences: {
      preload: path.join(licenseOutDir, "preload", "licensePreload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  licenseWin = win;

  win.on("closed", () => {
    licenseWin = null;
  });

  win.webContents.once("did-finish-load", () => {
    const init: LicenseInit = {
      version: app.getVersion(),
      text: licenseText(licenseOutDir),
      notices: collectThirdPartyNotices(licenseOutDir),
    };
    win.webContents.send("license:init", init);
  });
  void win.loadURL("kkss://app/renderer/license/license.html");
}

/** The LICENSE text beside the bundle, for the renderer to receive inline. */
export function licenseText(outDir: string): string {
  try {
    return fs.readFileSync(path.join(outDir, "LICENSE"), "utf8");
  } catch {
    return "";
  }
}

const NOTICE_FILE_RE = /^(?:LICENSE|NOTICE|THIRD_PARTY_NOTICES|COPYING)(?:\.[^/\\]+)?$/i;
const MAX_NOTICE_BYTES = 100 * 1024;

/**
 * Walks `outDir` for staged third-party license/notice files (excluding the root
 * `LICENSE` and `examples/`), returning component name, version (from sibling
 * `package.json` when present, else `"bundled"`), relative path, and text.
 */
export function collectThirdPartyNotices(outDir: string): ThirdPartyNotice[] {
  if (!outDir || !fs.existsSync(outDir)) return [];
  const results: ThirdPartyNotice[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 4) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(outDir, full).split(path.sep).join("/");
      if (entry.isDirectory()) {
        if (rel === "examples" || rel.startsWith("examples/")) continue;
        walk(full, depth + 1);
      } else if (entry.isFile() && rel !== "LICENSE" && NOTICE_FILE_RE.test(entry.name)) {
        try {
          const buf = fs.readFileSync(full);
          const text = buf.subarray(0, MAX_NOTICE_BYTES).toString("utf8");
          const dirName = path.dirname(rel);
          const component = dirName === "." ? entry.name : dirName.split("/").filter((s) => s !== "renderer" && s !== "dist").join("/") || dirName;
          let version = "bundled";
          const pkgPath = path.join(path.dirname(full), "package.json");
          if (fs.existsSync(pkgPath)) {
            try {
              const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { version?: unknown };
              if (typeof pkg.version === "string" && pkg.version) version = pkg.version;
            } catch { /* ignore */ }
          }
          results.push({ component, version, path: rel, text });
        } catch { /* ignore unreadable notice */ }
      }
    }
  };
  walk(outDir, 0);
  results.sort((a, b) => a.path.localeCompare(b.path));
  return results;
}
