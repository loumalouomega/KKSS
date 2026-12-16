import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

/**
 * The app-side half of the one-design-layer rule (roadmap item 11): page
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
