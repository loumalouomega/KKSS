import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error pure-Node .mjs script has no .d.ts
import { validateIcons, buildContactSheetHtml } from "../icons/icon-sheet.mjs";

describe("icon contact sheet and validation", () => {
  it("validates every referenced icon/glyph, app PNG size, and 14px lit-pixel threshold across all four themes", () => {
    const res = validateIcons();
    expect(res.errors).toEqual([]);
    expect(res.toolbarCount).toBeGreaterThanOrEqual(9);
    expect(res.glyphCount).toBeGreaterThanOrEqual(15);
  });

  it("sets the lips alone above Home's own KKSS title", () => {
    const html = readFileSync("app/renderer/home/index.html", "utf8"), svg = readFileSync("icons/app/lips.svg", "utf8");
    expect(html).toContain('<img id="logo" src="./lips.svg"');
    // Three teals and white: neither the icon's dark tile nor its coloured lettering.
    expect(new Set(svg.match(/rgb\([^)]*\)/g)).size).toBe(4);
    const [, width, height] = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)!;
    expect(Number(width) / Number(height)).toBeGreaterThan(1.5);
  });

  it("renders a labelled contact sheet at 14, 16, and 24 px across all four themes", () => {
    const html = buildContactSheetHtml();
    expect(html).toContain("vscode-dark");
    expect(html).toContain("vscode-light");
    expect(html).toContain("vscode-high-contrast");
    expect(html).toContain("vscode-high-contrast-light");
    expect(html).toContain("toolbar:home");
  });
});
