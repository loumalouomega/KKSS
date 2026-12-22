import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { loadReports, renderPage, renderTable } from "../tools/tutorials/verificationPage.mjs";

const root = path.resolve(__dirname, "..");
const page = path.join(root, "doc/guide/verification.md");
const reports = loadReports(path.join(root, "doc/public/examples/tutorials"));

describe("verification page", () => {
  it("matches the published records (UPDATE_VERIFICATION_PAGE=1 rewrites it)", () => {
    const text = fs.readFileSync(page, "utf8");
    const fresh = renderPage(text, reports);
    if (process.env.UPDATE_VERIFICATION_PAGE === "1") fs.writeFileSync(page, fresh);
    else expect(text === fresh, "doc/guide/verification.md is stale").toBe(true);
  });
  it("lists every case that asserts a limit", () => {
    const table = renderTable(reports);
    expect(reports.length).toBeGreaterThan(5);
    expect(table).toContain("structural");
    expect(table).toContain("≤ 0.25");
    expect(table).toContain("| Status |");
    expect(table).toContain("passed");
  });
  it("keeps unavailable evidence indeterminate and does not invent a three-level fit", () => {
    const report = {
      case: "cantilever-coarse",
      checks: {
        reaction_balance: { status: "indeterminate", measured: null, maximum: 0.05, reason: "REACTION was not written" },
      },
    };
    const table = renderTable([report]);
    expect(table).toContain("indeterminate");
    expect(table).toContain("REACTION was not written");
    const convergence = renderPage(
      "<!-- verification:table:begin -->\n<!-- verification:table:end -->\n<!-- verification:convergence:begin -->\n<!-- verification:convergence:end -->",
      [report],
    );
    expect(convergence).toContain("**Not assessed:** all three solver-verified coarse/base/fine records are required.");
    expect(convergence).not.toContain("Observed order **");
  });
  it("reports all three solver-recorded levels and computes Richardson only from monotone data", () => {
    const make = (level: "coarse" | "base" | "fine", elements: number, value: number) => ({
      case: `beam-${level}`, verificationFamily: "cantilever-three-mesh", verificationLevel: level,
      nodes: elements + 1, elements,
      checks: {
        max_abs_z_displacement_mm: value,
        beam_reference_mm: 1,
        support_force_balance_relative: { status: "passed", measured: 0.01, maximum: 0.05 },
        support_moment_balance_relative: { status: "passed", measured: 0.02, maximum: 0.08 },
      },
    });
    const rendered = renderPage(
      "<!-- verification:table:begin -->\n<!-- verification:table:end -->\n<!-- verification:convergence:begin -->\n<!-- verification:convergence:end -->",
      [make("coarse", 64, 0.7), make("base", 512, 0.9), make("fine", 4096, 0.975)],
    );
    expect(rendered).toContain("### Three-mesh structural cantilever");
    expect(rendered).toContain("coarse");
    expect(rendered).toContain("support_force_balance_relative: passed");
    expect(rendered).toContain("Observed order **");
  });
});

describe("analytical benchmark evidence", () => {
  const page = "<!-- verification:table:begin -->\n<!-- verification:table:end -->\n<!-- verification:convergence:begin -->\n<!-- verification:convergence:end -->";
  const levels = ["end-loaded-coarse", "end-loaded", "end-loaded-fine"].map(id =>
    JSON.parse(fs.readFileSync(path.join(root, "doc/public/examples/tutorials", id, "verification.json"), "utf8")));
  it("requires three distinct, increasing resolutions and matching references", () => {
    expect(renderPage(page, levels)).toContain("Observed order **");
    for (const patch of [{ verificationLevel: "fine" }, { elements: levels[0].elements },
      { checks: { ...levels[1].checks, beam_reference_mm: 2 } }]) {
      expect(renderPage(page, [levels[0], { ...levels[1], ...patch }, levels[2]])).not.toContain("Observed order **");
    }
  });
  it.each(["failed", "indeterminate"])("withholds fits for %s evidence even with three numeric values", status => {
    const changed = structuredClone(levels);
    changed[1].checks.support_force_balance_relative.status = status;
    const rendered = renderPage(page, changed);
    expect(rendered).toContain("support_force_balance_relative: " + status);
    expect(rendered).not.toContain("Observed order **");
  });
});
