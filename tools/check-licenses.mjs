#!/usr/bin/env node
/**
 * Licence gate & CycloneDX SBOM generator.
 *
 * Walks the root, `cad/`, and `mesh/` lockfiles for shipped packages
 * (including bundled devDependencies), verifies every license expression
 * against an allow-list of AGPL-3.0-or-later-compatible identifiers, checks
 * staged notice files, and optionally writes a CycloneDX 1.5 JSON SBOM
 * (`--sbom <path>`).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

export const ALLOWED_SPDX = new Set([
  "MIT",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "BSD-3-Clause-Clear",
  "BSD-1-Clause",
  "Apache-2.0",
  "MPL-2.0",
  "LGPL-2.1",
  "LGPL-2.1-only",
  "LGPL-2.1-or-later",
  "LGPL-3.0",
  "LGPL-3.0-only",
  "LGPL-3.0-or-later",
  // cad 4.0.0's constrained-sketch solver (@salusoft89/planegcs) is
  // LGPL-2.0-or-later: a strict subset of the LGPL-3 grant already carried by
  // the CAD engine, so the combined distribution stays AGPL-3.0-or-later.
  "LGPL-2.0-or-later",
  "GPL-2.0-or-later",
  "GPL-3.0",
  "GPL-3.0-only",
  "GPL-3.0-or-later",
  "AGPL-3.0",
  "AGPL-3.0-only",
  "AGPL-3.0-or-later",
  "CC0-1.0",
  "CC-BY-3.0",
  "CC-BY-4.0",
  "0BSD",
  "Unlicense",
  "BlueOak-1.0.0",
  "Python-2.0",
  "Zlib",
  "WTFPL",
  "BSL-1.0",
  "Artistic-2.0",
  "EPL-2.0",
  "Unicode-DFS-2016",
  "Unicode-3.0",
  "AFL-2.1",
  "CC-BY-SA-4.0",
  "PSF-2.0",
  "Public-Domain",
]);

export function isLicenseCompatible(expr) {
  if (!expr || typeof expr !== "string") return false;
  const cleaned = expr.trim().replace(/^\((.*)\)$/, "$1").trim();
  if (ALLOWED_SPDX.has(cleaned)) return true;
  if (/\s+OR\s+/i.test(cleaned)) {
    return cleaned.split(/\s+OR\s+/i).some((part) => isLicenseCompatible(part));
  }
  if (/\s+AND\s+/i.test(cleaned)) {
    return cleaned.split(/\s+AND\s+/i).every((part) => isLicenseCompatible(part));
  }
  if (/\s+WITH\s+/i.test(cleaned)) {
    const base = cleaned.split(/\s+WITH\s+/i)[0];
    return isLicenseCompatible(base);
  }
  return false;
}

function normalizeLicenseField(raw) {
  if (typeof raw === "string") return raw.trim();
  if (Array.isArray(raw)) {
    const parts = raw.map((r) => normalizeLicenseField(r)).filter(Boolean);
    return parts.length ? `(${parts.join(" OR ")})` : "";
  }
  if (raw && typeof raw === "object" && typeof raw.type === "string") return raw.type.trim();
  return "";
}

/** Known packages whose npm tarball omits `license` in lockfile v3 or uses a legacy string. */
const KNOWN_LOCKFILE_LICENSES = {
  "node_modules/khroma": "MIT", // khroma 2.1.0 ships the full MIT grant in license.
  "node_modules/electron-winstaller": "MIT",
  "node_modules/tr46": "MIT",
  "node_modules/ts-interface-checker": "Apache-2.0",
  "node_modules/webidl-conversions": "BSD-2-Clause",
  "node_modules/whatwg-url": "MIT",
};

const KNOWN_NOTICE_PACKAGES = new Set([
  "@anthropic-ai/claude-agent-sdk",
  "@anthropic-ai/claude-agent-sdk-darwin-arm64",
  "@anthropic-ai/claude-agent-sdk-darwin-x64",
  "@anthropic-ai/claude-agent-sdk-linux-arm64",
  "@anthropic-ai/claude-agent-sdk-linux-arm64-musl",
  "@anthropic-ai/claude-agent-sdk-linux-x64",
  "@anthropic-ai/claude-agent-sdk-linux-x64-musl",
  "@anthropic-ai/claude-agent-sdk-win32-arm64",
  "@anthropic-ai/claude-agent-sdk-win32-x64",
  "@vscode/vsce-sign",
  "@vscode/vsce-sign-alpine-arm64",
  "@vscode/vsce-sign-alpine-x64",
  "@vscode/vsce-sign-darwin-arm64",
  "@vscode/vsce-sign-darwin-x64",
  "@vscode/vsce-sign-linux-arm",
  "@vscode/vsce-sign-linux-arm64",
  "@vscode/vsce-sign-linux-x64",
  "@vscode/vsce-sign-win32-arm64",
  "@vscode/vsce-sign-win32-x64",
]);

export function collectLockfileComponents(lockPath, scopeName) {
  const lock = JSON.parse(fs.readFileSync(lockPath, "utf8"));
  const packages = lock.packages ?? {};
  const components = [];
  const errors = [];
  for (const [pkgPath, meta] of Object.entries(packages)) {
    if (!pkgPath) continue; // root entry
    if (meta.link) continue;
    const name = meta.name || pkgPath.replace(/^.*node_modules\//, "");
    const version = meta.version || "0.0.0";
    let license = normalizeLicenseField(meta.license ?? meta.licenses);
    if (!license && KNOWN_LOCKFILE_LICENSES[pkgPath]) license = KNOWN_LOCKFILE_LICENSES[pkgPath];
    if (!license) {
      // Check installed package.json if available (npm link/file or older tarball)
      const installedPkg = path.join(path.dirname(lockPath), pkgPath, "package.json");
      if (fs.existsSync(installedPkg)) {
        try {
          const pkgJson = JSON.parse(fs.readFileSync(installedPkg, "utf8"));
          license = normalizeLicenseField(pkgJson.license ?? pkgJson.licenses);
        } catch { /* ignore */ }
      }
    }
    if (!license) {
      if (meta.optional) continue; // uninstalled platform-specific optional dependency
      if (meta.resolved && String(meta.resolved).startsWith("file:")) continue;
      if (pkgPath.startsWith("tools/")) continue;
      errors.push(`${scopeName}: ${name}@${version} (${pkgPath}) has no license field`);
      continue;
    }
    if (!isLicenseCompatible(license)) {
      if (/^SEE LICENSE IN /i.test(license) && KNOWN_NOTICE_PACKAGES.has(name)) {
        components.push({ scope: scopeName, name, version, license });
        continue;
      }
      errors.push(`${scopeName}: ${name}@${version} has disallowed license "${license}"`);
      continue;
    }
    components.push({ scope: scopeName, name, version, license });
  }
  return { components, errors };
}

export function checkAllLicenses(options = {}) {
  const lockfiles = [
    { file: path.join(root, "package-lock.json"), scope: "kkss" },
    { file: path.join(root, "cad/package-lock.json"), scope: "cad" },
    { file: path.join(root, "mesh/package-lock.json"), scope: "mesh" },
  ];
  const allComponents = [];
  const errors = [];
  for (const { file, scope } of lockfiles) {
    if (!fs.existsSync(file)) {
      errors.push(`Missing lockfile: ${file}`);
      continue;
    }
    const res = collectLockfileComponents(file, scope);
    allComponents.push(...res.components);
    errors.push(...res.errors);
  }

  if (!fs.existsSync(path.join(root, "LICENSE"))) {
    errors.push("Missing required notice file: LICENSE");
  }
  if (options.checkStaged && fs.existsSync(path.join(root, "out"))) {
    for (const staged of ["out/LICENSE", "out/openscad/LICENSE", "out/openscad/NOTICE", "out/planegcs/LICENSE", "out/pyodide/LICENSE", "out/renderer/mesh/plotly/LICENSE"]) {
      if (!fs.existsSync(path.join(root, staged))) {
        errors.push(`Missing staged notice file: ${staged}`);
      }
    }
  }

  return { components: allComponents, errors };
}

export function buildCycloneDxSbom(components, appVersion = "0.0.0") {
  const seen = new Set();
  const unique = [];
  for (const c of components) {
    const key = `${c.name}@${c.version}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push({
      type: "library",
      name: c.name,
      version: c.version,
      licenses: [{ license: { name: c.license } }],
    });
  }
  unique.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
  return {
    bomFormat: "CycloneDX",
    specVersion: "1.5",
    version: 1,
    metadata: {
      component: {
        type: "application",
        name: "kkss",
        version: appVersion,
        licenses: [{ license: { id: "AGPL-3.0-or-later" } }],
      },
    },
    components: unique,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const checkStaged = process.argv.includes("--check-staged");
  const sbomIdx = process.argv.indexOf("--sbom");
  const sbomPath = sbomIdx >= 0 ? process.argv[sbomIdx + 1] : undefined;
  const { components, errors } = checkAllLicenses({ checkStaged });
  if (sbomPath) {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    fs.mkdirSync(path.dirname(path.resolve(root, sbomPath)), { recursive: true });
    fs.writeFileSync(path.resolve(root, sbomPath), JSON.stringify(buildCycloneDxSbom(components, pkg.version), null, 2) + "\n");
    console.log(`Wrote SBOM to ${sbomPath}`);
  }
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exit(1);
  }
  console.log(`OK: ${components.length} lockfile packages checked across kkss, cad, and mesh`);
}
