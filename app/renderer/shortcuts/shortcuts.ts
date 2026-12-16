import "../localization";
import { t } from "../../shared/i18n";
/** Keyboard Shortcuts window renderer: the built menu's accelerators, grouped
 *  by top-level menu, plus any keybindings.json problems found at startup. */
import type { ShortcutsInit } from "../../main/ipc";

declare global {
  interface Window {
    shortcutsApi: {
      post(message: unknown): void;
      onInit(handler: (init: unknown) => void): void;
    };
  }
}

const api = window.shortcutsApi;
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function problemText(p: ShortcutsInit["problems"][number]): string {
  switch (p.code) {
    case "unknown-id": return t("Unknown command \"{0}\" in keybindings.json — ignored.", { 0: p.id ?? "" });
    case "duplicate": return t("\"{1}\" for \"{0}\" is already used by \"{2}\" — the first binding wins.", { 0: p.id ?? "", 1: p.value ?? "", 2: p.otherId ?? "" });
    case "reserved": return t("\"{1}\" for \"{0}\" is reserved by the operating system — ignored.", { 0: p.id ?? "", 1: p.value ?? "" });
    case "invalid": return p.id
      ? t("\"{1}\" for \"{0}\" is not a valid accelerator — ignored.", { 0: p.id, 1: p.value ?? "" })
      : t("keybindings.json could not be parsed: {0}", { 0: p.detail ?? "" });
    default: return t("keybindings.json could not be read: {0}", { 0: p.detail ?? "" });
  }
}

api.onInit((raw) => {
  const init = raw as ShortcutsInit;
  byId<HTMLSpanElement>("path-label").textContent = init.keybindingsPath;
  const problemsEl = byId<HTMLDivElement>("problems");
  problemsEl.hidden = init.problems.length === 0;
  const list = byId<HTMLUListElement>("problem-list");
  list.innerHTML = "";
  for (const p of init.problems) {
    const li = document.createElement("li");
    li.textContent = problemText(p);
    list.appendChild(li);
  }
  const groups = byId<HTMLDivElement>("groups");
  groups.innerHTML = "";
  const grouped = new Map<string, ShortcutsInit["rows"]>();
  for (const row of init.rows) {
    const arr = grouped.get(row.group) ?? [];
    arr.push(row);
    grouped.set(row.group, arr);
  }
  for (const [group, rows] of grouped) {
    const section = document.createElement("section");
    const h = document.createElement("h2");
    h.textContent = group;
    section.appendChild(h);
    const table = document.createElement("table");
    for (const row of rows) {
      const tr = document.createElement("tr");
      const label = document.createElement("td");
      label.textContent = row.label;
      const accel = document.createElement("td");
      accel.className = "accel";
      const kbd = document.createElement("kbd");
      kbd.textContent = row.accelerator;
      accel.appendChild(kbd);
      tr.append(label, accel);
      table.appendChild(tr);
    }
    section.appendChild(table);
    groups.appendChild(section);
  }
});

byId<HTMLButtonElement>("open-btn").addEventListener("click", () => api.post({ type: "openKeybindings" }));
byId<HTMLButtonElement>("close-btn").addEventListener("click", () => api.post({ type: "close" }));
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") api.post({ type: "close" });
});

export {};
