import { MessageChannelMain, type WebContents } from "electron";
import { t } from "../../shared/i18n";
import { showQuickPick, type QuickPickItem } from "./quickPick";

/** A private reply port keeps a selection tied to the exact document that
 * supplied the rows. A reload, closed tab or slow viewer cannot block search. */
function inspect(view: WebContents) {
  const { port1, port2 } = new MessageChannelMain();
  const items = new Promise<QuickPickItem[]>((resolve) => {
    const timeout = setTimeout(() => resolve([]), 1200);
    port1.once("message", ({ data }) => {
      clearTimeout(timeout);
      resolve(data);
    });
    port1.start();
    view.postMessage("finder:inspect", null, [port2]);
  });
  return { view, items, port: port1 };
}

export function installCommandFinder(shell: WebContents, active: () => WebContents | undefined): void {
  let open = false;
  shell.ipc.on("finder:open", async () => {
    if (open) return;
    open = true;
    const viewer = active();
    const sources = [shell, ...(viewer ? [viewer] : [])].map(inspect);
    try {
      const lists = await Promise.all(sources.map((source) => source.items));
      const rows = lists.flatMap((list, source) => list.map((item, index) => ({ ...item, source, index })));
      if (!rows.length) return;
      const choice = await showQuickPick(rows, {
        filterable: true,
        locate: true,
        title: t("Locate a command"),
        filterPlaceholder: t("Search commands… Enter highlights the control without running it"),
      });
      if (!choice) return;
      const { view, port } = sources[choice.source];
      if (!view.isDestroyed() && (view === shell || view === active())) {
        view.focus();
        port.postMessage(choice.index);
      }
    } finally {
      sources.forEach(({ port }) => port.close());
      open = false;
    }
  });
}
