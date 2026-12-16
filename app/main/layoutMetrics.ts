// The window's bounds arithmetic, kept free of Electron so it can be tested.
// windows.ts's layout() applies the result to the views; nothing else computes
// chrome sizes.

export interface Rect { x: number; y: number; width: number; height: number }

/** Panel-size floors/caps at zoom 1 (roadmap item 13's splitters). The body
 *  always keeps at least MIN_BODY_HEIGHT on screen, and the sidebar never
 *  takes more than half the window. */
export const MIN_TERMINAL_HEIGHT = 120;
export const MIN_SIDEBAR_WIDTH = 220;
export const MIN_BODY_HEIGHT = 160;
export const MIN_BODY_WIDTH = 280;

/** Clamp a stored/dragged terminal height (CSS px at zoom 1) for a window. */
export function clampTerminalHeight(cssPx: number, zoom: number, windowHeight: number, chromeH: number): number {
  const z = (n: number) => Math.round(n * zoom);
  const max = Math.max(0, Math.floor((windowHeight - chromeH - z(MIN_BODY_HEIGHT)) / zoom));
  if (!Number.isFinite(cssPx)) return Math.max(MIN_TERMINAL_HEIGHT, max);
  return Math.min(Math.max(Math.round(cssPx), MIN_TERMINAL_HEIGHT), Math.max(MIN_TERMINAL_HEIGHT, max));
}

/** Clamp a stored/dragged sidebar width (CSS px at zoom 1) for a window. */
export function clampSidebarWidth(cssPx: number, zoom: number, windowWidth: number): number {
  const halfCss = Math.floor(windowWidth / 2 / zoom);
  const floor = Math.min(MIN_SIDEBAR_WIDTH, halfCss);
  if (!Number.isFinite(cssPx)) return Math.min(360, halfCss);
  return Math.min(Math.max(Math.round(cssPx), floor), Math.max(floor, halfCss));
}

export interface LayoutInput {
  width: number;
  height: number;
  zoom: number;
  /** Fixed chrome sizes at zoom 1 (windows.ts constants). The overlay
   *  tab-strip view floats over the mode view and reserves no layout row —
   *  windows.ts sizes it from TAB_STRIP_HEIGHT directly. */
  shellHeight: number;
  terminalHeight: number;
  sidebarWidth: number;
  terminalShown: boolean;
  sidebarShown: boolean;
  /** Presentation mode: only the focused content keeps any bounds. */
  presentation: boolean;
}

/** Minimum sidebar height (CSS px at zoom 1) for two panels to stack
 *  (roadmap item 13): below it the mutual-exclusion fallback shows one. */
export const PANEL_STACK_MIN_HEIGHT = 640;
/** Share of the sidebar height the TOP stacked panel gets. */
export const PANEL_STACK_TOP_SHARE = 0.55;

/** Whether the sidebar (at its current height) may show two stacked panels. */
export function sidebarCanStack(heightDip: number, chromeH: number, zoom: number): boolean {
  return heightDip - chromeH >= Math.round(PANEL_STACK_MIN_HEIGHT * zoom);
}

/** Split the body rect for the side-by-side tab view: left and right halves
 *  (the odd pixel goes left, mirroring stackedPanelRects' rounding). */
export function splitBodyRects(body: Rect): [Rect, Rect] {
  const leftW = Math.floor(body.width / 2);
  return [
    { x: body.x, y: body.y, width: leftW, height: body.height },
    { x: body.x + leftW, y: body.y, width: body.width - leftW, height: body.height },
  ];
}

/** Split a sidebar rect for `count` displayed panels: one panel fills it;
 *  two stack top-first with the top taking PANEL_STACK_TOP_SHARE. */
export function stackedPanelRects(rect: Rect, count: number): Rect[] {
  if (count <= 1) return [rect];
  const topH = Math.round(rect.height * PANEL_STACK_TOP_SHARE);
  return [
    { x: rect.x, y: rect.y, width: rect.width, height: topH },
    { x: rect.x, y: rect.y + topH, width: rect.width, height: Math.max(0, rect.height - topH) },
  ];
}

export interface LayoutResult {
  chromeH: number;
  sidebar: number;
  bodyWidth: number;
  panel: number;
  shell: Rect;
  body: Rect;
  terminal: Rect;
  sidebarRect: Rect;
  home: Rect;
}

export function layoutMetrics(i: LayoutInput): LayoutResult {
  const z = (n: number) => Math.round(n * i.zoom);
  const pres = i.presentation;
  const shellH = pres ? 0 : z(i.shellHeight);
  const chromeH = shellH;
  const sidebar = !pres && i.sidebarShown
    ? z(clampSidebarWidth(i.sidebarWidth, i.zoom, i.width))
    : 0;
  const bodyWidth = Math.max(0, i.width - sidebar);
  const panel = !pres && i.terminalShown
    ? z(clampTerminalHeight(i.terminalHeight, i.zoom, i.height, chromeH))
    : 0;
  return {
    chromeH,
    sidebar,
    bodyWidth,
    panel,
    shell: { x: 0, y: 0, width: i.width, height: chromeH },
    body: { x: 0, y: chromeH, width: bodyWidth, height: Math.max(0, i.height - chromeH - panel) },
    terminal: { x: 0, y: Math.max(chromeH, i.height - panel), width: bodyWidth, height: panel },
    sidebarRect: { x: bodyWidth, y: chromeH, width: sidebar, height: Math.max(0, i.height - chromeH) },
    home: { x: 0, y: 0, width: bodyWidth, height: i.height },
  };
}
