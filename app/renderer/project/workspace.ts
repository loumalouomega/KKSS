import { teamLibrary } from "./teamLibrary";
import { t } from "../../shared/i18n";
import type { ProjectAction, ProjectResult } from "../../main/services/projectActions";
import type { GitAction } from "../../main/services/projectGit";

import { gallery } from "./gallery";
import { iconButton, node, button, field } from "./widgets";
import { glyph, type KkssGlyphId } from "../glyphs";

export function setupWorkspace(action: (root: string, request: ProjectAction) => Promise<ProjectResult>, expand: (value: boolean) => void,
  onVisible: (handler: (visible: boolean) => void) => void) {
  let visible = true;
  onVisible(value => { visible = value; });
  const nav = document.getElementById("sections")!;
  const workspace = document.getElementById("workspace")!;
  const files = document.getElementById("files")!;
  let current = "";
  let stop = () => {};
  return (root = "") => {
    if (root === current) return;
    current = root;
    stop();
    document.querySelector("h1")!.textContent = t("Project");
    document.body.classList.remove("gallery-open");
    expand(false);
    workspace.removeAttribute("aria-busy");
    nav.replaceChildren();
    workspace.replaceChildren();
    workspace.hidden = nav.hidden = true;
    files.hidden = false;
    if (!root) return;
    nav.hidden = false;
    const status = node("div");
    status.setAttribute("role", "status");
    status.onclick = () => { status.textContent = ""; };
    let active = true;
    let busy = false;
    let section = 0;
    let generation = 0;
    let reading = false;
    async function run(req: ProjectAction, done: (reply: ProjectResult) => void) {
      if (busy || !active) return;
      workspace.setAttribute("aria-busy", "true");
      busy = true;
      generation++;
      status.textContent = "";
      try {
        const reply = await action(root, req);
        if (active) done(reply);
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : String(error);
      } finally { busy = false; if (active) workspace.removeAttribute("aria-busy"); }
    }

    const library = teamLibrary(run, status, () => tabs[3].click());
    const { page: hub, show, search } = gallery((id, divisions) =>
      run({ kind: "install", id, divisions }, result => {
        status.textContent = t("Added {0}. Open it in Files.", { 0: result.installed });
      }), library.panel, id => run({ kind: "starter", id }, library.restored));
    function loadHub() {
      void run({ kind: "hub" }, reply => {
        library.show(reply);
        show(reply.packages ?? []);
      });
    }

    let gitBranch = "";
    const git = node("div", "", "workspace-group");
    const commit = field(t("Commit message"), 500);
    const branch = field(t("New branch name"), 100);
    const controls = node("div", "", "workspace-group");
    function gitAction(action: GitAction, value?: string) {
      void run({ kind: "git", action, value }, ({ git: data }) => {
        if (action === "commit") commit.value = "";
        if (action === "branch") branch.value = "";
        controls.replaceChildren();
        gitBranch = data?.branch ?? "";
        if (!data) {
          controls.append(button(t("Initialize Git here"), () => gitAction("init")));
          return;
        }
        const branchLine = node("div", "", "row");
        const branchName = node("strong");
        branchName.innerHTML = glyph("sourceBranch");
        branchName.append(" " + data.branch);
        branchLine.append(branchName, iconButton("refresh", t("Refresh Git"), () => gitAction("status"), "btn-link"));
        controls.append(branchLine);
        if (data.upstream) controls.append(node("span", t("{0} · {1} ahead · {2} behind (local refs)", {
          0: data.upstream.name, 1: data.upstream.ahead, 2: data.upstream.behind,
        }), "hint"));
        if (data.revision) controls.append(iconButton("messageSquare", t("Draft team review"), () => {
          const note = t("Please review {0} at {1}.", { 0: data.branch, 1: data.revision });
          if (body.value.length + note.length + 1 > body.maxLength) {
            status.textContent = t("Shorten the team draft first.");
            return;
          }
          body.value = [body.value, note].filter(Boolean).join("\n");
          tabs[3].click();
          if (join.hidden) body.focus();
        }));
        if (data.stagedDiff) controls.append(node("strong", t("Staged changes")), node("pre", data.stagedDiff));
        if (data.diff) controls.append(node("strong", t("Unstaged changes")), node("pre", data.diff));
        if (!data.changes.length) controls.append(node("span", t("Working tree clean"), "hint"));
        const staged = data.changes.filter(c => ![" ", "?"].includes(c.code[0]));
        const unstaged = data.changes.filter(c => c.code[1] !== " ");
        for (const group of [staged, unstaged]) {
          if (!group.length) continue;
          const inIndex = group === staged;
          const label = inIndex ? t("Staged changes") : t("Unstaged changes");
          controls.append(node("strong", label + " · " + group.length, "git-heading"));
          for (const { code, file } of group) {
            const row = node("div", "", "row");
            row.append(node("span", code[inIndex ? 0 : 1], "git-code"), node("span", file, "git-path"));
            if (code !== "??") row.append(button(t("Diff"), () => gitAction("diff", file), "btn-link"));
            row.append(inIndex ? button(t("Unstage"), () => gitAction("unstage", file), "btn-link")
              : button(t("Stage"), () => gitAction("stage", file), "btn-link"));
            controls.append(row);
          }
        }
        const commitButton = iconButton("commit", t("Commit staged changes"), () => gitAction("commit", commit.value), "btn btn-primary");
        commitButton.disabled = !staged.length;
        controls.append(commit, commitButton,
          branch, iconButton("sourceBranch", t("Create and switch"), () => gitAction("branch", branch.value)), node("strong", t("Recent commits")), node("pre", data.history));
      });
    }
    git.append(node("strong", root), node("span", t("Only use Git in trusted folders. Hooks and filters can run local programs."), "hint"), controls);
    controls.append(iconButton("sourceBranch", t("Open Git for this folder"), () => gitAction("status")));

    const team = node("div", "", "workspace-group");
    const author = field(t("Display name"), 60);
    const body = node("textarea", "", "field");
    body.rows = 3; body.maxLength = 2000;
    body.placeholder = t("Message teammates");
    body.setAttribute("aria-label", body.placeholder);
    const log = node("div", "", "thread");
    log.setAttribute("role", "log");
    const roomName = node("strong");
    const join = iconButton("folderOpen", t("Choose a shared chat folder"), () => run({ kind: "join" }, updateRoom));
    const compose = node("div", "", "workspace-group");
    const send = iconButton("send", t("Send to team"), () => {
      const draft = body.value;
      void run({ kind: "send", author: author.value, body: draft }, () => {
        if (body.value === draft) body.value = "";
        body.focus();
        setTimeout(poll, 0);
      });
    }, "btn btn-primary");
    compose.append(roomName, log, author, body, send, button(t("Leave room"), () => run({ kind: "leave" }, updateRoom)));
    team.append(node("span", t("Choose the same synced folder outside the project. Messages are plain text. Anyone with folder access can read them or use any name. AI chat stays separate."), "hint"), join, iconButton("book", t("Connection guide"), () => run({ kind: "guide" }, () => {}), "btn-link"));
    let last = "";
    function updateRoom({ room, messages }: ProjectResult) {
      if (!room) {
        if (join.hidden) body.value = "";
        compose.remove(); join.hidden = false; last = "";
        log.replaceChildren(); roomName.textContent = "";
        return;
      }
      join.hidden = true;
      if (!compose.parentElement) team.append(compose);
      roomName.textContent = room;
      const key = JSON.stringify(messages);
      if (key === last) return;
      const follow = !last || log.scrollHeight - log.clientHeight - log.scrollTop < 24;
      last = key;
      log.replaceChildren();
      for (const m of messages ?? []) {
        const line = node("p", "", "message");
        line.append(node("strong", m.author + " · " + new Date(m.time).toLocaleString()), m.body);
        log.append(line);
      }
      if (follow) log.scrollTop = log.scrollHeight;
    }
    // A slow sync provider must not swallow a Send or Leave click.
    async function poll() {
      if (!active || busy || reading || section !== 3) return;
      const before = generation;
      reading = true;
      try {
        const reply = await action(root, { kind: "read" });
        if (active && before === generation) updateRoom(reply);
      } catch (error) {
        if (before === generation && section === 3) status.textContent = String(error);
      } finally { reading = false; }
    }
    const session = node("div", "", "session-summary");
    let lastSession = "";
    async function refreshSession() {
      if (!active || section !== 4 || reading) return;
      reading = true;
      try {
        const { session: summary, memory, cpu } = await action(root, { kind: "session" });
        if (!active || !summary || section !== 4) return;
        const key = JSON.stringify([summary, gitBranch, memory, cpu]);
        if (key === lastSession) return;
        lastSession = key;
        session.replaceChildren();
        const row = (name: string, value: string) => {
          const line = node("div", "", "session-row");
          line.append(node("span", name), node("span", value)); session.append(line);
        };
        const meter = (name: string, n: number, total: number) => {
          if (!total) return;
          row(name, (n/total*100).toFixed(1) + "%");
          const bar = node("progress");
          bar.max = total; bar.value = n; bar.setAttribute("aria-label", name);
          session.append(bar);
        };
        row(t("Project"), root.split(/[\\/]/).pop() || root);
        if (gitBranch) row(t("Branch"), gitBranch);
        row(t("Provider"), summary.provider);
        row(t("Model"), summary.model);
        row(t("Agent"), summary.busy ? t("Running") : t("Idle"));
        const u = summary.usage;
        session.append(node("strong", t("Conversation usage")));
        if (u) {
          if (u.contextWindow) meter(t("Context"), u.lastInput, u.contextWindow);
          meter(t("Prompt cache"), u.cacheRead, u.input + u.cacheRead + u.cacheWrite);
          row(t("Input tokens"), (u.input + u.cacheRead + u.cacheWrite).toLocaleString());
          row(t("Output tokens"), u.output.toLocaleString());
          if (u.costUsd !== undefined) row(t("Estimated cost"), "$" + u.costUsd.toFixed(4));
          const metrics = u.metrics;
          if (metrics && metrics.turns > 0) {
            row(t("Turns"), metrics.turns.toLocaleString());
            row(t("Last turn latency"), metrics.lastLatencyMs === null ? t("unavailable") : `${Math.round(metrics.lastLatencyMs)} ms`);
            row(t("Median turn latency"), metrics.medianLatencyMs === null ? t("unavailable") : `${Math.round(metrics.medianLatencyMs)} ms`);
            row(t("Tool time"), `${Math.round(metrics.totalToolMs)} ms`);
            if (metrics.models.length > 1) row(t("Models"), metrics.models.map(model => `${model.provider} · ${model.model || "default"} (${model.turns})`).join(", "));
          }
          const quota = u.quota ?? summary.quota;
          if (quota) row(t("Provider quota"), quota.available
            ? quota.windows.map(window => `${window.name} ${[
                window.remaining !== undefined ? (window.limit !== undefined ? `${window.remaining}/${window.limit}` : `${window.remaining}`) : "",
                window.resetAt !== undefined ? new Date(window.resetAt).toLocaleTimeString() : "",
              ].filter(Boolean).join(" ")}`).join("; ")
            : t("unavailable (provider did not report)"));
        } else {
          session.append(node("span", t("No reported usage yet."), "hint"));
          if (summary.quota) row(t("Provider quota"), t("unavailable (provider did not report)"));
        }
        const ready = summary.servers.filter(s => s.state === "ready").length;
        session.append(node("strong", "MCP · " + ready + " / " + summary.servers.length));
        if (!summary.servers.length) session.append(node("span", t("No servers started."), "hint"));
        for (const server of summary.servers) row(server.name, server.state + (server.toolCount ? " · " + server.toolCount : ""));
        if (memory) {
          const gb = (bytes: number) => (bytes / 1024 ** 3).toFixed(2) + " GB";
          session.append(node("strong", t("Resources")));
          row(t("KKSS memory"), gb(memory.appBytes));
          if (cpu !== undefined) row("KKSS CPU", cpu.toFixed(1) + "%");
          meter(t("System memory"), memory.usedBytes, memory.totalBytes);
          row(t("In use"), gb(memory.usedBytes) + " / " + gb(memory.totalBytes));
        }
      } catch (error) {
        if (section === 4) status.textContent = String(error);
      } finally { reading = false; }
    }
    const timer = setInterval(() => {
      if (!visible) return;
      if (join.hidden) void poll();
      void refreshSession();
    }, 3000);
    const names = [t("Files"), t("Hub"), "Git", t("Team"), t("Session")];
    const icons: KkssGlyphId[] = ["folder", "cube", "sourceBranch", "teamUsers", "sessionPie"];
    function railButton(name: string, icon: KkssGlyphId, onClick: () => void) {
      const b = button("", onClick, "rail-button");
      b.title = name; b.setAttribute("aria-label", name);
      b.innerHTML = glyph(icon, "lg");
      return b;
    }
    const tabs = names.map((name, i) => railButton(name, icons[i], () => {
      if (busy && i !== 0) return;
      section = i;
      document.querySelector("h1")!.textContent = i ? name : t("Project");
      document.body.classList.toggle("gallery-open", i === 1);
      document.getElementById("material-import")!.hidden = i !== 0;
      document.getElementById("refresh")!.hidden = i !== 0;
      expand(i === 1);
      tabs.forEach((b, j) => b.setAttribute("aria-pressed", String(i === j)));
      workspace.hidden = i === 0;
      files.hidden = i !== 0;
      status.textContent = "";
      workspace.replaceChildren(status);
      if (i) workspace.append([hub, git, team, session][i - 1]);
      document.querySelector("main")!.scrollTop = 0;
      if (i === 1) loadHub();
      if (i === 3) void poll();
      if (i === 4) void refreshSession();
    }));
    const shortcut = (e: KeyboardEvent) => {
      if (section !== 1) return;
      if (e.key === "/" && e.target !== search) { e.preventDefault(); search.focus(); }
      if (e.key === "Escape") { e.stopImmediatePropagation(); tabs[0].click(); }
    };
    document.addEventListener("keydown", shortcut, true);
    stop = () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("keydown", shortcut, true);
      document.getElementById("material-import")!.hidden = false;
      document.getElementById("refresh")!.hidden = false;
    };
    tabs[0].setAttribute("aria-pressed", "true");
    const launch = (kind: "chat" | "terminal" | "studio") => {
      if (section === 1) tabs[0].click();
      void run({ kind }, () => {});
    };
    nav.append(...tabs, railButton(t("Code and research"), "providerOpencode", () => launch("studio")), railButton(t("AI assistant"), "messageSquare", () => launch("chat")),
      railButton(t("Terminal"), "terminal", () => launch("terminal")));
  };
}
