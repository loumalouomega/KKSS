import { component } from "../../shared/kratosTemplates";
import {
  defaults,
  retarget,
  lookup,
  type Note,
  tasks,
  type Root,
  type Profile,
  type Hit,
  type Task,
} from "../../shared/studio";
import { translate as tr } from "../../shared/i18n";
import { $, el, call, btn, ask, form, select, status, log, report, short } from "./ui";
import {
  docs,
  open,
  current,
  saveDoc,
  saveAll,
  copyDoc,
  debug,
  activate,
  coding,
  connect,
  navigate,
  onChange,
  receive,
  remember,
  text,
  toggleSplit,
} from "./code";
import { preview, research } from "./research";
import type { projectGit } from "../../main/services/projectGit";

type Session = { roots: Root[]; tabs: string[]; allowed?: string; python: string };
let session: Session,
  root: Root,
  profile: Profile = { ...defaults };
const tree = $("tree"),
  tools = $("tools"),
  rail = $("modes");
const modes = ["Files", "Search", "Code", "Build", "Debug", "Git", "Research"] as const;
let mode: (typeof modes)[number] = "Files";
let busy = false;
const here = () => (current?.root.path === root.path ? current.file : "");
const folder = () => here().split("/").slice(0, -1).join("/");
const parent = () => (folder() ? folder() + "/" : "");
function requireRoot() {
  if (!root) throw Error(tr("Add folder"));
}
async function attach(vault = false) {
  const path = await call<string>(vault ? "vault" : "add");
  if (path) {
    mode = vault ? "Research" : "Files";
    await refresh(path);
  }
}
async function refresh(path?: string) {
  session = await call<Session>("session");
  root = session.roots.find((r) => r.path === (path ?? root?.path)) ?? session.roots[0];
  const row = $("roots");
  row.replaceChildren();
  if (root) {
    const menu = select(
      session.roots.map((r) => r.path),
      root.path,
      refresh,
    );
    for (const [i, r] of session.roots.entries()) {
      menu.options[i].text = (r.vault ? "◆ " : "") + short(r.path);
      menu.options[i].title = r.path;
    }
    menu.title = root.path;
    row.append(menu);
    const saved = await call<Profile[]>("profile", root.path);
    profile = saved[0] ?? { ...defaults, python: session.python || "" };
  }
  row.append(
    btn("Add folder", () => attach()),
    btn("Link vault", () => attach(true)),
  );
  if (root)
    row.append(
      btn("−", async () => {
        if (docs.some((d) => d.root.path === root.path)) throw Error("Close this folder's tabs first");
        if (await form("Remove folder from workspace?", {}, root.path)) {
          await call("remove", root.path);
          await refresh();
        }
      }),
    );
  await panel();
}
async function scaffold() {
  const r = root;
  const values = await form(
    "Kratos component",
    { Name: "ChannelProcess", Kind: "Process", Directory: folder() },
    "Process · Element · Condition · ConstitutiveLaw",
  );
  if (!values) return;
  const files = component(values.Name, values.Kind);
  const entries = Object.entries(files).map(([name, value]) => [
    (values.Directory ? values.Directory + "/" : "") + name,
    value,
  ]);
  if (!(await form("Review new files", {}, entries.map(([name, value]) => name + "\n" + value).join("\n")))) return;
  const existing = await call<{ file: string }[]>("list", r.path, values.Directory);
  if (entries.some(([f]) => existing.some((e) => e.file === f))) throw Error("A generated file already exists");
  for (const [name, value] of entries) await call("create", r.path, name, value);
  await open(r, entries[0][0]);
}
async function create(dir = false) {
  const file = await ask(dir ? "New folder" : "New file", parent());
  if (!file) return;
  await call(dir ? "folder" : "create", root.path, file);
  if (!dir) await open(root, file);
  await panel();
}
async function listing(container: HTMLElement, r: Root, path = "") {
  const entries = await call<{ file: string; dir: boolean }[]>("list", r.path, path);
  container.replaceChildren();
  for (const { file, dir } of entries) {
    if (dir) {
      const details = el("details"),
        children = el("div");
      details.append(el("summary", short(file)), children);
      details.ontoggle = () => {
        if (details.open) void listing(children, r, file).catch(report);
      };
      container.append(details);
    } else
      container.append(
        btn(
          short(file),
          async () => {
            if (r.path !== root.path) await refresh(r.path);
            await open(r, file);
          },
          "",
          true,
        ),
      );
  }
}
async function move() {
  const original = current;
  if (!original || !here() || original.dirty) throw Error("Save and select a file first");
  const old = original.file,
    r = root;
  const next = await ask("Move", old);
  if (!next || next === old) return;
  const changes: { file: string; nextText: string }[] = [];
  if (r.vault && old.endsWith(".md") && next.endsWith(".md")) {
    const { index } = await call<{ index: Note[] }>("notes", r.path);
    const names = index.map((n) => n.file);
    for (const n of index) {
      if (!n.links.some((l) => lookup(names, l) === old)) continue;
      const existing = docs.find((d) => d.root.path === r.path && d.file === n.file);
      const source = existing ? text(existing) : (await call<{ text: string }>("read", r.path, n.file)).text;
      changes.push({ file: n.file, nextText: retarget(source, names, old, next) });
    }
    if (changes.length && !(await form("Update links in editor tabs?", {}, changes.map((c) => c.file).join("\n"))))
      return;
  }
  await call("move", r.path, old, next);
  original.file = next;
  original.uri = r.uri + "/" + next.split("/").map(encodeURIComponent).join("/");
  activate(original);
  await remember();
  for (const c of changes) {
    const doc = c.file === old ? original : await open(r, c.file);
    if (doc.view) doc.view.dispatch({ changes: { from: 0, to: doc.view.state.doc.length, insert: c.nextText } });
  }
  activate(original);
  await panel();
}
async function files() {
  tools.append(
    btn("New file", () => create()),
    btn("New folder", () => create(true)),
    btn("Move", move),
    btn("Trash", async () => {
      const d = current;
      if (!d || !here() || d.dirty) throw Error("Save and select a file first");
      await call("trash", root.path, d.file);
      await import("./code").then((m) => m.closeDoc(d));
      await panel();
    }),
    btn("Refresh", panel),
  );
  for (const r of session.roots) {
    const details = el("details"),
      box = el("div");
    details.append(el("summary", short(r.path)), box);
    details.title = r.path;
    details.ontoggle = () => {
      if (details.open) void listing(box, r).catch(report);
    };
    tree.append(details);
    details.open = r.path === root.path;
  }
}
function search(quick = false) {
  const input = el("input"),
    results = el("div");
  input.placeholder = tr("Search workspace");
  input.value = quick ? ">" : "";
  let last = 0;
  const find = async () => {
    const id = ++last;
    results.replaceChildren();
    if (!input.value) return;
    for (const r of session.roots) {
      const result = await call<{ hits: Hit[]; truncated: boolean }>("search", r.path, "", input.value);
      if (id !== last) return;
      results.append(el("h4", short(r.path) + " · " + result.hits.length + (result.truncated ? " +" : "")));
      for (const h of result.hits)
        results.append(
          btn(
            h.file + ":" + h.line + " " + h.text,
            async () => {
              await open(r, h.file, h.line);
            },
            "",
            true,
          ),
        );
    }
  };
  input.onkeydown = (e) => {
    if (e.key === "Enter") void find().catch(report);
  };
  tools.append(
    input,
    btn("Search", find),
    btn("Replace", async () => {
      const query = input.value;
      if (!query || query.startsWith(">")) return;
      const replacement = await ask("Replace", "", root.path + "\n" + query);
      if (replacement === undefined) return;
      const result = await call<{ hits: Hit[] }>("search", root.path, "", query);
      const paths = [...new Set(result.hits.map((h) => h.file))];
      if (paths.length > 50) throw Error("Narrow search to 50 files");
      if (!(await form("Review changes before saving", {}, paths.join("\n")))) return;
      for (const file of paths) {
        const d = await open(root, file);
        if (d.view && text(d).includes(query))
          d.view.dispatch({
            changes: { from: 0, to: d.view.state.doc.length, insert: text(d).split(query).join(replacement) },
          });
      }
    }),
  );
  tree.append(results);
  input.focus();
}
async function editProfile() {
  const fields = Object.fromEntries(Object.entries(profile).map(([k, v]) => [k, String(v)]));
  const values = await form(
    "Build profile",
    fields,
    root.path + "\n" + tr("Applications separated by semicolons. Options and args are JSON arrays."),
  );
  if (!values) return;
  const next = { ...profile, ...values, jobs: Number(values.jobs) };
  await call("profile", root.path, "", "", { profile: next });
  profile = next;
  await panel();
}
async function task(t: Task) {
  if (busy) return;
  const file = current?.file ?? "";
  const script = ["Run Python", "Build and run", "LaTeX", "PDF", "DOCX", "HTML", "TeX"].includes(t);
  if (script && !file) throw Error("Open a document");
  let filter = "";
  if (t === "Test") {
    const f = await ask("CTest filter");
    if (f === undefined) return;
    filter = f;
  }
  if (docs.some((d) => d.dirty)) {
    if (
      !(await form(
        "Save all",
        {},
        docs
          .filter((d) => d.dirty)
          .map((d) => d.file)
          .join("\n"),
      ))
    )
      return;
    await saveAll();
  }
  busy = true;
  try {
    status(t + " …");
    $("output").textContent = "";
    await call("task", root.path, script ? file : "", filter, {
      task: t,
      profile,
      driverRoot: script ? current?.root.path : undefined,
    });
    status("✓ " + t);
  } finally {
    busy = false;
  }
}
async function build() {
  const saved = await call<Profile[]>("profile", root.path);
  if (saved.length)
    tools.append(
      select(
        saved.map((s) => s.name),
        profile.name,
        (name) => {
          profile = saved.find((p) => p.name === name)!;
          void panel();
        },
      ),
    );
  tools.append(
    btn("Build profile", editProfile),
    btn("Stop", () => call("stop")),
  );
  tree.append(
    el("h4", profile.name + " · " + profile.config),
    el("p", root.path),
    el("p", tr("Driver") + " · " + (current?.file ?? "—")),
  );
  for (const t of tasks) tree.append(btn(t, () => task(t)));
}
async function git(action = "status", value = "") {
  const r = root;
  const result = await call<Awaited<ReturnType<typeof projectGit>>>("git", r.path, action, value);
  if (mode !== "Git" || root !== r) return;
  tools.replaceChildren();
  tree.replaceChildren();
  if (!result) {
    tools.append(btn("Initialize", () => git("init")));
    return;
  }
  tools.append(
    btn("Refresh", () => git()),
    btn("Commit", async () => {
      const m = await ask("Commit message");
      if (m) await git("commit", m);
    }),
    btn("Branch", async () => {
      const name = await ask("Branch");
      if (name) await git("branch", name);
    }),
  );
  tree.append(el("h3", result.branch));
  for (const c of result.changes) {
    tree.append(
      btn(c.code + " " + c.file, () => open(r, c.file), "", true),
      btn("Diff", () => git("diff", c.file)),
    );
    if (c.code[1] !== " ") tree.append(btn("Stage", () => git("stage", c.file)));
    if (![" ", "?"].includes(c.code[0])) tree.append(btn("Unstage", () => git("unstage", c.file)));
  }
  if (action === "diff") {
    const area = $("preview");
    area.dataset.mode = "diff";
    area.hidden = false;
    const diff = el("div", "", "diff");
    const before = el("pre"),
      after = el("pre");
    for (const line of (result.stagedDiff + "\n" + result.diff).split("\n")) {
      if (line.startsWith("-")) before.append(el("div", line, "removed"));
      else if (line.startsWith("+")) after.append(el("div", line, "added"));
      else {
        const count = Math.max(before.childElementCount, after.childElementCount);
        for (const col of [before, after]) {
          while (col.childElementCount < count) col.append(el("div", " "));
          col.append(el("div", line || " "));
        }
      }
    }
    diff.append(before, after);
    area.replaceChildren(diff);
  }
  tree.append(el("pre", result.history));
}
async function panel() {
  tools.replaceChildren();
  tree.replaceChildren();
  for (const [i, m] of modes.entries()) rail.children[i].setAttribute("aria-pressed", String(mode === m));
  if (!root) return;
  if (mode === "Files") await files();
  if (mode === "Search") search();
  if (mode === "Research") await research(root, session.allowed === root.path, () => refresh());
  if (mode === "Build") await build();
  if (mode === "Git") tools.append(btn("Read repository", () => git()));
  if (mode === "Debug") {
    tools.append(
      btn("Build profile", editProfile),
      btn("Python", () => {
        if (current?.dirty) throw Error("Save before debugging");
        if (!here().endsWith(".py")) throw Error("Open a saved Python file from this root");
        return debug.start(root.path, here(), true, profile);
      }),
      btn("C++", () => {
        if (docs.some((d) => d.dirty && d.root.path === root.path)) throw Error("Save and rebuild before debugging");
        return debug.start(root.path, here(), false, profile);
      }),
    );
    tree.append(el("p", tr("Click the gutter left of the line numbers to toggle breakpoints.")));
    debug.panel(tree);
  }
  if (mode === "Code") {
    tools.append(
      btn("Share selection", async () => {
        const d = current;
        if (!d?.view) return;
        const selection = d.view.state.selection.main;
        const source = d.view.state.sliceDoc(selection.from, selection.to);
        if (!source) throw Error("Select the source excerpt first");
        await call("context", d.root.path, d.file, source);
        status("Shared with AI");
      }),
      btn("Clear selection", async () => {
        await call("context", root.path);
        status("Selection cleared");
      }),
    );
    tools.append(
      btn("Start language server", () => {
        if (!here()) throw Error("Select the active document’s root");
        return connect(profile);
      }),
      btn("Kratos component", scaffold),
    );
    coding(tools);
    const d = current;
    if (d?.view) {
      tree.append(el("h3", tr("Outline")));
      const lines = text().split("\n");
      lines.forEach((s, i) => {
        if (/^\s*(class |def |struct |namespace |#{1,6} |(?:\w+[ :*&<>]+)+\w+\s*\([^;]*\)\s*(?:const)?\s*\{)/.test(s))
          tree.append(btn(s.trim(), () => activate(d, i + 1), "", true));
      });
    }
  }
}
for (const m of modes)
  rail.append(
    btn(m, () => {
      mode = m;
      return panel();
    }),
  );
$("actions").append(
  btn("Save", () => saveDoc(), "btn btn-primary"),
  btn("Save all", saveAll),
  btn("Save a copy", copyDoc),
  btn("Split", toggleSplit),
  btn("Preview", () => {
    if (!$("preview").hidden) $("preview").hidden = true;
    else return preview();
  }),
  btn("Output", () => {
    $("bottom").hidden = !$("bottom").hidden;
  }),
);
$("controls").append(
  btn("Stop", () => call("stop")),
  btn("Clear", () => {
    $("output").textContent = "";
  }),
  btn("Problems", () => {
    const lines = $("output").innerText.split("\n");
    tree.replaceChildren();
    for (const line of lines) {
      const m = /^(.+?)(?::|\()(\d+)(?:[:,)]|$)/.exec(line);
      if (m)
        tree.append(btn(line, () => navigate(/^(\/|\w:)/.test(m[1]) ? m[1] : root.path + "/" + m[1], +m[2]), "", true));
    }
  }),
  btn("×", () => {
    $("bottom").hidden = true;
  }),
);
let timer = 0;
onChange(() => {
  if (mode === "Build") void panel().catch(report);
  if (mode === "Code" || mode === "Research" || !$("preview").hidden) {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (mode === "Code" || (mode === "Research" && !current?.dirty)) void panel().catch(report);
      if (!$("preview").hidden && current?.file.endsWith(".md") && $("preview").dataset.mode === "markdown")
        void preview().catch(report);
    }, 500);
  }
});
window.studio.listen(({ channel, data }) => {
  if (channel === "refresh") void refresh().catch(report);
  else if (channel === "output") log(data);
  else if (channel === "debug") debug.receive(data);
  else receive(channel, data);
});
document.addEventListener(
  "keydown",
  (event) => {
    const key = event.key.toLowerCase();
    if (!(event.metaKey || event.ctrlKey) || !["s", "p", "b"].includes(key) || $("modal").hasAttribute("open")) return;
    event.preventDefault();
    if (key === "s") void (event.shiftKey ? saveAll() : saveDoc()).catch(report);
    if (key === "b") {
      requireRoot();
      void task("Build").catch(report);
    }
    if (key === "p") {
      mode = "Search";
      tools.replaceChildren();
      tree.replaceChildren();
      search(true);
    }
  },
  true,
);
async function start() {
  await refresh();
  for (const tab of session.tabs) {
    const [path, file, pinned] = JSON.parse(tab);
    const r = session.roots.find((r) => r.path === path);
    if (r) await open(r, file, undefined, pinned).catch(report);
  }
  if (!docs.length) {
    const welcome = el("div", "", "welcome");
    welcome.append(
      el("h1", "KKSS Studio"),
      el("p", tr("Develop Kratos, run simulations and connect research notes.")),
      btn("Add folder", () => attach()),
      btn("Link vault", () => attach(true)),
      btn("New file", () => {
        requireRoot();
        return create();
      }),
    );
    $("editors").append(welcome);
  }
  status("Ctrl+P · Ctrl+S · Ctrl+B");
}
void start().catch(report);
