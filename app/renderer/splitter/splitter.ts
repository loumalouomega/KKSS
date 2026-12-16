import "../localization";
import { t } from "../../shared/i18n";
import type { SplitterMessage, SplitterWhich } from "../../preload/splitterPreload";

declare global {
  interface Window {
    splitterApi: { which: SplitterWhich; post(message: SplitterMessage): void };
  }
}
const api = window.splitterApi;
const el = document.getElementById("splitter") as HTMLDivElement;
const which = api.which;
const horizontal = which === "terminal";

el.classList.add(horizontal ? "horizontal" : "vertical");
el.setAttribute("aria-orientation", horizontal ? "horizontal" : "vertical");
el.setAttribute(
  "aria-label",
  horizontal ? t("Terminal panel splitter") : t("Sidebar panel splitter"),
);
el.title = horizontal
  ? t("Drag to resize the terminal panel (arrow keys work too)")
  : t("Drag to resize the sidebar (arrow keys work too)");

// Pointer drag: movement deltas since the last event; main clamps and applies.
let lastX = 0;
let lastY = 0;
let dragging = false;
el.addEventListener("pointerdown", (e) => {
  dragging = true;
  lastX = e.clientX;
  lastY = e.clientY;
  el.setPointerCapture(e.pointerId);
  e.preventDefault();
});
el.addEventListener("pointermove", (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;
  if (dx !== 0 || dy !== 0) api.post({ which, kind: "drag", dx, dy });
});
const finish = (e: PointerEvent): void => {
  if (!dragging) return;
  dragging = false;
  if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
  api.post({ which, kind: "end" });
};
el.addEventListener("pointerup", finish);
el.addEventListener("pointercancel", finish);

// Keyboard: grow/shrink by a step (Shift for a larger one). For the terminal
// splitter Up grows and Down shrinks; for the sidebar Left grows, Right shrinks.
el.addEventListener("keydown", (e) => {
  const step = e.shiftKey ? 64 : 16;
  let delta: number | undefined;
  if (horizontal) {
    if (e.key === "ArrowUp") delta = step;
    else if (e.key === "ArrowDown") delta = -step;
  } else {
    if (e.key === "ArrowLeft") delta = step;
    else if (e.key === "ArrowRight") delta = -step;
  }
  if (delta !== undefined) {
    e.preventDefault();
    api.post({ which, kind: "step", delta });
  }
});
