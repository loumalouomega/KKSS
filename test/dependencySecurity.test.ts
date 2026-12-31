import { readFileSync } from "node:fs";
import { satisfies } from "semver";
import { describe, expect, it } from "vitest";

const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8")) as {
  packages: Record<string, { version?: string; link?: boolean }>;
};

const docLock = JSON.parse(readFileSync(new URL("../doc/package-lock.json", import.meta.url), "utf8")) as {
  packages: Record<string, { version?: string }>;
};

describe("dependency security version floors", () => {
  it.each([
    // Keep the majors required by the different minimatch consumers.
    ["brace-expansion", "^1.1.21 || ^2.1.7 || ^3.0.9 || ^5.0.12"],
    ["glob", ">=15.0.14"],
    ["minimatch", "^3.1.5 || ^5.1.9 || >=11.0.25"],
    ["@isaacs/nonrecursive-glob-match", ">=1.1.11"],
    ["js-yaml", ">=4.3.3"],
    ["tar", ">=8.1.6"],
    ["fast-uri", ">=3.1.8"],
    // Outside the published affected range; upstream has not confirmed a fix.
    ["http-cache-semantics", ">=4.3.0"],
    // GHSA-fchq-xxfc-3c5m: AWS Lambda adapters Host header path confusion (<4.13.26).
    ["hono", ">=4.13.26"],
    // GHSA-rwwr-mcmf-whxp: uncontrolled recursion in binary plist parser (<5.0.1).
    ["plist", ">=5.0.1"],
    // GHSA-rfgr-cjwv-66j6: ReDoS in range parsing (7.0.0 - 7.8.5). Keep older majors if present.
    ["semver", "<7.0.0 || >=7.8.6"],
  ])("keeps every locked copy of %s outside the published affected ranges", (name, range) => {
    const entries = Object.entries(lock.packages).filter(([path, entry]) =>
      // node-gyp links to a local tar adapter. Check the registry package it loads.
      !entry.link && (path.endsWith(`/node_modules/${name}`) || path === `node_modules/${name}`));
    expect(entries.length).toBeGreaterThan(0);
    for (const [path, entry] of entries) {
      expect(satisfies(entry.version ?? "", range), `${path}: ${entry.version}`).toBe(true);
    }
  });

  it("keeps every locked copy of vite in doc/ outside GHSA-p4f5-76q4-ffq7", () => {
    const entries = Object.entries(docLock.packages).filter(([path]) => path.endsWith("/node_modules/vite")
      || path === "node_modules/vite");
    expect(entries.length).toBeGreaterThan(0);
    for (const [path, entry] of entries) {
      expect(satisfies(entry.version ?? "", ">=8.3.7"), `${path}: ${entry.version}`).toBe(true);
    }
  });
});
