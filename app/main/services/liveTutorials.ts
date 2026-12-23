import { dialog, net } from "electron";
import * as fs from "node:fs/promises";
import { t } from "../../shared/i18n";
import type { AppTool } from "./chat/appTools";
import { showOpenDialog } from "./dialogs";
import { toast } from "./notifications";
import { projectRoot } from "./projectRoot";
import { showQuickPick } from "./quickPick";
import { filterByTerms } from "../../shared/termFilter";
import { tutorialTags } from "./tutorialTags";
import { compareCantilever, downloadTutorial, tutorials, type Tutorial } from "./tutorialDownload";

const size = (bytes: number) => Math.ceil(bytes / 1024) + " KiB";

async function fetchCase(item: Tutorial) {
  const [parent] =
    (await showOpenDialog({
      title: t("Choose a folder for the example"),
      canSelectFolders: true,
    })) ?? [];
  if (!parent) return;
  const { response } = await dialog.showMessageBox({
    type: "question",
    buttons: [t("Download"), t("Cancel")],
    defaultId: 1,
    cancelId: 1,
    message: t("Download {0} from KKSS-Examples?", { 0: item.title }),
    detail: t(
      "Allow network access to raw.githubusercontent.com for the catalog and {0} of files? A new folder named {1} will be created in {2}. Nothing will open or run automatically.",
      { 0: size(item.bytes), 1: item.id, 2: parent },
    ),
  });
  if (response !== 0) return;
  toast("info", t("Downloading {0}…", { 0: item.title }));
  return downloadTutorial(item.id, parent, (url, signal) =>
    net.fetch(url, { signal, redirect: "error", credentials: "omit" }),
  );
}

export async function browseTutorials(open: (file: string) => Promise<unknown>) {
  try {
    const choice = await showQuickPick(
      tutorials.map((item) => ({
        label: item.title,
        description: [item.family, size(item.bytes), ...tutorialTags(item.id)].join(" · "),
        item,
      })),
      { title: t("Download a tutorial…"), filterable: true, termFilter: true, filterPlaceholder: t("e.g. transient, shell, pressure load") },
    );
    if (!choice) return;
    const result = await fetchCase(choice.item);
    if (!result) return;
    const { target, mesh, report, native } = result;
    const baseline = report.scope
      ? [report.scope, JSON.stringify(report.observations)].join("\n")
      : JSON.stringify(report.checks, null, 2);
    const { response } = await dialog.showMessageBox({
      type: "info",
      message: choice.label,
      defaultId: 1,
      cancelId: 1,
      buttons: [native ? t("Set project root and open mesh") : t("Open mesh"), t("Done")],
      detail: [
        target,
        native ? t("This project includes a local JavaScript problemtype. Review it before opening.") : "",
        t(
          "1. Read README.md and check the Kratos requirements.\n2. Open the mesh, review the saved case and run it.\n3. Compare the final results with verification.json.",
        ),
        choice.item.id === "structural"
          ? t("Use Help ▸ Examples ▸ Check cantilever result… on the final VTK frame.")
          : "",
        t("Recorded results"),
        baseline.slice(0, 650),
      ]
        .filter(Boolean)
        .join("\n\n"),
    });
    if (response === 0) {
      if (native) projectRoot.set(target);
      await open(mesh);
    }
  } catch (error) {
    toast("error", t("Could not open the example: {0}", { 0: (error as Error).message }));
  }
}

export async function checkCantilever() {
  const [file] =
    (await showOpenDialog({
      title: t("Choose the structural cantilever’s final VTK frame"),
      filters: [{ name: "VTK", extensions: ["vtk"] }],
    })) ?? [];
  if (!file) return;
  try {
    if ((await fs.stat(file)).size > 16 * 1024 * 1024) throw Error("VTK > 16 MiB");
    const result = compareCantilever(await fs.readFile(file, "utf8"));
    await dialog.showMessageBox({
      type: result.passed ? "info" : "warning",
      message: result.passed ? t("Within tolerance") : t("Outside tolerance"),
      detail: t(
        "Maximum |Uz| = {0} mm\nRecorded = {1} mm\nBeam reference = {2} mm\nRelative error = {3}% (limit {4}%)",
        {
          0: result.measured.toPrecision(7),
          1: result.baseline,
          2: result.reference,
          3: (100 * result.error).toFixed(2),
          4: result.maximum * 100,
        },
      ),
    });
  } catch (error) {
    toast("error", t("Could not open the example: {0}", { 0: (error as Error).message }));
  }
}

export const tutorialTools: AppTool[] = [
  {
    name: "app__tutorial_list",
    description:
      "List the local catalog of downloadable KKSS tutorials with their tags, without network access. filter takes comma-separated terms (physics, analysis, element, load or material, e.g. 'transient, shell, pressure load') that must all match; when nothing matches it names the term that removed the last one. Cases without case files carry only their family.",
    inputSchema: { type: "object", properties: { filter: { type: "string" } }, additionalProperties: false },
    invoke: async ({ filter }) => {
      const rows = tutorials.map((item) => ({ ...item, tags: tutorialTags(item.id) }));
      if (typeof filter !== "string" || !filter.trim()) return rows;
      const result = filterByTerms(rows, filter, (r) => `${r.title} ${r.family} ${r.tags.join(" · ")}`);
      return result.items.length ? result.items : { matches: [], nothingLeftAfter: result.emptiedBy };
    },
  },
  {
    name: "app__tutorial_fetch",
    description:
      "Ask the user for a destination and network permission to download a verified KKSS tutorial. Never opens, runs or replaces files.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
      additionalProperties: false,
    },
    invoke: async ({ id }) => {
      const item = tutorials.find((c) => c.id === id);
      if (!item) throw Error("Unknown tutorial id");
      const result = await fetchCase(item);
      return result
        ? { folder: result.target, mesh: result.mesh, requiresProjectRoot: result.native }
        : { cancelled: true };
    },
  },
];
