import type { ChatService } from "./chat/chatService";
import { listAssets, installAsset, publishAsset } from "./sharedAssets";
import { projectGit, type GitAction } from "./projectGit";
import { packages, installMesh } from "./projectHub";
import { readRoom, sendMessage, type TeamMessage } from "./teamRoom";
import { t } from "../../shared/i18n";
import { inside, inspectSimulation, listSimulations, prepareSimulation, restoreSimulation, starterProject, type SimulationPreview } from "./simulationLibrary";
import { realpath, writeFile } from "node:fs/promises";
import { relative, join, sep } from "node:path";

export type ProjectAction =
  | { kind: "session" | "chat" | "terminal" | "studio" | "guide" }
  | { kind: "hub" }
  | { kind: "starter"; id: string }
  | { kind: "prepare"; version: string; runs: boolean; extras: boolean }
  | { kind: "share"; digest: string }
  | { kind: "inspect"; file: string }
  | { kind: "restore"; file: string }
  | { kind: "publish"; version: string }
  | { kind: "download"; file: string }
  | { kind: "install"; id: string; divisions: number }
  | { kind: "git"; action: GitAction; value?: string }
  | { kind: "join" | "leave" | "read" }
  | { kind: "send"; author: string; body: string };

export interface ProjectResult {
  memory?: import("./outputCore").MemorySample;
  cpu?: number;
  session?: ReturnType<ChatService["sessionSummary"]>;
  simulations?: Awaited<ReturnType<typeof listSimulations>>;
  preview?: SimulationPreview;
  destination?: string;
  published?: string;
  assets?: Awaited<ReturnType<typeof listAssets>>;
  packages?: typeof packages;
  installed?: string;
  git?: Awaited<ReturnType<typeof projectGit>>;
  room?: string;
  messages?: TeamMessage[];
}

interface SimulationDialogs {
  examples: string;
  parent(): Promise<string | undefined>;
  extraFiles(): Promise<string[] | undefined>;
  materials(): string[];
}

export class ProjectActions {
  private review?: { version: string; runs: boolean; extras: string[]; generated: string; digest: string };
  private folder?: string;
  private active?: string;
  constructor(private root: () => string | undefined, private pick: () => Promise<string | undefined>,
    private chooseAsset?: (folder: string) => Promise<string | undefined>,
    private shell?: (kind: "session" | "chat" | "terminal" | "studio" | "guide") => ProjectResult,
    private dialogs?: SimulationDialogs) {}

  reset() { this.folder = this.active = undefined; this.review = undefined; }

  private async library(room?: string) {
    return { packages, room, assets: room ? await listAssets(room) : [], simulations: room ? await listSimulations(room) : [] };
  }

  async run(root: string, request: ProjectAction): Promise<ProjectResult> {
    if (!root || root !== this.root()) throw new Error("Project changed. Refresh first.");
    if (this.active !== root) { this.reset(); this.active = root; }
    switch (request.kind) {
      case "session": case "chat": case "terminal": case "studio": case "guide": return this.shell?.(request.kind) ?? {};
      case "hub": return this.library(this.folder);
      case "starter": case "restore": case "inspect": case "prepare": case "share": {
        const dialogs = this.dialogs, room = this.folder;
        if (!dialogs || (!room && request.kind !== "starter")) throw new Error(t("Join a team room first."));
        const current = () => {
          if (root !== this.root() || room !== this.folder || this.active !== root)
            throw new Error(t("Project or room changed."));
        };
        if (request.kind === "starter" || request.kind === "restore") {
          const picked = await dialogs.parent();
          if (!picked) return {};
          const parent = await realpath(picked);
          if (inside(await realpath(root), parent) || (room && inside(room, parent)))
            throw new Error(t("Choose a parent outside the current project and team folder."));
          const source = request.kind === "starter"
            ? { name: request.id, files: await starterProject(dialogs.examples, request.id) }
            : await inspectSimulation(room!, request.file);
          current();
          return { destination: await restoreSimulation(parent, source.name, source.files) };
        }
        if (request.kind === "inspect") return { preview: (await inspectSimulation(room!, request.file)).preview };
        if (request.kind === "prepare") {
          this.review = undefined;
          if (typeof request.runs !== "boolean" || typeof request.extras !== "boolean") throw new Error("Invalid options.");
          const picked = request.extras ? await dialogs.extraFiles() : [];
          if (!picked) return {};
          const extras = picked.map(file => relative(root, file).split(sep).join("/"));
          const generated = new Date().toISOString();
          const { preview } = await prepareSimulation(root, request.version, request.runs, extras, dialogs.materials(), generated);
          current();
          this.review = { version: request.version, runs: request.runs, extras, generated, digest: preview.digest };
          return { preview };
        }
        const reviewed = this.review;
        this.review = undefined;
        if (!reviewed || reviewed.digest !== request.digest) throw new Error(t("Review the project again before publishing."));
        const { bytes, preview } = await prepareSimulation(root, reviewed.version, reviewed.runs, reviewed.extras, dialogs.materials(), reviewed.generated);
        current();
        if (preview.digest !== reviewed.digest) throw new Error(t("The project changed. Review it again before publishing."));
        await writeFile(join(room!, preview.file), bytes, { flag: "wx" });
        return { ...await this.library(room), published: preview.file };
      }
      case "publish": {
        const room = this.folder;
        if (!room || !this.chooseAsset || typeof request.version !== "string") throw new Error("Join a team room first.");
        const picked = await this.chooseAsset(room);
        if (!picked) return {};
        if (root !== this.root() || room !== this.folder) throw new Error("Project or room changed.");
        await publishAsset(room, picked, request.version);
        return this.library(room);
      }
      case "download":
        if (!this.folder) throw new Error("Join a team room first.");
        return { installed: await installAsset(root, this.folder, request.file) };
      case "install": return { installed: (await installMesh(root, request.id, request.divisions)).file };
      case "git":
        if (!["status", "init", "stage", "unstage", "commit", "branch", "diff"].includes(request.action) ||
          (request.value !== undefined && typeof request.value !== "string")) throw new Error("Invalid Git request.");
        return { git: await projectGit(root, request.action, request.value) };
      case "join": {
        const picked = await this.pick();
        if (picked) {
          const folder = await realpath(picked);
          const project = await realpath(root);
          if (inside(project, folder) || inside(folder, project))
            throw new Error(t("Choose a shared chat folder outside the project."));
          if (root !== this.root() || root !== this.active) throw new Error("Project changed.");
          this.review = undefined;
          this.folder = folder;
        }
        break;
      }
      case "leave": this.review = undefined; this.folder = undefined; return {};
      case "send":
        if (!this.folder) throw new Error("Choose a shared chat folder first.");
        await sendMessage(this.folder, request.author, request.body);
        return {};
      case "read": break;
      default: throw new Error("Unknown project action.");
    }
    const room = this.folder;
    return room ? { room, messages: await readRoom(room) } : {};
  }
}
