import { allRibbonItems } from "../../cad/src/webview/ribbon";
import { RIBBON_GROUPS, RIBBON_TABS } from "../../mesh-host/src/parser/ribbonSpec";
import { visible, type Target } from "./commandFinder";

/** Read both integrated ribbon catalogues without visiting tabs during search. */
export function ribbonTargets(mode: string): Target[] {
  const tabs = Array.from(document.querySelectorAll<HTMLElement>(".ribbon-tab"));
  if (!tabs.some(visible)) return [];
  const items = mode === "cad"
    ? allRibbonItems().map(({ tab, group, item }) => ({ tab, group, id: item.id, label: item.label, title: item.title }))
    : RIBBON_TABS.flatMap(tab => RIBBON_GROUPS[tab].flatMap(group =>
      group.items.map(item => ({ tab, group: group.label, id: item.action, label: item.label, title: item.title }))));
  return items.flatMap(({ tab, group, id, label, title }) => {
    const button = tabs.find(el => (el.dataset.tab ?? el.dataset.ribbonTab) === tab);
    if (!button) return [];
    return [{
      label,
      description: [button.textContent, group, title].join(" › "),
      reveal() {
        if (document.body.classList.contains("ribbon-hidden")) document.getElementById("ribbon-toggle")?.click();
        button.click();
        // Both viewers rebuild their buttons when switching tabs. The same
        // command can be pinned, in a section list, or in CAD's overflow.
        const key = CSS.escape(id);
        const section = CSS.escape(tab + "/" + group);
        const bar = document.querySelector<HTMLElement>(
          `.ribbon-btn[data-item="${key}"], .ribbon-btn[data-ribbon-action="${key}"]`);
        if (visible(bar)) return bar;
        const heading = document.querySelector<HTMLElement>(`.ribbon-section[data-section="${section}"]`);
        if (visible(heading)) {
          if (heading.getAttribute("aria-expanded") !== "true") heading.click();
        } else {
          const more = document.getElementById("ribbon-more");
          if (!visible(more)) return button;
          more.click();
          const row = document.querySelector<HTMLElement>(`.ribbon-more-item[data-item="${key}"]`);
          if (visible(row)) return row;
          document.querySelector<HTMLElement>(`.ribbon-more-section[data-section="${CSS.escape(group)}"]`)?.click();
        }
        const item = document.querySelector<HTMLElement>(
          `.ribbon-section-menu[data-section="${section}"] .ribbon-section-item[data-item="${key}"]`);
        return visible(item) ? item : button;
      },
    }];
  });
}
