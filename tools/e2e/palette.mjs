/** Command palette (roadmap item 12): Ctrl+Shift+P opens the filterable
 *  picker over menu/settings/tabs/recents/examples/manual; Enter on
 *  "Toggle Terminal" toggles the panel; Ctrl+K outside a viewer opens it
 *  too and "Language" jumps the Settings page to that row focused. */
import assert from "node:assert/strict";
import { clickPickerOption } from "./picker.mjs";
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

/** Opens the palette through the built menu item (see the note in
 *  paletteScenario on why not a synthesized accelerator press). */
async function openPaletteMenuItem(app) {
  await app.evaluate(({ Menu, BaseWindow }) => {
    const menu = Menu.getApplicationMenu();
    let found = null;
    const walk = (items) => {
      for (const it of items) {
        if ((it.label ?? "").replace(/&/g, "").includes("Command Palette")) found = it;
        if (it.submenu) walk(it.submenu.items);
      }
    };
    walk(menu.items);
    if (!found) throw new Error("Command Palette menu item not found");
    found.click(found, BaseWindow.getAllWindows()[0], {});
  });
  const picker = await appWindow(app, "/renderer/picker/", Date.now() + 30_000);
  await until(async () => await picker.locator("#picker-input").isVisible(), "palette filter field");
  return picker;
}

async function viewerCommandsPart() {
  // CAD: the focused viewer's presentation commands join the palette, and
  // picking one runs it (Keyboard shortcuts opens the cad shortcut sheet).
  {
    const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-palette-cad-"));
    const { app } = await launchApp(path.join(root, "cad/examples/STP/bull.stp"), { userDataDir: path.join(temporary, "profile") });
    try {
      const cad = await appWindow(app, "/renderer/cad/", Date.now() + 60_000);
      // The cad command overlay element is built lazily; the document chip
      // naming the file is the loaded signal the catalogue collects after.
      await until(
        async () => await cad.evaluate(() => document.querySelector("#doc-chip")?.textContent?.includes("bull") ?? false),
        "cad document loaded (doc chip)"
      );
      const picker = await openPaletteMenuItem(app);
      await picker.locator("#picker-input").fill("keyboard shortcuts");
      // The menu's own Keyboard Shortcuts item ranks alongside the cad
      // command of the same name; pick the Pre-Processing (viewer) row.
      await until(
        async () => (await picker.locator(".picker-item", { hasText: "Pre-Processing" }).count()) === 1,
        "cad viewer row listed"
      );
      await clickPickerOption(picker.locator(".picker-item", { hasText: "Pre-Processing" }));
      await until(
        async () => await cad.evaluate(() => !document.querySelector("#shortcut-sheet")?.hidden),
        "cad shortcut sheet opened by invoke"
      );
    } finally {
      await closeApp(app);
      fs.rmSync(temporary, { recursive: true, force: true });
    }
  }
  // Mesh: listing shows the view-category commands; invoking one is a
  // fire-and-forget send (the webview reports no result), so assert the
  // palette closes and the app stays responsive.
  {
    const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "kkss-palette-mesh-"));
    const { app } = await launchApp(path.join(root, "mesh/example/MDPA/double_arch.mdpa"), { userDataDir: path.join(temporary, "profile") });
    try {
      await appWindow(app, "/renderer/mesh/", Date.now() + 60_000);
      const picker = await openPaletteMenuItem(app);
      await picker.locator("#picker-input").fill("wireframe");
      await until(
        async () => (await picker.locator(".picker-item.selected").textContent())?.includes("wireframe"),
        "mesh wireframe command ranked first"
      );
      const row = await picker.locator(".picker-item.selected").textContent();
      assert.ok(row.includes("Post-Processing"), `mesh viewer row should carry its mode: ${row}`);
      await picker.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))).catch(() => {}); // the pick closes the window mid-evaluate; the effect is asserted next
      await until(async () => !(await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().some((w) => w.webContents && !w.webContents.isDestroyed() && w.webContents.getURL().includes("/renderer/picker/")))),
        "palette closed after mesh invoke");
    } finally {
      await closeApp(app);
      fs.rmSync(temporary, { recursive: true, force: true });
    }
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
    // The pick's effect is asserted below, so a close during the evaluate is expected.
    await picker.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))).catch(() => {});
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
    await picker2.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))).catch(() => {}); // the pick closes the window mid-evaluate; the effect is asserted next
    const settings = await appWindow(app, "/renderer/settings/", Date.now() + 30_000);
    await until(async () => {
      const id = await settings.evaluate(() =>
        document.activeElement?.closest?.("[data-id]")?.getAttribute("data-id") ?? "");
      return id === "general.language";
    }, "settings row focused after palette jump");

    // F1 from the palette opens the highlighted item's manual page and
    // leaves the palette itself open.
    const picker3 = await openPaletteMenuItem(app);
    await picker3.locator("#picker-input").fill("language");
    await until(
      async () => (await picker3.locator(".picker-item.selected").textContent())?.includes("Language"),
      "Language ranked first for F1"
    );
    await picker3.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "F1", bubbles: true })));
    const manual = await appWindow(app, "/guide/configuration", Date.now() + 30_000);
    assert.ok(manual.url().includes("configuration"), `manual window should be the configuration page: ${manual.url()}`);
    assert.ok(
      await picker3.locator("#picker-input").isVisible().catch(() => false),
      "palette stays open after F1 help"
    );
    // Cleanup only: the picker may already have closed itself once the manual window took focus.
    await picker3.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))).catch(() => {});
  } finally {
    await closeApp(app);
    fs.rmSync(temporary, { recursive: true, force: true });
  }
  await viewerCommandsPart();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await paletteScenario();
  console.log("PASS palette");
}
