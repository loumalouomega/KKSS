import { describe, expect, it } from "vitest";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createRequire } from "node:module";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

// tools/deps/node-gyp-tar: tar 8 plus the streaming extract() form node-gyp
// pipes its downloaded headers tarball into (package.json overrides.node-gyp.tar).
const require = createRequire(import.meta.url);
const shim = require("../tools/deps/node-gyp-tar") as {
  extract: (opts: Record<string, unknown>) => Promise<void> | NodeJS.WritableStream;
  create: (opts: Record<string, unknown>, files: string[]) => Promise<void>;
};

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "kkss-gyp-tar-"));

/** A gzip tarball `pkg/include/f<i>.h` of `count` incompressible `size`-byte files. */
async function makeArchive(count: number, size: number): Promise<string> {
  const src = tmp();
  fs.mkdirSync(path.join(src, "pkg", "include"), { recursive: true });
  for (let i = 0; i < count; i++) fs.writeFileSync(path.join(src, "pkg", "include", `f${i}.h`), crypto.randomBytes(size));
  const file = path.join(tmp(), "a.tgz");
  await shim.create({ gzip: true, file, cwd: src }, ["pkg"]);
  return file;
}

/** The archive as many small chunks, the way an HTTP body arrives. */
const chunked = (file: string) => Readable.from((function* () {
  const bytes = fs.readFileSync(file);
  for (let i = 0; i < bytes.length; i += 4096) yield bytes.subarray(i, i + 4096);
})());

describe("node-gyp tar shim", () => {
  it("re-exports tar 8 (not a vulnerable tar 7)", () => {
    const from = fs.realpathSync(path.join(__dirname, "../tools/deps/node-gyp-tar"));
    const pkg = JSON.parse(fs.readFileSync(require.resolve("tar/package.json", { paths: [from] }), "utf8")) as { version: string };
    expect(Number(pkg.version.split(".")[0])).toBeGreaterThanOrEqual(8);
  });

  it("extracts a streamed archive and finishes only once it is on disk", async () => {
    const archive = await makeArchive(300, 20_000);
    const out = tmp();
    const seen: string[] = [];
    const warnings: string[] = [];
    await pipeline(chunked(archive), shim.extract({
      cwd: out, strip: 1,
      filter: (p: string) => { seen.push(p); return !p.endsWith("f7.h"); },
      onwarn: (code: string) => { warnings.push(code); },
    }) as NodeJS.WritableStream);
    const files = fs.readdirSync(path.join(out, "include"));
    expect(files).toHaveLength(299);
    expect(files).not.toContain("f7.h");
    expect(fs.statSync(path.join(out, "include", "f299.h")).size).toBe(20_000);
    expect(seen.length).toBeGreaterThanOrEqual(300);
    expect(warnings).toEqual([]);
  });

  it("rejects the pipeline on a corrupt archive", async () => {
    const out = tmp();
    await expect(pipeline(Readable.from([Buffer.from("not a tarball at all".repeat(100))]),
      shim.extract({ cwd: out, strict: true }) as NodeJS.WritableStream)).rejects.toThrow();
  });

  it("passes the file form straight to tar 8", async () => {
    const archive = await makeArchive(3, 10);
    const out = tmp();
    await shim.extract({ file: archive, cwd: out, strip: 2 });
    expect(fs.readdirSync(out).sort()).toEqual(["f0.h", "f1.h", "f2.h"]);
  });
});
