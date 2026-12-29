import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { CATEGORIES, buildRegistry } from "../app/main/services/settings/registry";
import { TOOL_ACCESS } from "../app/main/services/chat/toolPolicy";
import { SCOPED_TOOL_PATH_ARGS } from "../app/main/services/chat/toolPaths";
import { replaceIsland, settingsReference, toolReference, migrationReference, problemtypeChooserReference, shortcutReference, CHOOSER_ROWS, GID_ROWS, PARAVIEW_ROWS, SALOME_ROWS, REFERENCE_ISLANDS } from "../app/main/services/docsReference";
import { SHORTCUT_COMMANDS } from "../app/main/services/keybindingsCore";
import { headingSlug } from "../app/main/services/helpMap";
import { BUILTIN_PROBLEMTYPES } from "../mesh-host/src/problemtype/builtins/index";

const page = path.resolve(__dirname, "../doc/guide/configuration.md");
const bodies = {
  "settings-reference": () => settingsReference(buildRegistry("linux"), CATEGORIES),
  "tool-reference": () => toolReference(TOOL_ACCESS, SCOPED_TOOL_PATH_ARGS),
};

describe("generated configuration reference", () => {
  it("matches the registry and policy tables (UPDATE_DOCS_REFERENCE=1 rewrites the page)", () => {
    let text = fs.readFileSync(page, "utf8");
    let fresh = text;
    for (const name of REFERENCE_ISLANDS) fresh = replaceIsland(fresh, name, bodies[name]());
    if (process.env.UPDATE_DOCS_REFERENCE === "1") fs.writeFileSync(page, fresh);
    else expect(text === fresh, "doc/guide/configuration.md reference is stale: run UPDATE_DOCS_REFERENCE=1 npm test -- docsReference").toBe(true);
  });

  it("lists every registry entry and tool", () => {
    expect(settingsReference(buildRegistry("linux"), CATEGORIES)).toContain(buildRegistry("linux")[0].id);
    expect(toolReference({ a__x: "read", a__y: "write" }, { a__y: ["path"] })).toContain("| `a__y` | write | paths: `path` |");
  });
});

// Roadmap items 39–40: the migration pages and the problemtype chooser are
// generated tables whose every reference must still resolve — a renamed
// setting, tool, problemtype or guide heading fails here, not in a reader's
// browser.
const guideDir = path.resolve(__dirname, "../doc/guide");
const migrationPages: Record<string, { file: string; island: string; body: () => string; rows: readonly { kind: string; ref: string }[] }> = {
  gid: { file: "from-gid.md", island: "migration-gid", body: () => migrationReference(GID_ROWS), rows: GID_ROWS },
  paraview: { file: "from-paraview.md", island: "migration-paraview", body: () => migrationReference(PARAVIEW_ROWS), rows: PARAVIEW_ROWS },
  salome: { file: "from-salome.md", island: "migration-salome", body: () => migrationReference(SALOME_ROWS), rows: SALOME_ROWS },
  chooser: { file: "choosing-a-problemtype.md", island: "problemtype-chooser", body: () => problemtypeChooserReference(CHOOSER_ROWS), rows: [] },
};

describe("migration pages and problemtype chooser", () => {
  it("match their generators (UPDATE_DOCS_REFERENCE=1 rewrites them)", () => {
    for (const { file, island, body } of Object.values(migrationPages)) {
      const filePath = path.join(guideDir, file);
      const text = fs.readFileSync(filePath, "utf8");
      const fresh = replaceIsland(text, island, body());
      if (process.env.UPDATE_DOCS_REFERENCE === "1") fs.writeFileSync(filePath, fresh);
      else expect(text === fresh, `${file} island ${island} is stale: run UPDATE_DOCS_REFERENCE=1 npm test -- docsReference`).toBe(true);
    }
  });

  const slugsOf = (page: string): string[] => {
    const file = path.join(guideDir, `${page}.md`);
    if (!fs.existsSync(file)) return [];
    return fs.readFileSync(file, "utf8").split("\n").filter((l) => /^#{1,4} /.test(l)).map((l) => headingSlug(l.replace(/^#+ /, "")));
  };

  it("resolves every migration row reference", () => {
    const settingIds = new Set(buildRegistry("linux").map((e) => e.id));
    const builtinIds = new Set(BUILTIN_PROBLEMTYPES.map((p) => p.decl.id));
    for (const [page, { rows }] of Object.entries(migrationPages)) {
      for (const row of rows) {
        if (row.kind === "setting") expect(settingIds.has(row.ref), `${page}: unknown setting ${row.ref}`).toBe(true);
        else if (row.kind === "tool") expect(TOOL_ACCESS, `${page}: unknown tool ${row.ref}`).toHaveProperty(row.ref);
        else if (row.kind === "problemtype") expect(builtinIds.has(row.ref), `${page}: unknown problemtype ${row.ref}`).toBe(true);
        else if (row.kind === "anchor") {
          const [p, anchor] = row.ref.split("#");
          if (anchor) expect(slugsOf(p), `${page}: no #${anchor} heading in ${p}.md`).toContain(anchor);
          else expect(fs.existsSync(path.join(guideDir, `${p}.md`)), `${page}: missing ${p}.md`).toBe(true);
        }
      }
    }
  });
  it("lists every built-in problemtype in the manual", () => {
    const manual = fs.readFileSync(path.join(guideDir, "problemtypes.md"), "utf8");
    const ids = [...manual.matchAll(/^\| .*?\(`(\w+)`\)/gm)].map((match) => match[1]);
    for (const { decl } of BUILTIN_PROBLEMTYPES) expect(ids).toContain(decl.id);
  });


  // Roadmap item 15: the shortcuts table in getting-started.md is generated
  // from menu.ts's accel() defaults cross-checked against SHORTCUT_COMMANDS
  // (shortcutReference throws on any disagreement, so this also pins the two).
  it("matches the shortcuts island in getting-started.md (UPDATE_DOCS_REFERENCE=1 rewrites it)", () => {
    const menuSource = fs.readFileSync(path.resolve(__dirname, "../app/main/menu.ts"), "utf8");
    const filePath = path.join(guideDir, "getting-started.md");
    const text = fs.readFileSync(filePath, "utf8");
    const fresh = replaceIsland(text, "shortcuts-table", shortcutReference(menuSource, SHORTCUT_COMMANDS));
    if (process.env.UPDATE_DOCS_REFERENCE === "1") fs.writeFileSync(filePath, fresh);
    else expect(text === fresh, "getting-started.md shortcuts island is stale: run UPDATE_DOCS_REFERENCE=1 npm test -- docsReference").toBe(true);
  });

  it("resolves every chooser problemtype and tutorial", () => {
    const builtinIds = new Set(BUILTIN_PROBLEMTYPES.map((p) => p.decl.id));
    for (const row of CHOOSER_ROWS) {
      if (row.id) expect(builtinIds.has(row.id), `chooser: unknown problemtype ${row.id}`).toBe(true);
      if (!row.tutorial) continue;
      const [p, anchor] = row.tutorial.split("#");
      expect(fs.existsSync(path.join(guideDir, `${p}.md`)), `chooser: missing ${p}.md`).toBe(true);
      if (anchor) expect(slugsOf(p), `chooser: no #${anchor} in ${p}.md`).toContain(anchor);
    }
  });
});
