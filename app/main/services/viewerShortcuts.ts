/**
 * The viewers' own shortcuts for the Keyboard Shortcuts window, CAD first and
 * then mesh. Pure apart from their DOM-free catalogue modules: the CAD the effective table is cad's
 * `buildKeymapTable` (defaults plus the user's `cadKeymap` overrides), and
 * labels come from its op catalogue — upstream content, shown untranslated
 * like every other viewer string. Grouped by viewer so the
 * shortcuts renderer's generic grouping needs no change.
 */
import { buildKeymapTable, opSearchItems } from "../../../cad/src/webview/commandSearch";
import { meshShortcutCatalog } from "../../../mesh-host/src/parser/shortcutCatalog";
import type { ShortcutsInit } from "../ipc";

const FIXED_LABELS: Record<string, string> = {
  repeat: "Repeat last command",
  undo: "Undo",
  redo: "Redo",
  help: "Keyboard shortcuts help",
  search: "Command search",
};

/** Action ids with no catalogue label (their labels live in the ribbon):
 *  "measure-toggle" -> "Measure". Only a fallback — catalogue labels win. */
function fallbackLabel(id: string): string {
  const base = id.replace(/-toggle$/, "").replace(/-/g, " ");
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/** "shift+r" -> "Shift+R", "e" -> "E" (the table keys are lower-cased). */
function keyLabel(key: string): string {
  return key
    .split("+")
    .map((part) => (part.length === 1 ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)))
    .join("+");
}

export function cadViewerRows(keymap: Readonly<Record<string, string>>): ShortcutsInit["rows"] {
  const labels = new Map<string, string>();
  for (const item of opSearchItems()) labels.set(item.id, item.label);
  const { table } = buildKeymapTable(keymap);
  const rows: ShortcutsInit["rows"] = [];
  for (const [key, cmd] of table) {
    const id = cmd.type === "op" ? cmd.id : cmd.type === "action" ? cmd.elementId : cmd.type;
    rows.push({
      group: "CAD Viewer",
      label: labels.get(id) ?? FIXED_LABELS[cmd.type] ?? fallbackLabel(id),
      accelerator: keyLabel(key),
    });
  }
  rows.sort((a, b) => a.accelerator.localeCompare(b.accelerator) || a.label.localeCompare(b.label));
  return rows;
}

/** Mesh viewer's keys, from mesh's exported catalogue; they are fixed. */
export function meshViewerRows(): ShortcutsInit["rows"] {
  return meshShortcutCatalog().map(({ key, label }) => ({ group: "Mesh Viewer", label, accelerator: key }));
}
