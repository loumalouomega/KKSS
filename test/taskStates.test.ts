import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";

// The committed task-state records (roadmap item 20b): tools/e2e/taskStates.mjs
// regenerates them; this test only pins their shape so a truncated or
// hand-edited record fails review instead of silently passing the drift check.
const dir = path.resolve(__dirname, "fixtures", "task-states");
const EXPECTED: Record<string, { focusedPage: string; panels: Record<string, string> }> = {
  "first-run-home": { focusedPage: "renderer/home/index.html", panels: { terminal: "false", chat: "false", jobs: "false", study: "false", project: "false" } },
  "cad-open": { focusedPage: "renderer/cad/index.html", panels: { terminal: "false", chat: "false", jobs: "false", study: "false", project: "false" } },
  "mesh-open": { focusedPage: "renderer/mesh/index.html", panels: { terminal: "false", chat: "false", jobs: "false", study: "false", project: "false" } },
  "terminal-open": { focusedPage: "renderer/terminal/index.html", panels: { terminal: "true", chat: "false", jobs: "false", study: "false", project: "false" } },
  "chat-open": { focusedPage: "renderer/chat/index.html", panels: { terminal: "false", chat: "true", jobs: "false", study: "false", project: "false" } },
  "jobs-open": { focusedPage: "renderer/jobs/index.html", panels: { terminal: "false", chat: "false", jobs: "true", study: "false", project: "false" } },
  "editor-open": { focusedPage: "renderer/editor/index.html", panels: { terminal: "false", chat: "false", jobs: "false", study: "false", project: "false" } },
  "settings-open": { focusedPage: "renderer/settings/index.html", panels: { terminal: "false", chat: "false", jobs: "false", study: "false", project: "false" } },
  "chat-approval": { focusedPage: "renderer/chat/index.html", panels: { terminal: "false", chat: "true", jobs: "false", study: "false", project: "false" } },
  "plan-preview": { focusedPage: "renderer/home/index.html", panels: { terminal: "false", chat: "false", jobs: "false", study: "false", project: "false" } },
  "run-review": { focusedPage: "renderer/home/index.html", panels: { terminal: "false", chat: "false", jobs: "false", study: "false", project: "false" } },
};

describe("task-state records", () => {
  it("covers every named state with a full menu snapshot", () => {
    for (const [name, expected] of Object.entries(EXPECTED)) {
      const file = path.join(dir, `${name}.json`);
      expect(fs.existsSync(file), `${name}.json missing`).toBe(true);
      const record = JSON.parse(fs.readFileSync(file, "utf8")) as {
        name: string; focusedPage: string;
        panels: Record<string, string>;
        menu: { path: string; label: string; enabled: boolean }[];
      };
      expect(record.name).toBe(name);
      expect(record.focusedPage).toBe(expected.focusedPage);
      expect(record.panels).toEqual(expected.panels);
      expect(record.menu.length).toBeGreaterThanOrEqual(200);
      for (const item of record.menu) {
        expect(item.path).toBeTruthy();
        expect(typeof item.enabled).toBe("boolean");
      }
      // The menu leaves are the drift signal: paths unique except the Zoom In
      // twin (Ctrl+Plus and Ctrl+= are two items with one label by design).
      const dupes = [...new Set(record.menu.map((m) => m.path).filter((p, i, a) => a.indexOf(p) !== i))];
      expect(dupes.every((p) => p === "View > Zoom In")).toBe(true);
    }
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, "")).sort();
    expect(files).toEqual(Object.keys(EXPECTED).sort());
  });
});
