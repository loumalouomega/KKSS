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
    expect(() => handler({ sender: mock.sender, senderFrame: {} }, { action: "session" })).toThrow();
    await request({ action: "vault" });
    const tools = studioTools();
    const search = () => tools.find((t) => t.name === "app__vault_search")!.invoke({ query: "evidence" });
    const write = (file = "Review.md") =>
      tools.find((t) => t.name === "app__vault_note")!.invoke({ file, text: "draft" });
    await expect(search()).rejects.toThrow();
    mock.response = 1;
    await request({ action: "allow", root: mock.root, value: "yes" });
    expect(await search()).toEqual([{ file: "Method.md", line: 1, text: "private evidence" }]);
    mock.response = 0;
    await expect(write()).rejects.toThrow(/Cancelled/);
    mock.response = 1;
    await expect(write("../outside.md")).rejects.toThrow();
    await expect(write("Method.md")).rejects.toThrow();
    await write();
    expect(await readFile(join(mock.root, "Review.md"), "utf8")).toBe("draft");
    await request({ action: "allow", root: mock.root, value: "no" });
    await expect(search()).rejects.toThrow();
    await request({ action: "allow", root: mock.root, value: "yes" });
    mock.close();
    await expect(search()).rejects.toThrow();
  } finally {
    await rm(mock.root, { recursive: true, force: true });
  }
});
