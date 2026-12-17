import "../localization";
import { glyph, type KkssGlyphId } from "../glyphs";
import { translate as tr } from "../../shared/i18n";
import type { StudioRequest, StudioEvent } from "../../shared/studio";
declare global {
  interface Window {
    studio: { request(q: StudioRequest): Promise<unknown>; listen(handler: (e: StudioEvent) => void): void };
  }
}
export const $ = (id: string) => document.getElementById(id)!;
export function call<T = void>(
  action: StudioRequest["action"],
  root = "",
  file = "",
  value = "",
  other: Partial<StudioRequest> = {},
) {
  return window.studio.request({ action, root, file, value, ...other }) as Promise<T>;
}
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = "") {
  const n = document.createElement(tag);
  n.textContent = text;
  n.className = cls;
  return n;
}
export function status(text: string) {
  $("status").textContent = tr(text);
}
export function log(text: string) {
  const box = $("output");
  $("bottom").hidden = false;
  box.textContent = ((box.textContent || "") + text).slice(-200000);
  box.scrollTop = box.scrollHeight;
}
export function report(error: unknown) {
  status(String(error));
  log("\n" + String(error) + "\n");
}
const icons = new Map<string, KkssGlyphId>(Object.entries({
  Files: "folder", Search: "hubSearch", Code: "braces", Build: "build", Debug: "debug",
  Git: "sourceBranch", Research: "book", Save: "save", "Save all": "layers", "Save a copy": "copy",
  Split: "splitView", Preview: "eye", Output: "terminal", "Add folder": "folderOpen", "Link vault": "link",
  "New file": "filePage", "New folder": "folder", Move: "move", Trash: "trash", Refresh: "refresh",
  "New note": "note", "Daily note": "history", Paper: "filePage", Article: "pencil",
  Graph: "gitFork", "Local graph": "target", DOI: "link", Experiment: "experiment",
  "Copy to project": "copy", "Allow AI search": "thinkBrain", "Disable AI search": "lock",
  "Build profile": "sliders", Python: "play", "C++": "play", "Read repository": "sourceBranch",
  Commit: "commit", Branch: "sourceBranch", Stop: "square", "Stop debugging": "square",
  "Start language server": "server", "Kratos component": "cube", "Share selection": "send",
  "Clear selection": "x", Configure: "sliders", "Build and run": "play", "Run Python": "play",
  Test: "listChecks", Install: "download", Verify: "listChecks", "Retry failed": "refresh",
  "Step over": "stepOver", "Step into": "stepInto", "Step out": "stepOut",
  Continue: "play", Pause: "pause", Clear: "trash", Problems: "listChecks",
} as const));

export function btn(label: string, fn: () => unknown, cls = "", literal = false) {
  const b = el("button", literal ? label : tr(label), cls);
  b.type = "button";
  const icon = !literal && icons.get(label);
  if (icon) b.insertAdjacentHTML("afterbegin", glyph(icon));
  b.onclick = () => {
    void Promise.resolve().then(fn).catch(report);
  };
  return b;
}
export function form(title: string, values: Record<string, string>, info = "", multiline = false) {
  const dialog = $("modal") as HTMLDialogElement;
  const f = dialog.querySelector("form")!;
  f.querySelector("h2")!.textContent = tr(title);
  const section = f.querySelector("section")!;
  section.replaceChildren();
  if (info) section.append(el("pre", info));
  for (const [name, value] of Object.entries(values)) {
    const row = el("label", tr(name)),
      input = multiline ? el("textarea") : el("input");
    input.name = name;
    input.value = value;
    row.append(input);
    section.append(row);
  }
  const ok = el("button", tr("Continue"), "btn btn-primary");
  ok.type = "submit";
  f.querySelector("div")!.replaceChildren(
    btn("Cancel", () => dialog.close()),
    ok,
  );
  return new Promise<Record<string, string> | undefined>((done) => {
    f.onsubmit = (e) => {
      e.preventDefault();
      done(Object.fromEntries(new FormData(f)) as Record<string, string>);
      dialog.close();
    };
    dialog.onclose = () => done(undefined);
    dialog.showModal();
  });
}
export async function ask(label: string, value = "", info = "") {
  return (await form(label, { [label]: value }, info))?.[label];
}
export function select(items: string[], current: string, onchange: (name: string) => unknown) {
  const s = el("select");
  for (const name of items) s.add(new Option(name, name, false, name === current));
  s.onchange = () => Promise.resolve(onchange(s.value)).catch(report);
  return s;
}
export const short = (s: string) => s.split(/[\\/]/).pop()!;
