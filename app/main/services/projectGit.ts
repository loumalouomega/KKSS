import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { externalProcessEnv } from "./childEnv";
import { isProjectRelativePath } from "./projectPanelCore";

export type GitAction = "status" | "init" | "stage" | "unstage" | "commit" | "branch" | "diff";

// Invoked only after a user opts into Git for a trusted folder. A local
// repository can configure executable filters, hooks and signing helpers.
export async function projectGit(root: string, action: GitAction, value = "") {
  const env = externalProcessEnv(process.env);
  for (const key of Object.keys(env)) if (/^GIT_/i.test(key)) delete env[key];
  env.GIT_TERMINAL_PROMPT = "0";
  const run = async (...args: string[]) => (await promisify(execFile)("git",
    ["--no-pager", "--literal-pathspecs", ...args],
    { cwd: root, env, windowsHide: true, timeout: 20000, maxBuffer: 2 ** 20 })).stdout;
  const marker = await lstat(join(root, ".git")).catch(e => {
    if (e.code !== "ENOENT") throw e;
    return undefined;
  });
  if (!marker) {
    if (action === "status") return null;
    if (action !== "init") throw new Error("No project repository.");
    await run("init");
  } else if (marker.isSymbolicLink()) throw new Error("Refusing a linked .git directory.");
  if ((await run("rev-parse", "--show-prefix")).trim() || (await run("rev-parse", "--is-inside-work-tree")).trim() !== "true")
    throw new Error("Open the repository root.");
  const head = () => run("rev-parse", "--verify", "--quiet", "HEAD").then(s => s.trim(), e => {
    if (e.code === 1) return "";
    throw e;
  });
  const changes = async () => (await run("status", "--porcelain=v1", "--no-renames", "-z", "-uall"))
    .split("\0").filter(Boolean).map(row => ({ code: row.slice(0, 2), file: row.slice(3) }));
  let diff = "", stagedDiff = "";
  if (action === "stage" || action === "unstage" || action === "diff") {
    if (!isProjectRelativePath(value) || !(await changes()).some(c => c.file === value))
      throw new Error("Refresh and select a changed file.");
    if (action === "stage") await run("add", "--", value);
    else if (action === "unstage") {
      if (await head()) await run("restore", "--staged", "--", value);
      else await run("rm", "--cached", "--", value);
    } else {
      const flags = ["--no-ext-diff", "--no-textconv", "--no-color"];
      stagedDiff = await run("diff", "--cached", ...flags, "--", value);
      diff = await run("diff", ...flags, "--", value);
    }
  } else if (action === "commit") {
    if (!value.trim() || value.length > 500) throw new Error("Enter a commit message.");
    await run("commit", "-m", value.trim());
  } else if (action === "branch") {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,99}$/.test(value)) throw new Error("Invalid branch name.");
    await run("switch", "-c", value);
  }
  const revision = await head();
  const branch = (await run("branch", "--show-current")).trim() || revision.slice(0, 10);
  const history = revision ? await run("log", "-8", "--format=%h %s") : "";
  // Only inspect local tracking refs. A refresh never contacts the remote.
  const tracking = revision ? (await run("for-each-ref", "--format=%(upstream:short)", "--count=1", "refs/heads/" + branch)).trim() : "";
  let upstream;
  if (tracking) {
    const counts = await run("rev-list", "--left-right", "--count", "HEAD...@{upstream}").catch(() => "");
    if (counts) {
      const [ahead, behind] = counts.trim().split(/\s+/).map(Number);
      upstream = { name: tracking, ahead, behind };
    }
  }
  return { branch, history, revision, upstream, changes: await changes(), diff, stagedDiff };
}
