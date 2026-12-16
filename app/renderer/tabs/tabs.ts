import "../localization";
import { t } from "../../shared/i18n";
/** Tab strip overlay: the open-document tabs for the active mode screen.
 * Moved here verbatim from app/renderer/shell/shell.ts when the strip left
 * the shell's own row to share the viewer menu-bar row (windows.ts overlays
 * this view on the mode view's top strip). It speaks `tabs:toHost` /
 * `tabs:toWebview` and reports its measured width so main can size this view
 * and clear the same width in the webview's menubar (--kkss-tabs-width). */
import type { Mode, Screen, ShellTabInfo, TabsToWebview } from "../../main/ipc";
import { glyph } from "../glyphs";

declare global {
  interface Window {
    tabsApi: {
      post(message: unknown): void;
      onMessage(handler: (message: unknown) => void): void;
    };
  }
}

const api = window.tabsApi;
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const tabStrip = byId<HTMLDivElement>("tab-strip");

let screen: Screen = "home";

/** Per-mode tab-strip state, resynced wholesale on every "tabs" message. */
const tabState: Record<Mode, { tabs: ShellTabInfo[]; activeTabId: string | undefined }> = {
  cad: { tabs: [], activeTabId: undefined },
  mesh: { tabs: [], activeTabId: undefined },
};

/** The unsaved-changes marker (same .ui-dot the shell's file title uses). */
function dirtyDot(): HTMLSpanElement {
  const dot = document.createElement("span");
  dot.className = "ui-dot";
  dot.title = t("Unsaved changes");
  return dot;
}

/** Rebuilds the tab strip for whichever mode screen is active. */
function renderTabStrip(): void {
  const activeScreen = screen;
  if (activeScreen !== "cad" && activeScreen !== "mesh") {
    tabStrip.hidden = true;
    reportWidth();
    return;
  }
  const mode = activeScreen;
  tabStrip.hidden = false;
  const focusId = (document.activeElement as HTMLElement)?.closest<HTMLElement>("[data-tab-id]")?.dataset.tabId;
  const focusClose = document.activeElement?.classList.contains("tab-close");
  tabStrip.innerHTML = "";
  const { tabs, activeTabId } = tabState[mode];
  for (const tab of tabs) {
    const row = document.createElement("div");
    row.className = tab.id === activeTabId ? "tab active" : "tab";
    row.setAttribute("role", "presentation");
    row.dataset.tabId = tab.id;
    row.addEventListener("keydown", event => {
      if (!(event.target as HTMLElement).classList.contains("tab-label")) return;
      const index = tabs.indexOf(tab);
      const target = event.key === "Home" ? tabs[0] : event.key === "End" ? tabs[tabs.length - 1]
        : event.key === "ArrowRight" ? tabs[(index + 1) % tabs.length] : event.key === "ArrowLeft" ? tabs[(index + tabs.length - 1) % tabs.length] : undefined;
      if (target) {
        event.preventDefault();
        tabStrip.querySelector<HTMLElement>(`[data-tab-id="${target.id}"] .tab-label`)?.focus();
        api.post({ type: "selectTab", mode, tabId: target.id });
      } else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); row.click(); }
      else if (event.key === "Delete") { event.preventDefault(); api.post({ type: "closeTab", mode, tabId: tab.id }); }
    });
    // A cloud document's real home is the remote folder, not the staging path,
    // so that is what the tooltip says.
    row.title = tab.cloud
      ? `${tab.cloud.provider} · ${tab.cloud.name}`
      : (tab.fileName ?? t("Untitled"));
    row.addEventListener("click", () => api.post({ type: "selectTab", mode, tabId: tab.id }));
    row.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      api.post({ type: "tabContextMenu", mode, tabId: tab.id });
    });

    const label = document.createElement("button");
    label.type = "button";
    label.className = "tab-label";
    label.setAttribute("role", "tab");
    label.setAttribute("aria-selected", String(tab.id === activeTabId));
    label.tabIndex = tab.id === activeTabId ? 0 : -1;
    const cloudMark = tab.cloud ? "☁ " : "";
    label.textContent = `${cloudMark}${tab.fileName ?? t("Untitled")}`;
    row.appendChild(label);
    if (tab.dirty) row.appendChild(dirtyDot());

    const close = document.createElement("button");
    close.className = "tab-close icon-btn";
    close.tabIndex = tab.id === activeTabId ? 0 : -1;
    close.innerHTML = glyph("x", "sm");
    close.title = t("Close tab");
    close.setAttribute("aria-label", t("Close tab"));
    close.addEventListener("click", (event) => {
      event.stopPropagation();
      api.post({ type: "closeTab", mode, tabId: tab.id });
    });
    row.appendChild(close);

    tabStrip.appendChild(row);
  }

  const add = document.createElement("button");
  add.className = "tab-new icon-btn";
  add.innerHTML = glyph("plus");
  add.setAttribute("aria-label", t("New tab"));
  add.title = mode === "cad" ? t("New pre-processing tab") : t("New post-processing tab");
  add.addEventListener("click", () => api.post({ type: "newTab", mode }));
  tabStrip.appendChild(add);
  if (focusId) {
    const target = tabStrip.querySelector<HTMLElement>(`[data-tab-id="${focusId}"]`) ?? tabStrip.querySelector<HTMLElement>(".tab.active");
    target?.querySelector<HTMLElement>(focusClose ? ".tab-close" : ".tab-label")?.focus();
  }
  reportWidth();
}

/** The strip's content width, so main can size this overlay view and clear
 * the same width in the webview's menubar. scrollWidth (not clientWidth):
 * the strip scrolls when tabs overflow, and the view must fit the content. */
function reportWidth(): void {
  api.post({ type: "tabsWidth", width: tabStrip.hidden ? 0 : Math.ceil(tabStrip.scrollWidth) });
}

new ResizeObserver(() => reportWidth()).observe(tabStrip);

api.onMessage((raw) => {
  const msg = raw as TabsToWebview;
  switch (msg.type) {
    case "screen":
      screen = msg.screen;
      renderTabStrip();
      break;
    case "tabs":
      tabState[msg.mode] = { tabs: msg.tabs, activeTabId: msg.activeTabId };
      if (screen === msg.mode) renderTabStrip();
      break;
  }
});

api.post({ type: "tabsReady" });
renderTabStrip();
