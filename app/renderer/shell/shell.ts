import "../localization";
import { t } from "../../shared/i18n";
/** Shell toolbar: mode toggle, Open button, project-root chip, current-file
 *  title, toasts. (The tab strip used to live here; it is now its own overlay
 *  view sharing the viewer menu-bar row — see app/renderer/tabs/.) */
import type { Screen, ShellToWebview } from "../../main/ipc";
import { SHELL_GLYPHS, glyph, type ShellIconId } from "../glyphs";

/** Same wrapper the submodule providers use for their generated icons. */
function icon(id: ShellIconId): string {
  return `<span class="toolbar-icon">${SHELL_GLYPHS[id]}</span>`;
}

/** Icon markup + label text. The label is a static string, and it sits in its
 *  own node so a button's `textContent` is exactly the label (the e2e harness
 *  reads it: "Jobs (1)"). The gap between the two comes from `.btn`. */
function withLabel(iconHtml: string, label: string): string {
  return `${iconHtml}<span class="btn-label">${label}</span>`;
}

declare global {
  interface Window {
    shellApi: {
      post(message: unknown): void;
      onMessage(handler: (message: unknown) => void): void;
    };
  }
}

const api = window.shellApi;
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

byId("find-command").innerHTML = withLabel(glyph("search"), t("Find command…"));
const homeBtn = byId<HTMLButtonElement>("home-btn");
const btnCad = byId<HTMLButtonElement>("mode-cad");
const btnMesh = byId<HTMLButtonElement>("mode-mesh");
const openBtn = byId<HTMLButtonElement>("open-btn");
const editBtn = byId<HTMLButtonElement>("edit-btn");
const terminalBtn = byId<HTMLButtonElement>("terminal-btn");
const chatBtn = byId<HTMLButtonElement>("chat-btn");
const rootBtn = byId<HTMLButtonElement>("root-btn");
const fileTitle = byId<HTMLSpanElement>("file-title");
const zoomSelect = byId<HTMLSelectElement>("zoom-select");
const toasts = byId<HTMLDivElement>("toasts");

// Interface-scale presets — kept in sync with ZOOM_PRESETS in app/main/windows.ts.
const ZOOM_PRESETS = [0.75, 0.9, 1, 1.1, 1.25, 1.5];
for (const f of ZOOM_PRESETS) {
  const opt = document.createElement("option");
  opt.value = String(f);
  opt.textContent = `${Math.round(f * 100)}%`;
  zoomSelect.appendChild(opt);
}
zoomSelect.value = "1";
zoomSelect.addEventListener("change", () =>
  api.post({ type: "setZoom", factor: Number(zoomSelect.value) })
);

/** Reflects the host's applied scale (menu shortcuts change it too). */
function setZoomValue(factor: number): void {
  let nearest = ZOOM_PRESETS[0];
  for (const f of ZOOM_PRESETS) if (Math.abs(f - factor) < Math.abs(nearest - factor)) nearest = f;
  zoomSelect.value = String(nearest);
}

// Line icons share the viewers’ currentColor glyphs.
homeBtn.innerHTML = withLabel(icon("home"), t("Home"));
btnCad.innerHTML = withLabel(icon("preMode"), t("Pre-Processing"));
btnMesh.innerHTML = withLabel(icon("postMode"), t("Post-Processing"));
openBtn.innerHTML = withLabel(icon("open"), t("Open…"));
editBtn.innerHTML = withLabel(icon("edit"), t("Edit"));
terminalBtn.innerHTML = withLabel(icon("terminal"), t("Terminal"));
chatBtn.innerHTML = withLabel(icon("chat"), t("Chat"));

let editorTitle: string | null = null;
let editorDirty = false;
let screen: Screen = "home";

/** The unsaved-changes marker (replaces the " ●" text glyph). */
function dirtyDot(): HTMLSpanElement {
  const dot = document.createElement("span");
  dot.className = "ui-dot";
  dot.title = t("Unsaved changes");
  return dot;
}

function renderMode(): void {
  btnCad.classList.toggle("active", screen === "cad");
  btnMesh.classList.toggle("active", screen === "mesh");
  btnCad.setAttribute("aria-selected", String(screen === "cad"));
  btnMesh.setAttribute("aria-selected", String(screen === "mesh"));
  btnCad.tabIndex = screen === "mesh" ? -1 : 0;
  btnMesh.tabIndex = screen === "mesh" ? 0 : -1;
  if (screen === "editor") {
    const name = document.createElement("span");
    name.className = "document-name";
    name.textContent = editorTitle ?? t("Text editor");
    fileTitle.title = name.textContent;
    fileTitle.replaceChildren(name);
    if (editorTitle && editorDirty) fileTitle.append(dirtyDot());
    return;
  }
  // cad/mesh titles live in the tab-strip overlay now — this spacer stays
  // blank there.
  fileTitle.removeAttribute("title");
  fileTitle.replaceChildren();
}

homeBtn.addEventListener("click", () => api.post({ type: "goHome" }));
btnCad.addEventListener("click", () => api.post({ type: "setMode", mode: "cad" }));
btnMesh.addEventListener("click", () => api.post({ type: "setMode", mode: "mesh" }));
openBtn.addEventListener("click", () => api.post({ type: "openFile" }));
editBtn.addEventListener("click", () => api.post({ type: "editCurrentFile" }));
terminalBtn.addEventListener("click", () => api.post({ type: "toggleTerminal" }));
chatBtn.addEventListener("click", () => api.post({ type: "toggleChat" }));
rootBtn.addEventListener("click", () => api.post({ type: "chooseProjectRoot" }));

api.onMessage((raw) => {
  const msg = raw as ShellToWebview;
  switch (msg.type) {
    case "safeMode":
      document.getElementById("safe-mode-chip")!.hidden = false;
      break;
    case "screen":
      screen = msg.screen;
      renderMode();
      break;
    case "title":
      editorTitle = msg.fileName;
      editorDirty = msg.dirty ?? false;
      renderMode();
      break;
    case "projectRoot":
      // Shown only when a root is explicitly set — an inferred one changes with
      // the focused tab, so a chip for it would be noise.
      if (msg.label) {
        rootBtn.innerHTML = `${glyph("folder")}<span id="root-btn-label"></span>`;
        (rootBtn.querySelector("#root-btn-label") as HTMLElement).textContent = msg.label;
        rootBtn.title = t("Project root: {0}\nClick to change", {0: msg.display ?? msg.label});
      }
      rootBtn.hidden = !msg.label;
      break;
    case "zoom":
      setZoomValue(msg.factor);
      break;
    case "toast": {
      const el = document.createElement("div");
      el.className = `toast ${msg.kind}`;
      el.setAttribute("role", msg.kind === "error" ? "alert" : "status");
      el.dataset.toastId = String(msg.id);
      if (msg.kind === "progress") {
        const spin = document.createElement("span");
        spin.className = "spinner";
        el.appendChild(spin);
      }
      const text = document.createElement("span");
      text.className = "toast-text";
      text.title = text.textContent = msg.text;
      el.appendChild(text);
      for (const label of msg.buttons ?? []) {
        const b = document.createElement("button");
        b.className = "btn btn-secondary btn-sm";
        b.textContent = label;
        b.addEventListener("click", () =>
          api.post({ type: "toastButton", id: msg.id, button: label })
        );
        el.appendChild(b);
      }
      if (msg.kind !== "progress" && !(msg.buttons && msg.buttons.length)) {
        setTimeout(() => el.remove(), 6000);
      }
      toasts.appendChild(el);
      break;
    }
    case "toastUpdate": {
      const el = toasts.querySelector(`[data-toast-id="${msg.id}"]`);
      if (!el) break;
      if (msg.done) {
        el.remove();
      } else if (msg.text) {
        const text = el.querySelector<HTMLSpanElement>(".toast-text");
        if (text) text.title = text.textContent = msg.text;
      }
      break;
    }
  }
});

renderMode();


const studyBtn = byId<HTMLButtonElement>("study-btn");
studyBtn.innerHTML = withLabel(glyph("listTree"), t("Study"));
studyBtn.addEventListener("click", () => api.post({ type: "toggleStudy" }));
const projectBtn = byId<HTMLButtonElement>("project-btn");
projectBtn.innerHTML = withLabel(glyph("folder"), t("Project"));
projectBtn.addEventListener("click", () => api.post({ type: "toggleProject" }));
const jobsBtn = byId<HTMLButtonElement>("jobs-btn");
const jobsIcon = glyph("listChecks");
jobsBtn.innerHTML = withLabel(jobsIcon, t("Jobs"));
jobsBtn.addEventListener("click", () => api.post({ type: "toggleJobs" }));
const bellBtn = byId<HTMLButtonElement>("bell-btn");
bellBtn.innerHTML = withLabel(glyph("bell"), t("Alerts"));
bellBtn.addEventListener("click", () => api.post({ type: "bellOpened" }));
// Early in the toolbar, so a narrow window can never scroll it out of sight.
const runStopBtn = byId<HTMLButtonElement>("run-stop-btn");
runStopBtn.addEventListener("click", () => api.post({ type: "stopRuns" }));
api.onMessage((raw) => {
  const msg = raw as ShellToWebview;
  if (msg.type !== "jobs") return;
  jobsBtn.innerHTML = withLabel(jobsIcon, msg.active ? t("Jobs ({0})", {0: msg.active}) : t("Jobs"));
  jobsBtn.setAttribute("aria-pressed", String(msg.visible));
  runStopBtn.hidden = !msg.stoppable;
  runStopBtn.textContent = t("■ Stop run ({0})", {0: msg.stoppable});
  runStopBtn.title = t("A solve is running. Stop it…");
  jobsBtn.title = msg.stale ? t("Kratos jobs — status unavailable; showing last known count") : t("Kratos background jobs");
});

// Terminal and Chat are plain toggles: the main process is the source of truth
// (menu, shortcut, session restore and Hide buttons all flip them), so the
// buttons only ever reflect what it reports.
api.onMessage((raw) => {
  const msg = raw as ShellToWebview;
  if (msg.type !== "panels") return;
  terminalBtn.setAttribute("aria-pressed", String(msg.terminal));
  chatBtn.setAttribute("aria-pressed", String(msg.chat));
  studyBtn.setAttribute("aria-pressed", String(msg.study));
  projectBtn.setAttribute("aria-pressed", String(msg.project));
  const unread = msg.bellUnread ?? 0;
  bellBtn.innerHTML = withLabel(glyph("bell"), unread > 0 ? t("Alerts ({0})", {0: unread}) : t("Alerts"));
  bellBtn.title = unread > 0
    ? t("Unread warnings and errors — opens the Messages tab")
    : t("No unread warnings or errors");
});

api.post({ type: "shellReady" });

for (const button of [btnCad, btnMesh]) button.addEventListener("keydown", event => {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const target = event.key === "Home" ? btnCad : event.key === "End" ? btnMesh : button === btnCad ? btnMesh : btnCad;
  target.focus(); target.click();
});
