import { describe, expect, it } from "vitest";
import { clampSidebarWidth, clampTerminalHeight, layoutMetrics, sidebarCanStack, splitBodyRects, stackedPanelRects, type LayoutInput } from "../app/main/layoutMetrics";

const base: LayoutInput = {
  width: 1360, height: 860, zoom: 1,
  shellHeight: 40, terminalHeight: 280, sidebarWidth: 360,
  terminalShown: false, sidebarShown: false, presentation: false,
};

describe("layoutMetrics", () => {
  it("reserves only the shell bar above the body — the tab strip is an overlay view now, not a row", () => {
    const m = layoutMetrics(base);
    expect(m.chromeH).toBe(40);
    expect(m.shell).toEqual({ x: 0, y: 0, width: 1360, height: 40 });
    expect(m.body).toEqual({ x: 0, y: 40, width: 1360, height: 820 });
  });
  it("splits the window between body, terminal and sidebar", () => {
    const m = layoutMetrics({ ...base, terminalShown: true, sidebarShown: true });
    expect(m.sidebar).toBe(360);
    expect(m.body.width).toBe(1000);
    expect(m.body.height).toBe(860 - 40 - 280);
    expect(m.terminal).toEqual({ x: 0, y: 580, width: 1000, height: 280 });
    expect(m.sidebarRect).toEqual({ x: 1000, y: 40, width: 360, height: 820 });
  });
  it("scales chrome with zoom and caps the sidebar at half the window", () => {
    const m = layoutMetrics({ ...base, zoom: 1.5, width: 600, sidebarShown: true });
    expect(m.chromeH).toBe(60);
    expect(m.sidebar).toBe(300);
  });
  it("gives the whole window to the viewer in presentation mode", () => {
    const m = layoutMetrics({ ...base, terminalShown: true, sidebarShown: true, presentation: true });
    expect(m.chromeH).toBe(0);
    expect(m.sidebar).toBe(0);
    expect(m.panel).toBe(0);
    expect(m.body).toEqual({ x: 0, y: 0, width: 1360, height: 860 });
    expect(m.shell.height).toBe(0);
    expect(m.terminal.height).toBe(0);
  });
  it("never produces a negative size in a tiny window", () => {
    const m = layoutMetrics({ ...base, width: 100, height: 100, terminalShown: true, sidebarShown: true });
    for (const r of [m.shell, m.body, m.terminal, m.sidebarRect, m.home])
      for (const v of Object.values(r)) expect(v).toBeGreaterThanOrEqual(0);
  });
});

describe("panel size clamps (roadmap item 13 splitters)", () => {
  it("keeps a minimum body height when the terminal is dragged tall", () => {
    const m = layoutMetrics({ ...base, terminalShown: true, terminalHeight: 5000 });
    expect(m.body.height).toBe(160);
    expect(m.panel).toBe(860 - 40 - 160);
  });
  it("keeps a minimum terminal height when dragged flat", () => {
    const m = layoutMetrics({ ...base, terminalShown: true, terminalHeight: 10 });
    expect(m.panel).toBe(120);
  });
  it("keeps a minimum sidebar width, zoomed", () => {
    const m = layoutMetrics({ ...base, zoom: 1.5, sidebarShown: true, sidebarWidth: 50 });
    expect(m.sidebar).toBe(330); // 220 CSS px at 1.5 zoom
    const wide = layoutMetrics({ ...base, sidebarShown: true, sidebarWidth: 9999 });
    expect(wide.sidebar).toBe(680); // half of 1360
  });
  it("clamp helpers agree with layoutMetrics", () => {
    expect(clampTerminalHeight(5000, 1, 860, 40)).toBe(660);
    expect(clampTerminalHeight(10, 1, 860, 40)).toBe(120);
    expect(clampSidebarWidth(50, 1, 1360)).toBe(220);
    expect(clampSidebarWidth(9999, 1, 1360)).toBe(680);
    expect(clampSidebarWidth(Number.NaN, 1, 1360)).toBe(360);
  });
});

describe("stacked panels (roadmap item 13)", () => {
  it("splits the sidebar 55/45 when two panels stack", () => {
    const rect = { x: 1000, y: 40, width: 360, height: 820 };
    expect(stackedPanelRects(rect, 1)).toEqual([rect]);
    expect(stackedPanelRects(rect, 2)).toEqual([
      { x: 1000, y: 40, width: 360, height: 451 },
      { x: 1000, y: 491, width: 360, height: 369 },
    ]);
  });
  it("stacks only when the sidebar clears the minimum height (zoom-aware)", () => {
    expect(sidebarCanStack(860, 40, 1)).toBe(true);   // 820 >= 640
    expect(sidebarCanStack(679, 40, 1)).toBe(false);  // 639 < 640
    expect(sidebarCanStack(680, 40, 1)).toBe(true);   // 640
    expect(sidebarCanStack(860, 60, 1.5)).toBe(false); // 800 < 960 at zoom 1.5
  });
});

describe("splitBodyRects (side-by-side tabs)", () => {
  it("halves the body, odd pixel to the left", () => {
    const rect = { x: 0, y: 40, width: 1001, height: 800 };
    expect(splitBodyRects(rect)).toEqual([
      { x: 0, y: 40, width: 500, height: 800 },
      { x: 500, y: 40, width: 501, height: 800 },
    ]);
    expect(splitBodyRects({ x: 10, y: 0, width: 0, height: 5 })).toEqual([
      { x: 10, y: 0, width: 0, height: 5 },
      { x: 10, y: 0, width: 0, height: 5 },
    ]);
  });
});
