import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * File-size ceiling (roadmap item 36): no module may grow past 2,000 lines
 * without an allow-list entry arguing why it must. The three incumbents are
 * listed at their current sizes — growing any of them fails here, so new
 * mass has to land in a new module or an explicit, reviewed bump of the
 * number. Counted by lines, like `wc -l`.
 */
const CEILING = 2000;
const ALLOWLIST: Record<string, number> = {
  // A 1:1 port of cad's provider.ts: shrinks only by roadmap-36 seams
  // (5,317 when pinned; every handler/flow seam has since been extracted).
  // +333 reviewed for the cad 4.2–4.4 host ports (named poses/joints,
  // sketch trim/extend, size-map/recommended-size, B-rep refit, interfaces,
  // small features, pose sweep/joint sweeps, scene-format comparability and
  // the Part delete confirmation hook) — message-for-message handlers.
  // +28 reviewed for cad 4.9.x's Variables-panel sweep handlers (loop extracted
  // to services/cadVariableSweep.ts; the cancellation set and message wiring stay).
  // +2 reviewed for the "Ribbon Commands" setting (its key and its viewerDefaults field).
  // +14 reviewed for cad's "Check the layers fit" message wiring (logic in cadWallFit.ts).
  // +9 for the CAD 4.10 Repair panel dispatch.
  "app/main/cadHost.ts": 3983,
  // The workflow service hub (queue, previews, reviews over the store).
  // 4091 at the pin; +36 reviewed for the Batch B intent/materials wiring
  // (attach/import/queue intent capture, materials_list delegate, archive
  // library carriage) after extracting materialsList/checklistForStudy;
  // +11 reviewed for the limit-sample frame seam (deps + study_open `sample`
  // schema/dispatch) after extracting the resolver to sampleOpen.ts.
  // +18 reviewed for the conservation-balance study_limits_set schema fields.
  // +154 reviewed for the stable CAD Part-identity region carry-over (auxiliary
  // references, non-MDPA mesh listings, previewQueuePlan prediction and the
  // interactive delete-guard lookup) plus the updated tool descriptions.
  // +7 reviewed for the app__study_preflight registration (logic lives in
  // preflight.ts / preflightMesh.ts); +9 for app__run_diagnose (logic in solverDiagnosis.ts); +40 for app__queue_derived_retry_preview (derived-study diff preview).
  // +28 reviewed for the written-prediction tool and method and the plan preview's
  // pre-solve check and time estimate (logic in prediction.ts and planAdvice.ts); +5 for
  // app__study_check_the_checks (logic in plantedMistakes.ts) and +5 for app__study_region_summary; +30 for the doubled-loads preview and check (logic in knownEffect.ts);
  // +31 for app__run_check (logic in loadBalance.ts);
  // +6 for the advised() wrapper on the other plan previews; +7 for app__study_map (logic in studyMap.ts); the difference preview and
  // explanation (logic in differenceBreakdown.ts); app__tutorial_progress (tutorialProgress.ts); the turned copy and its check (turnedCopy.ts); the bundle export (verificationBundle.ts); the study shaft setter; reading results for sensor placement (sensorPlacement.ts).
  "app/main/services/workflows/service.ts": 4876,
  // Reviewed: the reply-loop retry (logic in repetition.ts) added 15 lines, turn
  // undo (logic in turnUndo.ts) 32.
  "app/main/services/chat/chatService.ts": 2056,
  // The app orchestrator: tabs, screens, panels, quit.
  "app/main/index.ts": 3236,
};
/** Generated files (the TikZ icon pipeline output). */
const GENERATED = new Set(["app/renderer/shell/shellIcons.ts"]);

function* walk(dir: string): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts")) yield full;
  }
}

describe("module size ceiling", () => {
  it("keeps every app module at or under the ceiling (or its allow-listed size)", () => {
    const offenders: string[] = [];
    for (const file of walk(path.join(root, "app"))) {
      const rel = path.relative(root, file).split(path.sep).join("/");
      if (GENERATED.has(rel)) continue;
      const text = fs.readFileSync(file, "utf8");
      const lines = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
      const limit = ALLOWLIST[rel] ?? CEILING;
      if (lines > limit) offenders.push(`${rel}: ${lines} lines > ${limit}`);
    }
    expect(offenders, offenders.join("\n")).toEqual([]);
  });

  it("allow-list entries still exist (no stale exemptions)", () => {
    for (const rel of Object.keys(ALLOWLIST)) {
      expect(fs.existsSync(path.join(root, rel)), `${rel} is allow-listed but gone`).toBe(true);
    }
  });
});
