import { describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  buildCycloneDxSbom,
  checkAllLicenses,
  isLicenseCompatible,
// @ts-expect-error pure-Node .mjs script has no .d.ts
} from "../tools/check-licenses.mjs";

vi.mock("electron", () => ({
  app: { getVersion: () => "2.44.0" },
  BrowserWindow: class {},
  ipcMain: { on: () => {} },
}));

const { collectThirdPartyNotices } = await import("../app/main/services/license");

describe("third-party notices and license gate", () => {
  it("validates AGPL-3.0-or-later compatible SPDX expressions", () => {
    expect(isLicenseCompatible("MIT")).toBe(true);
    expect(isLicenseCompatible("Apache-2.0")).toBe(true);
    expect(isLicenseCompatible("LGPL-3.0-or-later")).toBe(true);
    expect(isLicenseCompatible("GPL-3.0-or-later")).toBe(true);
    expect(isLicenseCompatible("(MIT OR Apache-2.0)")).toBe(true);
    expect(isLicenseCompatible("MIT AND BSD-3-Clause")).toBe(true);
    expect(isLicenseCompatible("Proprietary")).toBe(false);
    expect(isLicenseCompatible("MIT AND Proprietary")).toBe(false);
  });

  it("passes on the kkss, cad, and mesh lockfiles and generates a CycloneDX 1.5 SBOM", () => {
    const res = checkAllLicenses();
    expect(res.errors).toEqual([]);
    expect(res.components.length).toBeGreaterThan(100);
    const sbom = buildCycloneDxSbom(res.components, "2.44.0");
    expect(sbom.bomFormat).toBe("CycloneDX");
    expect(sbom.specVersion).toBe("1.5");
    expect(sbom.components.length).toBeGreaterThan(100);
  });

  it("collects staged third-party notices excluding root LICENSE and examples/", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-notices-"));
    try {
      fs.writeFileSync(path.join(tmp, "LICENSE"), "KKSS AGPL");
      fs.mkdirSync(path.join(tmp, "openscad"), { recursive: true });
      fs.writeFileSync(path.join(tmp, "openscad", "NOTICE"), "OpenSCAD notice");
      fs.mkdirSync(path.join(tmp, "examples", "beam"), { recursive: true });
      fs.writeFileSync(path.join(tmp, "examples", "beam", "LICENSE"), "Example");
      const notices = collectThirdPartyNotices(tmp);
      expect(notices).toEqual([
        { component: "openscad", version: "bundled", path: "openscad/NOTICE", text: "OpenSCAD notice" },
      ]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
