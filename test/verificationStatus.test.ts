import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { brokenClaims, CLAIMS, renderStatusPage } from "../tools/tutorials/evidence.mjs";
import { verificationStatus } from "../app/main/services/workflows/verificationStatus";

const root = path.resolve(__dirname, "..");
const records = path.join(root, "doc/public/examples/tutorials");
const page = path.join(root, "doc/guide/verification.md");

describe("verification status", () => {
  it("cites only records and checks that exist and pass", () => {
    expect(brokenClaims(records)).toEqual([]);
  });
  it("names the claim that lost its evidence", () => {
    const problems = brokenClaims(records, [{ problemtype: "x", status: "verified", covers: "slab", evidence: { gone: ["a"], thermal: ["no_such_check"] } }]);
    expect(problems[0]).toContain('claim "x: slab" lost its evidence');
    expect(problems[1]).toContain("no longer bounds no_such_check");
  });
  it("keeps the page table current (UPDATE_VERIFICATION_PAGE=1 rewrites it)", () => {
    const text = fs.readFileSync(page, "utf8");
    const fresh = renderStatusPage(text);
    if (process.env.UPDATE_VERIFICATION_PAGE === "1") fs.writeFileSync(page, fresh);
    else expect(text === fresh, "doc/guide/verification.md status table is stale").toBe(true);
  });
  it("answers not-checked for anything without a claim", () => {
    expect(verificationStatus("embeddedFluid")).toMatchObject({ status: "not-checked", checked: [] });
    expect(verificationStatus("structural").status).toBe("verified");
    expect(verificationStatus("fluid").status).toBe("partial");
    expect(CLAIMS.length).toBeGreaterThan(5);
  });
});
