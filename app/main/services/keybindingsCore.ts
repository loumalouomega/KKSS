/**
 * Keyboard shortcut customisation (roadmap item 15, pure half).
 *
 * `keybindings.json` in the user data folder maps command ids to Electron
 * accelerator strings. Only commands listed here can be rebound — adding one
 * is a row here plus an `id:`/override at its menu item in menu.ts, so the
 * window, the validation and the menu cannot drift apart. The display list
 * in the Shortcuts window comes from the built menu itself; this table is
 * only the customisable subset.
 */

export interface ShortcutCommand {
  id: string;
  /** Menu label keys (en.json strings), exactly as the menu shows them. */
  label: string;
  group: string;
  /** The accelerator the menu ships with (before any user override). */
  defaultAccelerator: string;
}

export const SHORTCUT_COMMANDS: readonly ShortcutCommand[] = [
  { id: "file.open", label: "Open…", group: "File", defaultAccelerator: "CmdOrCtrl+O" },
  { id: "file.save", label: "Save", group: "File", defaultAccelerator: "CmdOrCtrl+S" },
  { id: "file.saveAs", label: "Save As…", group: "File", defaultAccelerator: "CmdOrCtrl+Shift+S" },
  { id: "file.export", label: "Export…", group: "File", defaultAccelerator: "CmdOrCtrl+E" },
  { id: "file.closeTab", label: "Close Tab", group: "File", defaultAccelerator: "CmdOrCtrl+W" },
  { id: "file.saveProblem", label: "Save Problem…", group: "File", defaultAccelerator: "CmdOrCtrl+Alt+S" },
  { id: "file.loadProblem", label: "Load Problem…", group: "File", defaultAccelerator: "CmdOrCtrl+Alt+O" },
  { id: "file.screenshot", label: "Screenshot…", group: "File", defaultAccelerator: "CmdOrCtrl+Alt+P" },
  { id: "view.home", label: "Home", group: "View", defaultAccelerator: "CmdOrCtrl+0" },
  { id: "view.preProcessing", label: "Pre-Processing (CAD)", group: "View", defaultAccelerator: "CmdOrCtrl+1" },
  { id: "view.postProcessing", label: "Post-Processing (Mesh)", group: "View", defaultAccelerator: "CmdOrCtrl+2" },
  { id: "view.zoomOut", label: "Zoom Out", group: "View", defaultAccelerator: "CmdOrCtrl+-" },
  { id: "view.zoomReset", label: "Reset Zoom", group: "View", defaultAccelerator: "CmdOrCtrl+Shift+0" },
  { id: "view.fullScreen", label: "Full Screen", group: "View", defaultAccelerator: "F11" },
  { id: "view.toggleTerminal", label: "Toggle Terminal", group: "View", defaultAccelerator: "CmdOrCtrl+`" },
  { id: "view.commandPalette", label: "Command Palette", group: "View", defaultAccelerator: "CmdOrCtrl+Shift+P" },
  { id: "view.toggleChat", label: "Toggle AI Chat", group: "View", defaultAccelerator: "CmdOrCtrl+Shift+L" },
  { id: "view.toggleStudy", label: "Toggle Study Panel", group: "View", defaultAccelerator: "CmdOrCtrl+Shift+Y" },
  { id: "view.toggleProject", label: "Toggle Project Panel", group: "View", defaultAccelerator: "CmdOrCtrl+Shift+E" },
  { id: "settings.open", label: "Open Settings…", group: "Settings", defaultAccelerator: "CmdOrCtrl+," },
  { id: "help.manual", label: "Manual", group: "Help", defaultAccelerator: "F1" },
  { id: "help.contextHelp", label: "Help for This Screen", group: "Help", defaultAccelerator: "Shift+F1" },
];

export interface KeybindingProblem {
  code: "unknown-id" | "duplicate" | "reserved" | "invalid" | "unreadable";
  id?: string;
  value?: string;
  otherId?: string;
  detail?: string;
}

const MODIFIERS = new Set(["cmdorctrl", "cmd", "ctrl", "control", "alt", "option", "shift", "meta", "super"]);
const NAMED_KEYS = new Set([
  "tab", "space", "enter", "escape", "backspace", "delete", "insert", "home", "end",
  "pageup", "pagedown", "up", "down", "left", "right", "plus", "minus",
]);

/** OS-reserved combinations a keybinding may not claim, normalized. */
const RESERVED = new Set([
  "cmdorctrl+q", "alt+f4", "meta+tab", "cmd+tab", "ctrl+alt+delete", "super+l", "meta+l",
]);

export function normalizeAccelerator(accel: string): string {
  return accel.replace(/\s+/g, "").toLowerCase();
}

/** Shape-check one Electron accelerator string (modifiers + one key). */
export function isValidAccelerator(accel: unknown): accel is string {
  if (typeof accel !== "string" || accel.length === 0 || accel.length > 64) return false;
  const parts = accel.split("+");
  const key = parts[parts.length - 1];
  if (!key) return false;
  for (const mod of parts.slice(0, -1)) {
    if (!MODIFIERS.has(mod.toLowerCase())) return false;
  }
  if (/^f([1-9]|1[0-2])$/i.test(key)) return true;
  if (NAMED_KEYS.has(key.toLowerCase())) return true;
  return /^[A-Za-z0-9`\-=\[\]\\;,./']$/.test(key);
}

export interface ParsedKeybindings {
  overrides: Record<string, string>;
  problems: KeybindingProblem[];
}

/**
 * Parse + validate keybindings.json content against the command table.
 * Invalid entries are dropped with a problem each, never fatal: a hand-edited
 * file with one bad row keeps its good rows. Duplicates are judged on the
 * effective assignment (override or default), first claim wins.
 */
export function parseKeybindings(text: string): ParsedKeybindings {
  const overrides: Record<string, string> = {};
  const problems: KeybindingProblem[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return { overrides, problems: [{ code: "invalid", detail: err instanceof Error ? err.message : String(err) }] };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { overrides, problems: [{ code: "invalid", detail: "top level is not an object" }] };
  }
  const known = new Map(SHORTCUT_COMMANDS.map((c) => [c.id, c]));
  const claimed = new Map<string, string>(); // normalized accel -> command id (defaults first)
  for (const c of SHORTCUT_COMMANDS) claimed.set(normalizeAccelerator(c.defaultAccelerator), c.id);
  for (const [id, value] of Object.entries(raw)) {
    if (!known.has(id)) {
      problems.push({ code: "unknown-id", id, value: typeof value === "string" ? value : undefined });
      continue;
    }
    if (!isValidAccelerator(value)) {
      problems.push({ code: "invalid", id, value: typeof value === "string" ? value : String(value) });
      continue;
    }
    const normalized = normalizeAccelerator(value);
    if (RESERVED.has(normalized)) {
      problems.push({ code: "reserved", id, value });
      continue;
    }
    const owner = claimed.get(normalized);
    if (owner && owner !== id) {
      problems.push({ code: "duplicate", id, value, otherId: owner });
      continue;
    }
    // Free the command's own default slot, then claim the new one.
    claimed.delete(normalizeAccelerator(known.get(id)!.defaultAccelerator));
    claimed.set(normalized, id);
    overrides[id] = value;
  }
  return { overrides, problems };
}

/** The accelerator a command effectively runs with, override or default. */
export function effectiveAccelerators(overrides: Readonly<Record<string, string>>): Map<string, string> {
  return new Map(SHORTCUT_COMMANDS.map((c) => [c.id, overrides[c.id] ?? c.defaultAccelerator]));
}
