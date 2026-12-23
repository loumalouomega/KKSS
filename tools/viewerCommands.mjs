/**
 * Runs a viewer command the way a person would, wherever it currently is: on
 * the ribbon's bar, in a ribbon section's list, or (ribbon hidden) on the
 * floating toolbar or in its folded menus. Scripts name the command, so moving
 * it between the bar and a list breaks nothing.
 */
const visible = (locator) => locator.isVisible().catch(() => false);

/** How each viewer marks its ribbon: `tab` is a tab's dataset key, `item` finds a command. */
const MESH = {
  body: "#ribbon-body", tab: "ribbonTab", tabs: "button[data-ribbon-tab]",
  bar: (id) => `#ribbon-body button[data-ribbon-action="${id}"]`,
  item: (id) => `[data-item="${id}"], .ribbon-adopted [data-action="${id}"]`,
};
const CAD = {
  body: "#ribbon-groups", tab: "tab", tabs: "#ribbon-tabs .ribbon-tab",
  bar: (id) => `#ribbon-groups button[data-item="click:${id}"]`,
  item: (id) => `[data-item="click:${id}"]`,
};

/** @param {import("playwright-core").Page} page  @param {string} action  The command's `data-action` id. */
export async function meshCommand(page, action) {
  if (await visible(page.locator(MESH.body))) return ribbonCommand(page, MESH, action);
  const onBar = page.locator(`#toolbar [data-action="${action}"]`);
  if (await visible(onBar)) return onBar.click();
  for (const [menu, popup] of [["viewMenu", "#view-popup"], ["advanced", "#advanced-popup"]]) {
    const item = page.locator(`${popup} [data-action="${action}"]`);
    if (!await item.count()) continue;
    await page.locator(`#toolbar [data-action="${menu}"]`).click();
    if (!await visible(item)) await page.locator(`${popup} details:has([data-action="${action}"]) > summary`).click();
    return item.click();
  }
  throw new Error(`Mesh command not found: ${action}`);
}

/** A CAD command that is a toolbar button too (`fit`, `meshing-toggle`). @param {import("playwright-core").Page} page  @param {string} id */
export async function cadCommand(page, id) {
  const onBar = page.locator(`#toolbar #${id}`);
  return await visible(onBar) ? onBar.click() : ribbonCommand(page, CAD, id);
}

async function ribbonCommand(page, ribbon, id) {
  const tabs = await page.locator(ribbon.tabs).evaluateAll((all, key) => all.map((b) => ({ name: b.dataset[key], on: b.getAttribute("aria-selected") === "true" })), ribbon.tab);
  const open = (name) => page.locator(ribbon.tabs).nth(tabs.findIndex((t) => t.name === name)).click();
  const start = tabs.find((t) => t.on)?.name;
  // The tab in front first: a command there needs no tab change.
  for (const { name } of [...tabs].sort((a, b) => Number(b.on) - Number(a.on))) {
    if (name !== start) await open(name);
    const onBar = page.locator(ribbon.bar(id)).first();
    const list = page.locator(".ribbon-section-menu").filter({ has: page.locator(ribbon.item(id)) }).first();
    if (await visible(onBar)) await onBar.click();
    else if (await list.count()) {
      await page.locator(`.ribbon-section[data-section="${await list.getAttribute("data-section")}"]`).click();
      await list.locator(ribbon.item(id)).first().click();
    } else continue;
    if (name !== start) await open(start);
    return;
  }
  throw new Error(`Command not on the ribbon: ${id}`);
}
