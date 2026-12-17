import { starters } from "../../shared/simulationStarters";
import { t } from "../../shared/i18n";
import { isPart } from "../../shared/hubParts";
import type { ProjectResult } from "../../main/services/projectActions";
import { glyph } from "../glyphs";
import { preview } from "./hubPreview";
import { iconButton, node, button, field } from "./widgets";

export function gallery(install: (id: string, divisions: number) => void, shared: HTMLElement, create: (id: string) => void) {
  const page = node("div", "", "gallery");
  const header = node("div", "", "hub-header");
  const mark = node("strong", "", "hub-mark");
  mark.innerHTML = glyph("cube", "lg");
  mark.append("KKSS ", node("span", t("Hub")));
  const search = field(t("Search simulations, parts and team files"), 100);
  search.type = "search";
  const box = node("label", "", "hub-search");
  box.innerHTML = glyph("hubSearch");
  box.append(search, node("kbd", "/"));
  const grid = node("div", "", "hub-grid");
  const featured = node("div", "", "featured");
  const section = node("div", "", "gallery-section");
  const title = node("h2", t("Featured"));
  const simulations = node("h2", t("Simulation projects"));
  const projects = node("div", "", "simulation-grid");
  type Starter = typeof starters[number];
  const summaries = {
    structural: t("Study displacement along a beam fixed at one end."),
    thermal: t("Explore the temperature gradient between hot and cold faces."),
    fluid: t("Inspect the velocity field around a cylinder in a channel. Start with the geometry, mesh and saved solver settings."),
  };
  function render(starter: Starter) {
    const pair = document.createDocumentFragment();
    for (const theme of ["light", "dark"]) {
      const image = node("img", "", "result-" + theme);
      image.src = "./" + starter.id + (theme === "dark" ? "-dark" : "") + ".png";
      image.alt = "";
      pair.append(image);
    }
    return pair;
  }
  function selectSimulation(starter: Starter) {
    const stage = node("div", "", "hub-stage");
    const picture = node("div", "", "hub-model");
    picture.append(render(starter));
    const thumbnails = node("div", "", "hub-thumbs");
    for (const item of starters) {
      const thumb = button("", () => selectSimulation(item), "hub-thumb");
      thumb.title = t("Preview {0}", { 0: t(item.label) });
      thumb.setAttribute("aria-label", thumb.title);
      thumb.setAttribute("aria-pressed", String(item === starter));
      thumb.append(render(item));
      thumbnails.append(thumb);
    }
    stage.append(picture, thumbnails);
    const info = node("div", "", "package-info");
    const name = node("span", "", "package-name");
    name.append(node("span", "@kkss/"), node("strong", starter.id));
    const meta = node("div", "", "package-meta");
    meta.append(node("span", "Kratos"), node("span", t("Reference result")));
    info.append(name, node("h3", t(starter.label)), node("p", summaries[starter.id]), meta,
      iconButton("plus", t("Create project"), () => create(starter.id), "btn btn-primary"));
    featured.replaceChildren(stage, info);
    cards.forEach(el => el.setAttribute("aria-pressed", "false"));
  }
  for (const starter of starters) {
    const label = t(starter.label);
    const card = node("article", "", "simulation-card");
    card.dataset.search = [label, starter.id, "Kratos", simulations.textContent].join(" ").toLowerCase();
    const previewButton = button("", () => {
      search.value = ""; filter(); selectSimulation(starter); title.scrollIntoView({ block: "nearest" });
    }, "hub-card");
    previewButton.setAttribute("aria-label", t("Preview {0}", { 0: label }));
    previewButton.append(render(starter));
    const action = iconButton("plus", t("Create project"), () => create(starter.id), "btn btn-secondary");
    action.setAttribute("aria-label", t("Create project") + " · " + label);
    card.append(previewButton, node("strong", label), node("span", t("Geometry · Mesh · Kratos case")), action);
    projects.append(card);
  }
  const catalog = node("h2", t("Packages"));
  const empty = node("p", t("No matching packages."), "hint");
  header.append(mark, box, iconButton("cube", t("Simulation projects"), () => simulations.scrollIntoView(), "btn-link"), button(t("Packages"), () => catalog.scrollIntoView(), "btn-link"),
    iconButton("teamUsers", t("Team library"), () => shared.scrollIntoView(), "btn-link"));
  section.append(title, featured, simulations, projects, catalog, grid, empty, shared);
  page.append(header, section);
  const descriptions: Record<string, [string,string]> = {
    reducer: [t("Flanged pipe reducer"), t("A tapered hollow transition between two pipe diameters.")],
    pulley: [t("Double pulley"), t("Two belt grooves, a recessed face and a stepped centre hub.")],
    spline: [t("Splined shaft"), t("A hollow shaft with a twelve-tooth drive profile.")],
    bushing: [t("Flanged bushing"), t("A cylindrical sleeve with a mounting flange and bevelled rim.")],
    plate: [t("Triangle plate"), t("A unit square split into triangles with Left and Right node groups.")],
    panel: [t("Quad panel"), t("A structured quadrilateral mesh with Left and Right node groups.")],
    block: [t("Hex block"), t("A unit cube of hexahedra with Left and Right node groups.")],
  };
  type Package = NonNullable<ProjectResult["packages"]>[number];
  const cards = new Map<string, HTMLButtonElement>();
  function packageName(pkg: Package) {
    const name = node("span", "", "package-name");
    name.append(node("span", "@kkss/"), node("strong", pkg.id), node("small", pkg.version));
    return name;
  }
  function select(pkg: Package) {
    const { id } = pkg;
    const [label, description] = descriptions[id];
    const part = isPart(id);
    const stage = node("div", "", "hub-stage");
    const picture = node("div", "", "hub-model");
    const thumbnails = node("div", "", "hub-thumbs");
    const divisions = field(t("Divisions per axis"), 2);
    divisions.type = "number"; divisions.min = "1"; divisions.max = "24"; divisions.value = "4";
    let view = 0;
    const angles = [[0.38,0.56],[0,Math.PI/2],[0.2,0.08],[1.2,-0.5]];
    const views = [t("Isometric"), t("Top"), t("Front"), t("Underside")];
    const draw = () => {
      picture.replaceChildren(preview(id, 960, angles[view][0], angles[view][1], divisions.valueAsNumber));
      [...thumbnails.children].forEach((el,i) => el.setAttribute("aria-pressed", String(i === view)));
    };
    views.forEach((name, i) => {
      if (!part && id !== "block" && i > 1) return;
      const thumb = button("", () => { view = i; draw(); }, "hub-thumb");
      thumb.title = name;
      thumb.setAttribute("aria-label", name);
      thumb.append(preview(id, 150, angles[i][0], angles[i][1]));
      thumbnails.append(thumb);
    });
    divisions.oninput = draw;
    draw();
    stage.append(picture, thumbnails);
    const info = node("div", "", "package-info");
    const meta = node("div", "", "package-meta");
    meta.append(node("span", part ? "STL" : "MDPA"), node("span", part ? t("Millimetres") : pkg.element), node("span", t("Built in")));
    info.append(packageName(pkg), node("h3", label), node("p", description), meta);
    if (!part) {
      const row = node("label", t("Divisions per axis"), "hub-divisions");
      row.append(divisions); info.append(row);
    }
    const add = iconButton("download", t("Add to project"), () => {
      if (!part && (!divisions.reportValidity() || !divisions.value)) return;
      install(id, divisions.valueAsNumber);
    }, "btn btn-primary");
    add.prepend(document.createTextNode("＋ "));
    add.setAttribute("aria-label", t("Add to project"));
    info.append(add);
    featured.replaceChildren(stage, info);
    cards.forEach((el,key) => el.setAttribute("aria-pressed", String(key === id)));
  }
  const filter = () => {
    const q = search.value.toLowerCase().trim();
    let matches = 0;
    cards.forEach(card => {
      card.hidden = !card.dataset.search!.includes(q);
      if (!card.hidden) matches++;
    });
    catalog.hidden = grid.hidden = !matches;
    let projectCount = 0;
    for (const card of projects.querySelectorAll<HTMLElement>("article")) {
      card.hidden = !card.dataset.search!.includes(q);
      if (!card.hidden) projectCount++;
    }
    simulations.hidden = projects.hidden = !projectCount;
    matches += projectCount;
    for (const asset of shared.querySelectorAll<HTMLElement>(".shared-asset")) {
      asset.hidden = !asset.textContent?.toLowerCase().includes(q);
      if (!asset.hidden) matches++;
    }
    title.hidden = featured.hidden = !!q;
    empty.hidden = matches > 0;
  };
  search.oninput = filter;
  new MutationObserver(filter).observe(shared, { childList: true });
  function show(packages: Package[]) {
    if (!cards.size) {
      for (const pkg of packages) {
        const { id, element } = pkg;
        const [label, desc] = descriptions[id];
        const card = button("", () => {
          search.value = ""; filter(); select(pkg); title.scrollIntoView({ block: "nearest" });
        }, "hub-card");
        const art = node("span", "", "hub-art");
        art.append(preview(id, 450));
        card.dataset.search = [label,desc,id,element,"@kkss",isPart(id) ? "STL" : "MDPA"].join(" ").toLowerCase();
        card.append(art, packageName(pkg), node("span", label, "card-label"), node("span", desc, "card-desc"));
        cards.set(id, card);
        grid.append(card);
      }
      selectSimulation(starters.find(item => item.id === "fluid")!);
    }
    filter();
  }
  return { page, show, search };
}
