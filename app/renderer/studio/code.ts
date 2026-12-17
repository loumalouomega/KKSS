import { completeFromList } from "@codemirror/autocomplete";
import { basicSetup } from "codemirror";
import { EditorView, keymap, gutter, GutterMarker } from "@codemirror/view";
import { EditorState, Compartment } from "@codemirror/state";
import { StreamLanguage } from "@codemirror/language";
import { cpp } from "@codemirror/lang-cpp";
import { python } from "@codemirror/lang-python";
import { markdown } from "@codemirror/lang-markdown";
import { json } from "@codemirror/lang-json";
import { yaml } from "@codemirror/legacy-modes/mode/yaml";
import { cmake } from "@codemirror/legacy-modes/mode/cmake";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { oneDark } from "@codemirror/theme-one-dark";
import { indentWithTab } from "@codemirror/commands";
import {
  LSPClient,
  languageServerExtensions,
  formatDocument,
  jumpToDefinition,
  findReferences,
  renameSymbol,
} from "@codemirror/lsp-client";
import { DebugSession } from "./debug";
import { $, btn, call, el, form, report, short, status, ask } from "./ui";
import type { Profile, Root } from "../../shared/studio";
import { media } from "./research";
import type { Appearance } from "../appearance";

export type Doc = {
  root: Root;
  file: string;
  uri: string;
  hash: string;
  host: HTMLElement;
  view?: EditorView;
  dirty: boolean;
  pinned: boolean;
  timer?: number;
  lsp: Compartment;
  theme: Compartment;
  version: number;
};
type FileData = { hash: string; uri: string; text: string; draft?: string; media: boolean };
export const docs: Doc[] = [];
export let current: Doc | undefined;
let split: Doc | undefined;
export let changed = () => {};
export const onChange = (fn: () => void) => {
  changed = fn;
};
export const debug = new DebugSession(async (path, line) => {
  await navigate(path, line);
});
export const text = (doc = current) => doc?.view?.state.sliceDoc() ?? "";
export const absolute = (d: Doc) =>
  d.root.path +
  (d.root.path.includes("\\") ? "\\" : "/") +
  d.file.replaceAll("/", d.root.path.includes("\\") ? "\\" : "/");
export const language = (name: string) =>
  /\.pyi?$/i.test(name) ? "python" : /\.(cpp|cxx|cc|c|h|hpp|hxx|ipp|inl)$/i.test(name) ? "cpp" : "";
const servers = new Map<string, LSPClient>();
const receivers = new Map<string, Set<(data: string) => void>>();
export function receive(channel: string, data: string) {
  if (data === "closed") {
    servers.get(channel)?.disconnect();
    servers.delete(channel);
    receivers.delete(channel);
    return;
  }
  receivers.get(channel)?.forEach((f) => f(data));
}
export async function connect(profile: Profile) {
  const d = current;
  if (!d?.view) return;
  const lang = language(d.file);
  if (!lang) throw Error("Select C++ or Python");
  const root = d.root,
    key = root.path + "#" + lang;
  if (servers.has(key)) return;
  const handlers = new Set<(data: string) => void>();
  receivers.set(key, handlers);
  await call("lsp", root.path, lang, lang, { profile });
  const client = new LSPClient({
    rootUri: root.uri,
    timeout: 15000,
    initializationOptions: lang === "python" ? { pythonPath: profile.python } : undefined,
    extensions: languageServerExtensions(),
  });
  client.workspace.displayFile = async (uri) => {
    if (!uri.startsWith(root.uri + "/")) return null;
    return (await open(root, decodeURIComponent(uri.slice(root.uri.length + 1))))?.view ?? null;
  };
  const defaultRequest = client.workspace.requestFile.bind(client.workspace);
  client.workspace.requestFile = async (uri) => {
    const existing = await defaultRequest(uri);
    if (existing) return existing;
    if (!uri.startsWith(root.uri + "/")) return null;
    const disk = await call<FileData>("read", root.path, decodeURIComponent(uri.slice(root.uri.length + 1))).catch(
      () => null,
    );
    if (!disk || disk.media) return null;
    return { uri, languageId: lang, version: 0, doc: EditorState.create({ doc: disk.text }).doc, getView: () => null };
  };
  client.connect({
    send: (s) => {
      const msg = JSON.parse(s);
      if (msg.method === "initialize") {
        msg.params.workspaceFolders = [{ uri: root.uri, name: short(root.path) }];
        s = JSON.stringify(msg);
      }
      void call("send", root.path, lang, s).catch(report);
      if (lang === "python" && msg.method === "initialized")
        void call(
          "send",
          root.path,
          lang,
          JSON.stringify({
            jsonrpc: "2.0",
            method: "workspace/didChangeConfiguration",
            params: {
              settings: {
                python: { pythonPath: profile.python || undefined, analysis: { extraPaths: [profile.install] } },
              },
            },
          }),
        ).catch(report);
    },
    subscribe: (f) => handlers.add(f),
    unsubscribe: (f) => handlers.delete(f),
  });
  servers.set(key, client);
  for (const doc of docs)
    if (doc.root.path === root.path && language(doc.file) === lang)
      doc.view?.dispatch({ effects: doc.lsp.reconfigure(client.plugin(doc.uri, lang)) });
  status("Language server started");
}
export function coding(parent: HTMLElement) {
  for (const [name, command] of Object.entries({
    Definition: jumpToDefinition,
    References: findReferences,
    Format: formatDocument,
    "Rename symbol": renameSymbol,
  })) {
    parent.append(
      btn(name, async () => {
        if (name === "Rename symbol" && !(await form("Review changes before saving", {}))) return;
        if (current?.view && !command(current.view)) status("Start language server");
      }),
    );
  }
}
function syntax(name: string) {
  const lang = language(name);
  if (lang === "cpp") return cpp();
  if (lang === "python") return python();
  if (/\.md$/i.test(name)) return [markdown(), EditorView.lineWrapping];
  if (/\.json$/i.test(name)) return json();
  if (/\.ya?ml$/i.test(name))
    return StreamLanguage.define(yaml as unknown as import("@codemirror/language").StreamParser<unknown>);
  if (/(CMakeLists\.txt|\.cmake)$/i.test(name))
    return StreamLanguage.define(cmake as unknown as import("@codemirror/language").StreamParser<unknown>);
  if (/\.(tex|bib)$/i.test(name))
    return StreamLanguage.define(stex as unknown as import("@codemirror/language").StreamParser<unknown>);
  return [];
}
function theme(a?: Appearance) {
  return a?.kind === "vscode-dark" || a?.kind === "vscode-high-contrast" ? oneDark : [];
}
window.kkssAppearance?.onChange((a) =>
  docs.forEach((d) => d.view?.dispatch({ effects: d.theme.reconfigure(theme(a)) })),
);
function checkpoint(d: Doc) {
  clearTimeout(d.timer);
  return call("checkpoint", d.root.path, d.file, d.dirty ? text(d) : "", { hash: d.dirty ? "" : "clear" });
}
function tabs() {
  const bar = $("tabs");
  bar.replaceChildren();
  for (const d of docs) {
    const b = btn(
      (d.pinned ? "◆ " : "") + (d.dirty ? "● " : "") + short(d.file),
      () => activate(d),
      current === d ? "active" : "",
      true,
    );
    b.dataset.doc = d.uri;
    b.title = absolute(d);
    b.ondblclick = () => {
      d.pinned = !d.pinned;
      docs.sort((a, b) => Number(b.pinned) - Number(a.pinned));
      void remember();
      tabs();
    };
    const close = btn("×", () => closeDoc(d));
    close.title = "Close " + d.file;
    bar.append(b, close);
  }
}
export function activate(d: Doc, line?: number) {
  if (current !== d) {
    $("preview").hidden = true;
    $("preview").replaceChildren();
  }
  if (split === d) split = current;
  current = d;
  for (const doc of docs) doc.host.hidden = doc !== current && doc !== split;
  $("crumb").textContent = short(d.root.path) + "  /  " + d.file.split("/").join("  /  ");
  $("crumb").title = absolute(d);
  status(d.root.vault ? "Research" : language(d.file) || "Code");
  if (
    $("tabs").childElementCount !== 2 * docs.length ||
    ![...$("tabs").querySelectorAll<HTMLButtonElement>("[data-doc]")].some((b) => b.dataset.doc === d.uri)
  )
    tabs();
  for (const item of $("tabs").querySelectorAll<HTMLButtonElement>("[data-doc]")) {
    item.classList.toggle("active", item.dataset.doc === d.uri);
  }
  changed();
  d.view?.requestMeasure();
  if (d.view && line) {
    const pos = d.view.state.doc.line(Math.min(Math.max(1, line), d.view.state.doc.lines)).from;
    d.view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
  }
  d.view?.focus();
}
export function toggleSplit() {
  split = split ? undefined : docs.find((d) => d !== current);
  if (current) activate(current);
}
export function remember() {
  return call("remember", "", "", "", { tabs: docs.map((d) => JSON.stringify([d.root.path, d.file, d.pinned])) });
}
export async function closeDoc(d: Doc) {
  if (d.dirty && !(await form("Discard changes?", {}, absolute(d)))) return;
  await call("checkpoint", d.root.path, d.file, "", { hash: "clear" });
  clearTimeout(d.timer);
  d.view?.destroy();
  d.host.remove();
  docs.splice(docs.indexOf(d), 1);
  if (split === d) split = undefined;
  if (current === d) {
    split = undefined;
    current = undefined;
    if (docs.length) activate(docs[docs.length - 1]);
    else {
      $("crumb").textContent = "";
      $("preview").hidden = true;
      changed();
    }
  }
  tabs();
  await remember();
}
export async function saveDoc(d = current) {
  if (!d?.view || !d.dirty) return;
  const version = d.version;
  d.hash = await call<string>("write", d.root.path, d.file, text(d), { hash: d.hash });
  if (version === d.version) d.dirty = false;
  await checkpoint(d);
  tabs();
  status("Saved");
  changed();
}
export async function saveAll() {
  for (const d of docs) await saveDoc(d);
}
export async function navigate(path: string, line: number) {
  const normalized = path.replaceAll("\\", "/");
  const roots = (await call<{ roots: Root[] }>("session")).roots;
  const root = roots
    .filter((r) => normalized.startsWith(r.path.replaceAll("\\", "/") + "/"))
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (!root) throw Error("Add the source folder first: " + path);
  return open(root, normalized.slice(root.path.length + 1), line);
}
export async function open(root: Root, file: string, line?: number, pinned = false) {
  const old = docs.find((d) => d.root.path === root.path && d.file === file);
  if (old) {
    if (!old.dirty && old.view) {
      const disk = await call<FileData>("read", root.path, file);
      if (disk.hash !== old.hash && (await form("Reload external changes?", {}, file))) {
        old.view.dispatch({ changes: { from: 0, to: old.view.state.doc.length, insert: disk.text } });
        old.hash = disk.hash;
        old.dirty = false;
        await checkpoint(old);
      }
    }
    activate(old, line);
    return old;
  }
  const data = await call<FileData>("read", root.path, file);
  if (data.draft === data.text) data.draft = undefined;
  if (data.draft !== undefined && data.draft !== data.text) {
    if (await form("Recover unsaved changes?", {}, file)) data.text = data.draft;
    else {
      data.draft = undefined;
      await call("checkpoint", root.path, file, "", { hash: "clear" });
    }
  }
  const host = el("div");
  $("editors").querySelector(".welcome")?.remove();
  $("editors").append(host);
  const d: Doc = {
    root,
    file,
    uri: data.uri,
    hash: data.hash,
    host,
    pinned,
    dirty: data.draft !== undefined,
    version: 0,
    lsp: new Compartment(),
    theme: new Compartment(),
  };
  docs.push(d);
  if (data.media) await media(host, file, data.text, root).catch(report);
  else {
    const points = new Set<number>();
    class Marker extends GutterMarker {
      toDOM() {
        return el("span", "●", "link");
      }
    }
    const dot = new Marker();
    const lang = language(file);
    const server = servers.get(root.path + "#" + lang);
    d.view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: data.text,
        extensions: [
          gutter({
            class: "breakpoints",
            initialSpacer: () => dot,
            lineMarker: (view, l) => (points.has(view.state.doc.lineAt(l.from).number) ? dot : null),
            lineMarkerChange: () => true,
            domEventHandlers: {
              mousedown: (view, l) => {
                const n = view.state.doc.lineAt(l.from).number;
                if (debug.toggle(absolute(d), n)) points.add(n);
                else points.delete(n);
                view.dispatch({});
                return true;
              },
            },
          }),
          basicSetup,
          syntax(file),
          EditorState.languageData.of(() => [
            {
              autocomplete: completeFromList(
                (lang === "python"
                  ? [
                      "import KratosMultiphysics as KM",
                      "model = KM.Model()",
                      "settings = KM.Parameters()",
                      "KM.ModelPartIO",
                      "KM.Logger.PrintInfo",
                    ]
                  : lang === "cpp"
                    ? [
                        "KRATOS_TRY",
                        "KRATOS_CATCH",
                        "KRATOS_ERROR_IF",
                        "KRATOS_REGISTER_ELEMENT",
                        "KRATOS_REGISTER_CONDITION",
                        "KRATOS_CLASS_POINTER_DEFINITION",
                      ]
                    : file.endsWith(".json")
                      ? [
                          "problem_data",
                          "solver_settings",
                          "analysis_stage",
                          "model_import_settings",
                          "output_processes",
                          "processes",
                        ]
                      : []
                ).map((label) => ({ label, type: "keyword" })),
              ),
            },
          ]),
          keymap.of([indentWithTab]),
          d.theme.of(theme(window.kkssAppearance?.current())),
          d.lsp.of(server ? server.plugin(data.uri, lang) : []),
          EditorView.domEventHandlers({
            focus: () => {
              if (current !== d) activate(d);
            },
          }),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            d.version++;
            d.dirty = true;
            tabs();
            clearTimeout(d.timer);
            d.timer = window.setTimeout(() => void checkpoint(d).catch(report), 600);
            changed();
          }),
        ],
      }),
    });
  }
  activate(d, line);
  await remember();
  return d;
}
export async function copyDoc() {
  const d = current;
  if (!d?.view) return;
  const file = await ask("Save a copy", d.file);
  if (file) {
    await call("create", d.root.path, file, text(d));
    await open(d.root, file);
  }
}
window.addEventListener("beforeunload", (e) => {
  if (docs.some((d) => d.dirty)) {
    status("Save or discard changes before closing");
    for (const d of docs) if (d.dirty) void checkpoint(d);
    e.preventDefault();
    e.returnValue = false;
  }
});
