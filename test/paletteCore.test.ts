import { describe, expect, it } from "vitest";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { fuzzyScore, fuzzyFilter } from "../app/shared/fuzzyScore";
import { buildPaletteItems, walkMenu, MANUAL_PAGES, paletteHelpTarget, type PaletteMenuNode } from "../app/main/services/paletteCore";

describe("fuzzyScore", () => {
  it("requires a subsequence and rewards prefix/boundary/consecutive hits", () => {
    expect(fuzzyScore("zz", "Toggle Jobs")).toBeNull();
    expect(fuzzyScore("", "anything")).toBe(0);
    const prefix = fuzzyScore("toggle", "Toggle Jobs")!;
    const scattered = fuzzyScore("toggle", "Txoxgxgxlxex")!;
    expect(prefix).toBeGreaterThan(scattered);
    // Word-boundary hit beats mid-word hit for the same letters.
    expect(fuzzyScore("jp", "Jobs Panel")!).toBeGreaterThan(fuzzyScore("jp", "xjobsxpanel")!);
    // Case-insensitive.
    expect(fuzzyScore("CMD", "command palette")).not.toBeNull();
  });
  it("fuzzyFilter ranks and keeps stable order on ties", () => {
    const items = ["Toggle Terminal", "Terminal Shell", "Toggle Chat"];
    // Equal-quality matches rank the shorter label first.
    expect(fuzzyFilter(items, "toggle", (s) => s)).toEqual(["Toggle Chat", "Toggle Terminal"]);
    expect(fuzzyFilter(items, "", (s) => s)).toEqual(items);
    expect(fuzzyFilter(items, "zzz", (s) => s)).toEqual([]);
  });
});

describe("walkMenu", () => {
  const tree: PaletteMenuNode[] = [
    {
      label: "&File",
      submenu: {
        items: [
          { label: "Open…", accelerator: "CmdOrCtrl+O", enabled: true },
          { type: "separator" },
          { label: "Export… (no document)", enabled: false },
          { label: "", enabled: true },
        ],
      },
    },
    {
      label: "View",
      submenu: {
        items: [
          {
            label: "Sub",
            submenu: { items: [{ label: "Deep Action", accelerator: null, enabled: true }] },
          },
        ],
      },
    },
  ];
  it("flattens depth-first with paths, skips separators/empty, flags disabled", () => {
    const entries = walkMenu(tree);
    expect(entries).toEqual([
      { path: ["File", "Open…"], label: "Open…", accelerator: "CmdOrCtrl+O", enabled: true },
      { path: ["File", "Export… (no document)"], label: "Export… (no document)", enabled: false },
      { path: ["View", "Sub", "Deep Action"], label: "Deep Action", enabled: true },
    ]);
  });
});

describe("buildPaletteItems", () => {
  it("builds one action per source with details and disabled flags", () => {
    const items = buildPaletteItems({
      menu: [
        { path: ["View", "Toggle Jobs"], label: "Toggle Jobs", accelerator: "CmdOrCtrl+Shift+J", enabled: true },
        { path: ["File", "Export"], label: "Export", enabled: false },
      ],
      settings: [{ id: "general.language", label: "Language", category: "General" }],
      tabs: [{ mode: "cad", tabId: "t1", label: "bracket.step", active: true }],
      recents: [{ fsPath: "/tmp/x.mdpa", label: "x.mdpa" }],
      examples: [{ id: "structural", label: "Structural cantilever" }],
      viewer: [
        { id: "reset", label: "reset", detail: "Post-Processing · view" },
        { id: "edges", label: "edges", detail: "Post-Processing · view — unavailable: no mesh", disabled: true },
      ],
      manual: [{ title: "File Formats", path: "guide/file-formats.html" }],
    });
    expect(items.map((i) => i.action.kind)).toEqual(["menu", "menu", "settings", "tab", "recent", "example", "viewer", "viewer", "manual"]);
    expect(items[6]).toMatchObject({ label: "reset", action: { kind: "viewer", commandId: "reset" } });
    expect(items[7].disabled).toBe(true);
    expect(items[0]).toMatchObject({ label: "Toggle Jobs", detail: "View · CmdOrCtrl+Shift+J" });
    expect(items[1].disabled).toBe(true);
    expect(items[2]).toMatchObject({ label: "Language", detail: "General", action: { kind: "settings", entryId: "general.language" } });
    expect(items[3].action).toEqual({ kind: "tab", mode: "cad", tabId: "t1" });
    expect(items[8].action).toEqual({ kind: "manual", path: "guide/file-formats.html" });
    // Ids are unique and stable by construction order.
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
  });
});

describe("paletteHelpTarget (F1 from the palette)", () => {
  const env = {
    settingsCategory: (id: string) => (id === "general.language" ? "General" : undefined),
    recentMode: (p: string) => (p.endsWith(".mdpa") ? "mesh" as const : undefined),
    viewerMode: "cad" as const,
    screenHelp: "guide/getting-started.html#the-home-screen",
  };
  it("maps each action kind to its manual page", () => {
    expect(paletteHelpTarget({ kind: "manual", path: "guide/file-formats.html" }, env)).toBe("guide/file-formats.html");
    expect(paletteHelpTarget({ kind: "settings", entryId: "general.language" }, env)).toBe("guide/configuration.html#general");
    expect(paletteHelpTarget({ kind: "settings", entryId: "unknown.entry" }, env)).toBe(env.screenHelp);
    expect(paletteHelpTarget({ kind: "viewer", commandId: "reset" }, env)).toBe("guide/cad-mode.html#reading-the-window-at-a-glance");
    expect(paletteHelpTarget({ kind: "tab", mode: "mesh", tabId: "t1" }, env)).toBe("guide/mesh-mode.html#reading-the-window-at-a-glance");
    expect(paletteHelpTarget({ kind: "recent", fsPath: "/tmp/a.mdpa" }, env)).toBe("guide/mesh-mode.html#reading-the-window-at-a-glance");
    expect(paletteHelpTarget({ kind: "recent", fsPath: "/tmp/a.step" }, env)).toBe(env.screenHelp);
    expect(paletteHelpTarget({ kind: "example", id: "eigen" }, env)).toBe("guide/tutorial-eigen.html");
    expect(paletteHelpTarget({ kind: "example", id: "no-such-example" }, env)).toBe(env.screenHelp);
    expect(paletteHelpTarget({ kind: "menu", path: ["View", "Toggle Jobs"] }, env)).toBe(env.screenHelp);
  });
  it("viewer without a mode falls back to the screen help", () => {
    expect(paletteHelpTarget({ kind: "viewer", commandId: "reset" }, { ...env, viewerMode: undefined })).toBe(env.screenHelp);
  });
});

describe("MANUAL_PAGES", () => {
  it("matches the VitePress sidebar (title + link) exactly", () => {
    const config = fs.readFileSync(path.join(__dirname, "..", "doc", ".vitepress", "config.ts"), "utf8");
    // Only the sidebar array (the top nav also uses text/link pairs).
    const sideStart = config.indexOf("sidebar:");
    assert(sideStart >= 0, "sidebar not found in VitePress config");
    let depth = 0;
    let sideEnd = -1;
    for (let i = config.indexOf("[", sideStart); i < config.length; i++) {
      if (config[i] === "[") depth++;
      else if (config[i] === "]" && --depth === 0) { sideEnd = i; break; }
    }
    assert(sideEnd > sideStart, "sidebar array not closed");
    const sidebar = config.slice(sideStart, sideEnd);
    const found: { title: string; path: string }[] = [];
    for (const m of sidebar.matchAll(/\{\s*text:\s*'([^']+)',\s*link:\s*'([^']+)'\s*\}/g)) {
      const link = m[2];
      found.push({ title: m[1], path: link.replace(/^\//, "") + ".html" });
    }
    expect(found.length).toBeGreaterThan(30);
    expect([...MANUAL_PAGES]).toEqual(found);
  });
});
