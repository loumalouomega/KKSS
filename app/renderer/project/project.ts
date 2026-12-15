import "../localization";
import { t } from "../../shared/i18n";
import type { ProjectPanelState, ProjectToHost } from "../../main/ipc";
import { flattenProjectTree, type ProjectPanelRow } from "../../main/services/projectPanelCore";
import { glyph } from "../glyphs";

declare global {
  interface Window { projectApi: { post(message: ProjectToHost): void; onMessage(handler: (message: ProjectPanelState) => void): void } }
}
const api = window.projectApi;
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

el("project-icon").innerHTML = glyph("folder");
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

function rowView(row: ProjectPanelRow, activeStudy: ProjectPanelState['activeStudy']): HTMLLIElement {
  const li = document.createElement("li");
  li.className = `row kind-${row.kind} d${Math.min(row.depth, 6)}`;
  li.dataset.path = row.path;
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
  li.append(label);
  if (row.kind === "document") {
    li.append(actionButton(t("Open"), t("Open {0}", { 0: row.path }), () => api.post({ type: "open", path: row.path })));
    if (activeStudy) {
      li.append(actionButton(t("Attach"), t("Attach {0} to study {1}", { 0: row.path, 1: activeStudy.name }), () => api.post({ type: "attach", path: row.path })));
    }
    li.append(actionButton(t("Reveal"), t("Reveal {0} in the file manager", { 0: row.path }), () => api.post({ type: "reveal", path: row.path })));
  } else if (row.kind === "sidecar") {
    li.append(actionButton(t("Reveal"), t("Reveal {0} in the file manager", { 0: row.path }), () => api.post({ type: "reveal", path: row.path })));
  }
  return li;
}

function render(state: ProjectPanelState): void {
  const empty = el("empty");
  const truncated = el("truncated");
  const list = el("rows");
  list.replaceChildren();
  const rows = flattenProjectTree(state.entries);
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
