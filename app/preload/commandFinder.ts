import { ipcRenderer } from "electron";

export interface Target {
  label: string;
  description: string;
  reveal: () => HTMLElement | null;
}

export const visible = (el: HTMLElement | null): el is HTMLElement =>
  !!el?.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible";

function nameOf(el: HTMLElement): string {
  return (el.getAttribute("aria-label") || (el.tagName !== "SELECT" && el.textContent?.trim()) || el.title || "").replace(/\s+/g, " ").trim();
}

// Only these navigation buttons may be opened. Never simulate a result click.
const menus: Record<string, string> = {
  "file-dropdown": "#file-menu",
  "select-dropdown": "#select-menu",
  "view-dropdown": "#view-menu",
  "markup-dropdown": "#markup-menu",
  "measure-dropdown": "#measure-menu",
  "vc-more-dropdown": "#vc-more",
  "advanced-popup": 'button[data-action="advanced"]',
  "view-popup": 'button[data-action="viewMenu"]',
};

function controls(section: string): Target[] {
  const targets: Target[] = [];
  for (const el of document.querySelectorAll<HTMLElement>("button, select, [role=menuitem]")) {
    if (el.closest("#find-command, #ribbon, #ribbon-menus, #toasts") || el.hidden) continue;
    const label = nameOf(el);
    if (!label || label.length > 100) continue;
    const menu = el.closest<HTMLElement>('[role="menu"]');
    const selector = menu && menus[menu.id];
    const trigger = selector ? document.querySelector<HTMLElement>(selector) : null;
    if (!visible(el) && !visible(trigger)) continue;
    const description = [section, trigger && nameOf(trigger), el.title !== label && el.title].filter(Boolean).join(" › ");
    targets.push({ label, description, reveal() {
      if (!visible(el) && visible(trigger) && trigger.getAttribute("aria-expanded") !== "true") trigger.click();
      return el;
    } });
  }
  return targets;
}

let highlight: Animation | undefined;
export function installFinder(section: string, ribbon: () => Target[] = () => []): void {
  ipcRenderer.on("finder:inspect", ({ ports: [port] }) => {
    highlight?.cancel();
    const targets = [...ribbon(), ...controls(section)];
    port.onmessage = ({ data }) => {
      const el = targets[data]?.reveal();
      if (!visible(el)) return;
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
      el.focus({ preventScroll: true });
      const ring = { outline: "3px solid var(--vscode-focusBorder)", outlineOffset: "-3px", boxShadow: "inset 0 0 0 5px var(--vscode-editor-background)" };
      highlight = el.animate([ring, { ...ring, offset: 0.88 }, { outlineColor: "transparent", boxShadow: "none" }], 4500);
    };
    port.postMessage(targets.map(({ label, description }) => ({ label, description })));
  });
}
