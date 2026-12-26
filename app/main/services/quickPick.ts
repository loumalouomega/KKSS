import { t } from "../../shared/i18n";
/**
 * Modal picker window — the Electron replacement for vscode.window.
 * showQuickPick (single- or multi-select, `canPickMany`) and showInputBox,
 * backed by app/renderer/picker/.
 */
import type { TutorialGallery, GalleryEntry } from "../../shared/tutorialGallery";
import { BrowserWindow, dialog, ipcMain, screen } from "electron";
import * as path from "path";

export interface QuickPickItem {
  label: string;
  description?: string;
  /** Shown but not selectable (command palette disabled entries). */
  disabled?: boolean;
}

type PickerInit =
  | TutorialGallery
  | { kind: "pick"; title: string; items: QuickPickItem[]; multi?: boolean; locate?: boolean; filterable?: boolean; filterPlaceholder?: string; termFilter?: boolean }
  | { kind: "input"; title: string; prompt?: string; value?: string; placeholder?: string };

type PickerReply =
  | { type: "picked"; index: number }
  | { type: "pickedMany"; indexes: number[] }
  | { type: "input"; value: string }
  | { type: "help"; index: number }
  | { type: "cancel" };

function openPicker(
  init: PickerInit,
  outDir: string,
  onHelp?: (index: number) => void
): Promise<PickerReply | undefined> {
  return new Promise((resolve) => {
    const gallery = init.kind === "gallery";
    const area = gallery ? screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workAreaSize : undefined;
    const height = init.kind === "input" ? 150 : Math.min(420, 110 + init.items.length * 30);
    const win = new BrowserWindow({
      width: area ? Math.min(1020, area.width) : 460,
      height: area ? Math.min(752, area.height) : height,
      frame: false,
      resizable: gallery,
      ...(gallery ? { minWidth: 380, minHeight: 360 } : {}),
      alwaysOnTop: true,
      skipTaskbar: true,
      webPreferences: {
        preload: path.join(outDir, "preload", "pickerPreload.js"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    let settled = false;
    const finish = (reply: PickerReply | undefined) => {
      if (settled) return;
      settled = true;
      ipcMain.removeListener("picker:toHost", onMessage);
      if (!win.isDestroyed()) win.close();
      resolve(reply);
    };

    const onMessage = (event: Electron.IpcMainEvent, reply: PickerReply) => {
      if (event.sender !== win.webContents) return;
      // F1 help keeps the picker open: the caller explains the highlighted
      // row and the user keeps browsing (command palette).
      if (reply.type === "help" && onHelp) {
        onHelp(reply.index);
        return;
      }
      finish(reply);
    };
    ipcMain.on("picker:toHost", onMessage);
    win.on("closed", () => finish(undefined));

    win.webContents.once("did-finish-load", () => {
      win.webContents.send("picker:init", init);
    });
    void win.loadURL("kkss://app/renderer/picker/picker.html");
  });
}

let pickerOutDir = "";
export function configurePicker(outDir: string): void {
  pickerOutDir = outDir;
}

/**
 * `canPickMany` opens the list with toggling rows (Space/click) and resolves
 * to the checked items — an empty array is possible and is the caller's
 * "nothing selected"; cancel resolves to undefined. Far fewer lines than
 * VS Code's two overloads: the single-pick form still resolves on the first
 * click, unchanged.
 */
export function showQuickPick<T extends QuickPickItem>(
  items: T[],
  options?: { placeHolder?: string; title?: string; canPickMany?: false; locate?: boolean; filterable?: boolean; filterPlaceholder?: string; termFilter?: boolean; onHelp?: (item: T) => void }
): Promise<T | undefined>;
export function showQuickPick<T extends QuickPickItem>(
  items: T[],
  options: { placeHolder?: string; title?: string; canPickMany: true }
): Promise<T[] | undefined>;
export function showQuickPick<T extends QuickPickItem>(
  items: T[],
  options?: { placeHolder?: string; title?: string; canPickMany?: boolean; locate?: boolean; filterable?: boolean; filterPlaceholder?: string; termFilter?: boolean; onHelp?: (item: T) => void }
): Promise<T | T[] | undefined>;
export async function showQuickPick<T extends QuickPickItem>(
  items: T[],
  options?: { placeHolder?: string; title?: string; canPickMany?: boolean; locate?: boolean; filterable?: boolean; filterPlaceholder?: string; termFilter?: boolean; onHelp?: (item: T) => void }
): Promise<T | T[] | undefined> {
  const reply = await openPicker(
    { kind: "pick", title: options?.title ?? options?.placeHolder ?? t("Select"), items, multi: options?.canPickMany, locate: options?.locate, filterable: options?.filterable, filterPlaceholder: options?.filterPlaceholder, termFilter: options?.termFilter },
    pickerOutDir,
    options?.onHelp
      ? (index) => { const item = items[index]; const onHelp = options.onHelp; if (item && onHelp) onHelp(item); }
      : undefined
  );
  if (!reply) return undefined;
  if (reply.type === "picked" && items[reply.index]) return items[reply.index];
  if (reply.type === "pickedMany") {
    return reply.indexes.map((index) => items[index]).filter((item): item is T => item !== undefined);
  }
  return undefined;
}

/** Gallery replies select an existing local record, never a renderer-provided URL or path. */
export async function showTutorialGallery(items: GalleryEntry[]): Promise<GalleryEntry | undefined> {
  const reply = await openPicker({ kind: "gallery", title: t("Example gallery"), items }, pickerOutDir);
  return reply?.type === "picked" && Number.isInteger(reply.index) ? items[reply.index] : undefined;
}

export async function showInputBox(options: {
  title?: string;
  prompt?: string;
  value?: string;
  placeHolder?: string;
  validateInput?: (value: string) => string | undefined | Promise<string | undefined>;
}): Promise<string | undefined> {
  let value = options.value;
  for (;;) {
    const reply = await openPicker(
      {
        kind: "input",
        title: options.title ?? t("Input"),
        prompt: options.prompt,
        value,
        placeholder: options.placeHolder,
      },
      pickerOutDir
    );
    if (!reply || reply.type !== "input") return undefined;
    const problem = await options.validateInput?.(reply.value);
    if (!problem) return reply.value;
    value = reply.value;
    await dialog.showMessageBox({
      type: "warning",
      title: options.title ?? t("Invalid input"),
      message: problem,
      buttons: [t("OK")],
    });
  }
}
