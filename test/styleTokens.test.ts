import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

/**
 * The app-side half of the one-design-layer rule: page
 * stylesheets consume metrics and colours from the theme layer, never
 * literals of their own. `app/renderer/theme/` is where literals may live
 * (the two token sheets); everywhere else a font size or radius must be a
 * `var(--ui-*)`, a colour must come from a `--vscode-*` variable or a
 * custom property defined in the same file (Kraty's artwork constants),
 * and no page declares a transition (the shared sheet's spinner reduced-
 * motion handling excepted; Kraty's pupil glide is the one named carve-out).
 */
const ROOT = path.resolve(__dirname, "..", "app", "renderer");

function pageStylesheets(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "theme") out.push(...pageStylesheets(full));
    } else if (entry.name.endsWith(".css")) out.push(full);
  }
  return out.sort();
}

const files = pageStylesheets(ROOT);
const failures: string[] = [];
const rel = (f: string) => path.relative(ROOT, f);

for (const file of files) {
  const lines = fs.readFileSync(file, "utf8").split("\n");
  lines.forEach((line, i) => {
    const at = `${rel(file)}:${i + 1}`;
    const fontSize = /font-size:\s*([^;]+);/.exec(line)?.[1].trim();
    if (fontSize && !fontSize.includes("var(") && !["inherit", "unset", "initial"].includes(fontSize)) {
      failures.push(`${at} font-size literal "${fontSize}" — use a --ui-fs-* token`);
    }
    const radius = /border-radius:\s*([^;]+);/.exec(line)?.[1].trim();
    if (radius) {
      for (const part of radius.split(/\s+/)) {
        if (part !== "0" && part !== "50%" && !part.startsWith("var(")) {
          failures.push(`${at} border-radius literal "${part}" — use a --ui-r-* token`);
        }
      }
    }
    // Colour literals in a declaration value, outside a custom-property
    // definition (the one place a literal may be introduced and named);
    // definitions are stripped first, wherever on the line they sit.
    const withoutDefs = line.replace(/--[\w-]+\s*:[^;]+;/g, "");
    if (/:\s*(#[0-9a-fA-F]{3,8}\b|rgba?\s*\(|hsla?\s*\()/.test(withoutDefs)) {
      failures.push(`${at} colour literal — use a --vscode-* variable or a named custom property`);
    }
    const transition = /transition:\s*([^;]+);/.exec(line)?.[1].trim();
    if (transition && !transition.startsWith("none") && !line.includes("#kraty")) {
      failures.push(`${at} transition "${transition}" — pages do not animate (see kkss-ui.css)`);
    }
  });
}

describe("page stylesheet tokens", () => {
  it("finds the page stylesheets it audits", () => {
    expect(files.length).toBeGreaterThanOrEqual(14);
    expect(files.some(f => f.endsWith(path.join("chat", "chat.css")))).toBe(true);
  });
  it("has no literal font sizes, radii, colours or transitions outside the theme layer", () => {
    expect(failures).toEqual([]);
  });
  it("defines the tokens the pages consume", () => {
    const ui = fs.readFileSync(path.join(ROOT, "theme", "kkss-ui.css"), "utf8");
    for (const token of ["--ui-fs-title-sm:", "--ui-fs-title:", "--ui-fs-display:", "--ui-r-base:", "--ui-spin:", "--ui-spin-tool:"]) {
      expect(ui.includes(token), token).toBe(true);
    }
  });
});

describe("canonical shared design layer", () => {
  it("copies the canonical token/recipe files verbatim from both viewers", () => {
    const root = path.resolve(__dirname, "..");
    for (const name of ["ui-tokens.json", "ui-recipes.json"]) {
      const ours = fs.readFileSync(path.join(root, "design", name), "utf8");
      expect(ours, `cad/design/${name}`).toBe(fs.readFileSync(path.join(root, "cad", "design", name), "utf8"));
      expect(ours, `mesh/design/${name}`).toBe(fs.readFileSync(path.join(root, "mesh", "design", name), "utf8"));
    }
  });

  it("renders kkss-ui.css from the canonical files and rejects local drift", async () => {
    const root = path.resolve(__dirname, "..");
    const script = path.join(root, "scripts", "ui-tokens.mjs");
    execFileSync(process.execPath, [script], { cwd: root, stdio: "pipe" });
    // @ts-expect-error - plain ESM generator shared verbatim with the viewers
    const uiTokens = await import("../scripts/ui-tokens.mjs");
    const tokens = JSON.parse(fs.readFileSync(path.join(root, "design", "ui-tokens.json"), "utf8"));
    const recipes = JSON.parse(fs.readFileSync(path.join(root, "design", "ui-recipes.json"), "utf8"));
    const css = fs.readFileSync(path.join(ROOT, "theme", "kkss-ui.css"), "utf8");
    expect(uiTokens.checkViewerCss(css, tokens).ok).toBe(true);
    expect(uiTokens.checkRecipeCss(css, recipes).ok).toBe(true);
    const driftedTokens = css.replace("--ui-r-sm: 5px;", "--ui-r-sm: 9px;");
    expect(driftedTokens).not.toBe(css);
    expect(uiTokens.checkViewerCss(driftedTokens, tokens).ok).toBe(false);
    const driftedRecipes = css.replace(".ui-spinner {", ".ui-spinner {\n  opacity: 0.5;");
    expect(uiTokens.checkRecipeCss(driftedRecipes, recipes).ok).toBe(false);
  });
});

it("takes the modules of both viewers from one version of KKSS-Common", () => {
  const read = (file: string) => fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");
  const version = (file: string) => JSON.parse(read(file)).dependencies["kkss-common"];
  for (const file of ["cad/package.json", "mesh/package.json", "mesh-host/package.json", "problemtypes/package.json"]) {
    expect(version(file), file).toBe(version("package.json"));
  }
  for (const file of ["cad/src/webview/main.ts", "mesh-host/webview/main.ts"]) {
    expect(read(file)).toContain("kkss-common/panelNavigation");
  }
  for (const file of ["cad/src/webview/ribbonStrip.ts", "mesh-host/webview/ribbon.ts"]) {
    expect(read(file)).toContain("kkss-common/ribbonTools");
  }
});
