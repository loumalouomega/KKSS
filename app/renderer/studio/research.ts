import { translate as tr } from "../../shared/i18n";
import { marked } from "marked";
import DOMPurify from "dompurify";
import katex from "katex";
import { lookup, type Root, type Note } from "../../shared/studio";
import { queryVaultNotes, resolveWikiTarget } from "../../shared/vaultQuery";
import { $, el, btn, form, call, ask, report, status, short } from "./ui";
import { open, current, text } from "./code";
import type { Run } from "../../main/services/workflows/contracts";

type Index = { index: Note[]; truncated: boolean };
const index = (r: Root) => call<Index>("notes", r.path);
const title = (file: string) => short(file).replace(/\.md$/i, "");
function insert(s: string) {
  const v = current?.view;
  if (!v) throw Error("Open an editable document");
  v.dispatch(v.state.replaceSelection(s));
  v.focus();
}
export async function media(host: HTMLElement, file: string, data: string, root: Root) {
  if (!/\.pdf$/i.test(file)) {
    const img = el("img");
    img.src = "data:image/" + short(file).split(".").pop() + ";base64," + data;
    host.append(img);
    return;
  }
  const source = "./pdf.js";
  const pdf = (await import(source)) as typeof import("pdfjs-dist");
  pdf.GlobalWorkerOptions.workerSrc = new URL("./pdf.worker.js", location.href).href;
  const doc = await pdf.getDocument({
    data: Uint8Array.from(atob(data), (c) => c.charCodeAt(0)),
    isEvalSupported: false,
  }).promise;
  const canvas = el("canvas"),
    page = el("input"),
    excerpt = el("p");
  let number = 1,
    token = 0;
  const draw = async (n: number) => {
    const id = ++token;
    number = Math.min(doc.numPages, Math.max(1, Math.floor(n) || 1));
    page.value = String(number);
    const p = await doc.getPage(number),
      viewport = p.getViewport({ scale: 1.55 });
    const temp = el("canvas");
    temp.width = viewport.width;
    temp.height = viewport.height;
    await p.render({ canvas: temp, viewport }).promise;
    if (id !== token) return;
    canvas.width = temp.width;
    canvas.height = temp.height;
    canvas.getContext("2d")!.drawImage(temp, 0, 0);
    excerpt.textContent = (await p.getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join(" ");
  };
  page.type = "number";
  page.min = "1";
  page.max = String(doc.numPages);
  page.onchange = () => void draw(+page.value).catch(report);
  const bar = el("nav");
  page.style.width = "6em";
  bar.append(
    btn("‹", () => draw(number - 1)),
    page,
    el("span", "/ " + doc.numPages),
    btn("›", () => draw(number + 1)),
    btn("Find in paper", async () => {
      const q = await ask("Find in paper");
      if (!q) return;
      for (let i = 0; i < doc.numPages; i++) {
        const n = ((number + i) % doc.numPages) + 1;
        const s = (await (await doc.getPage(n)).getTextContent()).items
          .map((it) => ("str" in it ? it.str : ""))
          .join(" ");
        if (s.toLowerCase().includes(q.toLowerCase())) {
          await draw(n);
          return;
        }
      }
      status("No match");
    }),
    btn("Annotate", async () => {
      const note = await form("Annotate", { Quote: window.getSelection()?.toString() ?? "", Comment: "" }, "", true);
      if (!note) return;
      const dest = file + ".md";
      const entry = "\n## [[" + file + "#page=" + number + "]]\n> " + note.Quote + "\n\n" + note.Comment + "\n";
      const existing = await call<{ hash: string; text: string }>("read", root.path, dest).catch(() => undefined);
      if (existing) {
        const d = await open(root, dest);
        d.view?.dispatch({ changes: { from: d.view.state.doc.length, insert: entry } });
      } else {
        await call("create", root.path, dest, entry);
        await open(root, dest);
      }
    }),
  );
  host.append(bar, canvas, excerpt);
  await draw(1);
}
export async function preview() {
  const d = current;
  if (!d?.view) return;
  const target = $("preview");
  const parts: string[] = [];
  const source = text(d)
    .replace(/\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g, (_, block, inline) => {
      parts.push(katex.renderToString(block ?? inline, { displayMode: !!block, throwOnError: false, trust: false }));
      return "KKSSFORMULA" + (parts.length - 1) + "END";
    })
    .replace(
      /(!?)\[\[([^|\]\n]+)(?:\|([^\]\n]+))?\]\]/g,
      (_, embed, key, label) =>
        "[" + (label || key) + "](wiki:" + encodeURIComponent(key) + (embed ? "?embed" : "") + ")",
    );
  const html = marked.parse(source, { async: false });
  const fragment = DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_URI_REGEXP: /^(wiki:|#)/i,
    FORBID_TAGS: ["style", "form", "input", "button"],
    FORBID_ATTR: ["style"],
  });
  if (current !== d) return;
  target.dataset.mode = "markdown";
  target.hidden = false;
  target.replaceChildren(fragment ?? "");
  const walk = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walk.nextNode()) nodes.push(walk.currentNode as Text);
  for (const n of nodes) {
    if (!n.data.includes("KKSSFORMULA")) continue;
    const span = el("span");
    n.data.split(/KKSSFORMULA(\d+)END/g).forEach((piece, i) => {
      if (i % 2) span.insertAdjacentHTML("beforeend", parts[Number(piece)] ?? "");
      else span.append(piece);
    });
    n.replaceWith(span);
  }
  const { index: notes } = await index(d.root);
  for (const a of target.querySelectorAll("a")) {
    const href = a.getAttribute("href");
    if (!href?.startsWith("wiki:")) continue;
    const key = decodeURIComponent(href.slice(5).split("?")[0]),
      name = key.split("#")[0];
    const file =
      lookup(
        notes.map((n) => n.file),
        name,
      ) ?? name;
    a.onclick = (e) => {
      e.preventDefault();
      void open(d.root, file)
        .then((doc) => {
          const page = Number(key.split("#page=")[1]);
          if (page > 0) {
            const box = doc.host.querySelector("input");
            if (box) {
              box.value = String(page);
              box.dispatchEvent(new Event("change"));
            }
          }
        })
        .catch(report);
    };
    if (href.endsWith("?embed") && /\.(png|jpe?g|webp)$/i.test(file)) {
      const image = await call<{ text: string }>("read", d.root.path, file).catch(() => null);
      if (image) {
        a.replaceChildren();
        await media(a, file, image.text, d.root);
      }
    }
  }
  for (const block of target.querySelectorAll("code.language-mermaid")) {
    if (!window.mermaid)
      await new Promise<void>((ok, fail) => {
        const script = el("script");
        script.src = "./mermaid.js";
        script.onload = () => ok();
        script.onerror = fail;
        document.head.append(script);
      });
    window.mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: document.body.classList.contains("vscode-dark") ? "dark" : "default",
    });
    const diagram = await window.mermaid.render("diagram" + Date.now(), block.textContent ?? "");
    block.parentElement!.innerHTML = DOMPurify.sanitize(diagram.svg, { USE_PROFILES: { svg: true, svgFilters: true } });
  }
}
declare global {
  interface Window {
    mermaid: typeof import("mermaid").default;
  }
}
function graph(root: Root, notes: Note[], local: boolean) {
  const files = notes.map((n) => n.file);
  const edges = notes.flatMap((n) => n.links.map((l) => [n.file, lookup(files, l)] as const));
  const focus = current?.file;
  const list = notes
    .filter(
      (n) =>
        !local ||
        n.file === focus ||
        edges.some(([a, b]) => (a === focus && b === n.file) || (b === focus && a === n.file)),
    )
    .slice(0, 100);
  const panel = $("preview");
  panel.dataset.mode = "graph";
  panel.hidden = false;
  panel.replaceChildren();
  const canvas = el("canvas");
  canvas.width = 900;
  canvas.height = 900;
  panel.append(canvas);
  const ctx = canvas.getContext("2d")!;
  const points = list.map((n, i) => {
    const a = (i * 2 * Math.PI) / list.length;
    return { ...n, x: 450 + 310 * Math.cos(a), y: 450 + 310 * Math.sin(a) };
  });
  ctx.strokeStyle = getComputedStyle(panel).color;
  ctx.globalAlpha = 0.35;
  for (const [a, b] of edges) {
    const from = points.find((p) => p.file === a),
      to = points.find((p) => p.file === b);
    if (!from || !to) continue;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.font = "18px sans-serif";
  ctx.textAlign = "center";
  for (const p of points) {
    ctx.fillStyle = getComputedStyle(panel).getPropertyValue("--vscode-textLink-foreground");
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.file === focus ? 13 : 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = getComputedStyle(panel).color;
    ctx.fillText(title(p.file), p.x, p.y - 18, 200);
  }
  canvas.onclick = (e) => {
    const rect = canvas.getBoundingClientRect();
    const p = points.find(
      (p) => Math.hypot(p.x - (e.offsetX * 900) / rect.width, p.y - (e.offsetY * 900) / rect.height) < 20,
    );
    if (p) void open(root, p.file).catch(report);
  };
}
export async function research(root: Root, allowed: boolean, reload: () => Promise<void>) {
  const tree = $("tree"),
    tools = $("tools");
  tools.replaceChildren();
  tree.replaceChildren();
  const { index: notes, truncated } = await index(root);
  const files = notes.map((n) => n.file);
  const filter = el("input");
  filter.placeholder = tr("Title / #tag");
  const list = el("div");
  let savedQueries = await call<{ name: string; query: string }[]>("queries", root.path).catch(() => []);
  const queryButtons = el("div");
  const renderSavedQueries = () => {
    queryButtons.replaceChildren();
    for (const saved of savedQueries) {
      const button = btn("Query: " + saved.name, () => {
        filter.value = saved.query;
        filter.dispatchEvent(new Event("input"));
      }, "link", true);
      button.title = saved.query;
      queryButtons.append(button);
    }
    deleteQueryButton.hidden = savedQueries.length === 0;
  };
  const saveQueryButton = btn("Save query", async () => {
    const queryText = filter.value.trim();
    if (!queryText) return;
    const name = await ask("Save query", "");
    if (!name?.trim()) return;
    savedQueries = await call("saveQuery", root.path, "", "", { name, query: queryText });
    renderSavedQueries();
    saveQueryButton.hidden = true;
    status("Saved query: " + name);
  }, "link", true);
  saveQueryButton.hidden = true;
  const deleteQueryButton = btn("Delete saved query", async () => {
    if (!savedQueries.length) return;
    const name = await ask("Delete saved query", savedQueries[0].name);
    if (!name?.trim()) return;
    savedQueries = await call("deleteQuery", root.path, "", "", { name });
    renderSavedQueries();
  }, "link", true);
  renderSavedQueries();
  const make = async (name: string, body: string) => {
    const file = await ask("New note", name + ".md");
    if (file) {
      await call("create", root.path, file, body);
      await open(root, file);
      await reload();
    }
  };
  tools.append(
    btn("New note", () => make("Idea", "# Idea\n\n")),
    btn("Daily note", () => {
      const date = new Date().toLocaleDateString("sv-SE");
      return files.includes(date + ".md") ? open(root, date + ".md") : make(date, "# " + date + "\n");
    }),
    btn("Paper", () =>
      make(
        "Literature",
        "# Literature\n\n## Question\n\n## Assumptions\n\n## Method\n\n## Reproduction\n\n## Limitations\n",
      ),
    ),
    btn("Article", () =>
      make(
        "Article",
        "---\ntitle: Article\nbibliography: References.bib\n---\n\n# Introduction\n\n# Methods\n\n# Results\n\n# Conclusions\n",
      ),
    ),
    btn("Graph", () => graph(root, notes, false)),
    btn("Local graph", () => graph(root, notes, true)),

    btn("DOI", async () => {
      const doi = await ask("DOI");
      if (doi) {
        const bib = await call<string>("doi", root.path, "", doi);
        if (await form("Insert citation record", {}, bib)) insert(bib + "\n");
      }
    }),
    btn("Experiment", async () => {
      const runs = await call<{ project: string; study: string; run: Run }[]>("experiment", root.path);
      tree.replaceChildren(el("h3", "Runs · " + runs.length));
      for (const { project, study, run } of runs)
        tree.append(
          btn(
            study + " · " + run.id,
            () =>
              make(
                "Experiment-" + run.id,
                "# " +
                  study +
                  "\n\n## Hypothesis\n\n## Evidence\n\n~~~json\n" +
                  JSON.stringify({ project, study, run }, null, 2) +
                  "\n~~~\n\n## Interpretation\n",
              ),
            "",
            true,
          ),
        );
    }),
  );
  tools.append(queryButtons, saveQueryButton, deleteQueryButton);
  if (root.vault)
    tools.append(
      btn("Copy to project", async () => {
        if (!current || current.dirty || current.root.path !== root.path)
          throw Error("Save and select a vault file first");
        status(await call<string>("exportNote", root.path, current.file));
      }),
      btn(allowed ? "Disable AI search" : "Allow AI search", async () => {
        await call("allow", root.path, "", allowed ? "no" : "yes");
        await reload();
      }),
    );
  tree.append(filter, list);
  const draw = () => {
    list.replaceChildren();
    const focus = current?.root.path === root.path ? current.file : undefined;
    const matched = new Set(queryVaultNotes(notes, filter.value).notes.map((n) => n.file));
    const back = notes.filter((n) => focus && (n.backlinks ? n.backlinks.includes(focus) : n.links.some((l) => lookup(files, l) === focus)));
    list.append(el("h4", tr("Backlinks") + " · " + back.length));
    for (const n of back) list.append(btn(n.file, () => open(root, n.file), "link", true));
    for (const key of notes.flatMap((n) => n.keys))
      list.append(
        btn(
          "@" + key,
          () => insert(current?.file.endsWith(".tex") ? "\\cite{" + key + "}" : "[@" + key + "]"),
          "link",
          true,
        ),
      );
    for (const n of notes) {
      if (!matched.has(n.file)) continue;
      const label = [n.file, ...n.tags.map((s) => "#" + s)].join(" ");
      list.append(btn(label, () => open(root, n.file), "", true));
      if (n.file === focus)
        for (const l of n.links)
          if (!resolveWikiTarget(l, notes) && !l.includes(".")) list.append(btn("+ " + l, () => make(l, "# " + l + "\n")));
    }
  };
  filter.oninput = () => {
    saveQueryButton.hidden = !filter.value.trim();
    draw();
  };
  draw();
  if (truncated) status("Index limit reached");
}
