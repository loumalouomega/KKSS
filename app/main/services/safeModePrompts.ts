/** The two startup dialogs of safe mode (the record itself is safeModeCore.ts). */
import { app, dialog } from "electron";
import { t } from "../../shared/i18n";
import { beginStart, markStarted, FAILED_STARTS_BEFORE_OFFER, SAFE_MODE_FLAG, type StartRecordIo } from "./safeModeCore";

/** Returns true when the app is relaunching into safe mode and must stop starting. */
export function announceSafeMode(safeMode: boolean, startRecord: StartRecordIo): boolean {
  if (process.env.KKSS_E2E) return false;
  if (safeMode) {
    dialog.showMessageBoxSync({
      type: "info",
      title: "KKSS",
      message: t("KKSS is in safe mode."),
      detail: t("Default settings, no restored tabs and no extra tool servers. Anything you change now is not kept. Start KKSS normally to get your settings back."),
      buttons: ["OK"],
    });
    return false;
  }
  const failed = beginStart(startRecord);
  if (failed < FAILED_STARTS_BEFORE_OFFER) return false;
  const choice = dialog.showMessageBoxSync({
    type: "warning",
    title: "KKSS",
    message: t("KKSS did not finish starting the last {0} times.", { 0: String(failed) }),
    detail: t("Safe mode starts with default settings, no restored tabs and no extra tool servers. Your normal settings are not changed."),
    buttons: [t("Start in safe mode"), t("Start normally")],
    defaultId: 0,
    cancelId: 1,
  });
  if (choice !== 0) return false;
  markStarted(startRecord);
  app.relaunch({ args: [...process.argv.slice(1), SAFE_MODE_FLAG] });
  app.exit(0);
  return true;
}
