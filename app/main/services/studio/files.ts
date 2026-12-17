import * as fs from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, relative, dirname, resolve, isAbsolute, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { writeFileAtomic } from "../atomicWrite";
import { links, type Hit, type Note } from "../../../shared/studio";

export const digest = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
export function within(root: string, file: string) {
  const rel = relative(root, file);
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep);
}
export async function safe(root: string, name: string, create = false) {
  if (
    !name ||
    isAbsolute(name) ||
    name
      .split(/[\\/]/)
      .some((s) => !s || s === ".." || s === "." || /^\.(git|obsidian|kkss)$/i.test(s) || s.includes(":"))
  )
    throw Error("Invalid workspace path");
  const file = resolve(root, name);
  const target = create ? dirname(file) : file;
  if (!within(root, file) || (await fs.realpath(target)) !== target) throw Error("Linked paths are excluded");
  return file;
}
export async function listing(root: string, folder = "") {
  const dir = folder ? await safe(root, folder) : root;
  return (await fs.readdir(dir, { withFileTypes: true }))
    .filter(
      (e) =>
        (e.isFile() || e.isDirectory()) &&
        ![".git", ".obsidian", ".kkss", "node_modules", "__pycache__", ".venv"].includes(e.name),
    )
    .map((e) => ({ file: folder ? folder + "/" + e.name : e.name, dir: e.isDirectory() }))
    .sort((a, b) => Number(b.dir) - Number(a.dir) || a.file.localeCompare(b.file));
}
export async function document(root: string, name: string) {
  const file = await safe(root, name);
  const stat = await fs.stat(file);
  const media = /\.(pdf|png|jpe?g|webp)$/i.test(name);
  if (!stat.isFile() || stat.size > (media ? 64 : 20) * 1024 * 1024) throw Error("Unsupported file or too large");
  const bytes = await fs.readFile(file);
  if (!media && bytes.includes(0)) throw Error("Binary file");
  const text = media
    ? bytes.toString("base64")
    : new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  return { text, hash: digest(bytes), uri: pathToFileURL(file).href, media };
}
export async function save(root: string, name: string, text: string, hash: string) {
  const file = await safe(root, name);
  const stat = await fs.stat(file);
  if (digest(await fs.readFile(file)) !== hash) throw Error("File changed on disk. Save a copy or reopen it.");
  await writeFileAtomic(file, text);
  if (process.platform !== "win32") await fs.chmod(file, stat.mode & 0o777);
  return digest(text);
}
export async function scan(root: string, term: string, notes = false, privateSearch = false) {
  const hits: Hit[] = [],
    index: Note[] = [];
  let visited = 0,
    bytes = 0,
    truncated = false;
  const query = term.toLowerCase();
  async function walk(folder: string) {
    for (const entry of await listing(root, folder)) {
      if (++visited > 50000 || hits.length >= 500 || bytes > 96 * 1024 * 1024) {
        truncated = true;
        return;
      }
      const file = entry.file;
      if (file.split("/").pop()!.startsWith(".")) continue;
      if (entry.dir) {
        if (!/(^|\/)(build|bin|dist|out|venv)$/i.test(file)) await walk(file);
        continue;
      }
      if (privateSearch && !/\.md$/i.test(file)) continue;
      if (notes && !/\.(md|bib)$/i.test(file)) continue;
      if (!notes && term.startsWith(">")) {
        if (file.toLowerCase().includes(query.slice(1))) hits.push({ file, line: 1, text: "" });
        continue;
      }
      if (!/\.(md|bib|tex|py|pyi|cpp|cc|c|h|hpp|hxx|cxx|json|cmake|txt|ya?ml|sh|dat|csv|rst|inl|ipp)$/i.test(file))
        continue;
      const path = await safe(root, file);
      const stat = await fs.stat(path);
      if (stat.size > 2 * 1024 * 1024) {
        truncated = true;
        continue;
      }
      bytes += stat.size;
      const text = await fs.readFile(path, "utf8");
      if (notes)
        index.push({
          file,
          links: links(text),
          tags: [...text.matchAll(/(?:^|\s)#([\p{L}\d_/-]+)/gu)].map((m) => m[1]),
          keys: [...text.matchAll(/@\w+\s*\{\s*([^,\s]+)/g)].map((m) => m[1]),
        });
      else {
        const lines = text.split("\n");
        for (let i = 0; i < lines.length && hits.length < 500; i++)
          if (lines[i].toLowerCase().includes(query))
            hits.push({ file, line: i + 1, text: lines[i].trim().slice(0, 320) });
      }
    }
  }
  await walk("");
  return { hits, index, truncated };
}
