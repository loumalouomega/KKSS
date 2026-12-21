/**
 * acquireVsCodeApi shim — the entire VS Code compatibility layer for the
 * unmodified extension webview bundles. Loaded before viewer.js / webview.js.
 *
 * Neither bundle uses getState/setState (verified), so they are no-ops.
 * Inbound host messages arrive as normal window "message" events via the
 * preload bridge; outbound postMessage goes to the Electron main process.
 */
import "../appearance";

interface KkssBridge {
  post(message: unknown): void;
  initialState?: { theme?: string; flowgraphOrientation?: string; tabsWidth?: number };
}

declare global {
  interface Window {
    __kkss: KkssBridge;
    acquireVsCodeApi: () => {
      postMessage: (message: unknown) => void;
      getState: () => unknown;
      setState: (state: unknown) => void;
    };
  }
}

const bridge = window.__kkss;

window.acquireVsCodeApi = () => ({
  postMessage: (message: unknown) => bridge.post(message),
  getState: () => undefined,
  setState: () => undefined,
});

// The mesh providers render <body data-theme="${savedTheme}"> server-side;
// replicate that from the persisted state before the bundle boots.
const theme = bridge.initialState?.theme;
if (theme) {
  document.body.dataset.theme = theme;
}

// mesh's previewHtml.ts bakes kratos.flowgraph.splitOrientation into
// <body data-flowgraph-orientation>; KKSS's page is prebuilt, so replicate it.
const orientation = bridge.initialState?.flowgraphOrientation;
if (orientation) {
  document.body.dataset.flowgraphOrientation = orientation;
}

// VS Code's theme-kind body class, set before the viewer bundle reads its
// palette at startup (the shared preload also applies it, and keeps it live —
// cad re-palettes on the change via its own MutationObserver).
const kind = window.kkssAppearance?.current()?.kind;
if (kind) {
  document.body.classList.add(kind);
  document.body.dataset.vscodeThemeKind = kind;
}

// The mesh scene's "auto" theme samples the body background only when it is
// applied (startup, or its own theme picker). mesh-overrides.css hides that
// picker, but it still exists and its change handler re-runs applyTheme — so
// re-firing it with "auto" re-samples the new palette live, without touching
// mesh. Only for "auto": an explicit scene theme is independent of the UI one.
let lastKind = kind;
window.kkssAppearance?.onChange(({ kind: next }) => {
  if (next === lastKind) return;
  lastKind = next;
  const select = document.getElementById("theme-select") as HTMLSelectElement | null;
  if (select?.value === "auto") select.dispatchEvent(new Event("change"));
});

// The tab-strip overlay floats over this page's menu-bar row from the first
// paint, so seed its clearance synchronously too (live tabsWidth messages keep
// it current afterwards).
const initialTabsWidth = bridge.initialState?.tabsWidth;
if (typeof initialTabsWidth === "number" && Number.isFinite(initialTabsWidth) && initialTabsWidth > 0) {
  document.documentElement.style.setProperty("--kkss-tabs-width", `${initialTabsWidth}px`);
}

// Report editable-focus changes to the host as `kkss-focus`. Focus moving
// between the viewer canvas and one of the page's own text fields fires no
// webContents event, yet it is exactly what decides whether Edit ▸ Undo means
// "text undo" (the native route) or the viewer's operation history — and on
// macOS the menu accelerator preempts the page, so a stale disabled state
// would swallow Cmd+Z in the field. Change-detected: one post per transition,
// not per focus event. MeshHost routes it into the Edit menu; CadHost ignores
// it (its items carry no disabled state).
const isEditable = (a: Element | null): boolean =>
  !!a && ((a as HTMLElement).isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
let editableFocused = isEditable(document.activeElement);
const reportEditableFocus = (): void => {
  const now = isEditable(document.activeElement);
  if (now !== editableFocused) {
    editableFocused = now;
    bridge.post({ type: "kkss-focus", editable: now });
  }
};
document.addEventListener("focusin", reportEditableFocus, true);
document.addEventListener("focusout", () => {
  // focusout fires before activeElement moves; re-check on the next task.
  setTimeout(reportEditableFocus, 0);
}, true);

// The tab-strip overlay view floats over this page's menu-bar row, so the bar
// clears the strip's measured width through --kkss-tabs-width (main pushes it
// on every tab change; 0 hides the clearance). Consumed here, before either
// viewer bundle — both ignore the unknown message type.
window.addEventListener("message", (event: MessageEvent) => {
  const msg = event.data as { type?: string; width?: number } | null;
  if (msg?.type === "tabsWidth" && typeof msg.width === "number" && Number.isFinite(msg.width)) {
    document.documentElement.style.setProperty("--kkss-tabs-width", `${Math.max(0, msg.width)}px`);
  }
});

export {};
