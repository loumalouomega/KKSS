import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";

// A package is one data file. No archive extraction, scripts or external references.
const asset = /^hub-([A-Za-z0-9_-]{1,60})-v(\d{1,4}\.\d{1,4}\.\d{1,4})-([a-f0-9]{64})\.(mdpa|step|stp|stl)$/;
const limit = 32 * 1024 * 1024;
const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");

export async function readAsset(file: string, max = limit, allowEmpty = false) {
  const stat = await lstat(file);
  if (!stat.isFile() || (!allowEmpty && !stat.size) || stat.size > max) throw new Error(`Choose a regular file up to ${Math.floor(max / 1024 ** 2)} MiB.`);
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const data = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await handle.read(data, offset, data.length - offset);
      if (!bytesRead) throw new Error("Incomplete file. Retry after sync.");
      offset += bytesRead;
    }
    if ((await handle.stat()).size !== data.length) throw new Error("File size changed. Retry.");
    return data;
  } finally { await handle.close(); }
}

export async function listAssets(room: string) {
  return (await readdir(room)).filter(name => asset.test(name)).sort().slice(0, 100).map(file => {
    const [, name, version, digest, format] = asset.exec(file)!;
    return { file, name, version, digest, format };
  });
}

export async function publishAsset(room: string, source: string, version: string) {
  const ext = extname(source);
  const name = basename(source, ext).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60);
  if (!/^\.(mdpa|step|stp|stl)$/i.test(ext) || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version))
    throw new Error("Choose MDPA, STEP or STL and a version like 1.0.0.");
  const data = await readAsset(source);
  const file = `hub-${name}-v${version}-${hash(data)}${ext.toLowerCase()}`;
  if (!asset.test(file)) throw new Error("Invalid asset name.");
  await writeFile(join(room, file), data, { flag: "wx" });
  return file;
}

export async function installAsset(root: string, room: string, file: string) {
  const match = typeof file === "string" && asset.exec(file);
  if (!match) throw new Error("Invalid package.");
  const data = await readAsset(join(room, file));
  if (hash(data) !== match[3]) throw new Error("Checksum mismatch. Check the source and retry after sync.");
  await writeFile(join(root, file), data, { flag: "wx" });
  return file;
}
