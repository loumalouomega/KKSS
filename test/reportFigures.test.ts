import { describe, expect, it } from "vitest";
import { figureCaption, figuresHtml, sanitizeReportDefinition } from "../app/main/services/workflows/reportFigures";

describe("sanitizeReportDefinition", () => {
  it("keeps valid figures and drops invalid ones", () => {
    expect(sanitizeReportDefinition({
      figures: [
        { source: "mesh", label: "Stress", field: "STRESS", component: "vonMises", frame: 3 },
        { source: "cad", view: "iso" },
        { source: "bogus" },
        { source: "mesh", frame: -1 },
        { source: "mesh", frame: 1.5 },
        "junk",
      ],
    })).toEqual({
      figures: [
        { source: "mesh", label: "Stress", field: "STRESS", component: "vonMises", frame: 3 },
        { source: "cad", view: "iso" },
      ],
    });
  });
  it("is empty for missing or malformed definitions", () => {
    expect(sanitizeReportDefinition(undefined)).toEqual({});
    expect(sanitizeReportDefinition("x")).toEqual({});
    expect(sanitizeReportDefinition({ figures: "no" })).toEqual({});
  });
});

describe("figureCaption", () => {
  it("names file, revision and frame", () => {
    const caption = figureCaption(
      { source: "mesh", label: "Stress", field: "STRESS", component: "vonMises" },
      { fileName: "out.vtu", revision: "abcdef0123456789", frame: 9, steps: 10, stepLabel: "t=0.45", viewSource: "sidecar" },
    );
    expect(caption).toContain("Stress");
    expect(caption).toContain("STRESS/vonMises");
    expect(caption).toContain("out.vtu");
    expect(caption).toContain("abcdef012345");
    expect(caption).toContain("frame 9 of 10 (t=0.45)");
    expect(caption).toContain("view: sidecar");
  });
});

describe("figuresHtml", () => {
  it("embeds rendered figures and names unavailable ones as gaps", () => {
    const html = figuresHtml([
      { label: "Stress", caption: "Stress — from out.vtu", status: "rendered", imageDataUrl: "data:image/png;base64,AAAA" },
      { label: "Geometry", caption: "Model view — from beam.step", status: "unavailable", reason: "no Chromium <here>" },
    ]);
    expect(html).toContain("<h2>Figures</h2>");
    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(html).toContain("unavailable: no Chromium &lt;here&gt;.");
    expect(html).not.toContain("<img alt=\"Geometry\"");
  });
  it("is empty when there are no figures", () => {
    expect(figuresHtml([])).toBe("");
  });
});
