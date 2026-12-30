import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { MAX_FILES, MAX_TOTAL_BYTES, safeMemberName } from "./examplesCore";
import pin from "./tutorialCatalog.json";

export const tutorials = pin.cases;
export type Tutorial = (typeof tutorials)[number];
interface FileSpec {
  name: string;
  bytes: number;
  sha256: string;
  shared?: boolean;
}
interface Entry extends Tutorial {
  folder: "examples" | "native";
  mesh: string;
  files: FileSpec[];
}
type Request = (url: string, signal: AbortSignal) => Promise<Response>;
const base = `https://raw.githubusercontent.com/loumalouomega/KKSS-Examples/${pin.revision}`;

async function verified(request: Request, url: string, file: FileSpec): Promise<Buffer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  try {
    const response = await request(url, controller.signal);
    if (!response.ok || !response.body) throw Error(`HTTP ${response.status}`);
    const reader = response.body.getReader();
    const data = Buffer.alloc(file.bytes);
    let offset = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.length > file.bytes) throw Error("Oversized download");
      data.set(value, offset);
      offset += value.length;
    }
    if (offset !== file.bytes) throw Error(`Truncated download (${offset}/${file.bytes} bytes)`);
    if (createHash("sha256").update(data).digest("hex") !== file.sha256) throw Error("SHA-256 mismatch");
    return data;
  } catch (error) {
    throw Error(`${file.name}: ${(error as Error).message}`);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

async function requireUnused(target: string) {
  try {
    await fs.lstat(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  throw Error(`Already exists: ${target}`);
}

/** Called only after explicit network consent and a local folder choice. Never opens files. */
export async function downloadTutorial(id: string, parent: string, request: Request, lock = pin) {
  const item = lock.cases.find((c) => c.id === id);
  if (!item || !/^[\w-]+$/.test(id)) throw Error(`Unknown tutorial: ${id}`);
  let staging: string | undefined;
  try {
    const root = await fs.realpath(parent);
    const target = path.join(root, id);
    await requireUnused(target);
    const name = "tutorials-v1.json";
    const raw = await verified(request, `${base}/${name}`, { name, bytes: lock.bytes, sha256: lock.sha256 });
    const catalog = JSON.parse(raw.toString("utf8"));
    const entry: Entry = catalog.cases.find((c: Entry) => c.id === id);
    if (
      catalog.version !== 1 ||
      !entry ||
      !["examples", "native"].includes(entry.folder) ||
      entry.files.length > MAX_FILES ||
      entry.bytes !== item.bytes ||
      item.bytes > MAX_TOTAL_BYTES ||
      entry.files.reduce((sum, f) => sum + f.bytes, 0) !== item.bytes
    )
      throw Error(`Invalid ${name}`);
    const names = new Set<string>();
    for (const f of entry.files) {
      if (
        !/^[\w./-]+$/.test(f.name) ||
        !safeMemberName(id, `${id}/${f.name}`) ||
        names.has(f.name) ||
        !Number.isSafeInteger(f.bytes) ||
        f.bytes < 0 ||
        !/^[a-f0-9]{64}$/.test(f.sha256) ||
        (f.shared && !["LICENSE", "NOTICE.md"].includes(f.name))
      )
        throw Error(`Invalid file: ${f.name}`);
      names.add(f.name);
    }
    if (!names.has(entry.mesh) || !entry.mesh.endsWith(".mdpa") || !names.has("verification.json"))
      throw Error("Missing mesh or verification.json");
    staging = await fs.mkdtemp(path.join(root, ".kkss-download-"));
    for (const f of entry.files) {
      const relative = f.shared ? f.name : `${id}/${f.name}`;
      const data = await verified(request, `${base}/${entry.folder}/${relative}`, f);
      const dest = path.join(staging, f.name);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, data, { flag: "wx" });
    }
    const report = JSON.parse(await fs.readFile(path.join(staging, "verification.json"), "utf8"));
    if (report.case !== id && !(report.case === "eigen" && ["eigen-coarse", "eigen-fine"].includes(id)))
      throw Error("Wrong case in verification.json");
    await requireUnused(target);
    await fs.rename(staging, target);
    staging = undefined;
    const localProblemtype = entry.files.some(f => f.name.toLowerCase().startsWith(".kratos/problemtypes/"));
    return { target, mesh: path.join(target, entry.mesh), native: entry.folder === "native", localProblemtype, report };
  } catch (error) {
    throw Error(`${item.title} (${id}): ${(error as Error).message}`);
  } finally {
    if (staging) await fs.rm(staging, { recursive: true, force: true });
  }
}

/** Same displacement measure and reference as tools/tutorials/verify.py. */
export function compareCantilever(vtk: string) {
  const tokens = vtk.trim().split(/\s+/);
  const points = tokens.indexOf("POINT_DATA");
  const count = Number(tokens[points + 1]);
  const start = tokens.indexOf("DISPLACEMENT", points);
  if (
    !tokens.slice(0, 12).includes("ASCII") ||
    points < 0 ||
    start < points ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    tokens[start + 1] !== "3" ||
    Number(tokens[start + 2]) !== count ||
    tokens.length < start + 4 + 3 * count
  )
    throw Error("Expected ASCII VTK with point DISPLACEMENT vectors");
  let measured = 0;
  for (let i = 0; i < count; i++) {
    const z = Number(tokens[start + 6 + 3 * i]);
    if (!Number.isFinite(z)) throw Error("Invalid DISPLACEMENT");
    measured = Math.max(measured, Math.abs(z) * 1000);
  }
  const {
    max_abs_z_displacement_mm: baseline,
    beam_reference_mm: reference,
    beam_displacement_relative_error: { maximum },
  } = pin.cantilever;
  const error = Math.abs(measured - reference) / reference;
  return { measured, baseline, reference, error, maximum, passed: error <= maximum };
}
