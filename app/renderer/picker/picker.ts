import { commandMatches } from "../../shared/commandMatches";
import "../localization";
import type { TutorialGallery } from "../../shared/tutorialGallery";
import { renderGallery } from "./gallery";
import { translate } from "../../shared/i18n";
import { fuzzyFilter } from "../../shared/fuzzyScore";
import { filterByTerms } from "../../shared/termFilter";
/**
 * Modal picker renderer — the Electron replacement for VS Code's
 * showQuickPick (kind: "pick"; `multi` backs `canPickMany`) and showInputBox
 * (kind: "input"). The command palette (roadmap item *App-wide command
 * palette*) reuses this window with `filterable`: a filter field ranks rows
 * as you type and disabled rows are shown but never selected.
 */
interface PickItem {
  label: string;
  description?: string;
  disabled?: boolean;
}
type PickerInit =
  | TutorialGallery
  | { kind: "pick"; title: string; items: PickItem[]; multi?: boolean; locate?: boolean; filterable?: boolean; filterPlaceholder?: string; termFilter?: boolean }
  | { kind: "input"; title: string; prompt?: string; value?: string; placeholder?: string };

declare global {
  interface Window {
    pickerApi: {
      post(message: unknown): void;
      onInit(handler: (init: unknown) => void): void;
    };
  }
}

const api = window.pickerApi;
const titleEl = document.getElementById("picker-title") as HTMLDivElement;
const inputEl = document.getElementById("picker-input") as HTMLInputElement;
const listEl = document.getElementById("picker-list") as HTMLDivElement;
const hintEl = document.getElementById("picker-hint") as HTMLDivElement;

const MAX_ROWS = 40;

let items: PickItem[] = [];
/** Original item indexes in display order (identity unless filtering). */
let view: number[] = [];
/** Position within `view` of the keyboard cursor. */
let selected = 0;
let kind: PickerInit["kind"] = "pick";
let multi = false;
let filterable = false;
let locate = false;
let termMode = false;
let emptiedBy: string | undefined;
const checked = new Set<number>();

const enabledAt = (pos: number): boolean => {
  const idx = view[pos];
  return idx !== undefined && !items[idx].disabled;
};

function firstEnabled(): number {
  const pos = view.findIndex((idx) => !items[idx].disabled);
  return pos >= 0 ? pos : 0;
}

function moveSelection(dir: 1 | -1): void {
  if (view.length === 0) return;
  let pos = selected;
  for (;;) {
    const next = pos + dir;
    if (next < 0 || next >= view.length) return;
    pos = next;
    if (enabledAt(pos)) { selected = pos; return; }
  }
}

function applyFilter(): void {
  const q = filterable ? inputEl.value : "";
  const text = (i: number) => `${items[i].label} ${items[i].description ?? ""}`;
  const all = items.map((_, i) => i);
  const terms = termMode ? filterByTerms(all, q, text) : undefined;
  emptiedBy = terms?.emptiedBy;
  const ranked = locate ? commandMatches(items, q) : terms ? terms.items : fuzzyFilter(all, q, text);
  view = filterable ? ranked.slice(0, MAX_ROWS) : ranked;
  selected = firstEnabled();
  renderList();
}

function renderList(): void {
  listEl.innerHTML = "";
  listEl.setAttribute("aria-activedescendant", `picker-option-${selected}`);
  if (!view.length && (locate || emptiedBy !== undefined)) {
    const none = document.createElement("p");
    none.className = "picker-empty";
    none.setAttribute("role", "status");
    none.textContent = locate ? translate("No matching commands.") : translate("Nothing matches. No case is left after “{0}”.", { 0: emptiedBy });
    listEl.appendChild(none);
  }
  view.forEach((idx, pos) => {
    const item = items[idx];
    const row = document.createElement("div");
    row.id = `picker-option-${pos}`;
    row.setAttribute("role", "option");
    const isChecked = multi && checked.has(idx);
    row.setAttribute("aria-selected", String(multi ? isChecked : pos === selected));
    if (item.disabled) row.setAttribute("aria-disabled", "true");
    row.className = "picker-item" + (pos === selected ? " selected" : "") + (isChecked ? " checked" : "") + (item.disabled ? " disabled" : "");
    if (multi) {
      const box = document.createElement("span");
      box.className = "check";
      box.setAttribute("aria-hidden", "true");
      box.textContent = isChecked ? "✓" : "";
      row.appendChild(box);
    }
    const label = document.createElement("span");
    label.textContent = item.label;
    row.appendChild(label);
    if (item.description) {
      const desc = document.createElement("span");
      desc.className = "desc";
      desc.textContent = item.description;
      row.appendChild(desc);
    }
    row.addEventListener("click", () => {
      if (item.disabled) return;
      // Single-pick resolves on the first click (unchanged); a multi-pick
      // click only toggles, Enter confirms the checked set.
      if (multi) toggle(idx);
      else api.post({ type: "picked", index: idx });
    });
    listEl.appendChild(row);
  });
}

function toggle(index: number): void {
  if (checked.has(index)) checked.delete(index);
  else checked.add(index);
  selected = view.indexOf(index);
  renderList();
}

api.onInit((raw) => {
  const init = raw as PickerInit;
  kind = init.kind;
  if (init.kind === "gallery") {
    renderGallery(init, (index) => api.post(index === undefined ? { type: "cancel" } : { type: "picked", index }));
    return;
  }
  titleEl.textContent = init.title;
  if (init.kind === "pick") {
    items = init.items;
    multi = init.multi === true;
    filterable = init.filterable === true;
    locate = init.locate === true;
    termMode = init.termFilter === true;
    checked.clear();
    if (filterable) {
      hintEl.textContent = locate ? translate("Enter to highlight · Esc to cancel") : translate("Enter to run · F1 for help · Esc to cancel");
      inputEl.hidden = false;
      inputEl.value = "";
      inputEl.placeholder = init.filterPlaceholder ?? "";
      inputEl.addEventListener("input", applyFilter);
    }
    if (multi) {
      listEl.setAttribute("aria-multiselectable", "true");
      hintEl.textContent = translate("Space to select · Enter to confirm · Esc to cancel");
    }
    applyFilter();
    (filterable ? inputEl : listEl).focus();
  } else {
    inputEl.hidden = false;
    inputEl.value = init.value ?? "";
    inputEl.placeholder = init.placeholder ?? "";
    if (init.prompt) titleEl.textContent = init.prompt;
    inputEl.focus();
    inputEl.select();
  }
});

window.addEventListener("keydown", (e) => {
  if (kind === "gallery") return;
  if (e.key === "F1" && kind === "pick") {
    // Help for the highlighted row; the picker stays open (main decides
    // whether the caller supplied a help handler at all).
    if (view[selected] !== undefined) api.post({ type: "help", index: view[selected] });
    e.preventDefault();
  } else if (e.key === "Escape") {
    api.post({ type: "cancel" });
  } else if (e.key === "Enter") {
    if (kind === "input") {
      api.post({ type: "input", value: inputEl.value });
    } else if (multi) {
      api.post({ type: "pickedMany", indexes: [...checked].sort((a, b) => a - b) });
    } else if (enabledAt(selected)) {
      api.post({ type: "picked", index: view[selected] });
    }
  } else if (e.key === " " && kind === "pick" && multi) {
    if (enabledAt(selected)) toggle(view[selected]);
    e.preventDefault();
  } else if (kind === "pick" && ["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
    if (e.key === "Home") selected = firstEnabled();
    else if (e.key === "End") {
      // Last enabled row.
      for (let pos = view.length - 1; pos >= 0; pos--) if (enabledAt(pos)) { selected = pos; break; }
    } else moveSelection(e.key === "ArrowDown" ? 1 : -1);
    renderList();
    document.getElementById(`picker-option-${selected}`)?.scrollIntoView({ block: "nearest" });
    e.preventDefault();
  }
});

export {};
