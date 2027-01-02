/** Narrow WebviewPanel adapter for two trusted pages: mesh's standalone scientific plot builder and cad's drawing sheet form. */
import { BrowserWindow, ipcMain } from "electron";
import * as fs from "node:fs";
import * as path from "node:path";
import { currentAppearance, windowBackground } from "./appearance";
import { toast } from "./notifications";

/** Like MeshHost, consume the trusted build-generated page, never arbitrary HTML. */
export const createPlotPanel = (title: string) =>
  createScriptPanel({ title, channel: "plots", width: 1200, height: 800, what: "scientific plots", address: () => "kkss://app/renderer/mesh/plots.html" });

/** The form is built by cad's own `drawingSheetFormHtml`, with this document's name and layers in it. */
export const createSheetFormPanel = (title: string) =>
  createScriptPanel({ title, channel: "sheet", width: 640, height: 880, what: "the drawing sheet form", address: (html) => {
    const css = fs.readFileSync(path.join(__dirname, "renderer/theme/vscode-vars.css"), "utf8");
    return `data:text/html;charset=utf-8,${encodeURIComponent(sheetFormPage(html, css, currentAppearance().kind))}`;
  } });

/** Adds the theme and the bridge to the host. The page's own CSP lets only scripts with its nonce run. */
export function sheetFormPage(html: string, css: string, kind: string): string {
  const nonce = /'nonce-(\w+)'/.exec(html)?.[1];
  if (!nonce) throw new Error("The drawing sheet form carries no script nonce.");
  return html
    .replace("</head>", () => `<style>${css}</style><script nonce="${nonce}">window.acquireVsCodeApi = () => ({ postMessage: (m) => window.__kkss.post(m) });</script></head>`)
    .replace("<body>", `<body class="${kind}">`);
}

function createScriptPanel(page: { title: string; channel: string; width: number; height: number; what: string; address: (html: string) => string }) {
  const toHost = `${page.channel}:toHost`, initialState = `${page.channel}:initialState`;
  const win = new BrowserWindow({
    title: page.title, width: page.width, height: page.height, show: false, backgroundColor: windowBackground(),
    webPreferences: {
      preload: path.join(__dirname, "preload/viewPreload.js"),
      additionalArguments: [`--kkss-channel=${page.channel}`],
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  const handlers = new Set<(message: unknown) => void>();
  const disposed = new Set<() => void>();
  const receive = (event: Electron.IpcMainEvent, message: unknown) => {
    if (event.sender === win.webContents) for (const handler of handlers) handler(message);
  };
  const initial = (event: Electron.IpcMainEvent) => {
    if (event.sender === win.webContents) event.returnValue = {};
  };
  ipcMain.on(toHost, receive);
  ipcMain.on(initialState, initial);
  win.webContents.on("will-navigate", event => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.on("closed", () => {
    ipcMain.removeListener(toHost, receive);
    ipcMain.removeListener(initialState, initial);
    for (const callback of disposed) callback();
    handlers.clear(); disposed.clear();
  });
  let html = "";
  return {
    webview: {
      cspSource: "kkss:",
      asWebviewUri: (uri: { fsPath: string }) => {
        const name = path.relative(path.join(__dirname, "media"), uri.fsPath);
        if (name.startsWith("..") || path.isAbsolute(name)) throw new Error("Plot asset outside media root");
        return `kkss://app/renderer/mesh/${name.split(path.sep).map(encodeURIComponent).join("/")}`;
      },
      get html() { return html; },
      set html(value: string) {
        html = value;
        void win.loadURL(page.address(value)).then(() => {
          if (!win.isDestroyed()) win.show();
        }).catch(error => { toast("error", `Could not open ${page.what}: ${String(error)}`); if (!win.isDestroyed()) win.close(); });
      },
      postMessage: async (message: unknown) => {
        if (win.isDestroyed()) return false;
        win.webContents.send(`${page.channel}:toWebview`, message); return true;
      },
      onDidReceiveMessage: (callback: (message: unknown) => void) => {
        handlers.add(callback); return { dispose: () => { handlers.delete(callback); } };
      },
    },
    onDidDispose: (callback: () => void) => {
      disposed.add(callback); return { dispose: () => { disposed.delete(callback); } };
    },
    dispose: () => { if (!win.isDestroyed()) win.close(); },
  };
}
