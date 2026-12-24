import { describe, expect, it } from "vitest";
import * as path from "node:path";
import committed from "../app/main/services/tutorialTags.json";
import { buildTags } from "../tools/tutorials/tags.mjs";
import { filterByTerms } from "../app/shared/termFilter";
import { tutorialTags } from "../app/main/services/tutorialTags";
import { tutorials } from "../app/main/services/tutorialDownload";

describe("tutorial tags", () => {
  it("agree with the case files (run node tools/tutorials/tags.mjs after changing a case)", () => {
    expect(committed).toEqual(buildTags(path.resolve(__dirname, "../doc/public/examples/tutorials")));
  });
  const rows = tutorials.map((c) => ({ id: c.id, text: `${c.title} ${c.family} ${tutorialTags(c.id).join(" · ")}` }));
  it("keeps only cases with every term", () => {
    const found = filterByTerms(rows, "static, pressure load", (r) => r.text).items.map((r) => r.id);
    expect(found).toContain("structural");
    expect(found).not.toContain("fluid");
  });
  it("names the term that removed the last match", () => {
    expect(filterByTerms(rows, "transient, shell, pressure load", (r) => r.text)).toEqual({ items: [], emptiedBy: "shell" });
  });
});
