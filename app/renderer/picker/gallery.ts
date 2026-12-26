import { filterByTerms } from "../../shared/termFilter";
import { t, translate } from "../../shared/i18n";
import type { TutorialGallery } from "../../shared/tutorialGallery";

/** Keep the first screen varied. Filtering always returns the original catalog index. */
const featured = ["structural", "fluid", "thermal", "adaptive-l", "two-fluids", "eigen", "double_arch", "hertz", "shallow_ironing_3D"];
const hubImages = new Set(["structural", "fluid", "thermal"]);

export function renderGallery(init: TutorialGallery, finish: (index?: number) => void): void {
  const panel = document.querySelector<HTMLElement>("#gallery")!;
  const search = panel.querySelector<HTMLInputElement>("#gallery-search")!;
  const family = panel.querySelector<HTMLSelectElement>("#gallery-family")!;
  const cards = panel.querySelector<HTMLElement>("#gallery-cards")!;
  const count = panel.querySelector<HTMLElement>("#gallery-count")!;
  document.getElementById("picker")!.hidden = true;
  panel.hidden = false;
  document.title = init.title;
  panel.querySelector("h1")!.textContent = init.title;
  panel.querySelector("#gallery-close")!.addEventListener("click", () => finish());
  panel.querySelector("#gallery-hint")!.textContent = t(
    "Choose a case to select a download folder. Browsing works offline.",
  );
  search.placeholder = t("Search examples…") + " " + t("e.g. transient, shell, pressure load");
  search.setAttribute("aria-label", search.placeholder);
  family.setAttribute("aria-label", t("Physics family"));
  family.add(new Option(t("All physics"), ""));
  const families = [...new Set(init.items.map((item) => item.family))];
  for (const name of families.sort()) family.add(new Option(translate(name), name));

  const entries = init.items
    .map((item, index) => {
      const rank = featured.indexOf(item.id);
      const title = translate(item.title);
      const category = translate(item.family);
      const card = document.createElement("button");
      card.type = "button";
      card.className = "gallery-card";
      const image = document.createElement("img");
      image.alt = "";
      image.src = hubImages.has(item.id)
        ? `../project/${item.id}-dark.png`
        : `./previews/${encodeURIComponent(item.id)}.png`;
      const heading = document.createElement("strong");
      heading.textContent = title;
      const metadata = document.createElement("span");
      const size = document.createElement("span");
      size.textContent = Math.ceil(item.bytes / 1024) + " KiB";
      metadata.append(category, size);
      const tags = document.createElement("small");
      tags.textContent = item.tags.join(" · ");
      card.title = tags.textContent;
      card.append(image, heading, metadata, tags);
      card.addEventListener("click", () => finish(index));
      return {
        card,
        family: item.family,
        rank: rank < 0 ? featured.length : rank,
        text: [title, item.title, category, item.family, item.id, size.textContent, ...item.tags].join(" · "),
      };
    })
    .sort((a, b) => a.rank - b.rank);

  let visible: HTMLButtonElement[] = [];
  function filter() {
    const matches = filterByTerms(
      entries.filter(entry => !family.value || family.value === entry.family),
      search.value,
      entry => entry.text,
    );
    visible = matches.items.map(entry => entry.card);
    count.textContent = t("{0} of {1}", { 0: visible.length, 1: entries.length });
    cards.replaceChildren(...visible);
    cards.scrollTop = 0;
    if (!visible.length) {
      const empty = document.createElement("p");
      empty.setAttribute("role", "status");
      empty.textContent = t("Nothing matches. No case is left after “{0}”.", { 0: matches.emptiedBy ?? search.value });
      cards.append(empty);
    }
  }

  search.addEventListener("input", filter);
  family.addEventListener("change", filter);
  search.addEventListener("keydown", (event) => {
    if (event.key === "Enter") visible[0]?.click();
    if (event.key === "ArrowDown") {
      event.preventDefault();
      visible[0]?.focus();
    }
  });
  cards.addEventListener("keydown", (event) => {
    const current = visible.indexOf(event.target as HTMLButtonElement);
    if (current < 0) return;
    const columns = getComputedStyle(cards).gridTemplateColumns.split(" ").length;
    const steps: Record<string, number> = {
      ArrowDown: columns,
      ArrowUp: -columns,
      ArrowLeft: -1,
      ArrowRight: 1,
      Home: -current,
      End: visible.length - current - 1,
    };
    const delta = steps[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    if (event.key === "ArrowUp" && current < columns) search.focus();
    else visible[current + delta]?.focus();
  });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") finish();
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
      event.preventDefault();
      search.select();
    }
  });
  filter();
  search.focus();
}
