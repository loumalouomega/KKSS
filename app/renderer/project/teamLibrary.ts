import { t } from "../../shared/i18n";
import type { ProjectAction, ProjectResult } from "../../main/services/projectActions";
import { iconButton, node, button, field } from "./widgets";

export type RunAction = (request: ProjectAction, done: (reply: ProjectResult) => void) => Promise<void>;

export function teamLibrary(run: RunAction, status: HTMLElement, connect: () => void) {
  const panel = node("section", "", "team-library");
  const version = field(t("Package version"), 14);
  version.value = "1.0.0";
  const runs = node("input"), extras = node("input");
  runs.type = extras.type = "checkbox";
  const review = node("div", "", "library-review");
  const discard = () => review.replaceChildren();
  runs.onchange = extras.onchange = version.oninput = discard;
  const restored = ({ destination }: ProjectResult) => {
    if (destination) status.textContent = t("Created {0}. Review the files, then use File ▸ Open Folder…", { 0: destination });
  };
  function details(result: ProjectResult, publishing: boolean) {
    const p = result.preview;
    if (!p) return;
    const files = node("details");
    const summary = t("{0} files · {1} MiB · {2} runs", { 0: p.files.length, 1: (p.bytes / 1048576).toFixed(2), 2: p.runs });
    files.append(node("summary", summary), node("pre", p.files.join("\n")));
    files.open = true;
    const submit = publishing
      ? iconButton("send", t("Publish reviewed project"), () => run({ kind: "share", digest: p.digest }, result => {
        show(result);
        status.textContent = t("Published {0}", { 0: result.published });
      }), "btn btn-primary")
      : iconButton("folderOpen", t("Restore to new folder"), () => run({ kind: "restore", file: p.file }, restored), "btn btn-primary");
    review.replaceChildren(node("strong", p.studies.join(" · ")), node("code", p.file), files,
      node("p", publishing ? t("Check every file for secrets and private data. Everyone in this folder can read the archive.")
        : t("Verify the digest with the author. Inspect scripts and settings before opening or running this project.")),
      submit, button(t("Cancel"), discard));
    review.scrollIntoView({ block: "nearest" });
  }
  function show(result: ProjectResult) {
    const { room, assets, simulations } = result;
    if (!assets) return;
    discard();
    const heading = node("div", "", "row");
    heading.append(node("h2", t("Team library")), iconButton("book", t("Connection guide"), () => run({ kind: "guide" }, () => {}), "btn-link"));
    panel.replaceChildren(heading);
    if (!room) {
      panel.append(node("p", t("Choose a shared folder in Team to exchange simulation projects and individual files.")),
        iconButton("teamUsers", t("Connect to Team"), connect, "btn btn-primary"));
      return;
    }
    const toolbar = node("div", "", "library-actions");
    const versionLabel = node("label", t("Package version"));
    versionLabel.append(version);
    const include = node("label", t("Include run history"));
    include.prepend(runs);
    const choose = node("label", t("Choose extra inputs"));
    choose.prepend(extras);
    toolbar.append(versionLabel, include, choose,
      iconButton("listChecks", t("Review current project"), () => {
        discard();
        void run({ kind: "prepare", version: version.value.trim(), runs: runs.checked, extras: extras.checked },
          reply => details(reply, true));
      }, "btn btn-primary"),
      iconButton("send", t("Publish to team"), () => run({ kind: "publish", version: version.value.trim() }, show)),
      iconButton("refresh", t("Refresh library"), () => run({ kind: "hub" }, show)));
    panel.append(node("code", room), node("p", t("Review a saved study project or publish one MDPA, STEP or STL file. Shared snapshots always start with an empty, paused queue.")), toolbar, review);
    for (const project of simulations ?? []) {
      const row = node("div", "", "library-row shared-asset");
      row.append(node("strong", project.name + " · v" + project.version), node("span", t("Simulation project")),
        node("code", "SHA-256 " + project.digest),
        iconButton("eye", t("Inspect project"), () => run({ kind: "inspect", file: project.file }, reply => details(reply, false))));
      panel.append(row);
    }
    for (const asset of assets) {
      const row = node("div", "", "library-row shared-asset");
      row.append(node("strong", asset.name + " · v" + asset.version), node("span", asset.format.toUpperCase()),
        node("code", "SHA-256 " + asset.digest),
        iconButton("download", t("Add to project"), () => run({ kind: "download", file: asset.file }, result => {
          status.textContent = t("Added {0}. Open it in Files.", { 0: result.installed });
        })));
      panel.append(row);
    }
    if (!assets.length && !simulations?.length) panel.append(node("p", t("No packages in this team folder yet.")));
  }
  return { panel, show, restored };
}
