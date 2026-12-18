import { mkdirSync, rmSync, writeFileSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { queryVaultIndex, refreshVaultIndex, vaultNotes } from "../app/main/services/studio/vaultIndex";

const [, , mode, root, cache] = process.argv;
const NOTE_COUNT = 50_000;
const DIR_COUNT = 50;
const PER_DIR = NOTE_COUNT / DIR_COUNT;

function noteContent(i: number) {
  const folder = String(Math.floor(i / PER_DIR)).padStart(2, "0");
  const next = String((i + 1) % NOTE_COUNT).padStart(5, "0");
  const nextFolder = String(Math.floor(((i + 1) % NOTE_COUNT) / PER_DIR)).padStart(2, "0");
  const unread = i % 10 === 0;
  return `---\ntitle: Nota ${i}\naliases: [Turbulencia ${i}, Caso ${i}]\ntags: [${unread ? "turbulence, papers" : "fluid"}]\nstatus: ${unread ? "unread" : "read"}\nyear: ${2020 + (i % 6)}\n---\n\n# Nota ${i}\n\nEstudio de presion 湍流 turbulência. [[${nextFolder}/f${next}]]\n`;
}

function pathOf(i: number) {
  const folder = String(Math.floor(i / PER_DIR)).padStart(2, "0");
  return join(root, folder, `f${String(i).padStart(5, "0")}.md`);
}

if (mode === "setup") {
  rmSync(root, { recursive: true, force: true });
  for (let d = 0; d < DIR_COUNT; d++) mkdirSync(join(root, String(d).padStart(2, "0")), { recursive: true });
  for (let i = 0; i < NOTE_COUNT; i++) writeFileSync(pathOf(i), noteContent(i));
  console.log(JSON.stringify({ generated: NOTE_COUNT }));
} else if (mode === "run") {
  const coldStart = performance.now();
  const cold = await refreshVaultIndex(root, { cacheFile: cache });
  const coldMs = performance.now() - coldStart;
  if (cold.stats.noteCount !== NOTE_COUNT) throw new Error(`Expected ${NOTE_COUNT} notes, got ${cold.stats.noteCount}`);

  const reloadStart = performance.now();
  const reload = await refreshVaultIndex(root, { cacheFile: cache });
  const reloadMs = performance.now() - reloadStart;

  const unchangedStart = performance.now();
  const unchanged = await refreshVaultIndex(root, { previous: cold.index, cacheFile: cache });
  const unchangedMs = performance.now() - unchangedStart;

  const edited = 10_000;
  writeFileSync(pathOf(edited), noteContent(edited).replace("Estudio de presion", "Revisado pressure"));
  const now = new Date();
  utimesSync(pathOf(edited), now, now);
  rmSync(pathOf(20_001));
  writeFileSync(join(root, "00", "f50000.md"), "---\ntags: [turbulence]\nstatus: unread\n---\n\n# New note\n\npressure\n");
  const incrementalStart = performance.now();
  const incremental = await refreshVaultIndex(root, { previous: unchanged.index, cacheFile: cache });
  const incrementalMs = performance.now() - incrementalStart;
  if (!(incremental.stats.reused > NOTE_COUNT - 5 && incremental.stats.parsed <= 3)) throw new Error("Incremental refresh did not reuse unchanged notes");

  const query = "tag:turbulence status:unread";
  const first = queryVaultIndex(incremental.index, query);
  if (first.notes.length !== 5001) throw new Error(`Expected 5001 query matches, got ${first.notes.length}`);
  const queryTimes: number[] = [];
  for (let i = 0; i < 30; i++) {
    const start = performance.now();
    const found = queryVaultIndex(incremental.index, query);
    queryTimes.push(performance.now() - start);
    if (found.notes.length !== 5001) throw new Error("Query count changed");
  }
  queryTimes.sort((a, b) => a - b);
  const queryMedianMs = queryTimes[Math.floor(queryTimes.length / 2)];
  const queryMeanMs = queryTimes.reduce((a, b) => a + b, 0) / queryTimes.length;

  const cleanStart = performance.now();
  const clean = await refreshVaultIndex(root, { cacheFile: undefined });
  const cleanMs = performance.now() - cleanStart;
  const equal = JSON.stringify(vaultNotes(incremental.index)) === JSON.stringify(vaultNotes(clean.index));
  if (!equal) throw new Error("Incremental index differs from a clean rebuild after edits/deletion");
  if (reload.stats.parsed !== 0 || unchanged.stats.parsed !== 0) throw new Error("Warm refresh re-parsed unchanged notes");

  console.log(JSON.stringify({
    noteCount: NOTE_COUNT,
    coldMs: Math.round(coldMs),
    cacheReloadMs: Math.round(reloadMs),
    unchangedIncrementalMs: Math.round(unchangedMs),
    editedIncrementalMs: Math.round(incrementalMs),
    cleanRebuildAfterEditsMs: Math.round(cleanMs),
    coldParsed: cold.stats.parsed,
    cacheReloadReused: reload.stats.reused,
    unchangedReused: unchanged.stats.reused,
    incrementalParsed: incremental.stats.parsed,
    incrementalRemoved: incremental.stats.removed,
    queryMatches: first.notes.length,
    queryMedianMs: Number(queryMedianMs.toFixed(3)),
    queryMeanMs: Number(queryMeanMs.toFixed(3)),
    cleanRebuildMatchesIncremental: equal,
  }, null, 2));
} else {
  throw new Error("Usage: bench-vault-index <setup|run> <root> <cache>");
}
