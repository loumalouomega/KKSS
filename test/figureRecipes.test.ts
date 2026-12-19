import { describe, expect, it } from "vitest";
import {
  evaluateFigureRecipes,
  figureRecipesTool,
  type FigureRecipeOptions,
} from "../app/main/services/workflows/figureRecipes";

const DIGEST_A = "a".repeat(64);

function cleanRecipe(): FigureRecipeOptions["recipes"][number] {
  return {
    id: "fig-patch",
    title: "Patch recovery & mesh sensitivity <2>",
    source: { runId: "run-42", runDigest: DIGEST_A, projectPath: "/home/alice/project", resultFile: "results/field.vtu" },
    axes: {
      x: { label: "Displacement", unit: "mm", min: 0, max: 4, scale: "linear" },
      y: { label: "Reaction force", unit: "N", min: 0, max: 200, scale: "linear" },
    },
    style: {
      columns: 2, widthInches: 7, heightInches: 2.5, dpi: 300,
      palette: { name: "Okabe-Ito accessible", background: "#ffffff", colors: ["#0072B2", "#D55E00"] },
    },
    series: [
      {
        id: "coarse", label: "Coarse, 10 mm",
        measurement: { field: "REACTION", component: "X", region: "Clamp", reduction: "value", unit: "N" },
        samples: [{ x: 0, y: 0 }, { x: 1, y: 100 }, { x: 2, y: 150 }, { x: 3, y: 999 }],
      },
      {
        id: "fine", label: "Fine, 5 mm",
        measurement: { field: "REACTION", component: "X", region: "Clamp", reduction: "value", unit: "kN" },
        samples: [{ x: 0, y: 0 }, { x: 1, y: 0.09 }, { x: 2, y: 0.14 }, { x: 3, y: 0.2 }],
      },
    ],
    transformations: [
      { id: "to-newton", op: "convert-unit", toUnit: "N" },
      { id: "trim-x", op: "filter", minX: 0, maxX: 2 },
      { id: "sort", op: "sort-x" },
    ],
    annotations: [
      { id: "ann-tip", text: 'Peak "reaction" <150 N>', kind: "point", x: 2, y: 150, seriesId: "coarse" },
      { id: "ann-note", text: "2-column journal figure; mesh 10 -> 5 mm", kind: "note" },
    ],
    comparisonTolerance: { absolute: 1e-9 },
    relocation: {
      runId: "run-42", runDigest: DIGEST_A, projectPath: "/mnt/relocated/project", xUnit: "mm",
      series: [
        {
          seriesId: "coarse", unit: "N",
          samples: [{ x: 0, y: 0 }, { x: 1, y: 100 }, { x: 2, y: 150 }, { x: 3, y: 999 }],
        },
        {
          seriesId: "fine", unit: "kN",
          samples: [{ x: 0, y: 0 }, { x: 1, y: 0.09 }, { x: 2, y: 0.14 }, { x: 3, y: 0.2 }],
        },
      ],
    },
  };
}
function baseOptions(): FigureRecipeOptions {
  return { recipes: [cleanRecipe()] };
}

describe("figure and table recipe audit", () => {
  it("verifies a two-column journal recipe with accessible colors, transformations, axis limits, annotations, vector/raster/table export previews and perfect relocation recreation", () => {
    const report = evaluateFigureRecipes(baseOptions());
    expect(report.version).toBe(1);
    expect(report.status).toBe("verified");
    expect(report.blockers).toEqual([]);
    expect(report.recipes).toHaveLength(1);
    const recipe = report.recipes[0];
    expect(recipe).toMatchObject({
      id: "fig-patch", title: "Patch recovery & mesh sensitivity <2>", status: "verified", issues: [],
      source: { runId: "run-42", runDigest: DIGEST_A, projectPath: "/home/alice/project", resultFile: "results/field.vtu" },
      effectiveLimits: { x: { min: 0, max: 4 }, y: { min: 0, max: 200 } },
      style: { columns: 2, widthInches: 7, heightInches: 2.5, dpi: 300, printResolution: true },
      comparisonTolerance: { absolute: 1e-9, relativePercent: 0 },
    });
    expect(recipe.axes).toEqual({
      x: { label: "Displacement", unit: "mm", min: 0, max: 4, scale: "linear" },
      y: { label: "Reaction force", unit: "N", min: 0, max: 200, scale: "linear" },
    });
    expect(recipe.palette).toMatchObject({
      name: "Okabe-Ito accessible", background: "#ffffff", colors: ["#0072b2", "#d55e00"],
      accessibility: { accessible: true, contrastThreshold: 3, deltaEThreshold: 10, colorBlindSafe: true, issues: [] },
    });
    expect(recipe.palette.accessibility.contrastRows).toEqual([
      { color: "#0072b2", ratio: 5.185, passes: true },
      { color: "#d55e00", ratio: 3.867, passes: true },
    ]);
    expect(recipe.palette.accessibility.minContrast).toBe(3.867);
    expect(recipe.palette.accessibility.minDeltaE.normal).toBeGreaterThan(100);
    expect(recipe.palette.accessibility.minDeltaE.deuteranopia).toBeGreaterThan(100);
    expect(recipe.palette.accessibility.minDeltaE.protanopia).toBeGreaterThan(100);
    expect(recipe.palette.accessibility.minDeltaE.tritanopia).toBeGreaterThan(90);
    expect(recipe.transformations).toEqual([
      { id: "to-newton", seriesId: null, op: "convert-unit", parameters: { toUnit: "N" }, description: 'to-newton (all series): convert-unit to "N"' },
      { id: "trim-x", seriesId: null, op: "filter", parameters: { minX: 0, maxX: 2, minY: null, maxY: null }, description: 'trim-x (all series): filter bounds {"minX":0,"maxX":2,"minY":null,"maxY":null}' },
      { id: "sort", seriesId: null, op: "sort-x", parameters: {}, description: "sort (all series): sort-x" },
    ]);
    expect(recipe.series).toHaveLength(2);
    const [coarse, fine] = recipe.series;
    expect(coarse).toMatchObject({
      id: "coarse", label: "Coarse, 10 mm", color: "#0072b2", sampleCount: 4, unit: "N", unitMatchesAxis: true,
      samples: [{ x: 0, y: 0 }, { x: 1, y: 100 }, { x: 2, y: 150 }],
      plottedSampleCount: 3, clippedSampleCount: 0, nullSampleCount: 0, issues: [],
      measurement: { field: "REACTION", component: "X", region: "Clamp", time: null, reduction: "value", unit: "N" },
    });
    expect(coarse.appliedTransformations).toEqual([
      { id: "to-newton", seriesId: null, op: "convert-unit", description: 'to-newton (all series): convert-unit to "N"', beforeUnit: "N", afterUnit: "N", sampleCountBefore: 4, sampleCountAfter: 4, error: null },
      { id: "trim-x", seriesId: null, op: "filter", description: 'trim-x (all series): filter bounds {"minX":0,"maxX":2,"minY":null,"maxY":null}', beforeUnit: "N", afterUnit: "N", sampleCountBefore: 4, sampleCountAfter: 3, error: null },
      { id: "sort", seriesId: null, op: "sort-x", description: "sort (all series): sort-x", beforeUnit: "N", afterUnit: "N", sampleCountBefore: 3, sampleCountAfter: 3, error: null },
    ]);
    expect(fine).toMatchObject({
      id: "fine", label: "Fine, 5 mm", color: "#d55e00", sampleCount: 4, unit: "N", unitMatchesAxis: true,
      samples: [{ x: 0, y: 0 }, { x: 1, y: 90 }, { x: 2, y: 140 }],
      plottedSampleCount: 3, clippedSampleCount: 0, nullSampleCount: 0, issues: [],
    });
    expect(fine.appliedTransformations[0]).toMatchObject({ beforeUnit: "kN", afterUnit: "N", sampleCountBefore: 4, sampleCountAfter: 4 });
    expect(recipe.annotations).toEqual([
      { id: "ann-tip", text: 'Peak "reaction" <150 N>', kind: "point", x: 2, y: 150, seriesId: "coarse", color: "#222222", inAxisLimits: true },
      { id: "ann-note", text: "2-column journal figure; mesh 10 -> 5 mm", kind: "note", x: null, y: null, seriesId: null, color: "#222222", inAxisLimits: null },
    ]);
    expect(recipe.vector.format).toBe("svg");
    expect(recipe.vector.executed).toBe(false);
    expect(recipe.vector.widthInches).toBe(7);
    expect(recipe.vector.heightInches).toBe(2.5);
    expect(recipe.vector.svg).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="7in" height="2.5in" viewBox="0 0 700 250" role="img">');
    expect(recipe.vector.svg).toContain('<rect x="0" y="0" width="700" height="250" fill="#ffffff"/>');
    expect(recipe.vector.svg).toContain("Patch recovery &amp; mesh sensitivity &lt;2&gt;");
    expect(recipe.vector.svg).toContain("Displacement (mm)");
    expect(recipe.vector.svg).toContain("Reaction force (N)");
    expect(recipe.vector.svg).toContain("Coarse, 10 mm");
    expect(recipe.vector.svg).toContain("Fine, 5 mm");
    expect(recipe.vector.svg).toContain('Peak &quot;reaction&quot; &lt;150 N&gt;');
    expect(recipe.vector.svg).toContain("#0072b2");
    expect(recipe.vector.svg).toContain("#d55e00");
    expect(recipe.vector.svg).toContain("<polyline");
    expect(recipe.vector.svg).toContain("<circle");
    expect(recipe.vector.svg).not.toContain("<script");
    expect(recipe.raster).toEqual({
      format: "png", dpi: 300, widthPixels: 2100, heightPixels: 750, printResolution: true, executed: false,
    });
    expect(recipe.table.columns).toEqual(["seriesId", "seriesLabel", "sampleIndex", "x", "y", "xUnit", "yUnit"]);
    expect(recipe.table.rowCount).toBe(6);
    expect(recipe.table.rows).toEqual([
      { seriesId: "coarse", seriesLabel: "Coarse, 10 mm", sampleIndex: 0, x: 0, y: 0, xUnit: "mm", yUnit: "N" },
      { seriesId: "coarse", seriesLabel: "Coarse, 10 mm", sampleIndex: 1, x: 1, y: 100, xUnit: "mm", yUnit: "N" },
      { seriesId: "coarse", seriesLabel: "Coarse, 10 mm", sampleIndex: 2, x: 2, y: 150, xUnit: "mm", yUnit: "N" },
      { seriesId: "fine", seriesLabel: "Fine, 5 mm", sampleIndex: 0, x: 0, y: 0, xUnit: "mm", yUnit: "N" },
      { seriesId: "fine", seriesLabel: "Fine, 5 mm", sampleIndex: 1, x: 1, y: 90, xUnit: "mm", yUnit: "N" },
      { seriesId: "fine", seriesLabel: "Fine, 5 mm", sampleIndex: 2, x: 2, y: 140, xUnit: "mm", yUnit: "N" },
    ]);
    expect(recipe.table.csv.split("\n")[0]).toBe("seriesId,seriesLabel,sampleIndex,x,y,xUnit,yUnit");
    expect(recipe.table.csv).toContain('coarse,"Coarse, 10 mm",0,0,0,mm,N');
    expect(recipe.table.csv).toContain('fine,"Fine, 5 mm",2,2,140,mm,N');
    expect(recipe.exportChoices).toEqual({
      formats: ["svg", "png", "csv"],
      vectorPathHint: "fig-patch.svg", rasterPathHint: "fig-patch.png", tablePathHint: "fig-patch.csv",
      previewOnly: true, executed: false,
      note: "Preview only: vector SVG 7x2.5 in; raster PNG 2100x750 px at 300 dpi (print resolution); table CSV 6 row(s). Nothing was written or rasterized.",
    });
    expect(recipe.relocation).toEqual({
      provided: true,
      runId: "run-42", runDigest: DIGEST_A, sourceRunDigest: DIGEST_A, digestMatches: true,
      projectPath: "/mnt/relocated/project", sourceProjectPath: "/home/alice/project", pathChanged: true,
      xUnitOriginal: "mm", xUnitRelocated: "mm", xUnitMatches: true,
      unitMatches: true, valuesMatch: true, withinTolerance: true,
      series: [
        { seriesId: "coarse", present: true, originalUnit: "N", relocatedUnit: "N", unitMatch: true, originalSampleCount: 3, relocatedSampleCount: 3, countMatch: true, maxXDeviation: 0, maxYDeviation: 0, withinTolerance: true, mismatches: [] },
        { seriesId: "fine", present: true, originalUnit: "N", relocatedUnit: "N", unitMatch: true, originalSampleCount: 3, relocatedSampleCount: 3, countMatch: true, maxXDeviation: 0, maxYDeviation: 0, withinTolerance: true, mismatches: [] },
      ],
      missingSeriesIds: [], extraSeriesIds: [], issues: [],
    });
    expect(report.summary).toEqual({
      recipes: 1, verified: 1, gaps: 0, series: 2, samples: 8,
      vectorExports: 1, rasterExports: 1, tableExports: 1, printResolutionRecipes: 1,
      accessiblePalettes: 1, relocations: 1, relocationsWithinTolerance: 1, blockerCount: 0,
    });
    expect(report.findings[0]).toBe("Figure and table recipe audit: 1 recipe(s) (1 verified, 0 gaps), 2 series, 8 sample(s), 1 print-resolution raster plan(s), 1 accessible palette(s), 1 relocation check(s) (1 within tolerance), blockers 0, status verified.");
    expect(report.findings).toContain('Transformations for "fig-patch" (3): to-newton (all series): convert-unit to "N"; trim-x (all series): filter bounds {"minX":0,"maxX":2,"minY":null,"maxY":null}; sort (all series): sort-x.');
    expect(report.findings).toContain('Series "coarse" (Coarse, 10 mm, color #0072b2): measurement field "REACTION" component "X" region "Clamp" reduction value source unit "N"; final unit "N" (matches axis=true); 4 sample(s), plotted=3, clipped=0, null=0; applied [to-newton:convert-unit N->N, trim-x:filter N->N, sort:sort-x N->N].');
    expect(report.findings).toContain('Annotation "ann-tip" (point) on series "coarse": "Peak "reaction" <150 N>" at (2, 150), color #222222, inAxisLimits=true.');
    expect(report.findings).toContain('Export choices for "fig-patch": SVG vector inline (svg, 7x2.5 in, ' + recipe.vector.svg.length + ' character(s)), PNG raster plan (2100x750 px at 300 dpi, printResolution=true, bytes not produced), CSV table (6 row(s), columns [seriesId, seriesLabel, sampleIndex, x, y, xUnit, yUnit]); path hints "fig-patch.svg", "fig-patch.png", "fig-patch.csv"; Preview only: vector SVG 7x2.5 in; raster PNG 2100x750 px at 300 dpi (print resolution); table CSV 6 row(s). Nothing was written or rasterized.');
    expect(report.findings).toContain('Relocation series "fine": present=true, units N vs N (match=true), samples 3 vs 3 (match=true), max x deviation 0, max y deviation 0, withinTolerance=true, mismatches=0.');
    expect(report.findings).toContain("Read-only plan: no project file, SVG, PNG raster, CSV/JSON table, image viewer or journal submission was read, written, rasterized, opened or uploaded; vector markup, table data and raster dimensions are previews computed from supplied samples (requiresReview=true, applied=false, executed=false, executionAllowed=false).");
    expect(report.formula).toMatch(/recipes is 1-30 entries/);
    expect(report.assumptions.join(" ")).toMatch(/explicit caller-supplied values/);
    expect(report.exclusions.join(" ")).toMatch(/No filesystem reads\/writes/);
  });

  it("flags inaccessible palette colors, unit mismatches, clipping, log non-positive samples, relocation digest/path/x-unit/missing/extra/value mismatches and low-DPI raster plans", () => {
    const options: FigureRecipeOptions = {
      recipes: [
        {
          id: "fig-mismatch",
          title: "Relocated figure",
          source: { runId: "run-42", runDigest: "b".repeat(64), projectPath: "/orig/project" },
          axes: {
            x: { label: "Displacement", unit: "mm", min: 0, max: 2, scale: "linear" },
            y: { label: "Force", unit: "N", min: 0, max: 100, scale: "linear" },
          },
          style: {
            columns: 2, widthInches: 7, heightInches: 2.5, dpi: 150,
            palette: { colors: ["#FF0000", "#00FF00"], background: "#ffffff" },
          },
          series: [
            {
              id: "s1", label: "Clipped",
              measurement: { field: "F", reduction: "value", unit: "N" },
              samples: [{ x: 0, y: 0 }, { x: 1, y: 80 }, { x: 3, y: 150 }, { x: 2, y: null }],
            },
            {
              id: "s2", label: "Wrong unit",
              measurement: { field: "F", reduction: "value", unit: "kN" },
              samples: [{ x: 0, y: 0 }, { x: 1, y: 0.05 }, { x: 2, y: 0.09 }],
            },
          ],
          annotations: [{ id: "bad-point", text: "Outside", kind: "point", x: 5, y: 500, seriesId: "s2" }],
          comparisonTolerance: { absolute: 0.1, relativePercent: 1 },
          relocation: {
            runId: "run-42", runDigest: "c".repeat(64), projectPath: "/orig/project", xUnit: "s",
            series: [
              { seriesId: "s1", unit: "N", samples: [{ x: 0, y: 0 }, { x: 1, y: 82 }, { x: 3, y: 150 }, { x: 2, y: null }] },
              { seriesId: "s-extra", unit: "N", samples: [{ x: 0, y: 1 }] },
            ],
          },
        },
        {
          id: "fig-log",
          title: "Log axis check",
          source: { runId: "run-9", runDigest: "d".repeat(64) },
          axes: {
            x: { label: "Time", unit: "s", scale: "log" },
            y: { label: "Value", unit: "1", scale: "log" },
          },
          style: {
            columns: 1, widthInches: 3.5, heightInches: 2.5,
            palette: { colors: ["#0072B2"], background: "#ffffff" },
          },
          series: [
            {
              id: "log-series", label: "Log",
              measurement: { field: "V", reduction: "value", unit: "1" },
              samples: [{ x: 0, y: 1 }, { x: 1, y: 0 }, { x: 2, y: 4 }],
            },
          ],
        },
      ],
    };
    const report = evaluateFigureRecipes(options);
    expect(report.status).toBe("gaps");
    const mismatch = report.recipes[0];
    expect(mismatch.status).toBe("gaps");
    expect(mismatch.style).toEqual({ columns: 2, widthInches: 7, heightInches: 2.5, dpi: 150, printResolution: false });
    expect(mismatch.raster).toEqual({ format: "png", dpi: 150, widthPixels: 1050, heightPixels: 375, printResolution: false, executed: false });
    expect(mismatch.palette.accessibility.accessible).toBe(false);
    expect(mismatch.palette.accessibility.contrastRows).toEqual([
      { color: "#ff0000", ratio: 3.998, passes: true },
      { color: "#00ff00", ratio: 1.372, passes: false },
    ]);
    expect(mismatch.palette.accessibility.issues).toContain('Color "#00ff00" contrast ratio 1.372 against background "#ffffff" is below 3.');
    expect(mismatch.palette.accessibility.issues.some(issue => issue.includes("contrast ratio 1.372"))).toBe(true);
    expect(mismatch.issues.some(issue => issue.startsWith('Palette is not accessible: Color "#00ff00"'))).toBe(true);
    expect(mismatch.annotations).toEqual([
      { id: "bad-point", text: "Outside", kind: "point", x: 5, y: 500, seriesId: "s2", color: "#222222", inAxisLimits: false },
    ]);
    expect(mismatch.vector.svg).toContain("Outside");
    expect(mismatch.series[0]).toMatchObject({
      id: "s1", unit: "N", unitMatchesAxis: true, sampleCount: 4,
      samples: [{ x: 0, y: 0 }, { x: 1, y: 80 }, { x: 3, y: 150 }, { x: 2, y: null }],
      plottedSampleCount: 2, clippedSampleCount: 1, nullSampleCount: 1, issues: ["1 finite sample(s) fall outside the axis limits and are clipped from the plot."],
    });
    expect(mismatch.series[1]).toMatchObject({
      id: "s2", unit: "kN", unitMatchesAxis: false, sampleCount: 3,
      samples: [{ x: 0, y: 0 }, { x: 1, y: 0.05 }, { x: 2, y: 0.09 }],
      plottedSampleCount: 3, clippedSampleCount: 0, nullSampleCount: 0,
      issues: ['Final unit "kN" does not match y-axis unit "N".'],
    });
    expect(mismatch.issues).toContain('Series "s2" final unit "kN" does not match y-axis unit "N".');
    expect(mismatch.exportChoices.note).toContain("below 300 dpi print threshold");
    expect(mismatch.relocation).toEqual({
      provided: true,
      runId: "run-42", runDigest: "c".repeat(64), sourceRunDigest: "b".repeat(64), digestMatches: false,
      projectPath: "/orig/project", sourceProjectPath: "/orig/project", pathChanged: false,
      xUnitOriginal: "mm", xUnitRelocated: "s", xUnitMatches: false,
      unitMatches: false, valuesMatch: false, withinTolerance: false,
      series: [
        {
          seriesId: "s1", present: true, originalUnit: "N", relocatedUnit: "N", unitMatch: true,
          originalSampleCount: 4, relocatedSampleCount: 4, countMatch: true,
          maxXDeviation: 0, maxYDeviation: 2, withinTolerance: false,
          mismatches: [{
            sampleIndex: 1, xOriginal: 1, xRelocated: 1, yOriginal: 80, yRelocated: 82,
            xWithinTolerance: true, yWithinTolerance: false, reasons: ["y"],
          }],
        },
        {
          seriesId: "s2", present: false, originalUnit: "kN", relocatedUnit: null, unitMatch: false,
          originalSampleCount: 3, relocatedSampleCount: 0, countMatch: false,
          maxXDeviation: null, maxYDeviation: null, withinTolerance: false, mismatches: [],
        },
      ],
      missingSeriesIds: ["s2"], extraSeriesIds: ["s-extra"],
      issues: [
        `Relocated run digest "${"c".repeat(64)}" differs from saved source run digest "${"b".repeat(64)}".`,
        'Relocated x unit "s" differs from recipe x-axis unit "mm".',
        'Relocated project is missing series "s2".',
        'Relocated project has extra series "s-extra" not in the recipe.',
        'Relocated series "s1" differs from the original at 1 sample(s) beyond tolerance.',
      ],
    });
    expect(mismatch.issues).toEqual(expect.arrayContaining([
      'Relocation: Relocated run digest "' + "c".repeat(64) + '" differs from saved source run digest "' + "b".repeat(64) + '".',
      'Relocation: Relocated x unit "s" differs from recipe x-axis unit "mm".',
      'Relocation: Relocated project is missing series "s2".',
      'Relocation: Relocated project has extra series "s-extra" not in the recipe.',
      'Relocation: Relocated series "s1" differs from the original at 1 sample(s) beyond tolerance.',
      'Series "s2" final unit "kN" does not match y-axis unit "N".',
    ]));
    expect(report.findings).toContain('Relocation mismatch in "s1" sample 1: original (1, 80) vs relocated (1, 82), reasons [y].');

    const log = report.recipes[1];
    expect(log.status).toBe("gaps");
    expect(log.style).toEqual({ columns: 1, widthInches: 3.5, heightInches: 2.5, dpi: 300, printResolution: true });
    expect(log.palette.accessibility).toMatchObject({ accessible: true, colorBlindSafe: true, issues: [] });
    expect(log.palette.accessibility.minDeltaE).toEqual({ normal: null, deuteranopia: null, protanopia: null, tritanopia: null });
    expect(log.effectiveLimits).toEqual({ x: { min: 0, max: 2 }, y: { min: 0, max: 4 } });
    expect(log.series[0]).toMatchObject({
      id: "log-series", unit: "1", unitMatchesAxis: true,
      samples: [{ x: 0, y: 1 }, { x: 1, y: 0 }, { x: 2, y: 4 }],
      plottedSampleCount: 1, clippedSampleCount: 2, nullSampleCount: 0,
    });
    expect(log.issues).toEqual([
      'Series "log-series" has non-positive x value 0 on a log x-axis.',
      'Series "log-series" has non-positive y value on a log y-axis.',
    ]);
    expect(log.vector.svg).toContain("Time (s) [log]");
    expect(log.vector.svg).toContain("Value (1) [log]");

    expect(report.blockers).toHaveLength(report.summary.blockerCount);
    expect(report.summary).toMatchObject({
      recipes: 2, verified: 0, gaps: 2, series: 3, samples: 10,
      vectorExports: 2, rasterExports: 2, tableExports: 2, printResolutionRecipes: 1,
      accessiblePalettes: 1, relocations: 1, relocationsWithinTolerance: 0,
    });
    expect(report.blockers).toContain('Recipe "fig-mismatch": Relocation: ' + mismatch.relocation!.issues[0]);
    expect(report.blockers).toContain('Recipe "fig-log": Series "log-series" has non-positive x value 0 on a log x-axis.');
  });

  it("applies scale, offset, absolute, negate, sort-x, filter, normalize and moving-average transformations in order and explains them", () => {
    const recipe = cleanRecipe();
    recipe.id = "fig-ops";
    recipe.title = "Transformation pipeline";
    recipe.source = { runId: "run-ops", runDigest: "e".repeat(64) };
    recipe.axes = {
      x: { label: "Index", unit: "s", min: 0, max: 10, scale: "linear" },
      y: { label: "Normalized", unit: "1", min: -1, max: 2, scale: "linear" },
    };
    recipe.style = { columns: 1, widthInches: 3.5, heightInches: 2.5, palette: { colors: ["#0072B2"], background: "#ffffff" } };
    recipe.series = [
      {
        id: "s1", label: "Pipeline",
        measurement: { field: "U", reduction: "magnitude", unit: "mm" },
        samples: [{ x: 2, y: 4 }, { x: 0, y: -2 }, { x: 1, y: 0 }, { x: 3, y: null }],
      },
    ];
    recipe.transformations = [
      { id: "sort", op: "sort-x" },
      { id: "abs", op: "absolute" },
      { id: "neg", op: "negate" },
      { id: "x2", op: "scale", factor: 2 },
      { id: "plus1", op: "offset", value: 1 },
      { id: "clip", op: "filter", minY: -5 },
      { id: "unit", op: "normalize", mode: "minMax" },
      { id: "smooth", op: "moving-average", window: 2 },
    ];
    recipe.annotations = [{ id: "inside", text: "half", x: 1, y: 0.5, seriesId: "s1" }];
    delete recipe.relocation;
    delete recipe.comparisonTolerance;
    const report = evaluateFigureRecipes({ recipes: [recipe] });
    expect(report.status).toBe("verified");
    const result = report.recipes[0];
    expect(result.status).toBe("verified");
    expect(result.issues).toEqual([]);
    const series = result.series[0];
    expect(series.unit).toBe("1");
    expect(series.unitMatchesAxis).toBe(true);
    expect(series.sampleCount).toBe(4);
    expect(series.samples).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0.5 }, { x: 3, y: null }]);
    expect(series.plottedSampleCount).toBe(2);
    expect(series.clippedSampleCount).toBe(0);
    expect(series.nullSampleCount).toBe(1);
    expect(series.appliedTransformations).toHaveLength(8);
    expect(series.appliedTransformations.map(item => [item.id, item.op, item.beforeUnit, item.afterUnit, item.sampleCountBefore, item.sampleCountAfter, item.error])).toEqual([
      ["sort", "sort-x", "mm", "mm", 4, 4, null],
      ["abs", "absolute", "mm", "mm", 4, 4, null],
      ["neg", "negate", "mm", "mm", 4, 4, null],
      ["x2", "scale", "mm", "mm", 4, 4, null],
      ["plus1", "offset", "mm", "mm", 4, 4, null],
      ["clip", "filter", "mm", "mm", 4, 3, null],
      ["unit", "normalize", "mm", "1", 3, 3, null],
      ["smooth", "moving-average", "1", "1", 3, 3, null],
    ]);
    expect(result.transformations.map(item => item.description)).toEqual([
      "sort (all series): sort-x",
      "abs (all series): absolute",
      "neg (all series): negate",
      'x2 (all series): scale factor 2',
      "plus1 (all series): offset 1",
      'clip (all series): filter bounds {"minX":null,"maxX":null,"minY":-5,"maxY":null}',
      "unit (all series): normalize mode minMax",
      "smooth (all series): moving-average window 2",
    ]);
    expect(result.annotations).toEqual([
      { id: "inside", text: "half", kind: "point", x: 1, y: 0.5, seriesId: "s1", color: "#222222", inAxisLimits: true },
    ]);
    expect(result.vector.svg).toContain("half");
    expect(result.raster).toEqual({ format: "png", dpi: 300, widthPixels: 1050, heightPixels: 750, printResolution: true, executed: false });
    expect(result.relocation).toBeNull();
    expect(report.summary).toMatchObject({
      recipes: 1, verified: 1, gaps: 0, series: 1, samples: 4, printResolutionRecipes: 1,
      accessiblePalettes: 1, relocations: 0, relocationsWithinTolerance: 0, blockerCount: 0,
    });
    expect(report.findings).toContain('Transformations for "fig-ops" (8): sort (all series): sort-x; abs (all series): absolute; neg (all series): negate; x2 (all series): scale factor 2; plus1 (all series): offset 1; clip (all series): filter bounds {"minX":null,"maxX":null,"minY":-5,"maxY":null}; unit (all series): normalize mode minMax; smooth (all series): moving-average window 2.');
    expect(report.findings).toContain('Relocation recreation for "fig-ops": not provided.');
  });

  it("validates arguments, recipes, axes, style/palette, series, transformations, annotations, tolerance, relocation and exposes the read-class tool", async () => {
    const valid = (): FigureRecipeOptions => baseOptions();
    const withOpt = (patch: Record<string, unknown>): (() => unknown) => () => evaluateFigureRecipes({ ...valid(), ...patch } as never);
    const withRecipe = (patch: Record<string, unknown>): (() => unknown) => () => evaluateFigureRecipes({ recipes: [{ ...cleanRecipe(), ...patch }] } as never);
    const withSource = (patch: Record<string, unknown>): (() => unknown) => () => evaluateFigureRecipes({ recipes: [{ ...cleanRecipe(), source: { ...cleanRecipe().source, ...patch } }] } as never);
    const withAxes = (patch: Record<string, unknown>): (() => unknown) => () => evaluateFigureRecipes({ recipes: [{ ...cleanRecipe(), axes: { ...cleanRecipe().axes, ...patch } }] } as never);
    const withAxis = (which: "x" | "y", patch: Record<string, unknown>): (() => unknown) => () => evaluateFigureRecipes({
      recipes: [{ ...cleanRecipe(), axes: { ...cleanRecipe().axes, [which]: { ...cleanRecipe().axes[which], ...patch } } }],
    } as never);
    const withStyle = (patch: Record<string, unknown>): (() => unknown) => () => evaluateFigureRecipes({ recipes: [{ ...cleanRecipe(), style: { ...cleanRecipe().style, ...patch } }] } as never);
    const withPalette = (patch: Record<string, unknown>): (() => unknown) => () => evaluateFigureRecipes({
      recipes: [{ ...cleanRecipe(), style: { ...cleanRecipe().style, palette: { ...cleanRecipe().style.palette, ...patch } } }],
    } as never);
    const withSeries = (patch: Record<string, unknown>): (() => unknown) => () => evaluateFigureRecipes({ recipes: [{ ...cleanRecipe(), series: [{ ...cleanRecipe().series[0], ...patch }] }] } as never);
    const withMeasurement = (patch: Record<string, unknown>): (() => unknown) => () => evaluateFigureRecipes({
      recipes: [{ ...cleanRecipe(), series: [{ ...cleanRecipe().series[0], measurement: { ...cleanRecipe().series[0].measurement, ...patch } }] }],
    } as never);
    const withSample = (sample: unknown): (() => unknown) => () => evaluateFigureRecipes({
      recipes: [{ ...cleanRecipe(), series: [{ ...cleanRecipe().series[0], samples: [sample] }] }],
    } as never);
    const withTransform = (entry: unknown): (() => unknown) => () => evaluateFigureRecipes({ recipes: [{ ...cleanRecipe(), transformations: [entry] }] } as never);
    const withAnnotation = (entry: unknown): (() => unknown) => () => evaluateFigureRecipes({ recipes: [{ ...cleanRecipe(), annotations: [entry] }] } as never);
    const withRelocation = (patch: Record<string, unknown>): (() => unknown) => () => evaluateFigureRecipes({
      recipes: [{ ...cleanRecipe(), relocation: { ...cleanRecipe().relocation!, ...patch } }],
    } as never);
    const withReloSeries = (entry: unknown): (() => unknown) => () => evaluateFigureRecipes({
      recipes: [{ ...cleanRecipe(), relocation: { ...cleanRecipe().relocation!, series: [entry] } }],
    } as never);
    const withReloSample = (sample: unknown): (() => unknown) => () => evaluateFigureRecipes({
      recipes: [{ ...cleanRecipe(), relocation: { ...cleanRecipe().relocation!, series: [{ ...cleanRecipe().relocation!.series[0], samples: [sample] }] } }],
    } as never);

    expect(() => evaluateFigureRecipes(null as never)).toThrow(/must be an object/);
    expect(withOpt({ recipes: "x" })).toThrow(/recipes must be an array of 1 to 30/);
    expect(withOpt({ recipes: [] })).toThrow(/recipes must be an array of 1 to 30/);
    expect(withOpt({ recipes: Array(31).fill(cleanRecipe()) })).toThrow(/recipes must be an array of 1 to 30/);
    expect(withOpt({ recipes: [null] })).toThrow(/recipes\[0\] must be an object/);
    expect(withRecipe({ id: "" })).toThrow(/recipes\[0\]\.id/);
    expect(() => evaluateFigureRecipes({ recipes: [cleanRecipe(), cleanRecipe()] })).toThrow(/Duplicate figure recipe id "fig-patch"/);
    expect(withRecipe({ title: "" })).toThrow(/recipes\[0\]\.title/);
    expect(withRecipe({ source: null })).toThrow(/recipes\[0\]\.source must be an object/);
    expect(withSource({ runId: "" })).toThrow(/source\.runId/);
    expect(withSource({ runDigest: "abc" })).toThrow(/source\.runDigest must be a 64-character hexadecimal SHA-256 digest/);
    expect(withSource({ projectPath: "" })).toThrow(/source\.projectPath/);
    expect(withSource({ resultFile: "" })).toThrow(/source\.resultFile/);
    expect(withRecipe({ axes: null })).toThrow(/recipes\[0\]\.axes must be an object/);
    expect(withAxes({ x: null })).toThrow(/axes\.x must be an object/);
    expect(withAxis("x", { label: "" })).toThrow(/axes\.x\.label/);
    expect(withAxis("x", { unit: "" })).toThrow(/axes\.x\.unit/);
    expect(withAxis("x", { min: "a" })).toThrow(/axes\.x\.min must be a finite number/);
    expect(withAxis("x", { max: "a" })).toThrow(/axes\.x\.max must be a finite number/);
    expect(withAxis("x", { min: 4, max: 2 })).toThrow(/axes\.x\.min must be less than max/);
    expect(withAxis("x", { scale: "sqrt" })).toThrow(/axes\.x\.scale must be linear or log/);
    expect(withAxis("y", { min: 0, max: null, scale: "log" })).toThrow(/axes\.y\.min must be positive for a log scale/);
    expect(withAxis("y", { min: null, max: -1, scale: "log" })).toThrow(/axes\.y\.max must be positive for a log scale/);
    expect(withRecipe({ style: null })).toThrow(/recipes\[0\]\.style must be an object/);
    expect(withStyle({ columns: 3 })).toThrow(/style\.columns must be 1 or 2/);
    expect(withStyle({ widthInches: "x" })).toThrow(/style\.widthInches must be a finite number/);
    expect(withStyle({ widthInches: 0 })).toThrow(/style\.widthInches must be positive/);
    expect(withStyle({ widthInches: 0.5 })).toThrow(/style\.widthInches must be between 1 and 20/);
    expect(withStyle({ widthInches: 21 })).toThrow(/style\.widthInches must be between 1 and 20/);
    expect(withStyle({ heightInches: 0 })).toThrow(/style\.heightInches must be positive/);
    expect(withStyle({ heightInches: 21 })).toThrow(/style\.heightInches must be between 1 and 20/);
    expect(withStyle({ dpi: 1.5 })).toThrow(/style\.dpi must be a positive integer/);
    expect(withStyle({ dpi: 71 })).toThrow(/style\.dpi must be between 72 and 1200/);
    expect(withStyle({ dpi: 1201 })).toThrow(/style\.dpi must be between 72 and 1200/);
    expect(withStyle({ palette: null })).toThrow(/style\.palette must be an object/);
    expect(withPalette({ name: "" })).toThrow(/palette\.name/);
    expect(withPalette({ background: "white" })).toThrow(/palette\.background must be a #RRGGBB color/);
    expect(withPalette({ colors: "#0072B2" })).toThrow(/palette\.colors must be an array of 1 to 12/);
    expect(withPalette({ colors: [] })).toThrow(/palette\.colors must be an array of 1 to 12/);
    expect(withPalette({ colors: Array(13).fill("#0072B2") })).toThrow(/palette\.colors must be an array of 1 to 12/);
    expect(withPalette({ colors: ["#XYZ"] })).toThrow(/palette\.colors\[0\] must be a #RRGGBB color/);
    expect(withPalette({ colors: ["#0072B2"] })).toThrow(/palette\.colors must provide at least one color per series/);
    expect(withRecipe({ series: "x" })).toThrow(/recipes\[0\]\.series must be an array of 1 to 12/);
    expect(withRecipe({ series: [] })).toThrow(/recipes\[0\]\.series must be an array of 1 to 12/);
    expect(withRecipe({ series: Array(13).fill(cleanRecipe().series[0]) })).toThrow(/series must be an array of 1 to 12/);
    expect(withRecipe({ series: [null] })).toThrow(/recipes\[0\]\.series\[0\] must be an object/);
    expect(withSeries({ id: "" })).toThrow(/series\[0\]\.id/);
    expect(() => evaluateFigureRecipes({ recipes: [{ ...cleanRecipe(), series: [cleanRecipe().series[0], cleanRecipe().series[0]] }] })).toThrow(/Duplicate series id "coarse" in recipe "fig-patch"/);
    expect(withSeries({ label: "" })).toThrow(/series\[0\]\.label/);
    expect(withSeries({ color: "blue" })).toThrow(/series\[0\]\.color must be a #RRGGBB color/);
    expect(withSeries({ measurement: null })).toThrow(/series\[0\]\.measurement must be an object/);
    expect(withMeasurement({ field: "" })).toThrow(/measurement\.field/);
    expect(withMeasurement({ component: "" })).toThrow(/measurement\.component/);
    expect(withMeasurement({ region: "" })).toThrow(/measurement\.region/);
    expect(withMeasurement({ time: "x" })).toThrow(/measurement\.time must be a finite number/);
    expect(withMeasurement({ reduction: "median" })).toThrow(/measurement\.reduction must be value, mean, max, min, integral or magnitude/);
    expect(withMeasurement({ unit: "" })).toThrow(/measurement\.unit/);
    expect(withSeries({ samples: "x" })).toThrow(/series\[0\]\.samples must be an array of 1 to 10000/);
    expect(withSeries({ samples: [] })).toThrow(/series\[0\]\.samples must be an array of 1 to 10000/);
    expect(withSeries({ samples: Array(10001).fill({ x: 0, y: 0 }) })).toThrow(/series\[0\]\.samples must be an array of 1 to 10000/);
    expect(withSample(null)).toThrow(/series\[0\]\.samples\[0\] must be an object/);
    expect(withSample({ x: "x", y: 1 })).toThrow(/samples\[0\]\.x must be a finite number/);
    expect(withSample({ x: 0, y: "y" })).toThrow(/samples\[0\]\.y must be a finite number/);
    expect(withSample({ x: 0, y: null })).not.toThrow();
    expect(withRecipe({ transformations: "x" })).toThrow(/recipes\[0\]\.transformations must be an array of up to 100/);
    expect(withRecipe({ transformations: Array(101).fill({ op: "absolute" }) })).toThrow(/transformations must be an array of up to 100/);
    expect(withTransform(null)).toThrow(/transformations\[0\] must be an object/);
    expect(withTransform({ id: "", op: "absolute" })).toThrow(/transformations\[0\]\.id/);
    expect(() => evaluateFigureRecipes({ recipes: [{ ...cleanRecipe(), transformations: [{ op: "absolute" }, { op: "negate" }] }] })).not.toThrow();
    expect(() => evaluateFigureRecipes({ recipes: [{ ...cleanRecipe(), transformations: [{ id: "a", op: "absolute" }, { id: "a", op: "negate" }] }] })).toThrow(/Duplicate transformation id "a"/);
    expect(withTransform({ seriesId: "nope", op: "absolute" })).toThrow(/references unknown series "nope"/);
    expect(withTransform({ op: "bad" })).toThrow(/transformations\[0\]\.op must be/);
    expect(withTransform({ op: "convert-unit", toUnit: "" })).toThrow(/transformations\[0\]\.toUnit/);
    expect(withTransform({ op: "scale" })).toThrow(/transformations\[0\]\.factor must be a finite number/);
    expect(withTransform({ op: "offset" })).toThrow(/transformations\[0\]\.value must be a finite number/);
    expect(withTransform({ op: "normalize", mode: "zscore" })).toThrow(/transformations\[0\]\.mode must be maxAbs, max or minMax/);
    expect(withTransform({ op: "filter" })).toThrow(/filter requires at least one of minX, maxX, minY or maxY/);
    expect(withTransform({ op: "filter", minX: 2, maxX: 1 })).toThrow(/minX must not exceed maxX/);
    expect(withTransform({ op: "filter", minY: 2, maxY: 1 })).toThrow(/minY must not exceed maxY/);
    expect(withTransform({ op: "moving-average", window: 0 })).toThrow(/window must be a positive integer/);
    expect(withTransform({ op: "moving-average", window: 1001 })).toThrow(/window must be at most 1000/);
    expect(withTransform({ op: "moving-average", window: 1.5 })).toThrow(/window must be a positive integer/);
    expect(withRecipe({ annotations: "x" })).toThrow(/annotations must be an array of up to 100/);
    expect(withRecipe({ annotations: Array(101).fill({ text: "t" }) })).toThrow(/annotations must be an array of up to 100/);
    expect(withAnnotation(null)).toThrow(/annotations\[0\] must be an object/);
    expect(withAnnotation({ id: "", text: "t" })).toThrow(/annotations\[0\]\.id/);
    expect(() => evaluateFigureRecipes({ recipes: [{ ...cleanRecipe(), annotations: [{ id: "a", text: "t" }, { id: "a", text: "u" }] }] })).toThrow(/Duplicate annotation id "a"/);
    expect(withAnnotation({ id: "a", text: "" })).toThrow(/annotations\[0\]\.text/);
    expect(withAnnotation({ id: "a", text: "x".repeat(501) })).toThrow(/up to 500 characters/);
    expect(withAnnotation({ id: "a", text: "t", kind: "arrow" })).toThrow(/kind must be point or note/);
    expect(withAnnotation({ id: "a", text: "t", kind: "point", x: 1 })).toThrow(/point annotation requires x and y/);
    expect(withAnnotation({ id: "a", text: "t", seriesId: "nope" })).toThrow(/references unknown series "nope"/);
    expect(withAnnotation({ id: "a", text: "t", color: "red" })).toThrow(/annotations\[0\]\.color must be a #RRGGBB color/);
    expect(withAnnotation({ id: "a", text: "t", kind: "note" })).not.toThrow();
    expect(withRecipe({ comparisonTolerance: "x" })).toThrow(/comparisonTolerance must be an object/);
    expect(withRecipe({ comparisonTolerance: {} })).toThrow(/comparisonTolerance requires absolute and\/or relativePercent/);
    expect(withRecipe({ comparisonTolerance: { absolute: -1 } })).toThrow(/must be non-negative/);
    expect(withRecipe({ comparisonTolerance: { relativePercent: -1 } })).toThrow(/must be non-negative/);
    expect(withRecipe({ relocation: null })).toThrow(/recipes\[0\]\.relocation must be an object/);
    expect(withRelocation({ runId: "" })).toThrow(/relocation\.runId/);
    expect(withRelocation({ runDigest: "abc" })).toThrow(/relocation\.runDigest must be a 64-character hexadecimal SHA-256 digest/);
    expect(withRelocation({ projectPath: "" })).toThrow(/relocation\.projectPath/);
    expect(withRelocation({ xUnit: "" })).toThrow(/relocation\.xUnit/);
    expect(withRelocation({ series: "x" })).toThrow(/relocation\.series must be an array of up to 12/);
    expect(withRelocation({ series: Array(13).fill(cleanRecipe().relocation!.series[0]) })).toThrow(/relocation\.series must be an array of up to 12/);
    expect(withReloSeries(null)).toThrow(/relocation\.series\[0\] must be an object/);
    expect(withReloSeries({ ...cleanRecipe().relocation!.series[0], seriesId: "" })).toThrow(/relocation\.series\[0\]\.seriesId/);
    expect(() => evaluateFigureRecipes({ recipes: [{ ...cleanRecipe(), relocation: { ...cleanRecipe().relocation!, series: [cleanRecipe().relocation!.series[0], cleanRecipe().relocation!.series[0]] } }] })).toThrow(/Duplicate relocation series id "coarse"/);
    expect(withReloSeries({ ...cleanRecipe().relocation!.series[0], unit: "" })).toThrow(/relocation\.series\[0\]\.unit/);
    expect(withReloSeries({ ...cleanRecipe().relocation!.series[0], samples: "x" })).toThrow(/samples must be an array of up to 10000/);
    expect(withReloSeries({ ...cleanRecipe().relocation!.series[0], samples: Array(10001).fill({ x: 0, y: 0 }) })).toThrow(/samples must be an array of up to 10000/);
    expect(withReloSample(null)).toThrow(/relocation\.series\[0\]\.samples\[0\] must be an object/);
    expect(withReloSample({ x: "x", y: 1 })).toThrow(/samples\[0\]\.x must be a finite number/);
    expect(withReloSample({ x: 0, y: "y" })).toThrow(/samples\[0\]\.y must be a finite number/);
    expect(withReloSeries({ ...cleanRecipe().relocation!.series[0], seriesId: "extra-allowed" })).toBeTypeOf("function");
    expect((withReloSeries({ ...cleanRecipe().relocation!.series[0], seriesId: "extra-allowed" }) as () => unknown)()).toMatchObject({ status: "gaps" });

    const tool = figureRecipesTool();
    expect(tool.name).toBe("app__run_figure_recipes");
    expect(tool.description).toMatch(/Never reads\/writes files, rasterizes or executes exports/);
    const output = await tool.invoke(valid() as unknown as Record<string, unknown>) as { status: string; recipes: Array<{ id: string }> };
    expect(output.status).toBe("verified");
    expect(output.recipes[0].id).toBe("fig-patch");
  });
});
