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

  it("renders a labelled contact sheet at 14, 16, and 24 px across all four themes", () => {
    const html = buildContactSheetHtml();
    expect(html).toContain("vscode-dark");
    expect(html).toContain("vscode-light");
    expect(html).toContain("vscode-high-contrast");
    expect(html).toContain("vscode-high-contrast-light");
    expect(html).toContain("toolbar:home");
  });
});
