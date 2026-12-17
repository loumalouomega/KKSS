import fs from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { scenario, assert, until } from "./context.mjs";

await scenario("studio", async (c) => {
  const projectRoot = path.join(c.dir, "ChannelFlow"),
    vault = path.join(c.dir, "Research");
  fs.mkdirSync(projectRoot);
  fs.mkdirSync(vault);
  fs.writeFileSync(
    path.join(projectRoot, "driver.py"),
    "from math import pi\n\ndef reynolds(speed, length, viscosity):\n    return speed * length / viscosity\n\nspeed = 0.4\nnumber = reynolds(speed, 0.12, 0.001)\nprint('Reynolds', number)\n",
  );
  fs.writeFileSync(
    path.join(vault, "Channel flow.md"),
    "# Flow past a cylinder\n\n## Research question\nHow does mesh refinement affect the recirculation length?\n\nSee [[Wake refinement]] and [[Boundary conditions]].\n\n## Non-dimensionalization\n\n$$Re = \\frac{U D}{\\nu}$$\n\n## Experiment plan\n\n| Mesh | Cylinder divisions |\n| --- | --- |\n| Coarse | 32 |\n| Medium | 64 |\n| Fine | 128 |\n\n#fluid #validation",
  );
  fs.writeFileSync(path.join(vault, "Wake refinement.md"), "[[Channel flow]]");
  fs.writeFileSync(path.join(vault, "Boundary conditions.md"), "[[Channel flow]]");
  fs.writeFileSync(path.join(vault, "References.bib"), "@article{cylinder, title={Cylinder benchmark}}");
  if (process.env.STUDIO_NATIVE) {
    fs.writeFileSync(
      path.join(vault, "paper.tex"),
      String.raw`\documentclass{article}\begin{document}Cylinder benchmark\end{document}`,
    );
    execFileSync("pdflatex", ["-halt-on-error", "paper.tex"], { cwd: vault });
    fs.writeFileSync(
      path.join(projectRoot, "test.cpp"),
      "#include <iostream>\nint main(){\n  int x = 4;\n  std::cout << x << std::endl;\n}\n",
    );
    execFileSync("g++", ["-O0", "-g", "test.cpp", "-o", "solver"], { cwd: projectRoot });
  }
  c.seed({ projectRoot, uiTheme: process.env.STUDIO_THEME ?? "light" });
  const app = await c.launch();
  const shell = await c.page(app, "shell");
  await shell.locator("#mode-cad, [data-mode=cad]").first().click();
  await shell.locator("#project-btn").click();
  const panel = await c.page(app, "project");
  await panel.getByRole("button", { name: "Code and research" }).click();
  const page = await c.page(app, "studio");
  page.setDefaultTimeout(9000);
  page.on("pageerror", (e) => console.log(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 200));
  });
  const click = (name) => page.getByRole("button", { name, exact: true }).first().click();
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
    dialog.showMessageBox = async () => ({ response: 1 });
  }, vault);
  try {
    await click("driver.py");
    await page.locator(".cm-content").click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("# check");
    await click("Save");
    await until(() => fs.readFileSync(path.join(projectRoot, "driver.py"), "utf8").endsWith("# check"), "file saved");
    await click("Build");
    await click("Run Python");
    await page
      .locator("#output")
      .getByText(/Reynolds 48/)
      .waitFor();
    if (process.env.STUDIO_NATIVE) {
      for (const [language, line] of [
        ["Python", 7],
        ["C++", 4],
      ]) {
        if (language === "C++") {
          await click("Files");
          await click("test.cpp");
          await click("Build");
          await click("Build profile");
          await page.locator("[name=program]").fill("solver");
          await page.locator("dialog button[type=submit]").click();
        }
        if (process.env.STUDIO_LSP) {
          await click("Code");
          await click("Start language server");
          await page.locator("#status").filter({ hasText: "Language server started" }).waitFor();
          await page.locator(".cm-content:visible").click();
          await page.keyboard.press("Control+End");
          await page.keyboard.press("Enter");
          await page.keyboard.type(
            language === "Python" ? "missing_reference = unknown_variable" : "int error = unknown_variable;",
          );
          await page.locator(".cm-lintRange-error:visible").first().waitFor({ timeout: 30000 });
          console.log("diagnostic", language);
          await page.keyboard.press("Control+Shift+Home");
          await page.keyboard.insertText(
            fs.readFileSync(path.join(projectRoot, language === "Python" ? "driver.py" : "test.cpp"), "utf8"),
          );
          await click("Save");
        }
        await click("Debug");
        if(await page.locator("#bottom").isVisible())await page.locator("#controls").getByText("×").click();
        const row = page.locator(".cm-editor:visible .cm-line").nth(line - 1);
        const rect = await row.boundingBox(),
          gutter = await page.locator(".cm-editor:visible .breakpoints").boundingBox();
        await page.mouse.click(gutter.x + 5, rect.y + rect.height / 2);
        await click(language);
        await page.locator("#tree details").first().waitFor({ timeout: 18000 });
        await page
          .locator("#tree details button")
          .filter({ hasText: language === "Python" ? "speed = 0.4" : "x = 4" })
          .first()
          .waitFor();
        console.log("stopped", language, (await page.locator("#tree").innerText()).slice(0, 420));
        if (language === "Python" && process.env.STUDIO_DEBUG_SHOT)
          await page.screenshot({ path: process.env.STUDIO_DEBUG_SHOT });
        await click("Step over");
        await page.waitForTimeout(500);
        await click("Continue");
        await page.locator("#tree details").first().waitFor({ state: "detached" });
      }
    }
    if(await page.locator("#bottom").isVisible())await page.locator("#controls").getByText("×").click();
    await click("Link vault");
    await page.locator("#tree button").filter({ hasText: "Channel flow.md" }).first().click();
    await click("Preview");
    await page.locator("#preview h1").waitFor();
    await page.locator("#preview .katex").first().waitFor();
    assert.equal(await page.locator("#roots option").count(), 2);
    await page.waitForTimeout(850);
    if (process.env.STUDIO_SHOT) await page.screenshot({ path: process.env.STUDIO_SHOT });
    await click("Graph");
    await page.locator("#preview canvas").waitFor();
    await click("Allow AI search");
    await page.getByText("Disable AI search").waitFor();
    await click("Disable AI search");
    if (process.env.STUDIO_NATIVE) {
      await click("Files");
      await click("paper.pdf");
      await page.locator("#editors canvas:visible").waitFor();
      await page.locator("#editors p:visible").filter({ hasText: "Cylinder benchmark" }).waitFor();
    }
  } catch (e) {
    console.error((await page.locator("body").innerText()).slice(-1800));
    throw e;
  }
});
