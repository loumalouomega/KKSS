import { it, expect, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StudioRequest } from "../app/shared/studio";

const mock = vi.hoisted(() => ({
  handlers: new Map<string, Function>(),
  store: new Map<string, unknown>(),
  close: () => {},
  root: "",
  response: 0,
  sender: { mainFrame: {}, setWindowOpenHandler() {}, on() {} },
}));
vi.mock("electron", () => ({
  app: { getPath: () => mock.root },
  ipcMain: { handle: (name: string, handler: Function) => mock.handlers.set(name, handler) },
  BrowserWindow: class {
    webContents = mock.sender;
    on(event: string, handler: () => void) {
      if (event === "closed") mock.close = handler;
    }
    loadURL() {}
    setMenu() {}
  },
  dialog: {
    showOpenDialog: async () => ({ filePaths: [mock.root] }),
    showMessageBox: async () => ({ response: mock.response }),
  },
}));
vi.mock("../app/main/services/stateStore", () => ({
  stateStore: {
    get: (key: string, fallback: unknown) => mock.store.get(key) ?? fallback,
    update: (key: string, value: unknown) => mock.store.set(key, value),
  },
}));
vi.mock("../app/main/services/projectRoot", () => ({ projectRoot: { explicit: () => undefined } }));
import { registerStudio, showStudio, studioTools } from "../app/main/services/studio/host";

it("requires a Studio main frame, a vault grant and a separate reviewed write", async () => {
  mock.root = await mkdtemp(join(tmpdir(), "research-"));
  try {
    await writeFile(join(mock.root, "Method.md"), "private evidence");
    registerStudio();
    showStudio("");
    const handler = mock.handlers.get("studio:request")!;
    const request = (q: StudioRequest) => handler({ sender: mock.sender, senderFrame: mock.sender.mainFrame }, q);
    await writeFile(join(mock.root, "Paper.md"), "---\ntags: [evidence]\nstatus: unread\n---\nmarked excerpt\n");
    expect(() => handler({ sender: mock.sender, senderFrame: {} }, { action: "session" })).toThrow();
    await request({ action: "vault" });
    const tools = studioTools();
    const search = () => tools.find((t) => t.name === "app__vault_search")!.invoke({ query: "evidence" });
    const write = (file = "Review.md") =>
      tools.find((t) => t.name === "app__vault_note")!.invoke({ file, text: "draft" });
    await expect(search()).rejects.toThrow();
    mock.response = 1;
    await request({ action: "allow", root: mock.root, value: "yes" });
    expect(await search()).toEqual([
      { file: "Method.md", line: 1, text: "private evidence" },
      { file: "Paper.md", line: 2, text: "tags: [evidence]" },
    ]);
    const filtered = () => tools.find((t) => t.name === "app__vault_search")!.invoke({ query: "tag:evidence status:unread marked" });
    expect(await filtered()).toEqual([{ file: "Paper.md", line: 5, text: "marked excerpt" }]);
    expect(await tools.find((t) => t.name === "app__vault_search")!.invoke({ query: "tag:evidence" })).toEqual([
      { file: "Paper.md", line: 1, text: "---" },
    ]);
    const saved = await request({ action: "saveQuery", root: mock.root, name: "Unread evidence", query: "tag:evidence status:unread" });
    expect(saved).toEqual([{ name: "Unread evidence", query: "tag:evidence status:unread" }]);
    expect(await request({ action: "queries", root: mock.root })).toEqual([{ name: "Unread evidence", query: "tag:evidence status:unread" }]);
    expect(await request({ action: "deleteQuery", root: mock.root, name: "Unread evidence" })).toEqual([]);
    await expect(request({ action: "saveQuery", root: mock.root, name: "", query: "x" })).rejects.toThrow(/1–80/);
    mock.response = 0;
    await expect(write()).rejects.toThrow(/Cancelled/);
    mock.response = 1;
    await expect(write("../outside.md")).rejects.toThrow();
    await expect(write("Method.md")).rejects.toThrow();
    await write();
    expect(await readFile(join(mock.root, "Review.md"), "utf8")).toBe("draft");
    await request({ action: "allow", root: mock.root, value: "no" });
    await expect(search()).rejects.toThrow();
    await expect(filtered()).rejects.toThrow();
    await request({ action: "allow", root: mock.root, value: "yes" });
    mock.close();
    await expect(search()).rejects.toThrow();
    await expect(filtered()).rejects.toThrow();
  } finally {
    await rm(mock.root, { recursive: true, force: true });
  }
});
