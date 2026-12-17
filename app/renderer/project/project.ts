import "../localization";
import { setupWorkspace } from "./workspace";
import type { ProjectAction, ProjectResult } from "../../main/services/projectActions";
import { t } from "../../shared/i18n";
import type { ProjectPanelState, ProjectToHost } from "../../main/ipc";
import { flattenProjectTree, type ProjectPanelRow } from "../../main/services/projectPanelCore";
import { glyph } from "../glyphs";

declare global {
  interface Window { projectApi: { onVisible(handler: (visible: boolean) => void): void; onCollapse(handler: () => void): void; gallery(expanded: boolean): void; action(root: string, request: ProjectAction): Promise<ProjectResult>; post(message: ProjectToHost): void; onMessage(handler: (message: ProjectPanelState) => void): void } }
}
const api = window.projectApi;
api.onCollapse(() => {
  if (document.body.classList.contains("gallery-open")) document.querySelector<HTMLButtonElement>("#sections button")?.click();
});
const setRoot = setupWorkspace(api.action, api.gallery, api.onVisible);
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

el("project-icon").innerHTML = glyph("folder");
el("material-import").innerHTML = glyph("download");
el("material-import").onclick = () => api.post({ type: "materialImport" });
el("refresh").innerHTML = glyph("refresh");
el("refresh").onclick = () => api.post({ type: "refresh" });
el("hide").innerHTML = glyph("x");
el("hide").onclick = () => api.post({ type: "hide" });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") api.post({ type: "hide" }); });

const actionButton = (label: string, aria: string, onClick: () => void): HTMLButtonElement => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn-link";
  b.textContent = label;
  b.setAttribute("aria-label", aria);
  b.addEventListener("click", onClick);
  return b;
};

let lastState: ProjectPanelState | undefined;
let renamingPath: string | undefined;
let deletingPath: string | undefined;

function rowView(row: ProjectPanelRow, activeStudy: ProjectPanelState["activeStudy"]): HTMLLIElement {
  const li = document.createElement("li");
  li.className = `row kind-${row.kind} d${Math.min(row.depth, 6)}`;
  li.dataset.path = row.path;

  if (row.kind === "document" && renamingPath === row.path) {
    const input = document.createElement("input");
    input.type = "text";
    input.className = "field rename-input";
    input.value = row.name;
    input.setAttribute("aria-label", t("Rename {0}", { 0: row.path }));
    const submit = (): void => {
      api.post({ type: "rename", path: row.path, name: input.value });
      renamingPath = undefined;
      if (lastState) render(lastState);
    };
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") submit();
      else if (e.key === "Escape") { renamingPath = undefined; if (lastState) render(lastState); }
    });
    li.append(input);
    li.append(actionButton(t("Confirm"), t("Confirm rename of {0}", { 0: row.path }), submit));
    li.append(actionButton(t("Cancel"), t("Cancel rename"), () => { renamingPath = undefined; if (lastState) render(lastState); }));
    requestAnimationFrame(() => { input.focus(); input.select(); });
    return li;
  }

  const label = document.createElement("span");
  label.className = "row-label";
  const name = document.createElement("span");
  name.className = "row-name";
  name.textContent = row.name;
  label.append(name);
  if (row.kind === "document" && row.mode) {
    const mode = document.createElement("span");
    mode.className = "row-mode";
    mode.textContent = row.mode === "cad" ? t("CAD") : t("Mesh");
    label.append(mode);
  }
  if (row.kind === "run" && row.state) {
    const state = document.createElement("span");
    state.className = "state";
    state.dataset.state = row.state;
    state.textContent = row.state;
    label.append(state);
  }
  if (row.referencedBy?.length) {
    const warning = document.createElement("span");
    warning.className = "row-warning";
    warning.textContent = t("Referenced by study: {0}", { 0: row.referencedBy.join(", ") });
    label.append(warning);
  }
  li.append(label);

  if (row.kind === "document" && deletingPath === row.path) {
    const prompt = document.createElement("span");
    prompt.className = "row-confirm";
    prompt.textContent = t("Delete {0} and its sidecars? They go to the trash where the system provides one.", { 0: row.path });
    li.append(prompt);
    li.append(actionButton(t("Confirm delete"), t("Confirm delete of {0}", { 0: row.path }), () => {
      api.post({ type: "delete", path: row.path });
      deletingPath = undefined;
    }));
    li.append(actionButton(t("Cancel"), t("Cancel delete"), () => { deletingPath = undefined; if (lastState) render(lastState); }));
    return li;
  }

  if (row.kind === "document") {
    li.append(actionButton(t("Open"), t("Open {0}", { 0: row.path }), () => api.post({ type: "open", path: row.path })));
    if (activeStudy) {
      li.append(actionButton(t("Attach"), t("Attach {0} to study {1}", { 0: row.path, 1: activeStudy.name }), () => api.post({ type: "attach", path: row.path })));
    }
    li.append(actionButton(t("Rename"), t("Rename {0}", { 0: row.path }), () => { renamingPath = row.path; deletingPath = undefined; if (lastState) render(lastState); }));
    li.append(actionButton(t("Delete"), t("Delete {0}", { 0: row.path }), () => { deletingPath = row.path; renamingPath = undefined; if (lastState) render(lastState); }));
    li.append(actionButton(t("Reveal"), t("Reveal {0} in the file manager", { 0: row.path }), () => api.post({ type: "reveal", path: row.path })));
  } else if (row.kind === "sidecar") {
    li.append(actionButton(t("Reveal"), t("Reveal {0} in the file manager", { 0: row.path }), () => api.post({ type: "reveal", path: row.path })));
  } else if (row.kind === "material") {
    li.append(actionButton(t("Export"), t("Export material preset {0}", { 0: row.path }), () => api.post({ type: "materialExport", path: row.path })));
    li.append(actionButton(t("Reveal"), t("Reveal {0} in the file manager", { 0: row.path }), () => api.post({ type: "reveal", path: row.path })));
  }
  return li;
}

function render(state: ProjectPanelState): void {
  lastState = state;
  setRoot(state.root);
  const empty = el("empty");
  const truncated = el("truncated");
  const list = el("rows");
  list.replaceChildren();
  const rows = flattenProjectTree(state.entries);
  if (renamingPath && !rows.some(r => r.path === renamingPath)) renamingPath = undefined;
  if (deletingPath && !rows.some(r => r.path === deletingPath)) deletingPath = undefined;
  empty.hidden = state.hasProject && rows.length > 0;
  if (!empty.hidden) {
    empty.textContent = state.hasProject
      ? t("No KKSS documents found in this folder yet.")
      : t("No project folder is set. Choose one with File ▸ Open Folder… to browse it here.");
  }
  truncated.hidden = !state.truncated;
  if (state.truncated) truncated.textContent = t("The list is capped; files past the cap are not shown.");
  for (const row of rows) list.append(rowView(row, state.activeStudy));
}

api.onMessage(render);
api.post({ type: "projectReady" });
