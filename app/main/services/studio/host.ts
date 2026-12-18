import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import * as fs from "node:fs/promises";
import { join, resolve, dirname, basename } from "node:path";
import { pathToFileURL } from "node:url";
import { defaults, type Root, type Profile, type StudioRequest } from "../../../shared/studio";
import { projectRoot } from "../projectRoot";
import { stateStore } from "../stateStore";
import { writeFileAtomic } from "../atomicWrite";
import { projectGit, type GitAction } from "../projectGit";
import { parseProject } from "../workflows/project";
import { filterVaultNotes, parseVaultQuery, vaultQueryHasFilters } from "../../../shared/vaultQuery";
import { defaultVaultCacheFile, refreshVaultIndex, vaultNotes, type VaultIndexData } from "./vaultIndex";
import { document, listing, safe, scan, digest, save } from "./files";
import { transport } from "./protocol";
import { commands, settings, strings, TaskRunner } from "./tasks";
import type { AppTool } from "../chat/appTools";

let win: BrowserWindow | undefined;
let selected: { root: string; file: string; text: string } | undefined;
let allowed: string | undefined;
let winProject: string | undefined;
const runner = new TaskRunner();
const channels = new Map<string, ReturnType<typeof transport>>();
const trusted = new Set<string>();
const gitRoots = new Set<string>();
const vaultIndexes = new Map<string, VaultIndexData>();
const roots = () => stateStore.get<Root[]>("studio.roots", [])!;
const profiles = (root: string) => stateStore.get<Profile[]>("studio.profiles." + digest(root), [])!;
const savedQueryKey = (root: string) => "studio.vaultQueries." + digest(root);
function savedQueries(root: string) {
  const raw = stateStore.get<unknown>(savedQueryKey(root));
  if (!Array.isArray(raw)) return [];
  return raw.flatMap(item => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const row = item as Record<string, unknown>;
    if (typeof row.name !== "string" || !row.name.trim() || row.name.length > 80) return [];
    if (typeof row.query !== "string" || !row.query.trim() || row.query.length > 400) return [];
    return [{ name: row.name.trim(), query: row.query.trim() }];
  }).slice(0, 20);
}
async function vaultIndexFor(root: string) {
  const cacheFile = defaultVaultCacheFile(app.getPath("userData"), root);
  const previous = vaultIndexes.get(root);
  const result = await refreshVaultIndex(root, { ...(previous ? { previous } : {}), cacheFile });
  vaultIndexes.set(root, result.index);
  return result;
}
const send = (channel: string, data: string) => win?.webContents.send("studio:event", { channel, data });
const log = (s: string) => send("output", s);
function shutdown() {
  allowed = undefined;
  selected = undefined;
  trusted.clear();
  gitRoots.clear();
  runner.stop();
  for (const port of channels.values()) port.stop();
  channels.clear();
  vaultIndexes.clear();
}
export function showStudio(out: string) {
  if (win) {
    win.focus();
    if (projectRoot.explicit() !== winProject) {
      winProject = undefined;
      send("refresh", "");
    }
    return;
  }
  winProject = undefined;
  const w = new BrowserWindow({
    width: 1420,
    height: 940,
    minWidth: 840,
    minHeight: 560,
    title: "KKSS Studio",
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      preload: join(out, "preload", "studioPreload.js"),
    },
  });
  win = w;
  w.setMenu(null);
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-navigate", (e) => e.preventDefault());
  w.webContents.on("render-process-gone", shutdown);
  w.webContents.on("will-prevent-unload", () => {
    if (!w.isDestroyed()) w.focus();
  });
  w.on("closed", () => {
    shutdown();
    win = undefined;
  });
  void w.loadURL("kkss://app/renderer/studio/index.html");
}
async function confirm(message: string, detail: string) {
  const window = win;
  if (!window) throw Error("Open Studio");
  const result = await dialog.showMessageBox(window, {
    type: "warning",
    message,
    detail,
    buttons: ["Cancel", "Continue"],
    defaultId: 0,
    cancelId: 0,
  });
  if (result.response !== 1 || win !== window) throw Error("Cancelled");
}
async function trust(root: string) {
  if (trusted.has(root)) return;
  await confirm(
    "Trust this folder for development tools?",
    "Builds, Git, debuggers, language servers and documents can execute code on this computer.\n" + root,
  );
  trusted.add(root);
}
async function attach(path: string, vault: boolean) {
  path = await fs.realpath(path);
  const old = roots();
  if (old.some((r) => r.path === path && (r.vault || !vault))) return;
  await stateStore.update("studio.roots", [
    ...old.filter((r) => r.path !== path),
    { path, uri: pathToFileURL(path).href, vault },
  ]);
}
async function request(q: StudioRequest) {
  const { action, root = "", file = "", value = "", hash = "" } = q;
  if (action === "session") {
    const project = projectRoot.explicit();
    if (project && !winProject) {
      await attach(project, false);
      winProject = project;
    }
    return {
      roots: roots(),
      tabs: stateStore.get<string[]>("studio.tabs", []),
      allowed,
      python: stateStore.get<string>("kratos.pythonPath", ""),
    };
  }
  if (action === "add" || action === "vault") {
    const picked = await dialog.showOpenDialog(win!, { properties: ["openDirectory", "createDirectory"] });
    if (picked.canceled) return;
    const canonical = await fs.realpath(picked.filePaths[0]);
    await attach(canonical, action === "vault");
    return canonical;
  }
  if (action === "remember") return stateStore.update("studio.tabs", q.tabs?.slice(0, 100));
  if (action === "stop") {
    runner.stop();
    return;
  }
  const entry = roots().find((r) => r.path === root);
  if (!entry) throw Error("Select a workspace folder");
  if (action === "remove") {
    if (runner.child || channels.has("debug")) throw Error("Stop running tasks and debugging before removing a root");
    trusted.delete(root);
    gitRoots.delete(root);
    vaultIndexes.delete(root);
    await fs.rm(defaultVaultCacheFile(app.getPath("userData"), root), { force: true }).catch(() => {});
    await stateStore.update(savedQueryKey(root), undefined);
    if (allowed === root) allowed = undefined;
    if (selected?.root === root) selected = undefined;
    for (const lang of ["python", "cpp"]) channels.get(root + "#" + lang)?.stop();
    return stateStore.update(
      "studio.roots",
      roots().filter((r) => r !== entry && r.path !== root),
    );
  }
  if ((await fs.realpath(root)) !== root) throw Error("Workspace path changed");
  const recovery = join(app.getPath("userData"), "studio-recovery", digest(root + "\0" + file));
  switch (action) {
    case "list":
      return listing(root, file);
    case "search":
      return scan(root, value);
    case "queries":
      return savedQueries(root);
    case "saveQuery": {
      const name = typeof q.name === "string" ? q.name.trim() : "";
      const queryText = typeof q.query === "string" ? q.query.trim() : "";
      if (!name || name.length > 80) throw Error("Name the saved query in 1–80 characters");
      if (!queryText || queryText.length > 400) throw Error("Enter a query of 1–400 characters");
      const next = [...savedQueries(root).filter(item => item.name.toLowerCase() !== name.toLowerCase()), { name, query: queryText }].slice(-20);
      await stateStore.update(savedQueryKey(root), next);
      return next;
    }
    case "deleteQuery": {
      const name = typeof q.name === "string" ? q.name.trim() : "";
      if (!name) throw Error("Choose a saved query to delete");
      const next = savedQueries(root).filter(item => item.name.toLowerCase() !== name.toLowerCase());
      await stateStore.update(savedQueryKey(root), next);
      return next;
    }
    case "notes": {
      const result = await vaultIndexFor(root);
      return { index: vaultNotes(result.index), truncated: result.index.truncated, stats: result.stats };
    }
    case "context": {
      selected = undefined;
      if (!value) return;
      if (entry.vault || !file || value.length > 16000)
        throw Error("Select up to 16000 characters in a source workspace");
      await safe(root, file);
      await confirm(
        "Share this snapshot with connected assistant tools until cleared?",
        file + "\n" + value.slice(0, 800),
      );
      selected = { root, file, text: value };
      return;
    }
    case "allow":
      if (!entry.vault) throw Error("Choose a vault");
      if (value === "yes")
        await confirm(
          "Allow assistant search for this session?",
          root + "\nConnected assistant tools can read matching Markdown excerpts. This does not grant write access.",
        );
      allowed = value === "yes" ? root : undefined;
      return;
    case "read": {
      const doc = await document(root, file);
      const draft = await fs.readFile(recovery, "utf8").catch(() => undefined);
      return { ...doc, draft };
    }
    case "checkpoint":
      if (hash === "clear") return fs.rm(recovery, { force: true });
      await fs.mkdir(dirname(recovery), { recursive: true });
      return writeFileAtomic(recovery, value);
    case "write":
      return save(root, file, value, hash);
    case "create":
      return fs.writeFile(await safe(root, file, true), value, { flag: "wx" });
    case "folder":
      return fs.mkdir(await safe(root, file, true));
    case "move": {
      const target = await safe(root, value, true);
      if (
        await fs.lstat(target).then(
          () => true,
          (e) => {
            if (e.code !== "ENOENT") throw e;
            return false;
          },
        )
      )
        throw Error("Destination exists");
      return fs.rename(await safe(root, file), target);
    }
    case "trash": {
      const target = await safe(root, file);
      await confirm("Move to trash?", target);
      return shell.trashItem(target);
    }
    case "doi": {
      if (!/^10\.\d{4,9}\/\S+$/.test(value)) throw Error("Invalid DOI");
      const res = await fetch("https://doi.org/" + encodeURI(value), {
        headers: { Accept: "application/x-bibtex" },
        signal: AbortSignal.timeout(12000),
      });
      const bib = await res.text();
      if (!res.ok || !bib.trim().startsWith("@") || bib.length > 50000) throw Error("Bibliography unavailable");
      return bib;
    }
    case "exportNote": {
      const target = projectRoot.explicit();
      if (!target || !entry.vault || !/[.](md|bib|tex|png|jpe?g)$/i.test(file))
        throw Error("Choose a vault note, bibliography, manuscript or figure and open a project");
      const source = await safe(root, file);
      const destination = await safe(await fs.realpath(target), basename(file), true);
      await confirm(
        "Copy this file into the simulation project?",
        source + "\n→ " + destination + "\nUse Hub > Choose extra inputs to review and publish.",
      );
      await fs.copyFile(source, destination, fs.constants.COPYFILE_EXCL);
      return destination;
    }
    case "experiment": {
      const base = projectRoot.explicit();
      if (!base) throw Error("Open a simulation project first");
      const project = parseProject(JSON.parse(await fs.readFile(join(base, ".kkss/project.json"), "utf8")));
      return project.studies.flatMap((s) => s.runs.map((run) => ({ study: s.name, project: project.id, run })));
    }
    case "profile": {
      if (q.profile) {
        settings(root, q.profile);
        await stateStore.update("studio.profiles." + digest(root), [
          q.profile,
          ...profiles(root).filter((p) => p.name !== q.profile!.name),
        ]);
      }
      return profiles(root);
    }
    case "git":
      await trust(root);
      if (!["init", "status", "stage", "unstage", "commit", "branch", "diff"].includes(file))
        throw Error("Invalid Git action");
      gitRoots.add(root);
      return projectGit(root, file as GitAction, value);
  }
  const p = q.profile ?? defaults;
  const { runtime, python, install, build } = settings(root, p);
  if (action === "task" && q.task) {
    const task = q.task;
    const driver = q.driverRoot ?? root;
    if (!roots().some((r) => r.path === driver)) throw Error("Unknown driver folder");
    const script = file ? await safe(driver, file) : "";
    if (script && driver !== root) await trust(driver);
    if (task === "Use build" && ["kratos.pythonPath", "kratos.installPath"].some((key) => stateStore.isManaged(key)))
      throw Error("Settings are managed");
    await trust(root);
    const steps = commands(root, p, task, script, value);
    if (task === "Use build")
      await confirm("Change global Kratos settings after verification?", python + "\n" + install);
    if (["PDF", "TeX", "DOCX", "HTML", "LaTeX"].includes(task))
      await confirm("Compile manuscript and replace generated output?", script);
    const recording = task === "Build and run" || task === "Run Python";
    const revision = recording && gitRoots.has(root) ? await projectGit(root, "status").catch(() => null) : null;
    const sourceHash = recording ? digest(await fs.readFile(script)) : undefined;
    let output = "";
    await runner.run(
      steps,
      (s) => {
        output = (output + s).slice(-200000);
        log(s);
      },
      task === "Check tools",
    );
    if (task === "Use build") {
      await stateStore.update("kratos.pythonPath", python);
      await stateStore.update("kratos.installPath", install);
    }
    if (recording) {
      const record = {
        date: new Date().toISOString(),
        profile: p.name,
        config: p.config,
        driver: script,
        sourceHash,
        python,
        applications: p.applications,
        install,
        revision: revision?.revision,
        dirty: revision ? !!revision.changes.length : undefined,
        output,
      };
      const folder = join(app.getPath("userData"), "studio-runs");
      await fs.mkdir(folder, { recursive: true });
      const report = join(folder, Date.now() + ".json");
      await writeFileAtomic(report, JSON.stringify(record, null, 2));
      log("\n" + report + "\n");
    }
    log("\n✓ " + task + "\n");
    return;
  }
  const key = action === "dap" || action === "debug" ? "debug" : root + "#" + file;
  if (action === "send" || action === "dap") {
    const channel = channels.get(key);
    if (!channel) throw Error("No running adapter");
    if (value === "stop") {
      channel.stop();
      channels.delete(key);
      send(key, "closed");
    } else channel.send(value);
    return;
  }
  if (action !== "debug" && action !== "lsp") throw Error("Invalid command");
  await trust(root);
  const debug = action === "debug",
    py = value === "python";
  const cmd = debug ? (py ? python : "lldb-dap") : py ? "pyright-langserver" : "clangd";
  const args = debug ? (py ? ["-m", "debugpy.adapter"] : []) : py ? ["--stdio"] : ["--compile-commands-dir=" + build];
  const program = debug ? (py ? await safe(root, file) : resolve(root, p.program)) : "";
  if (debug && !py && !p.program) throw Error("Set a debug executable in the profile");
  const launch = debug
    ? {
        program,
        cwd: py ? dirname(program) : root,
        args: strings(p.args),
        ...(py
          ? { python: [python], console: "internalConsole", justMyCode: false }
          : { disableASLR: false, initCommands: ["settings set target.disable-aslr false"] }),
      }
    : undefined;
  channels.get(key)?.stop();
  const channel = transport(
    cmd,
    args,
    root,
    (s) => send(key, s),
    log,
    () => {
      if (channels.get(key) === channel) {
        channels.delete(key);
        send(key, "closed");
      }
    },
    runtime,
  );
  channels.set(key, channel);
  return launch;
}
export function registerStudio() {
  ipcMain.handle("studio:request", (event, q: StudioRequest) => {
    if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame)
      throw Error("Invalid Studio sender");
    return request(q);
  });
}
export function studioTools(): AppTool[] {
  return [
    {
      name: "app__studio_selection",
      description: "Read only a source or diagnostic snapshot explicitly shared from Studio.",
      inputSchema: { type: "object", properties: {} },
      invoke: async () => {
        if (!selected) throw Error("No Studio selection shared");
        return { file: selected.file, text: selected.text };
      },
    },
    {
      name: "app__studio_build",
      description:
        "Request local review of Configure, Build or Test for the shared source root using its last saved profile. Results remain in Studio.",
      inputSchema: {
        type: "object",
        properties: { task: { type: "string", enum: ["Configure", "Build", "Test"] } },
        required: ["task"],
      },
      invoke: async (args) => {
        const selection = selected;
        if (!selection || !win || (args.task !== "Configure" && args.task !== "Build" && args.task !== "Test"))
          throw Error("Share a Studio source selection and choose a supported task");
        const profile = profiles(selection.root)[0];
        if (!profile) throw Error("Save a build profile in Studio first");
        await confirm("Run the requested development task?", selection.root + "\n" + profile.name + " · " + args.task);
        if (selection !== selected) throw Error("Selection changed");
        await request({ action: "task", root: selection.root, task: args.task, profile });
        return { completed: args.task };
      },
    },
    {
      name: "app__vault_search",
      description: "Search Markdown excerpts in the vault explicitly enabled for this session. Plain text searches note contents; metadata filters use the Studio index: tag:turbulence, status:unread, unread:true|false, property:key=value, alias:text, attachment:text, path:text (combine with free terms). Exclusions apply and revocation is checked before and after every query.",
      inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
      invoke: async (args) => {
        const root = allowed;
        if (
          !root ||
          (await fs.realpath(root)) !== root ||
          typeof args.query !== "string" ||
          !args.query.trim() ||
          args.query.startsWith(">")
        )
          throw Error("Enable vault search in Studio and supply a text query");
        const parsed = parseVaultQuery(args.query);
        if (!vaultQueryHasFilters(parsed)) {
          const result = await scan(root, args.query, false, true);
          if (allowed !== root) throw Error("Search permission revoked");
          return result.hits.slice(0, 30);
        }
        const result = await vaultIndexFor(root);
        if (allowed !== root || (await fs.realpath(root)) !== root) throw Error("Search permission revoked");
        const notes = filterVaultNotes(Object.values(result.index.notes), parsed);
        const term = parsed.text.toLowerCase();
        const hits: { file: string; line: number; text: string }[] = [];
        for (const note of notes) {
          if (hits.length >= 30) break;
          const file = await safe(root, note.file);
          const text = await fs.readFile(file, "utf8").catch(() => "");
          const lines = text.split(/\r?\n/);
          if (term) {
            for (let i = 0; i < lines.length && hits.length < 30; i++)
              if (lines[i].toLowerCase().includes(term)) hits.push({ file: note.file, line: i + 1, text: lines[i].trim().slice(0, 320) });
          } else {
            const first = lines.findIndex(line => line.trim().length > 0);
            hits.push({ file: note.file, line: Math.max(1, first + 1), text: (lines[Math.max(0, first)] ?? "").trim().slice(0, 320) });
          }
        }
        if (allowed !== root || (await fs.realpath(root)) !== root) throw Error("Search permission revoked");
        return hits;
      },
    },
    {
      name: "app__vault_note",
      description: "Propose a new Markdown note. Requires separate local review. Never overwrites.",
      inputSchema: {
        type: "object",
        properties: { file: { type: "string" }, text: { type: "string" } },
        required: ["file", "text"],
      },
      invoke: async (args) => {
        const root = allowed;
        if (
          !root ||
          typeof args.file !== "string" ||
          !args.file.endsWith(".md") ||
          typeof args.text !== "string" ||
          args.text.length > 4000
        )
          throw Error("Enable a vault and propose up to 4000 characters");
        await confirm("Save this proposed note?", root + "\n" + args.file + "\n\n" + args.text);
        if (allowed !== root || (await fs.realpath(root)) !== root) throw Error("Permission revoked");
        await fs.writeFile(await safe(root, args.file, true), args.text, { flag: "wx" });
        return args.file;
      },
    },
  ];
}
