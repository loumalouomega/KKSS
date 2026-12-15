/** Command palette (roadmap item 12): Ctrl+Shift+P opens the filterable
 *  picker over menu/settings/tabs/recents/examples/manual; Enter on
 *  "Toggle Terminal" toggles the panel; Ctrl+K outside a viewer opens it
 *  too and "Language" jumps the Settings page to that row focused. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { launchApp, appWindow, closeApp, root } from "../e2eShared.mjs";

async function until(check, label) {
  const deadline = Date.now() + 30_000;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`Timed out: ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

export async function paletteScenario(screenshot) {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-palette-e2e-"));
  const { app } = await launchApp(undefined, { userDataDir: path.join(temporary, "profile") });
  try {
    const shell = await appWindow(app, "/renderer/shell/", Date.now() + 60_000);
    // CDP-synthesized keys never reach native menu accelerators, so invoke
    // the built View ▸ Command Palette item directly (asserting its
    // accelerator registration first); the Ctrl+K path below is exercised
    // with a real keypress because it rides before-input-event instead.
    const paletteInfo = await app.evaluate(({ Menu, BaseWindow }) => {
      const menu = Menu.getApplicationMenu();
      let found = null;
      const walk = (items) => {
        for (const it of items) {
          if ((it.label ?? "").replace(/&/g, "").includes("Command Palette")) found = it;
          if (it.submenu) walk(it.submenu.items);
        }
      };
      walk(menu.items);
      if (!found) return null;
      const accelerator = found.accelerator;
      found.click(found, BaseWindow.getAllWindows()[0], {});
      return { accelerator };
    });
    assert.equal(paletteInfo?.accelerator, "CmdOrCtrl+Shift+P");
    const picker = await appWindow(app, "/renderer/picker/", Date.now() + 30_000);
    await until(async () => await picker.locator("#picker-input").isVisible(), "palette filter field");
    await picker.locator("#picker-input").fill("toggle terminal");
    await until(
      async () => (await picker.locator(".picker-item.selected").textContent())?.includes("Toggle Terminal"),
      "Toggle Terminal ranked first"
    );
    const firstLabel = await picker.locator(".picker-item.selected").textContent();
    assert.ok(firstLabel.includes("View"), `palette row should carry its menu path: ${firstLabel}`);
    if (screenshot) await picker.screenshot({ path: screenshot });
    // The window closes on the pick, racing Playwright's keypress completion.
    await picker.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await until(
      async () => (await shell.locator("#terminal-btn").getAttribute("aria-pressed")) === "true",
      "terminal panel toggled on"
    );

    // Ctrl+K outside a viewer (shell focus) reopens the palette; a settings
    // pick lands on that row focused. CDP-synthesized keys never reach
    // Electron's before-input-event, so emit it on the shell webContents —
    // that is the exact listener the hook hangs on (real keypresses from the
    // OS arrive there too). The mesh viewer's own webContents must pass the
    // chord through to its command search instead: no picker may appear.
    const emitCtrlK = async (urlPart) => app.evaluate(({ BaseWindow }, part) => {
      const find = (view) => {
        try {
          const wc = view.webContents;
          if (wc && !wc.isDestroyed() && wc.getURL().includes(part)) return wc;
        } catch { /* not a WebContentsView */ }
        for (const child of view.children ?? []) {
          const hit = find(child);
          if (hit) return hit;
        }
        return null;
      };
      const wc = find(BaseWindow.getAllWindows()[0].contentView);
      if (!wc) throw new Error(`no webContents for ${part}`);
      wc.emit("before-input-event", { preventDefault() {} },
        { type: "keyDown", key: "k", control: true, alt: false, meta: false });
    }, urlPart);
    await emitCtrlK("/renderer/cad/");
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const pickerThrough = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some((w) => w.webContents && !w.webContents.isDestroyed() && w.webContents.getURL().includes("/renderer/picker/")));
    assert.equal(pickerThrough, false, "Ctrl+K in a viewer must not open the palette");
    await emitCtrlK("/renderer/shell/");
    const picker2 = await appWindow(app, "/renderer/picker/", Date.now() + 30_000);
    await until(async () => await picker2.locator("#picker-input").isVisible(), "palette reopened by Ctrl+K");
    await picker2.locator("#picker-input").fill("language");
    await until(
      async () => (await picker2.locator(".picker-item.selected").textContent())?.includes("Language"),
      "Language setting ranked first"
    );
    await picker2.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    const settings = await appWindow(app, "/renderer/settings/", Date.now() + 30_000);
    await until(async () => {
      const id = await settings.evaluate(() =>
        document.activeElement?.closest?.("[data-id]")?.getAttribute("data-id") ?? "");
      return id === "general.language";
    }, "settings row focused after palette jump");
  } finally {
    await closeApp(app);
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await paletteScenario();
  console.log("PASS palette");
}
