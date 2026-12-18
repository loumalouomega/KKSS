import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseVaultNote, parseVaultQuery, queryVaultNotes, resolveVaultRelations } from "../app/shared/vaultQuery";
import { queryVaultIndex, refreshVaultIndex, vaultNotes, writeVaultIndexCache } from "../app/main/services/studio/vaultIndex";
import { scan } from "../app/main/services/studio/files";

const dirs: string[] = [];
async function folder() {
  const root = await mkdtemp(join(tmpdir(), "vault-index-test-"));
  dirs.push(root);
  return root;
}
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe("vault note parsing and metadata queries", () => {
  it("parses aliases, YAML properties, tags, headings, links and attachment references", () => {
    const note = parseVaultNote("Papers/Turbulence.md", `---
title: Turbulence Modeling
aliases: ["Turb model", Wake paper]
tags: [turbulence, papers]
status: unread
year: 2024
---

# Turbulence Modeling

See [[Flow Note]] and ![[Figures/mesh.png]] and [report](Figures/report.pdf).
`);
    expect(note).toMatchObject({
      file: "Papers/Turbulence.md", title: "Turbulence Modeling",
      aliases: ["Turb model", "Wake paper"], tags: ["turbulence", "papers"], unread: true,
      headings: ["Turbulence Modeling"], links: ["Flow Note", "Figures/mesh.png"],
      properties: { title: "Turbulence Modeling", aliases: ["Turb model", "Wake paper"], tags: ["turbulence", "papers"], status: "unread", year: 2024 },
    });
    expect(note.attachments.map(a => [a.target, a.kind])).toEqual([
      ["Figures/mesh.png", "embed"], ["Figures/report.pdf", "link"],
    ]);
    const body = parseVaultNote("Plain.md", "# Heading\n#fluid @article{key, title={A}}\n![[fig.png]]");
    expect(body.tags).toEqual(["fluid"]);
    expect(body.keys).toEqual(["key"]);
    expect(body.headings).toEqual(["Heading"]);
    expect(body.attachments).toEqual([{ target: "fig.png", kind: "embed" }]);
  });

  it("resolves alias links to backlinks and attachment existence, preserving unresolved references", () => {
    const notes = [
      parseVaultNote("Papers/Turbulence.md", "---\naliases: [Turb model]\ntags: [turbulence]\nstatus: unread\n---\nSee [[Flow Note]]\n![[fig.png]] ![[missing.png]]"),
      parseVaultNote("Flow Note.md", "[[Turb model]]\n"),
    ];
    const { notes: resolved, backlinks, unresolvedAttachments } = resolveVaultRelations(notes, new Set(["Papers/Turbulence.md", "Flow Note.md", "fig.png"]));
    expect(resolved.find(n => n.file === "Papers/Turbulence.md")?.backlinks).toEqual(["Flow Note.md"]);
    expect(backlinks).toEqual({ "Papers/Turbulence.md": ["Flow Note.md"], "Flow Note.md": ["Papers/Turbulence.md"] });
    expect(resolved.find(n => n.file === "Papers/Turbulence.md")?.attachments).toEqual([
      { target: "fig.png", kind: "embed", resolved: "fig.png", exists: true },
      { target: "missing.png", kind: "embed", exists: false },
    ]);
    expect(unresolvedAttachments).toBe(1);
  });

  it("matches saved-query filters such as tag:turbulence status:unread and explains matches", () => {
    const notes = [
      parseVaultNote("Papers/Turbulence.md", "---\nstatus: unread\ntags: [turbulence, papers]\nyear: 2024\naliases: [Wake paper]\n---\npressure note\n![[fig.png]]"),
      parseVaultNote("Papers/Read.md", "---\nstatus: read\ntags: [turbulence]\n---\npressure note\n"),
      parseVaultNote("Notes/Other.md", "# pressure\n#fluid\npressure note\n"),
    ];
    expect(queryVaultNotes(notes, "tag:turbulence status:unread").notes.map(n => n.file)).toEqual(["Papers/Turbulence.md"]);
    expect(queryVaultNotes(notes, "tag:turbulence").notes.map(n => n.file)).toEqual(["Papers/Read.md", "Papers/Turbulence.md"]);
    expect(queryVaultNotes(notes, "unread:true").notes.map(n => n.file)).toEqual(["Papers/Turbulence.md"]);
    expect(queryVaultNotes(notes, "property:year=2024").notes.map(n => n.file)).toEqual(["Papers/Turbulence.md"]);
    expect(queryVaultNotes(notes, "alias:wake").notes.map(n => n.file)).toEqual(["Papers/Turbulence.md"]);
    expect(queryVaultNotes(notes, "attachment:fig").notes.map(n => n.file)).toEqual(["Papers/Turbulence.md"]);
    expect(queryVaultNotes(notes, "#fluid pressure").notes.map(n => n.file)).toEqual(["Notes/Other.md"]);
    const parsed = parseVaultQuery('path:Papers "pressure note"');
    expect(parsed.filters.paths).toEqual(["papers"]);
    expect(parsed.terms).toEqual(["pressure note"]);
    const result = queryVaultNotes(notes, "tag:turbulence status:unread");
    expect(result.reasons["Papers/Turbulence.md"]).toEqual(["tag:turbulence", "status:unread"]);
    expect(result.metadataOnly).toBe(true);
  });
});

describe("incremental local vault index", () => {
  it("reuses unchanged notes, re-parses edits/additions, removes deletions and matches a clean scan", async () => {
    const root = await folder();
    await mkdir(join(root, "Papers"));
    await mkdir(join(root, "Figures"));
    const cache = join(await folder(), "cache.json");
    await writeFile(join(root, "Papers", "Turbulence.md"), "---\naliases: [Turb model]\ntags: [turbulence]\nstatus: unread\nyear: 2024\n---\n# Turbulence\nSee [[Flow]]\n![[mesh.png]]\n");
    await writeFile(join(root, "Flow.md"), "# Flow\n[[Turb model]]\n#fluid\n@article{key, title={Flow}}\n");
    await writeFile(join(root, "Figures", "mesh.png"), "asset bytes");
    await writeFile(join(root, ".hidden.md"), "hidden [[Flow]]");
    const python = "---\nalias: Ondas\ntags: [fluidos]\n---\n# Ondas\n[[Flow]]\n";
    await writeFile(join(root, "Papers", "Ondas.md"), python);

    const cold = await refreshVaultIndex(root, { cacheFile: cache });
    expect(cold.stats).toMatchObject({ totalFiles: 4, noteCount: 3, parsed: 3, reused: 0, removed: 0, truncated: false });
    expect(Object.keys(cold.index.files)).not.toContain(".hidden.md");
    expect(vaultNotes(cold.index).find(n => n.file === "Papers/Turbulence.md")).toMatchObject({
      aliases: ["Turb model"], unread: true, backlinks: ["Flow.md"], tags: ["turbulence"],
      attachments: [{ target: "mesh.png", kind: "embed", resolved: "Figures/mesh.png", exists: true }],
    });
    expect(vaultNotes(cold.index).find(n => n.file === "Flow.md")?.backlinks).toEqual(["Papers/Ondas.md", "Papers/Turbulence.md"]);
    expect(queryVaultIndex(cold.index, "tag:turbulence status:unread").notes.map(n => n.file)).toEqual(["Papers/Turbulence.md"]);
    expect(queryVaultIndex(cold.index, "tag:fluidos").notes.map(n => n.file)).toEqual(["Papers/Ondas.md"]);

    // Warm cache reload from disk reuses every unchanged note.
    const reloaded = await refreshVaultIndex(root, { cacheFile: cache });
    expect(reloaded.stats).toMatchObject({ parsed: 0, reused: 3, added: 0, removed: 0 });
    expect(Object.keys(reloaded.index.notes)).toEqual(Object.keys(cold.index.notes));

    // Edit one note, delete another, add a third and remove an attachment.
    await utimes(join(root, "Flow.md"), new Date(), new Date());
    await writeFile(join(root, "Flow.md"), "# Flow changed\n[[Turb model]]\n#fluid #updated\n");
    await rm(join(root, "Papers", "Ondas.md"));
    await writeFile(join(root, "Notes.md"), "---\nstatus: read\n---\nNew note [[Flow]]\n");
    await rm(join(root, "Figures", "mesh.png"));
    const increment = await refreshVaultIndex(root, { previous: reloaded.index, cacheFile: cache });
    expect(increment.stats.parsed).toBe(2); // edited Flow.md and new Notes.md
    expect(increment.stats.reused).toBe(1); // untouched Turbulence.md
    expect(increment.stats.removed).toBe(2); // Ondas.md and the deleted mesh.png asset
    const clean = await refreshVaultIndex(root, { cacheFile: undefined });
    expect(increment.index.notes).toEqual(clean.index.notes);
    expect(increment.index.files).toEqual(clean.index.files);
    expect(vaultNotes(increment.index).find(n => n.file === "Flow.md")?.tags).toEqual(["fluid", "updated"]);
    expect(vaultNotes(increment.index).find(n => n.file === "Papers/Turbulence.md")?.attachments).toEqual([
      { target: "mesh.png", kind: "embed", exists: false },
    ]);
    expect(vaultNotes(increment.index).find(n => n.file === "Notes.md")?.backlinks).toEqual([]);
    expect(vaultNotes(increment.index).find(n => n.file === "Flow.md")?.backlinks).toEqual(["Notes.md", "Papers/Turbulence.md"]);

    // The existing clean scan agrees on the note set and basic fields.
    const cleanScan = await scan(root, "", true);
    const indexed = vaultNotes(increment.index).filter(n => /\.(md|bib)$/i.test(n.file));
    expect(indexed.map(n => n.file).sort()).toEqual(cleanScan.index.map(n => n.file).sort());
    for (const scanned of cleanScan.index) {
      const note = indexed.find(n => n.file === scanned.file)!;
      expect(note.links).toEqual(expect.arrayContaining(scanned.links));
      expect(note.keys).toEqual(expect.arrayContaining(scanned.keys));
      expect(note.tags).toEqual(expect.arrayContaining(scanned.tags));
    }
  });

  it("ignores a corrupt or old cache and rebuilds it", async () => {
    const root = await folder();
    const cache = join(await folder(), "vault-index.json");
    await writeFile(join(root, "A.md"), "# A\n");
    await writeFile(cache, "{not json");
    const first = await refreshVaultIndex(root, { cacheFile: cache });
    expect(first.stats).toMatchObject({ parsed: 1, reused: 0, noteCount: 1 });
    const stored = JSON.parse(await readFile(cache, "utf8"));
    expect(stored.version).toBe(1);
    await writeFile(cache, JSON.stringify({ ...stored, version: 99 }));
    const second = await refreshVaultIndex(root, { cacheFile: cache });
    expect(second.stats).toMatchObject({ parsed: 1, reused: 0 });
    await writeFile(cache, JSON.stringify({ ...stored, files: { "A.md": { kind: "note", mtimeMs: "bad", size: 1 } } }));
    const third = await refreshVaultIndex(root, { cacheFile: cache });
    expect(third.stats.parsed).toBe(1);
  });

  it("writes a portable cache that reloads without a previous index", async () => {
    const root = await folder();
    const cache = join(await folder(), "cache.json");
    await writeFile(join(root, "A.md"), "---\ntags: [one]\n---\n[[B]]");
    await writeFile(join(root, "B.md"), "# B");
    const cold = await refreshVaultIndex(root, { cacheFile: cache });
    expect(cold.stats.parsed).toBe(2);
    await writeVaultIndexCache(cache, cold.index);
    const reloaded = await refreshVaultIndex(root, { cacheFile: cache });
    expect(reloaded.stats).toMatchObject({ parsed: 0, reused: 2, added: 0, removed: 0 });
    expect(reloaded.index.notes["B.md"].backlinks).toEqual(["A.md"]);
  });
});
