# AGENTS.md

Project memory for KKSS (Keep Kratos Simple Stupid) — an Electron desktop app
for pre- and post-processing Kratos Multiphysics simulations, built on two
VS Code extensions embedded as git submodules (`cad/` = CAD-Preview, `mesh/` =
VSCode-MDPA-Preview) and a shared KKSS-Problemtypes submodule, with KKSS integration changes committed on their
designated downstream branches.

## Problemtypes

Edit shared sources in `problemtypes/`. Only KKSS pins Problemtypes. CAD imports its sibling directly. Run `npm run mesh:stage` to compose the generated `mesh-host/` workspace. Keep `mesh/` standalone. Run `npm run problemtypes:check`, the shared tests, the CAD simulation scenario in `tools/e2e/project-materials.mjs` and `tools/tutorials/cadHandoff.mjs` for handoff changes.

## Commands

```bash
npm ci && npm run submodules:install   # first-time setup
npm run build          # submodule bundles → app bundles → HTML gen → theme guard
bash tools/verify-wasm.sh # Linux x64, rustup, rebuild and compare all three pinned WASM cores
node tools/check-wasm.mjs # validate staged cores after the build, also checked by packaged.mjs
npm run build:app      # app only (skip submodule rebuild)
npm run watch          # rebuild app bundles on change
npm run typecheck      # tsc --noEmit (esbuild owns ALL emit — never tsc-emit)
npm test               # vitest glue tests in test/ (submodules run their own suites)
npm run smoke          # quick viewer/Home checks
npm run e2e            # full Electron acceptance (Linux: xvfb-run -a npm run e2e)
npm start              # full build + launch
npm run dist           # package installers into release/
npm run docker:build   # build the streamed-desktop web image (docker compose build)
npm run docker:up      # serve the app to a browser at http://localhost:6080/
npm run docker:up:ghcr # same, from the published image (no checkout/build needed)
npm run dist:dir       # package to release/linux-unpacked (what the image ships)
npm run check:packaging # verify native associations match CAD/mesh routing tables
npm run flatpak:probe   # inspect Flatpak feasibility without publishing an artifact
npm run build:icons    # TikZ → SVG/PNG icons (needs pdflatex + pdftocairo)
npm run mesh:track   # after a build: mesh fixed CAD examples and report what moved (--update records a new baseline after a reviewed engine change)
npm run bench:vault-index # 50,000-note multilingual vault cold/cache/incremental/query benchmark
npm run docs:screenshots  # regenerate doc screenshots from the live app (see below)
npm run examples:export -- --out ../KKSS-Examples  # refresh the standalone examples repo (--check validates)
npm run docs:dev / docs:build  # VitePress site in doc/ (first: npm ci --prefix doc)
```

Headless/CI gotchas: launch Electron with `env -u ELECTRON_RUN_AS_NODE` (that
variable is set in some dev environments and turns the binary into plain
Node), plus `--no-sandbox --enable-unsafe-swiftshader` under xvfb.

## Live tutorials

Keep the offline list and index digest pinned together with `node tools/tutorials/pinCatalog.mjs ../KKSS-Examples` after reviewing the committed export. Preserve the separate native folder and network confirmations for assistant downloads. Never open a tutorial as a download side effect. Keep one offline preview per case (see `tools/tutorials/previewShots.mjs`). Exercise `test/tutorialDownload.test.ts` and the `--tutorial-picker-only` screenshot scenario.

## Three-mesh verification

Keep the end-loaded beam separate from the pressure-loaded structural tutorial. The tutorial stdio bridge must reap its server before the MCP SDK’s two-second shutdown deadline, or inherited stderr can keep generation running after the final solve. Publish complete families only. Keep the six verification records in KKSS and the payloads and ZIPs under `KKSS-Examples/benchmarks/`, outside the exporter’s pruned directories. The solver produces the evidence, and missing reactions or boundary triangles must remain indeterminate. The signed heat-flux check integrates tetrahedral gradients. Keep its normal-reversal test in the solver-free verifier suite. These changes concern the tutorial pipeline and require no new assistant tool.

## Keep docs in sync

**Every time you change code in this repo, check whether `doc/`, `README.md`, and
this file need updating too — and update them if they do.** Treat doc drift as part
of the change, not a follow-up. Concretely:
- New/changed IPC channels, shim surface, or protocol handling (`app/main/ipc.ts`,
  `vscodeShim.ts`, `cadHost.ts`, `mesh/meshHost.ts`, preloads) → update
  `doc/guide/development.md`'s architecture section.
- New/changed file-format routing (`app/main/router.ts`) → update
  `doc/guide/file-formats.md` and the format tables in `README.md` /
  `doc/index.md` / `doc/guide/getting-started.md`.
- New/changed module, exported function, or architectural decision → update
  `doc/guide/development.md` and, for non-negotiable invariants or non-obvious
  gotchas, this file.
- New/changed toolbar buttons, menu items, or UI flows → update
  `doc/guide/getting-started.md`'s mode/shortcut tables — and re-run
  `npm run docs:screenshots` so the images match the UI.
If a change is purely internal refactoring with no observable behavior or API
difference, docs don't need to move — use judgment, but default to checking.

**Cite a `doc/roadmap.md` item by its name, never by its number**, in code comments,
tests, workflows and other docs: that file renumbers whenever an item closes, so a
number is only meaningful inside it. Mesh roadmap numbers are stable (that file never
renumbers) and may be cited as "mesh item N"; CAD roadmap items are cited by title.

## Keep CHANGELOG.md in sync

**Every version bump (`chore: bump version to X.Y.Z` in `package.json` /
`package-lock.json`, immediately followed by a `vX.Y.Z` tag) must add a
matching entry to `CHANGELOG.md` in the same change** — don't leave it for a
follow-up. Format (Keep a Changelog style, newest first):
- A `## [X.Y.Z] - YYYY-MM-DD` heading (use the tag's date; UTC) with bullet
  points summarizing the notable commits since the previous tag — feature
  work and user-facing fixes, not every `chore:`/merge commit. If the release
  is a version bump only with no functional change, say so in one line (see
  the 1.0.1 entry for the pattern).
- A compare-link reference at the bottom:
  `[X.Y.Z]: https://github.com/loumalouomega/KKSS/compare/vPREV...vX.Y.Z`.
`git log vPREV..HEAD --oneline` (or `gh release view vX.Y.Z` once the release
exists) is the source of truth for what changed — don't guess.

## Every UI change: check that it looks good and is easy to use

Required for every new feature or change that touches the UI, before calling it done. Passing tests is not enough: **open the result in the real app and look at it** (`tools/e2eShared.mjs` launches it; `npm run docs:screenshots` captures it), next to what was there before. Fix what fails; if something has to stay, say so in the report. Both viewers carry the same rule in their own `AGENTS.md`.

- **Clear first.** The everyday action is obvious and everything else is one step away. A bar, menu or panel that grows gets grouping or a fold, not one more button in the row.
- **One look.** Spacing, alignment, type size, corner radius, icon style and line weight match the neighbours. Reuse the tokens and patterns in `app/renderer/theme/`; do not invent a second style for the same thing. No control may show the browser's default white or grey. A style that only KKSS needs over a viewer goes in `cad-overrides.css` or `mesh-overrides.css`; a defect the extension also shows is fixed in the submodule.
- **Readable in every theme.** Check dark, light and high contrast. Colour never carries the meaning alone.
- **Plain words.** Labels say what the user gets, short and consistent with the other labels, with a tooltip where that is not enough. Check the Spanish text too.
- **Always an answer.** Every action shows its state: active, disabled and why, busy, done, failed and what to do next. Empty panels say what to do first.
- **Forgiving.** Sensible defaults, undo or a warning before anything is lost, and no layout that jumps under the pointer.
- **Reachable.** Works by keyboard with visible focus and an accessible name, and in a narrow window without clipping or overlap.
- **Show it.** Include before and after screenshots when reporting the change.

## Keep chat features in sync

**Every time a new feature is added to the app, update the AI chat sidebar so
the assistant can see and use it — part of the same change, not a follow-up.**
Concretely:
- New viewer/file capability (formats, edit ops, mesh operations…) → check the
  submodule MCP servers expose it. If they don't, that's upstream work on the
  submodule's `kkss.dev` branch (the zero-modification rule applies to the MCP
  servers too); bump the gitlink when it lands.
- New viewer/file capability that becomes a **new MCP tool** → it also needs a
  row in `app/main/services/chat/toolPolicy.ts`'s table, or it silently defaults
  to asking on every call (safe, but it degrades the gate into noise).
  `test/chatToolPolicy.test.ts`'s key-set assertion is what fails to remind you.
- New app-level ability, setting, or workflow → update the system prompt's
  capability description in `app/main/services/chat/chatService.ts`, the
  server wiring in `app/main/services/chat/mcpManager.ts` if a new tool source
  is involved, and a settings-registry entry (the Settings page's **LLM
  Assistant** category) if it's configurable.
- New context the assistant should know (e.g. a new "current file" notion) →
  extend `ChatDeps.currentFiles()` / the context suffix — not the system
  prompt, which stays byte-stable for prompt caching.
- Plus the matching docs: `doc/guide/development.md`'s chat section and
  `doc/guide/getting-started.md`'s AI assistant section.

## Architecture (non-negotiable invariants)

### Studio

Keep the active simulation root independent of Studio's linked roots. Studio IPC is restricted to its own main frame. File changes must respect dirty buffers, revisions and root boundaries. Build profiles and vaults are local. Never run repository tools on open or transmit vault contents by default. Vault search and source snapshots are separate session grants. The vault index is local metadata only (`shared/vaultQuery.ts` + `studio/vaultIndex.ts`, cache under `<userData>/vault-index/`, saved queries per root digest in `studio.vaultQueries.<digest>`); removing a root deletes both, and metadata-filter AI search checks the grant before and after every query. Keep the local confirmation for assistant note creation and development tasks. Regenerate the configuration reference after policy changes and exercise the native adapters when available (see the development guide).

### Project Hub, Git and Team

Keep the [connection guide](doc/guide/project-hub.md) and both theme captures in sync. Use the existing study archive and example parsers for simulation transfers. Revalidate the reviewed digest before publishing or restoring and always empty and pause the shared queue. Never auto-open or execute restored files.

Keep Git opt-in per project. Even status can invoke repository-configured helpers. Never poll Git or forward team messages to chat. A shared room is a native folder choice outside the explicit root and must be cleared on project change. Keep Hub writes exclusive and use the same generator for the UI and assistant. Verify with `test/projectWorkspace.test.ts` and `tools/e2e/project-hub.mjs` (`npm run docs:screenshots -- --hub-only`).

### Guided simulation workflows

`app/main/services/workflows/` owns the optional versioned `.kkss/project.json`
study store, capability report and persistent queue core. Home and the `app__*`
tools share `WorkflowService`; `McpManager` exposes those tools to both chat and
the optional HTTP meta server. Keep project references relocatable and external
references explicit. Queue dispatch must persist intent before starting work,
and an unconfirmed dispatch stays uncertain until its runner can reconcile it.
Do not claim solver convergence from process exit alone.

Plans carry an optional hold-on-not-converged policy (`onNotConverged: "hold"`,
frozen into the solve task's args like the thread count; absent means continue,
so existing plans keep their fingerprint). When a succeeded solve dependency with
the policy has a monitor that reads `diverged`, its dependents are held with the
run, the step and the criterion named; `unavailable` never holds, and a run that
ended `uncertain` already blocks its dependents. The verdict comes from
`review.ts`'s `monitorVerdict` alone — never the exit code or the log — and the
queue re-checks the hold on every dispatch pass, so resume re-evaluates it
instead of bypassing it. Goal-seek stops on a diverged iterate rather than
stepping from it, and comparison parameter tables mark such values (with a
finding and a marked plot point) instead of presenting them as converged.

Plans carry optional run guards (`guards`, frozen into the solve task's args
like the thread count; absent means no guard, so existing plans keep their
fingerprint): a wall-clock limit, a divergence watchdog over the versioned
convergence stream (a residual growing by a stated factor over a stated number
of finite steps; non-finite residuals are excluded, so a window without enough
finite samples never fires), and a plateau stop when every saved monitor changed by less
than a stated tolerance over a window of frames (`workflows/runGuards.ts`,
pure). The queue checks an active solve every tick and fires the first guard
through the normal cooperative-stop path, recording the guard on the receipt;
review reads *stopped by guard*, never *converged*, and dependents hold with
the guard reason instead of blocking. A guard without its data source never
fires, and the preview says so before anything runs.

Region references are compared by name **and, when both sides carry stable CAD
Part ids, by identity** (`workflows/regionReferences.ts` + `services/partIdentity.ts`, both pure; cad 4.3's Part contract):
`SimulationIntent` carries `IntentPart.id`/`formerNames` and `deletedParts`,
`carryIntentIdentities` accumulates rename history across re-exports, and an
id-backed rename or delete is reported as such (`basis: "part-id"`) instead of a
name guess. Legacy evidence without ids still offers at most one `possibleRename`
hint (`basis: "name-only"`) and never claims it. References cover the study's
case settings plus saved monitor region sources, view-layer parts, saved
quantity regions of earlier runs, child variant studies and pending queued/task
case states (`collectAuxiliaryReferences`). Mesh region names come from the MDPA
text fast path, an adjacent CAD handoff manifest, or read-only
`mesh__mesh_info` for other formats; when none is available the report says so
rather than guessing. `previewQueuePlan` predicts the carry-over from the CAD
Parts sidecar before a plan that will export a new mesh replaces the attached
one (`predicted: true`, advisory summary note, never blocks); `attachMesh`
reports the actual current/discarded carry-over; deleting a CAD Part any study
still references asks **Delete anyway / Cancel** first (`CadHostHooks.confirmPartRemoval`,
restoring previous Parts on Cancel). The carry-over report is advisory — attach
is unchanged — and a rename is only ever an explicit, previewed,
`expectedSettingsRevision`-bound edit of the study's recorded case settings;
never infer or auto-apply one.

**CAD simulation intent rides the handoff manifest into the study**
(`workflows/simulationIntent.ts`, pure): Parts' material (name + density
snapshot), role and axes are captured at attach (neighboring
`<mesh>.handoff.json`, pure or augmented shape), at queue-mesh persistence
(the run's augmented manifest) and at `app__study_import_handoff`, stored
revision-bound on `Study.intent` (fingerprinted like the mesh/source
revisions; adapted meshes drop it — no manifest describes them). Readiness
re-reads the stored manifest: a drifted role/material stales the case with
the Part named (`intentDrift` reasons ride the checklist's intent step and
the case step's `why`). Pending = an intent material/role with no matching
material/boundary assignment in the case settings; the step sequences before
case setup but does not gate it (an intentional override must not deadlock).
Nothing is auto-applied: the mesh sidebar applies suggestions, or an approved
case-setting write does. Run review flags a case material that disagrees with
the CAD pick (different preset, or density off by >1% — intent g/cm³ ×1000 vs
the preset snapshot's resolved kg/m³). The wizard's own-geometry pick reads
the Parts sidecar roles and proposes a family (unanimous flow/structural
votes only, basis stated, never silent; held under a single-use token across
the confirm round-trip). **A condition stated by a FreeCAD file** rides as
`parts[].stated` and lands on `IntentPart.condition`: pending until the Part
has an assignment (a section kind: a material), only for the analysis the case
already uses, and named in the intent step's `why`; once a run succeeded it no
longer hides the review as the next step. Part names are compared as cad's
MDPA writer spells them. The wizard reads an unopened `.FCStd` itself
(`readIntentParts`). Chat parity: pending count + Part sample in the
context suffix (never the system prompt), one prompt sentence. **The project
material library** is mesh's own discovery (`<explicitRoot>/.kratos/materials`
via the shim's workspaceFolders) shared three ways: `app__materials_list`
(read) lists builtins + library with sources through that same discovery;
`McpManager` injects the explicit root as `workspaceDirs` for
`mesh__material_preset_list`/`_import`/`mesh__case_material_assign` when the
caller omits it (caller dirs win); project archives carry the preset files;
the Project panel lists them as material rows with panel import/export
(validated through mesh's `importPresetFile`). CAD Parts receive project choices via
`projectMaterials`. The picker and `cad__set_part` use the same conversion
to g/cm³. Project archives include source `.parts.json` snapshots.

Geometry sweeps never edit the user's model: a row is a `geometry` task that
copies the source and its sidecars into the row's run directory and overrides
one CAD document variable there (`workflows/geometrySweep.ts`). The copy keeps
the base file's bytes, so the row keeps the base content revision; variable
values live only in the copied `.edits.json`. The preview writes nothing, a
changed base model or sidecar invalidates the plan, an existing destination is
`uncertain` (never overwritten or resubmitted), and a row whose new mesh lost a
region the case references (name-only comparison) is refused before its solve.

Multi-parameter sweeps (`workflows/sweepExpansion.ts`) compute and cap the row
count (50) before allocating rows, so an oversized grid is refused with its
arithmetic; paired lists must have equal length; space-filling `latinHypercube`
and `sobol` designs sample 1–10 bounded numeric parameters deterministically
from a recorded seed. Comparison `parameterTables` keep a missing parameter or
value as `null` — never zero — and exported plots (`parameterPlotSvg`,
`sensitivityBarSvg`, `responseSurfaceSvg`) are inline SVGs with no script or
external assets. `workflows/sensitivity.ts` excludes `null` rows and refuses
with "not enough runs" below `parameters + 2` valued rows; `workflows/responseSurface.ts`
fits a 1D/2D quadratic interpolation explicitly labelled as an interpolation of
solved runs only, never a predicted answer.

The Home navigator exposes source relinking/copy-in, mesh/case navigation,
single-run and parameter-sweep previews, queue pause/resume/cancel, run review,
and parent/variant comparisons. Parameter sweeps create fresh studies only when
the preview is enqueued; each row has its own run directory, and Home can resume
one waiting row while holding the others or preview a fresh-identity retry for a
failed row. Versioned structural evidence records solver-published residual
norms and criterion parameters for nonlinear residual-criterion solves; linear,
alternate-criterion, interrupted and truncated cases remain unavailable rather
than inferred. Quantity
evaluation explicitly selects a result field/component, region, time, reduction
and unit, then saves it with its exact artifact reference and source revision.
Thread previews freeze a concrete `kratos.threads` allocation (`0` means Auto,
`max(1, availableParallelism() - 1)`) into the plan fingerprint. Revalidate the
manual runner's `SetNumThreads`/`GetNumThreads` APIs before dispatch, apply the
requested count before constructing the simulation, and fail if the effective
count cannot be verified. Receipts and run provenance retain requested and
effective counts. `tools/workflows/benchmark.mjs` runs every tutorial case not marked
`benchmark: false` (the recorded run covers the five single-physics cases) at 1, 2, 4 and all available CPUs, three repetitions each; raw timings and
coordinator-delay samples live in `doc/public/benchmarks/thread-benchmark.json`.
Treat them as machine-specific observations, not evidence that more threads
improve solve time.

The resource coordinator is shared across registered project stores and writes
reservations before dispatch. It admits at most one solve and one preparation
task when verified allocations fit the CPU budget. CAD meshing and MDPA case
preparation reserve one verified CPU; other preparation costs are unknown and
run exclusively. Legacy allocations and interrupted/uncertain launches retain
their reservations until reconciled. Preserve dependency order, selected-row
resume, pause, cancellation and restart reconciliation.

The versioned convergence monitor has explicit adapters for structural, fluid,
convection-diffusion, potential-flow and shallow-water solvers. Instrument
solver hooks and solver-published criteria; keep solve-step outcomes separate
from numerical convergence. Linear solves, unsupported criteria, missing
residuals and incomplete/interrupted monitors need explicit unavailable reasons.
Continue reading structural monitor v1/v2. For mesh counts, keep MDPA's text
fast path; other formats use read-only `mesh__mesh_info` with before/after
revision checks.

Shared result discovery reads generated `ProjectParameters.json` output-process
settings and adapts VTK, XDMF/HDF5 and GiD. Discover result entrypoints and
timelines together with required companion revisions; queue review, imported
runs, result opening and quantity evaluation use the same discovery. Missing,
unreadable, unsafe or unknown configured outputs are findings, not solver
success. Keep the documented VTK fallback only for legacy cases with no output
settings. Live VTK and GiD acceptance passed. For XDMF/HDF5, Kratos 10.4.2–10.4.4's
`single_mesh_xdmf_output_process` fails by default (its XDMF step ignores
`mock_hdf5_file_io`, and `TimeLabel()` drops the time label of any file stem ending
in `e`); `tools/workflows/outputs.mjs` documents the settings that avoid both and
live-verifies solver + discovery. The read-back is still open: meshio++ rejects
Kratos's multi-file temporal XDMF — re-verified on **21.0.1** (2026-12-11, the
release both submodules lock; the Kratos 10.4.3 live solver + discovery run was
verified on 20.1.0, 2026-12-10) with the same
`XDMF: temporal collection carries no mesh grid`, and probes show the gap is
the temporal collection itself: flat multi-file and single-file minimal
temporal indexes are refused in the same way — so the harness records an explicit
`read-back` failure rather than claiming acceptance (`doc/roadmap.md`).

Mesh-sensitivity metadata is revision-bound and records characteristic size,
unit, dimension, sizing method and justification. Count-derived effective sizes
are valid only for explicitly confirmed uniform refinement of the same domain;
adaptive meshes require an explicit consistent sizing definition. Require three
distinct revisions, compatible physical/solver settings and quantity units,
finite values and decreasing sizes. Compute unequal-ratio observed order,
Richardson extrapolation and GCI with safety factor 1.25; withhold invalid,
oscillatory, unsolved or incompatible estimates and relative GCI for a zero
reference value. Three levels need an explicit asymptotic-range assumption;
four or more also report whether consecutive orders agree within the 10%
heuristic (not proof).

Review and comparison exports are escaped, self-contained HTML for offline use
with embedded JSON twins; `format: "pdf"` on `app__run_review_export` /
`app__variants_compare_export` also renders that same HTML to PDF through the
injected `printHtmlToPdf` (`services/staticReport.ts`: hidden sandboxed
script-disabled window, destroyed on every path, load timeout) so the three
files cannot disagree — headless runs have no printer and a pdf request
refuses before writing anything (`writeReportExport` in the workflow
service owns the three-file write). Exports also take `figures: true`:
the study's saved `reportDefinition` (setter tool, not
fingerprinted) lists mesh figures rendered through `mesh__view_render` from
the run's result file and CAD figures through `cad__render_snapshot`;
`workflows/reportFigures.ts` (pure) owns sanitizing, captions (file,
content revision, renderer-reported frame) and the Figures HTML section —
an unavailable render (no Chromium, no result file, oversized PNG) is a
named gap in the export, never a failed one. Include findings, provenance, resources, preparation
status, mesh statistics/quality, quantities and refinement assumptions. Variant
comparison labels mesh-sensitivity, solver-parameter and mixed studies from
recorded mesh revisions and settings; it accepts only matching quantity
definitions with compatible units and preserves missing values as null. The
read-only mesh evaluator is
`mesh__case_evaluate_quantity`; its app-owned persistence wrapper is
`app__run_quantity_evaluate` and follows normal write approval.
`app__run_quantity_reevaluate` replays an earlier run's saved quantity definitions (by physical `time`) through the same evaluator on a run with a current result; each definition succeeds or fails alone, nothing is copied between runs. Home's **Rebuild stale** button previews `staleOnly` and, when only quantities are stale, offers the replay.

`workflows/mpiReceipt.ts` is the pure MPI receipt contract (rank-set slots, plan-frozen args, per-rank pid markers, `uncertain` on a dead launcher, a short *succeeded* rank set or a dead rank under a live launcher) and `workflows/mpiRunner.ts` is the single-node runner built on it: one class for this machine (`runLocalSh`) and the ssh host, selected by `WorkflowService.solveRunner` for a solve frozen with `mpiRanks` (`kratos.mpiRanks`, 0 = off). `mpiCase.ts` rewrites only the uploaded `ProjectParameters.json` (`parallel_type: "MPI"`) and refuses a serial-only linear solver instead of swapping it. `EnvironmentReport.mpi` is `true` only when the probe saw a launcher, a POSIX shell and all three MPI modules. Verified with stand-in launchers (including a killed rank); no live MPI-enabled Kratos run exists yet, and multi-node is out of scope.

Disk and peak-memory budgets (`workflows/runBudgets.ts`, pure): every plan preview (single, variant, geometry sweep, continue) carries `outputEstimate` — frames from the case's output cadence (`output.controlType/interval`, `values.problem.startTime/endTime/timeStep`; stationary/eigen solver types write one frame; multi-stage cases sum per-stage spans; explicit `outputProcesses` take the largest) times one frame's measured size (the latest run's result artifacts divided by the planned frames, else the attached mesh file's size as a stated floor) against free space measured by `WorkflowService.freeDisk` (`fs.statfs`, `df -Pk` fallback). Above half of free space the summary warns; above nine tenths the preview throws with both numbers (sweeps are summed across rows before the check, so nothing is persisted); anything unmeasurable is `available: false` with a reason — never a guess. Peak memory: the 3 s queue tick calls `trackPeakRss`, which samples running local solves through `sampleLocalSolver` (shared with `queueTaskOutput`: `ps` tree, or PowerShell `Win32_Process` via `parseWindowsProcessTree`, both trusting the root PID only with a matching start time), keeps a per-task running maximum, and `persistTerminalQueueRuns` merges it into `Run.resources.peakRssBytes` through `mergePeakResources` (never inventing a thread count). Remote (ssh) runs are not sampled; review shows *unavailable* with the reason. The coordinator does not use the peak. Chat parity: `outputEstimate` in the preview tools, the peak in `app__run_review`, one `SYSTEM_PROMPT` sentence.

Live queued-solve output (`workflows/runOutputCore.ts`, `WorkflowService.queueTaskOutput`) tails `stdout.log` up to `MAX_RUN_OUTPUT_BYTES` (100 kB, UTF-8 boundary-safe; remote solves use `sshCore.remoteTailCommand` with a byte offset so long logs are never re-downloaded), parses the latest step record from the versioned convergence monitor (`kkss-convergence-v2.jsonl`/`v1.jsonl` → `step N, residual R`), and samples the solver process tree's CPU time and RSS only when the receipt's `pid` matches its recorded `startedAt` within tolerance (never trusting a PID without start-time verification). Stdout stays display-only and is never parsed for convergence. Home's **Run output** panel polls on a 2 s visibility-gated timer while open; `syncQueueProgress` mirrors active queue tasks into `outputBus.progress` with a cancel handler calling `app__queue_cancel` and guarantees `finishKey` on every terminal, uncertain, or disappeared path; and `app__queue_inspect` accepts `tail: true` (read-class, with optional `taskId` and `maxBytes`).

The environment probe is read-only: the manual Python interpreter and uv-managed
Kratos tool runtime are checked independently, and the latter uses offline/no-sync
flags. Thread suggestions require the manual runner's verified thread-control API;
MPI support is reported true only by the probe above; the rank count is the `kratos.mpiRanks` setting, not a Home control. The KKSS `RunManager` guard uses the selected problemtype's manual report to
disable the mesh Problemtype Run action and rechecks before process dispatch; an
unconfigured guard preserves standalone mesh behavior. CAD v1 handoff manifests,
versioned case-preparation/provenance reports, structural solve-step monitor output, mesh
run receipts, and CAD mesh-export receipts now feed the queue and review
services. CAD export carries stable owner/request identities through the
extension host, KKSS worker host and MCP path; its atomic receipt records
artifact revisions, and owner-scoped status/cancel tools reconcile it after
interruption. A receipt that outlives its runner is uncertain and is never
resubmitted automatically.

- **Submodule ownership.** The app consumes the submodules' built webview
  bundles and imports their vscode-free modules. Required workflow-contract
  changes are committed in `cad/` and `mesh/` on their `kkss.dev` branches;
  extension-only changes belong on `application-downstream`. Update parent
  gitlinks only to those committed submodule changes, never to uncommitted
  patches or a default branch.
- **Asymmetric reuse — port vs shim.** `app/main/cadHost.ts` is a 1:1 *port*
  of `cad/src/provider.ts` (that provider imports OCCT directly, which must
  live in a worker here). The mesh providers run *verbatim*:
  `app/main/vscodeShim.ts` is aliased as the `vscode` module (esbuild alias,
  main bundle only) and `app/main/mesh/meshHost.ts` supplies a fake
  ExtensionContext + WebviewPanel. **If a mesh submodule update starts using a
  vscode API the shim lacks, extend the shim — never patch the submodule.**
  The shim throws loudly on unsupported commands by design. Three mesh modules
  are deliberately **out of reach** rather than shimmed, because each is only
  ever constructed from the submodule's own `activate()`, which KKSS never
  calls: `runTreeView.ts`, `sidebarViews.ts` and `emptyPreview.ts` (the last two
  arrived with mesh 3.15.0's Kratos activity-bar panel). That is what keeps
  `createTreeView`/`TreeItem`/`registerCommand` out of both
  the bundle and the shim; KKSS covers the same ground natively — runs via
  **File ▸ Stop Kratos Run**, recent files via **File ▸ Open Recent** (KKSS's
  own app-wide store, not the submodule's), and the
  empty-preview shell via the tab model itself.
  Mesh 5.1 adds explicitly script-enabled `kratos.plotBuilder` through
  `services/plotPanel.ts`: trusted generated `plots.html`, the existing sandboxed
  view preload, sender-scoped `plots:*` IPC and lifecycle cleanup. Never extend
  this to arbitrary HTML/panels or relax script CSP for Plotly. Emit upstream
  `PLOT_PANE_HTML` and `#preview-main`'s lazy local library URL; stage `plots.js`,
  `plots.css`, Plotly + license and `out/plotWorker.js` (beside main/MCP, sharing
  `out/meshio/`). `vscode.openWith` preserves Beside by revealing an owning tab
  or opening a new one, never replacing unrelated work. The `tools/e2e/mesh-plots.mjs` scenario and the `tutorials:plots` pipeline were removed with the published plot recipes (`b9f83b1`), and plot shots are now captured by `tools/tutorials/gallery.mjs`. Recipes still take SI units and fixed-step time reconstruction from the case settings, and must not fabricate initial frames, adaptive times or isolated-run ownership.
  The `kratos.exportReport` route still requires explicitly
  disabled scripts: `services/staticReport.ts` opens upstream escaped HTML
  in a sandboxed, JavaScript-disabled window with no Node/preload and blocked
  navigation/popups. Live previews retain their upstream `reportSink` and IPC.
  Native Import Mesh dispatches `menuImport` (one undoable multi-file merge,
  no implicit weld); Export Mesh As uses upstream `EXPORT_MENU_GROUPS`.
  Packing uses the host's current file, not a VTK-only accessor: numbered
  MDPA series have formed timelines since mesh 4.13. `tools/e2e/mesh-423.mjs`
  checks that route, pressure-density-field conversion, display units and new
  panels; it also supplies verified panel captures to `tools/screenshots.mjs`.
  mesh 3.18.0 made both preview providers full `CustomEditorProvider`s (were
  `CustomReadonlyEditorProvider`), so `app/main/mesh/meshHost.ts`'s
  `resolveProviderFor` mints the document itself via the provider's own
  `openCustomDocument(uri, {backupId: undefined, ...}, token)` — `backupId`
  stays undefined, since KKSS has no hot-exit analogue and the shim's
  `Uri.parse` would throw resolving one anyway — instead of a bare
  `{uri, dispose(){}}` stand-in, because `resolveCustomEditor` unconditionally
  reads `document.takeRestoredOps()` (on the VTK side, on every frame post).
  `MeshHost` keeps that document (and the provider that minted it) alongside
  its panel, because the providers now route `File ▸ Save` through
  `vscode.workspace.save(uri)` rather than writing the mesh directly — "only
  VS Code clears the dirty marker it set" — so the shim's fifth hook,
  `saveMesh(fsPath)`, is KKSS's stand-in for that half of VS Code: it finds the
  `MeshHost` whose document owns the uri and calls its `saveDocument()`, which
  calls `saveCustomDocument` on the exact document object.
- **CAD mesh-edit replay stays in the compute worker.** When `CadHost` has no viewer-serialized STL, `app/main/cadMeshInput.ts` resolves the source (including glTF and meshio++ companions) and calls CAD’s `bakeMeshEdits` over only the unbaked tail. A viewer-supplied STL already contains edits. Keep source inspection facts raw where their identifiers are defined over the raw file, and surface each replay outcome in export provenance. Native CAD Save persists sidecars; only explicit assistant `cad__save_model` bakes STL/OBJ/PLY sources.
- **Interactive bake (CAD File ▸ Save) is an ordering contract, kept in a pure
  module.** `app/main/cadSaveInPlace.ts` (Electron-free, every effect injected —
  the `cadOpOutcomes.ts` precedent) owns the order, `CadHost.saveDocument()` wires
  the kernel, filesystem and prompts into it. Order, each step guarding a
  silent-wrong-geometry failure: confirm (first save of the session only) →
  one-deep `<file>.bak` → temp sibling + rename → **only then** advance
  `bakedThrough` (and roll the source back if that write fails) → two-byte
  `rebindPartsAcrossSave` for Parts/annotations/layers. B-rep exports the
  unbaked **tail** at the file's own declared unit with `parts` passed (assembly
  and names survive); mesh bakes run in the compute worker (`bakeMeshEdits`, never
  a viewer round trip) inside the recoverable `meshSaveRecovery` transaction.
  Pass `rebindPartsAcrossSave` the **tail**, not the full history — cad's own
  provider and `save_model` pass the full list, which double-applies the baked
  prefix from the second save on (latent upstream bug; do not copy it). KKSS has
  no source watcher, so a bake is followed by `loadModel`, and the
  `kkss-file://` URL carries a `?v=` cache-bust (the handler routes on the path
  only). Headless/quit (`stopHeadless`) still only flush sidecars — a silent bake
  on exit is exactly what the confirm exists to prevent. The chat's
  `cad__save_model` writes the same file; there is no cross-process lock.
- **Heavy WASM stays off the UI thread.** OCCT + Gmsh run in
  `app/main/cadCompute.worker.ts` (RPC via `cadComputeClient.ts`); MMG runs in
  the mesh submodule's own worker pair. Path contracts of the unmodified
  submodule code: `out/mmgWorker.js` + `out/mmg-core.wasm` must sit **beside
  `out/main.js`** (`__dirname` resolution in `mesh/src/mmgWorkerClient.ts`),
  as must `out/streamlineWorker.js` for mesh 4.21+'s off-thread traces,
  per-seed progress and partial cancellation. Both workers are required build
  artifacts; `test/meshMcpRuntime.test.ts` executes the staged files. The same
  beside-`main.js` contract covers mesh's cancellable fleet
  (`out/analysisWorker.js`, `seriesScanWorker.js`, `oracleOpWorker.js`,
  `meshioWriteWorker.js`) and mesh 5.10.0's **`out/meshioReadWorker.js`**,
  which `meshHost.ts` wires with `configureMeshioReadRunner(runMeshioReadInWorker)`
  — the one line that moves every extended-format read (open, timeline frame,
  metadata probe) off the main process, and therefore the reason mesh's new
  parse-stage cancellation is observable at all. Its absence is a silent
  freeze, not a build failure, so it is a `required` preflight entry.
  CAD-side MMG remeshing (`remesh_mesh`, cad 3.11.0) resolves
  `@loumalouomega/mmg-wasm` through cad's own `runtimePackage.ts`, so `out/mmg/dist/mmg.cjs`
  (+ `package.json`) is staged as a tree and `out/cad-runtime/dist/mmg-core.wasm`
  as the binary `mmgService.getMmg` reads explicitly — one `out/mmg/` tree serves the
  compute worker and the MCP kernel worker alike.
  The OCCT/Gmsh binaries live under `out/cad-runtime/dist/` (the services
  take `extensionPath` and append `dist/…`). This is also why
  `electron-builder.yml` sets **`asar: false`**.
- **meshio++ (extended mesh formats) is a verbatim WASM tree, loaded in-process.**
  The mesh submodule reads and writes extended formats
  (Gmsh, Abaqus, Nastran, UNV, Medit, Netgen, SU2, XDMF, tetgen, EnSight Gold,
  Triangle, Exodus II, CGNS, MOAB, Salome MED, …) through the ESM-only
  `@meshioplusplus/wasm` package (**23.0.0**, locked by CAD and the assembled Mesh host and staged
  from `mesh-host`). Verify the pairing with
  `test/cadMcpRuntime.test.ts` + `test/meshMcpRuntime.test.ts`, re-run both
  after either bump;
  since 10.20 the package has the field-only `.dex`/`.ip`/`.mff` formats —
  point fields, no geometry — the write-only SVG/TikZ figure formats exposed in
  the export menu's "Figures" group, and, since it statically links HDF5/netCDF,
  the Exodus/CGNS/H5M/HMF/MED family plus `timeStep`/`timeValues` for the
  in-file Exodus timeline — and, since 11.3.0/12.0.0, header-only in-file
  timelines for MED, CGNS and Tecplot too. mesh 4.7.0 routed eleven more
  readers, the solver-result family (`.fil` Abaqus, `.rst`/`.rth` MAPDL,
  `.d3plot` LS-DYNA, `.t19` MSC Marc, `.op2`/`.h5` MSC Nastran, `.xplt` FEBio)
  — all read-only and all filename-series, none driving an in-file timeline,
  because none reports its step count from a header alone).
  **Both WASM
  variants must ship**: since 8.8.0 the package carries
  `meshioplusplus_wasm_mt.{mjs,wasm}` beside the sequential pair (~+6.2 MB) and
  auto-selects the threaded one under Node — i.e. in the main process and
  `out/mcpServer.js` — so shipping only the old pair makes *every* extended
  format die with an opaque `LinkError`. The submodule's copy plugin emits all
  of them and `copyArtifacts()` mirrors the tree wholesale, so nothing parent-side
  enumerates them; since mesh 5.13.0 the shipped set is **eight** files — the
  lean pair, both `_mt` flavours and the **full pair** `_full`/`_full_mt`
  (OpenCASCADE for STEP/IGES reads and cad's `fitCad`, the zstd/lz4 VTK XML
  codecs, bzip2; ~80 MB raw, beside `THIRD_PARTY_NOTICES.md`) — after a bump
  verify the full list and that a staged `fit` path resolves the full build.
  Like pyodide/flowgraph it ships verbatim as
  `mesh-host/dist/meshio/`; `copyArtifacts()` mirrors it to a single **`out/meshio/`**
  tree beside `out/main.js` — `mesh/src/parser/meshio.ts`'s `packageDir()` falls
  back to `__dirname/meshio`, and since `meshio.ts` is bundled into **both**
  `out/main.js` and `out/mcpServer.js` (`__dirname === out/` for each) that one
  copy serves the mesh host and the MCP server. **It now also serves CAD**:
  cad 3.6.0 replaced its bare `import("@meshioplusplus/wasm")` with
  `runtimePackage.ts`, which resolves an installed package first and then a
  *staged* tree — `<bundle dir>/meshio`, or the same two levels up — so
  `out/cadCompute.worker.js` finds `out/meshio/` and
  `out/cad-runtime/dist/kernel-worker.js` finds it at
  `out/cad-runtime/dist/../../meshio`. That is why KKSS's
  `cadMeshioLoader.ts` shim and its esbuild alias are gone, and why ONE version
  serves both consumers: the staged tree wins at runtime regardless of what
  either `package.json` declares. cad 3.20.0 and mesh 5.14.0 both declare
  `^17.3.0`, so the pins match again (the 16.42→17.2→17.3 skew window is
  closed) — the runtime parity tests are still the gate, not the pins. It
  loads the `.wasm` via meshio++'s
  `locateFile` hook (the `wasmBinary` buffer hook MMG uses is pruned from this
  build), so the tree must exist on disk — another reason for `asar: false`.
  `@meshioplusplus/wasm` (and `@meshioplusplus/wasm/*`) is in `mainConfig.external`
  in `esbuild.mjs`: the bundled `meshio.ts` has a
  `require.resolve("@meshioplusplus/wasm/package.json")` literal esbuild would
  otherwise resolve at build time. Not bundled → **never patch the submodule**;
  after a mesh bump, rerun `npm run package --prefix mesh-host` so `mesh-host/dist/meshio/`
  is regenerated before the parent build copies it.
- **Pyodide is staged verbatim beside `out/main.js`.** `mesh-host/dist/pyodide/` (~13 MB) lands in `out/pyodide/` and `mesh-host/dist/problemtypes/kratos_problemtype.py` in `out/problemtypes/`; `pyRuntime.ts` resolves both from `__dirname` (= `out/` for `main.js` and `mcpServer.js` alike), so workspace `.py` problemtypes load in the interactive sidebar and through the MCP catalog scan. The pyodide package ships no LICENSE file (MPL-2.0 by package.json field), so the standard MPL-2.0 text is staged as `out/pyodide/LICENSE` and checked by the license gate in `--check-staged` mode. `test/meshMcpRuntime.test.ts` loads a real `.py` problemtype through the staged server — a missing tree surfaces as a per-file catalog error, which is what the test pins against. The explicit-root-only discovery safety rule is unchanged: staging the runtime does not widen when `.py` files execute.
- **The VTK-wasm renderer runtime is copied as a tree, and is optional.**
  mesh 4.8.0 added an experimental VTK-wasm backend behind
  `kratos.preview.renderer`; since mesh 6.1.0 it is the upstream **default**
  (`DEFAULT_RENDERER` flipped in `rendererSelect.ts`, and KKSS's registry row
  followed: default `vtkwasm`, enum order `[vtkwasm, vtkjs]`, labels
  "VTK-wasm (default)"/"vtk.js (legacy)" — the registry test pins the agreement).
  The runtime (patched, eval-free glue + a ~86 MB
  `.wasm` + both licence notices) is prepared and hash-verified by mesh's own
  `scripts/vtk-wasm/prepare-assets.mjs`, which its production build runs when
  `out/vtk-wasm/prepared/` is missing (a re-pin needs `vtkwasm:fetch` +
  `vtkwasm:prepare` explicitly — the prepared tree self-verifies and is never
  refreshed implicitly), and staged into `mesh-host/media/vtk-wasm/`.
  `copyArtifacts()` mirrors that to **`out/renderer/mesh/vtk-wasm/`**, beside the
  mesh page that imports `vtkWebAssembly.mjs` from it. It is deliberately NOT a
  `required` preflight entry: an offline build, or `KRATOS_VTK_WASM=skip`, has
  none and must still build, so a missing tree is a warning and the setting
  falls back to vtk.js with a status line. See the renderer paragraph under
  **Custom schemes** for the page-side half.
- **fTetWild rides cad's own staged runtime.** cad 3.6.0 stages
  `dist/ftetwild/` (its `scripts/runtimeAssets.mjs` is also what its `.vsix`
  checker verifies), and `copyArtifacts()` mirrors that — no longer a copy of
  `cad/node_modules/float-tetwild-wasm`. Its `runtimePackage.ts` finds it the
  same way it finds meshio++, and the `import.meta.url` shim in both worker
  builds is what makes that lookup work in a cjs bundle at all. KKSS's
  `cadFtetwildLoader.ts` shim and its esbuild alias are gone with it.
- **Flowgraph embedding is a forked child process, not WASM.** The mesh
  submodule's Flowgraph problemtype embeds the AGPL-3.0-or-later
  `@kratos-flowgraph/flowgraph` node editor in an iframe backed by a small
  Express server the submodule forks on demand. `app/main/index.ts`
  owns one shared `FlowgraphController` (mirroring `mesh/src/extension.ts`
  activate()), passes it through each `MeshHost` to both preview providers as
  `(context, flowgraph, runs, recents)`, and disposes it on Electron's
  `will-quit` so the child process doesn't outlive the app. Same `__dirname`
  path-contract pattern as MMG: `out/flowgraphServer.js` and the
  `out/flowgraph/` asset tree (mesh's `dist/flowgraph/` — Flowgraph's
  `public/`+`views/`, its `LICENSE`, and our `vscode-bridge.js`) must sit
  beside `out/main.js`.
- **Custom schemes replace VS Code webview plumbing.** `kkss://app/...`
  serves out/ assets; `kkss://docs/...` serves the in-app manual (Help ▸
  Manual, F1: the built docs site staged to `out/docs/` — everything but
  the ~28 MB `examples/` tree, whose links esbuild rewrites to the
  published site; the URL keeps the site's own `/KKSS/` base because
  VitePress's router 404s without it, the handler strips it before mapping
  to disk — `app/main/services/docsServe.ts` owns both rules and
  `test/docsServe.test.ts` pins them); `kkss-file://local/<enc>` serves
  user files from allow-listed roots only (`app/main/protocol.ts` — the
  `localResourceRoots` equivalent). cad's `loadUrl` strategy fetches
  `kkss-file:` URLs; the CSP in each generated page must keep allowing
  that (and `worker-src blob:` for vtk.js). Help's other windows follow
  the About singleton pattern: License (`services/license.ts`, the
  `LICENSE` file beside `CHANGELOG.md` pushed in one `license:init`) and
  the manual (`services/manual.ts`, which opens any off-`kkss://docs`
  navigation in the OS browser).
- **The mesh page is the ONE asset the host rewrites on the way out.**
  `kkss://app/renderer/mesh/index.html` is read as text and passed through
  `app/main/mesh/rendererPage.ts` before it is served; everything else — the
  bundles, the styles, the VTK-wasm runtime itself — is `net.fetch`ed off disk.
  The reason is mesh 4.8.0's renderer backend: mesh picks it in
  `previewHtml.ts` while it *builds* a preview's HTML, but KKSS's page is a
  build artifact and the fake panel's `html` setter is inert, so a setting read
  at build time would be a row that silently does nothing. `rendererPage.ts`
  therefore makes the same decision from the same pure module
  (`mesh/src/parser/render/rendererSelect.ts`) and emits the same two things
  `buildCsp`/`buildPreviewHtml` do: `data-renderer` +
  `data-vtk-wasm-base` on `<body>`, and `'wasm-unsafe-eval'` on `script-src`
  (never `'unsafe-eval'`; `connect-src` already carries the scheme the glue
  needs to fetch its own `.wasm`). With vtk.js selected the served bytes are
  identical to the generated ones. Consequences: the choice is read per page
  load, so a change applies to the previews opened afterwards (the row says
  `nextOpen`); the runtime's presence is what
  `selectRendererAtHost(requested, assetsPresent)` decides on, with a missing
  runtime reported as `data-renderer-fallback="assets-missing"` so the webview
  shows upstream's own status line; and `applyRenderer` THROWS if it cannot
  find `<body>` or `script-src`, because a silently-missed rewrite would leave
  the app on vtk.js forever with nothing to show for it.
  `tools/renderer-probe.mjs` drives all three cases against the real app
  (by hand — VTK-wasm needs WebAssembly JSPI, which headless CI may lack), and
  also reads the View menu off the real `Menu.getApplicationMenu()` to check the
  quick radio's options and its *disabled + annotated* state in a
  runtime-less build, which is the one thing no CI build can reach.
- **Webview HTML pages are build-generated — never hand-edit
  `out/renderer/*/index.html`.** `tools/gen-webview-html.mjs` assembles them
  from the submodules' own markup modules (`cad/src/viewerDom.ts`,
  `mesh/src/webviewChrome.ts` + `toolbarIcons.ts`), so the DOM always matches
  what the bundles expect. The shim script must load **before** the bundle.
  `tools/webviewMarkup.ts`'s `meshBody()` is a hand-kept replica of the mesh
  page's body — mirror it element for element on every mesh bump, and consume
  `webviewChrome.ts`'s exports rather than inlining markup. **Since mesh 3.15.0
  the upstream original is `webviewChrome.buildPreviewHtml`**, not
  `mdpaEditorProvider.getHtml`: both editor providers and the standalone empty
  panel now reach it through `previewHtml.ts`, so there is one skeleton to track
  instead of two. It cannot simply be called — it bakes in one `<script>` and
  exactly two `<link>`s, while KKSS also links `vscode-vars.css` and
  `mesh-overrides.css` and must load `shim.js` *before* the bundle. Its
  `startEmpty` branch (`data-start-empty` + the `#empty-hint` overlay) is
  deliberately never emitted here: KKSS has no such state, since a mode screen
  always holds at least one tab. Mesh links **three** stylesheets in order: `design-system.css` (the
  `--ds-*` token layer `style.css` builds on — copy it in `esbuild.mjs` too),
  `style.css`, then `app/renderer/theme/mesh-overrides.css`.
- **KKSS's own pages share one design layer, generated from the canonical source
  both viewers copy.** `design/ui-tokens.json` (29 shared `--ui-*` metric tokens
  plus high-contrast and light-elevation overrides) and `design/ui-recipes.json`
  (all eleven shared control recipes incl. spinner keyframes) are **verbatim
  copies of `cad/design/` and `mesh/design/`**; `scripts/ui-tokens.mjs`
  (`npm run ui:tokens`, `--write`) renders them into the
  `GENERATED:UI_TOKENS`/`GENERATED:UI_RECIPES` blocks of
  `app/renderer/theme/kkss-ui.css`. `test/styleTokens.test.ts` pins the three
  copies equal, checks rendered CSS drift with the generator's own
  `checkViewerCss`/`checkRecipeCss`, and enforces the page boundary. Every
  hand-written page (shell, home, editor, terminal, chat, jobs, About, What's
  New, picker) links `kkss-ui.css` right after `vscode-vars.css` and before its
  own stylesheet; KKSS-only aliases (`.btn`, `.icon-btn`, `.seg`,
  `.section-header`, `.card`, `.field`, `.toast`, `.spinner`), the global
  `[hidden]` rule and `:focus-visible` ring stay around the generated blocks.
  Outside `theme/`, a literal font size, radius, colour or transition in a page
  stylesheet fails the suite (custom-property definitions such as Kraty's
  `--kraty-*` artwork constants, the `50%` circle and `font-size: inherit` are
  the named exceptions; heading sizes are `--ui-fs-title-sm/title/display`,
  spinner periods `--ui-spin`/`--ui-spin-tool`). A page's own CSS holds layout
  only — a hand-rolled button/spinner/uppercase-header recipe means the shared
  one was missed. Icons come from `app/renderer/glyphs.ts` (`glyph(id)`, cad's
  `uiGlyphs.ts` re-exported + KKSS extras, incl. `SHELL_GLYPHS` for the shell
  toolbar and Home buttons — one stroke weight across the whole chrome since
  the TikZ set was retired from the toolbar (the generated `shellIcons.ts`
  remains only as the icon-sheet pipeline's output). `SHELL_HEIGHT`/`TAB_STRIP_HEIGHT`/
  `CHAT_WIDTH` are constants in `windows.ts` (zoom-multiplied), so the shell's
  40px/34px stay fixed in CSS. `check-theme-vars.mjs` scans these stylesheets
  too. A page with a strict CSP (`style-src kkss:`) must not gain an inline
  `style=` attribute (the picker's used to be silently blocked) — use `hidden`.
- **The mesh menubar is emitted; only its File pill and theme picker are
  hidden.** mesh 3.0.0 put the viewer's File menu + scene-theme picker in an
  in-flow `#menubar` strip. KKSS's native menu already owns both, so
  `mesh-overrides.css` hides `#file-menu` and `#theme-select` — but the markup
  still ships, because `webview/main.ts` looks those nodes up by id. Anything
  reachable **only** from that menu needs a native menu entry (that is why
  File ▸ Save/Load Problem… exist). With the ribbon on (`body[data-ribbon]`) the strip floats over the ribbon's tab row (`mesh-overrides.css`) so the chip costs no row of its own. The strip itself stays visible since mesh
  the UI redesign: it carries the **document chip** (`#doc-chip`, fed by the `documentInfo`
  message), which has no native equivalent. The same release added a full-width
  `#statusbar` (last child of `#app`; engine activity, counts, frame, last pick)
  fed by `engineStatus`; `MeshHost`'s `postMessage` relays every host→webview
  message unfiltered, so neither needed KKSS-side plumbing — only the
  `meshBody()` mirror. The chip's dirty state is deliberately **not** VS Code's
  tab dot (a latch): it is the applied ops differing from the last save.
- **Theme variables are guarded.** The submodule stylesheets consume
  `--vscode-*` variables; `app/renderer/theme/vscode-vars.css` defines them
  and `tools/check-theme-vars.mjs` fails the build if a submodule update uses
  one that is missing. The same guard also asserts `--ds-*` closure between
  mesh's `style.css` and `design-system.css`.
- **The cad B-rep cache lives in the worker, not the host.**
  `loadBRepCached` (cad 1.2.6) returns a `BRepCacheEntry` owning live OCCT
  handles — never structured-clone-safe, so it can't cross the compute RPC.
  `app/main/cadBRepCache.ts` holds it beside the OCCT singleton and returns
  only the plain `BRepResult`; `CadHost.disposeSession` calls
  `releaseBRepCache`, mirroring the provider's `onDidDispose`. A thrown load
  **drops** the entry without disposing it (a WASM abort may have left it
  half-torn-down) — same rule the provider's own catch follows.
- **Submodule deps aren't in the root tree.** A glue test (or any root-level
  module) that reaches into submodule source needs that submodule's own
  `node_modules`. esbuild walks up from the importing file and finds them;
  `vitest.config.ts` and `tsconfig.json`'s `paths` need explicit aliases (today:
  `fflate`, for the preprocess archive).
- **cad resolves meshio++ and fTetWild itself, from staged trees (cad 3.6.0).**
  Both used to need a KKSS-side shim, and neither does any more. cad replaced
  the bare `import("@meshioplusplus/wasm")` / `import("float-tetwild-wasm")` in
  `meshioService.ts`/`ftetwildService.ts` with its own `runtimePackage.ts`,
  which resolves an **installed** package first and then a **staged** tree:
  `<bundle dir>/<name>`, or the same directory two levels up. That is exactly
  KKSS's layout, so `out/cadCompute.worker.js` finds `out/meshio/` +
  `out/ftetwild/` and `out/cad-runtime/dist/kernel-worker.js` finds both at
  `out/cad-runtime/dist/../../`. `app/main/cadMeshioLoader.ts` and
  `app/main/cadFtetwildLoader.ts` and their esbuild aliases are deleted; the
  Gmsh alias and the `import.meta.url` shim stay, the latter because that
  lookup is anchored to the bundle's own file and a cjs bundle has no real
  `import.meta.url`. `out/ftetwild` now comes from cad's own `dist/ftetwild`
  staging rather than `cad/node_modules`, and `test/cadMcpRuntime.test.ts` +
  `test/meshMcpRuntime.test.ts` are what verify the one shared tree serves both
  engines.
- **The cad MCP server needs `kernel-worker.js` beside it.** Since cad 1.3.0
  every OCCT/Gmsh/meshio++/fTetWild call from `dist/mcp-server.js` goes through
  a forked child that `kernelClient.ts` looks up as
  `<extensionPath>/dist/kernel-worker.js` — i.e. `out/cad-runtime/dist/`. Copy
  it or the chat sidebar's cad tools die on their first call.
- **One cad 1.12.0 feature is deliberately NOT ported, and must stay that
  way unless the trade-off is revisited.** *SpaceMouse (the shipped roadmap 3D-mouse item
  slice)*: the provider's `spaceMouseConnect`/`Disconnect` *commands* stay
  unported (no KKSS analogue), but the device itself works since that item shipped —
  Electron WebHID in the view preload instead of `node-hid`, so node-pty
  remains the only native module (the invariant the original decision
  protected). Reports parse through cad's pure `spaceMouseReports` in the
  preload; `CadHost` relays them as the provider's `spacemouse` message;
  selection is vendor-scoped to 3dconnexion in `webGuard`'s
  `select-hid-device` handler (the one reviewed permission exception).
  Hardware sign conventions remain upstream-unverified (cad's own caveat).
  The *Models activity-bar view* (`cad/src/modelsView.ts`) is a VS Code TreeView
  over the workspace folders, which KKSS has no analogue of and whose job the
  home screen and the Open dialog already do; its one parent-side-useful export
  is `ROUTED_EXTENSIONS` (every routed key including the compound `post.msh`),
  if a file watcher ever wants it. `app/main/cadHost.ts`'s header records both.
- **WebAssembly memory faults must stay JavaScript errors.** Electron's main
  process has no V8 trap handler, so an out-of-bounds access in any kernel (OCCT,
  Gmsh, meshio++) raised SIGSEGV and ended the app. `containWasmFaults()`
  (`services/crashDumps.ts`) switches V8 to explicit bounds checks before the
  first kernel is compiled; `tools/e2e/wasm-fault.mjs` fails without it.
  `cadCompute.worker.ts` then repeats a call once after cad reports "the kernel
  has been reset".
- **`.FCStd` reaches the kernel as `"brep"`.** `resolveEffectiveSource` hands the
  document's own zip bytes on with format `"brep"` and cad's `readShape` detects
  the zip, so nothing past `readOcctSource` sees `"fcstd"`. The route format
  stays `"fcstd"`, which is what keeps it out of `BREP_FORMATS` (no save in
  place, no same-format export). `.xao` works the same way, except that it can
  be exported again; `runExportModel` sends every `isBRepExportTarget` to the
  kernel with the Parts, and refuses the open file as destination.
- **`.scad` shells out; `.csg` does not.** cad 1.12.0 added OpenSCAD as an
  import route: `.csg` (the evaluated form) is parsed and built kernel-side like
  any other B-rep source, but `.scad` is first converted to `.csg` by a
  **user-installed `openscad` binary**, which is why `cad/src/scadService.ts` is
  host-side and `CadHost.readOcctSource` — not the compute worker — is what
  calls it: a `.scad`'s `use`/`include`/`import` resolve relative to the source
  file, and the worker only ever receives marshalled bytes. Every OCCT path in
  `cadHost.ts` goes through `readOcctSource`, so nothing downstream ever sees
  format `"scad"`. The binary is configurable via the `cadOpenscadBinary`
  stateStore key (**Settings page ▸ CAD Viewer ▸ OpenSCAD Binary**), since
  cadHost is a port that reads the stateStore directly rather than the shim;
  `OPENSCAD_BINARY` remains the headless escape hatch for the MCP child.
  Backend (`cadOpenscadBackend`: auto/cgal/manifold) and library folders
  (`cadOpenscadLibraryPaths`, prepended to `OPENSCADPATH` for the conversion child only)
  ride the same path with the same headless twins (`OPENSCAD_BACKEND` env, inherited
  `OPENSCADPATH`); the Customizer tools (`list_scad_parameters` text-only,
  `convert_scad` writing a new `.csg`) are MCP-only and need no host work.
- **`renderService.ts` must stay OUT of the cad compute worker.** It imports
  playwright, which drags `playwright-core`'s unresolvable `chromium-bidi`
  requires into the bundle. `render_snapshot` is an MCP-only tool and the chat's
  cad server has its own kernel worker for it, so KKSS's worker deliberately
  omits that module — the flat namespace-spread map in
  `app/main/cadCompute.worker.ts` throws on a duplicate export name, so anything
  added there is checked at startup rather than silently shadowed.
- **Compound extensions are resolved by longest suffix, not by the last dot.**
  Both submodules moved to this (mesh 3.6.0, cad 1.5.1) because `case.post.msh`
  (GiD postprocess), `case.msh` (Gmsh) and `case.post` (permas) are three
  different formats sharing a last dot. `app/main/router.ts` therefore uses
  mesh's `meshExtname`, never `path.extname`. Note `.msh2` routes to **CAD**
  mode outright — cad 1.5.x reads it and mesh never registered it at all — the
  one format only cad can open. `.foam` used to route the same way for the
  identical reason (mesh's staging could hand its reader only a single file, and
  a `.foam` marker's real mesh lives in a sibling `constant/polyMesh/` *tree*);
  mesh 3.17.0 taught the staging to hold that tree, so `.foam` now opens in
  **mesh** mode like every other meshio-strategy format both sides claim —
  `router.ts` needed no code change, since the `cadOk && meshOk` branch already
  existed for exactly this shape. Scene formats route `three`-strategy to CAD
  and are claimed by neither mesh side: Collada `.dae`, AMF, USD, VRML and FBX
  are **host-comparable since cad 4.2** (the host runs Three.js's own loaders
  under Node with the viewer's unit/axis normalization) and accept every
  triangle operation like STL, though they stay import-only with no same-format
  writer. **Only `.3mf` remains display-only in Pre-Processing** (Post-Processing
  reads/writes it through meshio++); triangle-dependent operations refuse it
  *by name* through cad's `displayOnlyMeshMessage`, which is why `cadHost.ts`
  grew `requireComparableMesh`. A generic "requires an STL/OBJ/PLY/glTF" would
  read as a bug rather than as a designed boundary.
- **Tabs: one `WebContentsView` + one `CadHost`/`MeshHost` instance per open
  document, per mode.** Opening a document into a tab disposes only *that
  tab's* session (`CadHost.dispose()`/`MeshHost.dispose()`) and reloads only
  *that tab's* view — it never touches any other open tab, in either mode.
  `app/main/windows.ts`'s `MainWindow` owns the tab registry
  (`openTab`/`closeTab`/`setActiveTab`, `Record<Mode, Tab[]>` +
  `Record<Mode, activeTabId>`) via the exact terminal/chat lazy-create +
  `setVisible()` precedent, just N-of-a-kind instead of one singleton per
  mode — only the focused tab of the active mode screen is ever visible or
  bounded, plus its side-by-side split partner while split (`windows.ts`
  `splitPair`, an ordered `[left, right]` per mode that must contain the
  active tab: activating a tab outside the pair or closing a member clears
  it; `layoutMetrics.splitBodyRects` halves the body; both panes join the F6
  order; the pair persists in the session by document path and restores after
  the tabs reopen). Tabs reorder by strip drag or Alt+Arrow
  (`moveTabInRegistry`, order only); a hidden tab keeps its
  camera/edit-history/scroll state untouched and never reloads on a tab
  switch. The tab strip is its own overlay
  `WebContentsView` (`app/renderer/tabs/`, `tabs:toHost`/`tabs:toWebview`)
  floating over the mode view's menu-bar row — same level as the File bar —
  sized to its measured content width (reported by ResizeObserver; main clamps
  it to half the window) and hidden with the mode screens; the webview's
  menubar clears the same width through `--kkss-tabs-width` (set from shim.ts
  on load via `initialState` and on every tabsWidth host message, both bundles
  ignoring the unknown type). Restacked above the mode views on every
  `openTab`; part of the F6 order after the shell; crash recovery reloads the
  page and replays state from tabsReady. `app/main/index.ts`
  is the tab orchestrator: `createTab(mode)` builds the view + Host together
  (never split across two owners mid-construction), `cadHosts`/`meshHosts`
  are `Map<tabId, Host>`, and `activeCadHost()`/`activeMeshHost()` resolve
  "whichever tab is currently focused" for every caller that used to hold a
  singular `cadHost`/`meshHost` reference (the native menu, the terminal's
  cwd provider, the chat context suffix). **Two pieces of state are
  genuinely shared across every tab, not per-tab:** `app/main/cadBRepCache.ts`
  keys its worker-held B-rep cache entries by a `sessionId` each `CadHost`
  is constructed with (a stable per-tab id from `windows.ts`), and mesh's
  `FlowgraphController` (forks one shared child process) is constructed once
  in `index.ts` and injected into every `MeshHost` — it was already built
  ref-counted for exactly this multi-panel scenario, so it needed no
  rework. mesh 3.8.0's **`RunManager`** is the third such shared object and
  follows the identical rule (its own header says so): a solve outlives the tab
  that started it, so `index.ts` constructs one, calls `restore()` to re-adopt
  `<stem>.kratosrun.json` sidecars, injects it into every `MeshHost`, and
  disposes it on `will-quit`. It is also the only thing needing
  `context.workspaceState`, which is why `createMeshExtensionContext()` supplies
  two mementos. mesh 3.15.0's **`RecentMeshStore`** is the fourth, and the
  reasoning is subtler: it is backed *only* by `globalState` (= the app-wide
  `stateStore`), so per-tab instances would share the underlying list yet each
  keep their own `EventEmitter` and fire redundant `setContext` calls — one
  instance is the correct reading, not merely the cheaper one. Both providers
  now require it and `record()` on every resolve — since mesh 3.15.0
  `new MdpaEditorProvider(context, flowgraph, runs, recents)`, and since mesh
  3.21.0 `new VtkEditorProvider(context, flowgraph, runs, recents)` too (it took
  only `(context, recents)` before): the VTK provider now owns its own
  `PtController`, so Problemtype support extends to non-`.mdpa` formats, and
  `MeshHost.dispatchCase` fans out to both providers accordingly — the same
  shape `dispatchMenu`/`dispatchReload` already used.
  It no longer drives any UI: **File ▸ Open Recent** and the home
  screen both read KKSS's own app-wide `services/recentFiles.ts` (see the
  recents invariant below), rebuilt from `onDidChange` because an Electron menu
  is static once built.
  `cad 1.5.0`'s **linked cameras** are the mirror image: the extension keeps
  the flag and session list on its single provider, so KKSS keeps them in a
  module-level `liveHosts` registry in `cadHost.ts` instead. **Open (Ctrl+O) replaces the focused tab's document**, matching
  pre-tabs muscle memory exactly; **File ▸ New CAD/Mesh Tab** (or the tab
  strip's `+`) is the explicit way to open a second document instead. A tab is
  **dirty** when it has an unbaked edit tail on a source that can bake
  (`CadHost.isDirty()`, cad's `isDocumentDirty` predicate — the document chip and
  the tab dot share it); sidecars autosave on a debounce, so what a dirty CAD tab
  stands to lose is only the *bake*, never the edits. mesh
  3.18.0 gave its previews an app-level "unsaved changes" concept of their own
  (applying an operation marks the tab dirty; only `vscode.workspace.save`
  clears it — see the shim invariant below). **Closing a dirty CAD or mesh tab
  prompts Save / Don't Save / Cancel first** (`index.ts`'s `confirmDiscardTab`,
  mirroring `EditorService.confirmClose`'s exact dialog shape; Save =
  `host.saveDocument()`, and Don't Save on a CAD tab flushes its sidecars first
  so a not-yet-debounced edit survives the dispose), and quitting with any dirty tab open does the same, ahead of the
  text editor's own equivalent guard — both live on `main.win.on("close")`
  rather than adding a before-quit hold of their own. The one single-shot
  before-quit hold (uploads and the live shell, see the node-pty bullet) waits until
  those prompts can no longer cancel the quit, so a cancelled quit never finds its shell shut down. Replace-in-place opens also await this guard through `openFile` and
  `documentReplacementQueue`: menu, toolbar, recents and the first OS dropped
  file all preserve the document on Cancel or failed Save. Queued replacements
  capture the host/document and recheck it after consent; external launch opens
  reserve separate tabs and never replace unsaved work. Further dropped files
  (multi-file drop — roadmap, *Tab ergonomics and a side-by-side view*) each open in a new tab the same way, and
  `Ctrl+Tab`/`Ctrl+Shift+Tab`/`Ctrl+1…9` cycle tabs through `windows.ts`'
  `before-input-event` hooks (`onCycleTab`/`onGoToTab`); the strip's right-click
  menu (`tabContextMenu`) offers Close Others/Right (through the same per-tab
  discard prompts), Copy Path, Reveal and Reload from Disk. Entering a mode screen
  (`setScreen`) guarantees it has at least one tab, creating a blank one if
  the user closed every tab of that mode, so the viewer is never left
  literally empty. `.stl/.obj/.ply` are viewable in both modes — the active
  mode wins (`app/main/router.ts`). CAD-Preview 1.2 also claims
  `.mdpa/.vtk/.vtu/.med/.cgns/.exo/.e/.xdmf` via meshio++, but those keep
  routing to **mesh** mode (`routeFile(...)?.strategy === "meshio"`), which
  reads them natively; CAD's geometry-only importer stays reachable from its
  own Open dialog. cad 1.12.0's `.csg`/`.scad` are plain `occt`-strategy
  formats, so they route to **cad** with no `router.ts` change at all. **Pre →
  post is one-way synced:** a mesh exported from
  CAD/pre that post mode can display (`.mdpa`, `.vtk`, …) auto-opens in a
  **new** mesh tab, or refreshes and focuses an existing clean tab for the
  same resolved path (`CadHost.onMeshExported` in `app/main/index.ts`, gated
  by `modeForFile` so shared/CAD-only outputs never jump). Unrelated tabs and
  tabs with unsaved mesh operations are preserved. Document *routing* stays one-way
  (post → pre never opens tabs), but layer *structure* syncs both ways
  (`app/main/services/layerSync.ts`): CAD `<model>.layers.json` (presentation/drawing
  groups, `layer-N` ids, B-rep entity bags) and mesh `<stem>.kratosview.json`
  (view-only groups over blocks/parts/explicit ids) exchange names, colours,
  visibility and lock — never membership, which lives in incompatible id spaces
  and would be invented data. The merge is union-only (add + presentation update,
  never delete, no-op updates unreported) so repeats converge; direction is
  last-writer-wins by sidecar mtime; a missing sidecar is never conjured from
  nothing. Triggers are open/export/focus transitions (`onMeshExported` with the
  source path, `maybeSyncSharedLayers` for `.stl`/`.obj`/`.ply` on open + tab
  focus) — never a file watcher, which would rewrite a sidecar while its own
  panel edits it. The CAD default layer (`layer-0`) never syncs: mesh has no
  default concept. The text editor screen is **not** part of this tab model — it stays
  single-document with its own dirty-guard-on-close, unaffected.
- **node-pty is the ONLY native module and the ONLY shipped node_modules
  entry** (embedded terminal, `app/main/services/terminal.ts`). It is N-API:
  never add an electron-rebuild step — Windows/macOS use its npm-shipped
  prebuilds, Linux compiles during `npm ci` (keep its `allowScripts` entry in
  package.json or the binaries never materialize). That compile runs the
  hoisted `node-gyp` (via `@electron/rebuild`), which pipes the downloaded
  Node headers into a file-less `tar.extract()` that tar 8 removed; tar 7 is
  vulnerable, so `overrides.node-gyp.tar` points at the in-repo
  `tools/deps/node-gyp-tar` (tar 8 + that one streaming form, copied into the
  Docker image before `npm ci`; `test/nodeGypTarShim.test.ts`). Never pin
  node-gyp back to tar 7. The adapter stays in the builder. Keep node-pty
  external in esbuild's mainConfig. Release jobs build on the target OS and
  architecture, so the shared electron-builder.yml files list filters its
  prebuilds with `${platform}-${arch}`. **Keep one top-level files list.**
  Platform-specific exclusion lists can copy the source tree into the app
  and cause duplicate writes on Windows. The Docker build checks the
  packaged app root before copying it into the runtime. Pages that need
  runtime-injected styles (terminal's xterm.js) may relax CSP to
  `style-src kkss: 'unsafe-inline'` — that page only. node-pty's exit callback has
  no exception guard, so quit must observe a live shell's exit before `will-quit`:
  `before-quit` awaits `TerminalService.shutdown()` (bounded SIGHUP → SIGKILL in
  `services/terminalShutdown.ts`), and the exit listener must never throw.
- **The bottom panel is one view with four tabs, and the terminals in it are many.**
  `services/terminal.ts` holds a `Map<id, Session>` (cap `MAX_TERMINALS` = 8): every
  `term:*` message carries the session id, scrollback is kept per session
  (`MAX_SCROLLBACK_CHARS`) so a reloaded panel (`termReady`) is answered with the live
  list and **never respawns a shell**, and quit must end **all** of them — `shutdown()`
  runs `endShell` on every session concurrently (plus any shell mid-close, tracked in
  `closing`), `hasLiveShell()` is "any", and `onExit` still never throws. A closed
  session is dropped from the map *before* its exit lands, so the exit notice is
  skipped for it, but quit still waits for it. `View ▸ New Remote Shell…` opens a NEW
  terminal; it no longer replaces the running one. The Messages / Progress / Log tabs
  and the memory footer are plain DOM in the same `terminal` view (so hiding a tab never
  restarts a pty); their data is `services/outputCore.ts` (pure: `EntryLog`,
  `ProgressRegistry`, `sampleMemory`) behind the Electron-free `outputBus.ts` singletons,
  streamed by `outputPanel.ts` over `out:toHost`/`out:toWebview`. Feed them through the bus
  (`logMessage`, `logOutput`, `progress.begin/finish`) — never straight to the panel — and
  never let a hook throw or block: every bus call is exception-safe by construction. The
  shell's **Alerts** bell counts warn/error entries since `outputBellSeenAt`
  (`osNotifyCore.unreadWarnings`, pushed on `panels`, re-pushed by an `EntryLog`
  subscription); activating it marks them seen and calls `OutputPanel.showWarnings()`
  (Messages tab + the combined `warn+` filter). OS notices (`services/osNotifyCore.ts`:
  settled plans, MCP jobs, cloud sync conflicts via the `onConflict` sync dep, downloaded
  updates via `attachUpdateReadyHandler`, repeated view crashes) show only while unfocused
  and execute their `Notice.show` after focusing — the toast action's twin. The
  registry only cancels what supplied a `cancel` handler, and a progress item's
  finish must be reached on every path (`finally`), or a row runs forever. Nothing is
  persisted or transmitted; credential-shaped tokens are scrubbed on entry.
  `kratos.run.launchMode: "terminal"` (mesh 6.4+) reaches this panel through
  `window.createTerminal` in the shim: `TerminalService.openHostTerminal`
  creates a shell-backed session with custom title/cwd and an env overlay over
  `externalProcessEnv(process.env)`, `writeSession` writes input and
  `disposeHostTerminal` closes it; `index.ts`'s hook shows the Terminal tab via
  `OutputPanel.showTerminal()` and refuses beyond `MAX_TERMINALS` naming the
  limit. The run's driver still owns its sidecar/stop sentinel. The
  assistant's view is the read-class `app__messages_tail`. Settings `output.showMemory`
  and `output.autoReveal` live in the Terminal category. Screenshots (`output-*.png`) come
  from `tools/e2e/output-panel.mjs` via `npm run docs:screenshots -- --output-only`.
- **Docker web deployment streams the unmodified desktop app.** `docker/`
  (Dockerfile + `entrypoint.sh`) + root `docker-compose.yml` (build) /
  `docker-compose.ghcr.yml` (pull) run the app headless (Xvfb + openbox +
  x11vnc + noVNC on port 6080) — no app-code fork. Invariants:
  - **The image is multi-stage and the runtime stage carries only
    `release/linux-unpacked` + the X/VNC stack.** The builder runs
    `npm run dist:dir`, so `electron-builder.yml`'s `files` rules stay the one
    source of truth for what the app needs at runtime — never hand-copy `out/`
    into the runtime stage as a second, drifting list. Nothing Node-, npm- or
    source-shaped may reach it (CI asserts `npm` is absent).
  - It runs as the **non-root `kkss` user (uid 1000)**; settings live at
    `/home/kkss/.config/kkss`. The packaged app stays root-owned so the runtime
    user cannot modify its own binaries.
  - The entrypoint's Electron flag set **must stay in sync with
    `tools/smoke.e2e.mjs`/`tools/e2eShared.mjs`** (the CI-proven headless
    config), must launch with `env -u ELECTRON_RUN_AS_NODE`, and launches the
    **packaged binary** (`$KKSS_BIN`), not `node_modules/.bin/electron`. It
    supervises every process it starts (`wait -n` over tracked PIDs) and
    forwards SIGTERM, so one dead child takes the container down rather than
    leaving it "up" serving nothing. `xdpyinfo` (from `x11-utils`) is what the
    readiness poll and healthcheck depend on — keep the package.
  - The build context requires initialized submodules; `docker/*.sh` must stay
    LF (`.gitattributes` enforces this — the scripts run inside the Linux
    container). There is deliberately **one** `.dockerignore`: a
    `docker/Dockerfile.dockerignore` would silently override it.
  - `.github/workflows/docker.yml` lints, builds, boot-checks and scans the
    image per architecture on its own native runner (amd64 + arm64 — QEMU is
    impractical and `--platform=$BUILDPLATFORM` is wrong for a packaged
    Electron binary). On `v*.*.*` tags each arch pushes **by digest** and a
    `manifest` job merges them into one multi-arch tag on **GHCR**
    (`ghcr.io/loumalouomega/kkss`, built-in `GITHUB_TOKEN`) and **Docker Hub**
    (`vmataix/kkss`, `DOCKERHUB_USERNAME`/`DOCKERHUB_TOKEN` secrets).
    Base and Kratos verification builds pull current base images and bypass
    only the `runtime-base` cache so Debian security updates are installed;
    apt repository changes do not invalidate cached RUN instructions. Keep
    builder-stage caches and reuse the checked layers when publishing rather
    than refreshing packages again. Fixable HIGH/CRITICAL findings gate the
    base-image scan on every branch and release.
    User docs live in `doc/guide/web-deployment.md`.
  - The browser gateway is `/opt/kkss-web`: local bcrypt users and OIDC are
    mutually validated, sessions are HttpOnly and CSRF-protected, and identity
    forwarding headers are stripped before proxying. `/healthz` is the only
    unauthenticated application route. The gateway's internal activity and
    shutdown calls use a per-start token on loopback; it must never be exposed
    through Caddy.
  - **Workspace files are served by the session gateway itself** (`docker/web/files.go`):
    `/files/` listing, attachment downloads and CSRF-protected uploads from
    `KKSS_PROJECT_ROOT` (default `/workspace`), size-capped by
    `KKSS_FILES_MAX_UPLOAD_BYTES` (default 512 MiB), confined by symlink-resolved
    prefix checks (external symlinks refused, like the companion's
    `--followExternalSymlinks=false`). There is no File Browser companion any
    more — broker, Kubernetes and both compose files stopped provisioning one;
    legacy `files` containers/volumes from older state are untracked leftovers
    an operator can remove. The CSRF gate no longer exempts `/files/` (that
    exemption existed for the companion's own auth flow); the internal-bearer
    hop from the broker still bypasses it, as everywhere.
  - `managedConfig.ts` is an in-memory startup overlay. Environment and
    secret-file values win over `state.json`, managed Settings controls are
    disabled, and `stateStore.update` rejects writes for managed keys. A
    streamed session is a trusted-user deployment: a terminal user can inspect
    process environment values.
  - `docker-compose.multi.yml` uses the broker's Docker socket only; user
    containers receive no socket, privileged mode, or arbitrary host mounts.
    Session IDs and owner hashes are persisted and Docker labels are checked on
    every restart before a session is reused. The Kubernetes reference applies
    the same ownership contract with PVCs, Secrets and non-root Pods.
  - `docker-compose.gpu.yml` is an opt-in Intel/AMD path. The default SwiftShader
    Electron flags must remain byte-stable; the EGL/TigerVNC path is incomplete
    until a render-device CI runner proves it.
- **One instance, and one queue for "open this path".** `app/main/index.ts`
  takes `app.requestSingleInstanceLock()` at module load; the loser prints a
  diagnostic and quits, and its argv reaches the winner via `second-instance`
  (focus the window, then `openFile`). This is a data-integrity invariant, not
  a nicety: two instances share one `userData/state.json`, and since the store
  rewrites it whole, the loser's first write would discard everything the
  winner changed — including the encrypted API key and MCP bearer token.
  macOS `open-file` fires **before** `app.whenReady()`, so it is queued in
  `pendingOpen` and flushed at the end of the ready block through the *same*
  path the CLI argument uses — never add a second deferred-open mechanism. A
  forwarded relative path resolves against the *other* process's
  `workingDirectory`, which is why `fileArgFrom()` takes a cwd. The
  count-based argv slice is deliberate (`electron out/main.js` must not open
  `out/main.js` as a document). `KKSS_ALLOW_MULTIPLE_INSTANCES=1` opts out and
  **`tools/e2eShared.mjs` sets it** — the harness relaunches repeatedly and
  SIGKILLs the tree between runs, so a leftover lock would make every later
  launch quit on startup. The lifecycle suite explicitly enables the lock with
  an isolated profile and verifies acquisition, forwarding and reacquisition.
- **An unreadable file is always answered, never dropped.** `openFile()` and the
  external-launch paths (argv, second-instance, `open-file`/`open-url`) share
  `reportUnsupported` in `index.ts`: one warning toast naming the file and
  `unsupportedSuffix()`'s longest-suffix extension (never the last dot), with a
  **Supported formats** action to `guide/file-formats`. `launch.ts` keeps
  `localLaunchFile` strict (only routable files enter the queue) and exposes
  `unsupportedLaunchFile(s)` for the rest — an *existing* file only; missing
  paths and non-open `kkss://` URLs stay silent. There is no "try the other
  mode" wording on purpose: `modeForFile` already sends every claimed format to
  its owning mode, so an unroutable file is unknown to both. `toast()` takes an
  optional `ToastAction`; main retires such a toast on click or after 15 s
  because the shell never auto-removes a toast that has buttons.
- **`state.json` is written atomically, and never with a bare `writeFile`.**
  `app/main/services/jsonStore.ts` (the Electron-free half of `stateStore.ts`,
  split out to be testable — same shape as `chat/secretCodec.ts` under
  `chat/secrets.ts`) writes a sibling temp file, fsyncs it, and renames it over
  the target behind a single-writer chain — now via the shared
  **`services/atomicWrite.ts`** helper, which also backs cadHost's eight sidecar
  writers and keys its own chain by **resolved path**. That per-path chain is
  not optional once a temp name is involved: two overlapping writes would share
  `<file>.<pid>.tmp` and the second `rename` would fail with ENOENT, and two
  such overlaps exist (`flushSidecars()` clears the six debounce timers but
  cannot cancel one that has *already fired*, and `cad-preview-macros.json` is
  a per-*folder* library two tabs in one directory both write). The sync variant
  skips the fsync and the Windows rename retry on purpose — it runs on the quit
  path — and uses a **distinct temp name** (`.sync.tmp`): it bypasses the chain,
  so a shared name would let an async write that is mid-`open()` end up holding a
  handle to the file the sync write has just renamed into place, and its stale
  snapshot would land in `state.json` after all. `services/sidecarSuffixes.ts` is the single owner of the sidecar names,
  imported by `cadHost.ts` and the cloud layer so the two cannot drift. Both properties are load-bearing:
  the safeStorage-encrypted LLM key and the meta server's bearer token live in
  that same file, so a torn or interleaved write loses every setting *and* both
  credentials, and the store's silent corrupt-file fallback then boots the app
  looking factory-fresh. A still-queued write absorbs later mutations (the many
  fire-and-forget `void stateStore.update(...)` callers depend on that
  coalescing). `will-quit` cannot await, so it calls `flushSync()` **first**;
  an async write in flight can only resume after that returns and re-checks
  `stopped` before its own rename, so it can never overwrite the final state.
  `JsonStore` is instantiated **per file** — `state.json` plus one per chat
  conversation and one for their index — so each file owns its own chain.
- **Cloud documents are staged locally, and the staging path is the only path
  the rest of the app ever sees.** `services/cloud/` downloads a remote file into
  `<userData>/cloud-cache/<provider>/<opaque-id>/<original filename>` and hands
  *that* path to `openFile()`, so routing (`router.ts`'s longest-suffix rule),
  `allowRoot()`, both hosts' `fs` calls and the submodules' own MCP servers keep
  working unmodified — nothing below the staging layer knows a file is remote.
  It had to be this shape: every consumer of an opened path assumes a real file
  on disk, and the zero-modification rule forbids teaching the submodules'
  `node:fs` calls a provider API. The filename is preserved byte-for-byte
  (routing is extension-driven, so `case.post.msh` must survive) and **one
  directory holds exactly one document plus its sidecars**, which is what makes
  cad's `${modelPath}.parts.json` siblings work with no cadHost change and makes
  "every other non-artifact file here is a sidecar" safe rather than a guess.
  `allowRoot()` is still called per-document on that directory by
  `CadHost.openPath` — **never** on `cloud-cache/` itself, which would make every
  cached document from every account fetchable by any webview. Write-back is
  **watcher-driven, not host-driven**: `mesh/src/meshExport.ts`'s `saveMesh()`
  overwrites `ctx.fsPath` with a bare `fs.promises.writeFile` inside the
  submodule and never reports the path back, so a save can be *observed* but
  never *intercepted* — hence one chokidar watch per staging directory (the bare
  `"*"` pattern added to `services/watcher.ts`), coalesced on a 3 s debounce that
  swallows cadHost's 500 ms one. The watch is `depth: 0` unless the format
  declares **companions** (`cachePathCore.companionsFor`, the only allow-list:
  XDMF/XMF → sibling `<stem>.h5`, `.foam` → `constant/polyMesh/`, ≤ 2 levels,
  ≤ 200 files). "Every other file here is a sidecar" no longer holds, so a nested
  path uploads only if `isCompanionPath` accepts it. A companion is document
  content, not derived state: **download** (`companions.ts`, in `stage()`) fails
  the open on any error — a half mesh is worse than none — and **upload** follows
  the document's conflict rule per file (`CloudEntry.companions` baselines;
  missing baseline ⇒ conflict copy beside it), creating remote folders through
  the providers' idempotent `ensureFolder`. A pass records what landed, so a
  retry never re-uploads a file against its own stale baseline. Local deletes are
  never propagated. Conflicts are detected by stored remote revision — Drive
  `headRevisionId`, Dropbox `rev`, Graph **`cTag`, never `eTag`** (which also
  moves on metadata-only edits and would manufacture a conflict copy every time
  OneDrive touched the file) — with the wire-level precondition carried
  separately, since Graph's `if-match` accepts only `eTag`; a missing baseline
  counts as a conflict, because a spurious copy is tidy-up and a clobbered
  remote edit is lost work. On conflict the local file is untouched and uploaded
  beside the remote one, named with `meshExtname`'s longest-suffix split so
  `case.post.msh` stays routable, after which the remote's revision is adopted as
  the new baseline or every tick would conflict forever.
  `cad-preview-macros.json` is deliberately **not** synced: per-*folder* library,
  per-*file* cache, so uploading it would let two models from one remote folder
  overwrite each other's macros. `before-quit` gets one flag-guarded
  `preventDefault()` (shared with the live shell) to drain in-flight uploads (10 s cap) because `will-quit`
  cannot await an HTTPS upload; anything still pending stays `dirty: true` in the
  manifest and is reported on the next launch. Recents carrying a `cloud` ref are
  **exempt from the existence prune** and re-download on click. **Session restore
  stays synchronous but does re-download**: the session itself stores each cloud
  tab's ref (`ModeSession.cloud`, from `CloudService.refFor`) because nothing else
  can supply it — eviction deletes the manifest entry together with the file, the
  staging path is a one-way hash, and recents is capped. `planRestore` keeps a
  vanished cloud file as a *pending slot*; restore makes its tab at once (so tab
  order and focus are right) and `restoreCloudTabs` fills it afterwards
  (`services/cloudRestore.ts`, effects injected): one download at a time, only
  into a placeholder that is still blank — the result is re-checked *after* the
  await — one "not signed in" message per provider (its other tabs skipped
  without a request), any other failure closes just that placeholder. It uses
  `openPath`, not `openFile` (no focused-tab replace, no dirty guard, **no
  recents**), and `pendingCloudTabs` keeps a still-downloading tab in the saved
  session so quitting mid-download does not lose it. OAuth is **bring-your-own client** — the user pastes their own client ID
  (+ secret where the provider issues one; a Google "Desktop app" secret is
  explicitly not confidential) — with PKCE + `state` over a one-shot 127.0.0.1
  loopback redirect built on `metaServer.ts`'s listen/error/Host-check handling;
  tokens go through `chat/secrets.ts`. **No KKSS-owned client id is ever baked
  in.** Zero new dependencies: all three providers are plain REST over
  `net.fetch`, `node:crypto`, `node:http`, `node:stream` and the already-shipped
  `chokidar`. Both Drive and Graph take a **simple-upload path below ~4 MB**
  (Drive `uploadType=media`/`multipart`, Graph `PUT .../content`): a sidecar is a
  couple of KB, so a resumable session would be three round trips for nothing —
  and neither provider can finalise a *zero-byte* resumable session at all, so
  this is a correctness path, not just an optimisation.
- **Remote (SSH) sessions reuse the cloud staging layer, and drive the system `ssh` binary only.**
  `ssh` is a fourth `ProviderId` (`STAGED_PROVIDER_IDS`; `PROVIDER_IDS` remains the three
  OAuth accounts so the Cloud Accounts menu is unchanged). `providers/ssh.ts` +
  pure `providerCore/sshCore.ts` implement `CloudProvider`; `accountId` is the host and item
  ids are `host:/abs/path`, so staging (`cloud-cache/ssh/<opaque>/<filename>`), the manifest,
  `CloudSync`, `conflictCore`, companions, recents and session restore are shared and unchanged.
  Non-negotiable: every batch ssh call is `-o BatchMode=yes` (KKSS never sees a password or
  passphrase; no JS SSH library — the second-native-module Non-goal), `isValidHost` rejects a
  leading `-`, and every path goes through `shQuote` — a path is data, never command text.
  Since authenticated-ssh connection sharing shipped, batch calls may also name a shared-session control socket
  (`ControlMaster=auto`/`ControlPersist=10m`, `services/sshControl.ts` glue over pure
  `sshCore` args): the interactive remote shell authenticates once and creates the master,
  batch calls (file provider, remote runner, remote Kratos MCP via the injected
  `sshControlPath` dep) ride it, masters close on `will-quit`, and an auth failure's wording
  points at signing in through a remote shell first (`sshAuthHint`, also appended by
  `classifyStartupFailure`). The setting is `remote.sshShareAuth` (default on); Windows
  OpenSSH has no connection sharing, so there it resolves to no control path.
  Revision is `mtime:size` with no wire precondition (check-then-upload; a narrow race remains,
  mitigated by conflict-copy-on-doubt); upload is `cp -p` + temp file + `mv -f`. The terminal's
  remote target is one-shot (`TerminalService.openRemote`). `remote.kratosHost` swaps the
  Kratos MCP spec for `ssh … uvx kratos-mcp-server@<pin>` in `McpManager.connectAttempt`,
  skipping the local uv runtime *and* the local `kratosEnvDelta` (both describe this machine);
  `classifyStartupFailure` words ssh failures as `unknown` so the banner never offers a local uv
  install for a remote problem. The remote split (Kratos paths on the host, CAD/mesh staging
  paths local) is told to the assistant through the **context suffix**
  (`currentFiles().kratosHost`, `staging copy of host:/path`), never `SYSTEM_PROMPT`.
  **Guided solves can run on the ssh host (first slice).** With `remote.kratosHost` set,
  `WorkflowService.remoteSolver()` routes *solve* tasks (only) to `workflows/remoteRunner.ts`: it
  uploads the run's `input/` directory plus a generated `run.sh` (`sshCore.remoteRunScript`) to
  `kkss-runs/<study>-<run>` under the login dir, starts it `setsid nohup`, and the script owns a
  remote `receipt.json` (`running` + pid, then a terminal state; exit 0 ⇒ `succeeded` with an explicit
  "convergence not established" note, a `cancel` marker ⇒ `cancelled`; the script traps TERM so
  the group kill reaches the solver but not the receipt writer). Intent is persisted by the queue
  first; failures before the launch command return `failed`, an unknown launch outcome throws (⇒
  `uncertain`, never retried), a receipt for another owner/request throws, and a `running` receipt
  whose pid is gone reads `uncertain`. On a terminal receipt `lookup` lists the run's outputs
  (`listOutputsCommand`: files under `input/` newer than `run.sh`, plus `stdout.log`, each with a
  remote sha256), downloads them into the local `runDirectory` through `downloadCommand`, verifies
  the checksum (a mismatch deletes the file), and returns them as `result`/`log` artifacts with
  project-relative references; the download is idempotent and any failure reads `uncertain` so
  the next tick retries (caps: 500 files, 2 GB). `validate` probes the host (`python3`, importable
  `KratosMultiphysics`, `nproc`) and rejects a thread count above the host's CPUs; the queue's CPU
  budget uses the last probed remote count while a host is set. Mesh/generate tasks stay local by
  design (the WASM kernels are local; generated inputs are uploaded). Home's `EnvironmentReport` is
  host-aware while a host is set (`checkRemoteEnvironment`: the same probe script over ssh, `nproc`, a `mkdir -p kkss-runs`
  writability check, `host` on the report, the host in every cache key; the local uv tool runtime is reported unused);
  `tools/e2e/remote-env.mjs` drives it through a fake `ssh`/`python3` on `PATH`. A queued solve is
  tested end to end through the real `WorkflowService`/queue/`RemoteRunner` with a local `sh` standing in for ssh
  (`workflows.test.ts`); that test caught a real defect — `run.sh` `cd`s into `input/`, so a *relative* run directory
  sent the log and terminal receipt to the wrong place and the run stayed `running` forever — fixed by resolving
  `d` to an absolute path first (`remoteRunScript`; regression in `remoteRunner.test.ts`). The system prompt now
  describes `solvesRunOn`. Verified against a real loopback sshd from a Linux client (`test/sshdLive.test.ts`, opt-in via `KKSS_SSHD_HOST`: open/write-back/conflict copy, `ssh -tt` shell, detached solve with checksum-verified downloads, group cancel); not done: Windows/macOS clients and a non-loopback host (the roadmap item *Verify remote guided workflows on a real sshd and on Windows/macOS clients*). **Guided solves can run under a batch scheduler (roadmap item *Scheduler submission on the ssh host*).** With `remote.scheduler` set (slurm/pbs; partition/account/walltime/extra-directives rows beside it, read live via `schedulerConfig()`), `WorkflowService.solveRunner` picks `workflows/schedulerRunner.ts` between the MPI and direct-remote runners: same `prepareRemoteRun` upload + on-host receipt contract, but launch is `sbatch`/`qsub` (directives whitespace-split and shell-quoted verbatim), the job id is captured onto `Receipt.jobId`/`detail`, lookup consults squeue→sacct (or qstat) only when the run.sh receipt is missing or its pid died — terminal scheduler-failed/cancelled then wins without inventing artifacts, unrecognized/absent scheduler state is `uncertain`, never resubmitted — and cancel writes the run.sh cancel marker *before* `scancel`/`qdel` so the trap records `cancelled`, not `failed`. `EnvironmentReport.scheduler` is probed on the remote check. Verified with fake scheduler binaries on PATH through the real runner (`test/schedulerRunner.test.ts`); no live cluster run yet.
- **`services/webGuard.ts` is the floor under every web contents** (navigation limited to the app's schemes, `window.open` only to the OS browser for web/mail links, deny-by-default permissions with a reviewed allow-list in `webGuardCore.ts`, refusals logged via `console.warn` into `eventLog`). It is installed from `web-contents-created`, so a new view or dialog needs nothing; a service wanting narrower rules sets its own handler afterwards (`manual.ts` checks `externalOpen()` before calling `shell.openExternal`). Every `WebContentsView` (`windows.ts`) and dialog window (`about`, `license`, `whatsNew`, `settingsWindow`, `manual`, `quickPick`, `plotPanel`, `staticReport`) runs with `sandbox: true`, `contextIsolation: true` and `nodeIntegration: false`, verified across all pages by `tools/e2e/web-guard.mjs`. Adding a permission is a reviewed change to `ALLOWED_PERMISSIONS` (the one exception so far: `hid-device` for the 3D mouse, scoped by the `select-hid-device` handler to the 3dconnexion vendor id — `pickHidDevice` in the core).
- **Every `WebContentsView` is created with `sandbox: true` and wired through `wireView()`** (`windows.ts`),
  which owns both zoom re-assertion on `did-finish-load` and renderer-crash
  reporting — adding a view without it silently opts that view out of both.
  windows.ts only *reports* (`MainWindowHooks.onViewCrash`); the recovery
  policy lives in `index.ts`, which owns the host maps. Recovery is a reload,
  plus replaying a mode tab's file through `openPath()` — never both for a tab,
  since `openPath` already reloads and `MainWindow.reloadView` would race it.
  It leans entirely on the ready-handshakes that already exist (`shellReady`,
  `editorReady`, `termReady` reusing the live pty, the chat's main-side
  transcript, a provider's `ready`), which is why it needs nothing from the
  submodules. (The chat's transcript is now on disk too, so a crash mid-turn
  costs at most the debounce window.) It is bounded per view inside a time window so a reproducible
  crash cannot loop, honors the per-tab rule (recover one tab, never a whole
  mode), and **`unresponsive` is deliberately not wired to it** — that fires on
  any long synchronous parse, exactly what both viewers do on a large mesh, so
  reloading on it would destroy a working session mid-load. It only feeds
  `unresponsiveGuard.ts` (pure, effects injected): after 30 s unresponsive the
  user is *asked* Wait / Reload; Wait doubles the next delay (cap 10 min), a
  recovered/closed/reloaded view or quit cancels and aborts the dialog, and
  **Reload is reachable only through the click** — through `recoverView`
  flagged user-initiated (not counted against the crash-loop budget).
- **The project folder is a default, never a fence.** `services/projectRoot.ts`
  seeds the terminal's cwd, file-dialog start folders, the chat context suffix
  and the shim's `workspaceFolders` — and refuses nothing. It is deliberately
  **not** wired to `protocol.ts`'s `allowRoot`, which stays per-document:
  widening that allow-list to the root would silently make every file under it
  fetchable by a webview, i.e. build a fence out of the thing that was decided
  not to be one. The one place it *is* consulted for scope is the chat's
  "Always allow in project folder" grant (see the tool-gate bullet), which is
  a prompt-skipping convenience, not a fence.
  Two levels: `explicit()` (chosen, persisted under `projectRoot`) and
  `effective()` (explicit, else the focused document's directory). **Consumers
  use `effective()`, so with no explicit root behavior is byte-identical to
  before the concept existed**; only `explicit()` is ever *displayed* or given
  to the shim, because an inferred root changes with the focused tab and would
  also bake a developer's absolute path into the committed docs screenshots. A
  stored root that is gone degrades to "none" on read but is never erased (an
  unmounted share must not silently forget the setting), which is why the menu's
  Clear uses `isSet()` rather than `current()`.
- **`workspaceFolders` is populated for an explicit root only, and that is a
  safety decision.** `ptController.discoverExternal()` does not merely *locate*
  `<root>/.kratos/problemtypes` — it **executes** what it finds (sandboxed: a
  `node:vm` context with no `require`/`process`/`fs`, `codeGeneration` off, 2 s
  timeout). Gating on the explicit root means opening a mesh that happens to sit
  beside such a directory never runs it; only a deliberate File ▸ Open Folder…
  does. It must also stay a **getter** on the shim's `workspace` object — the
  old static property was evaluated once at import and could never track a
  changing root — and it reaches the shim through `__configureVscodeShim`'s
  hooks, whose default returns `undefined` rather than throwing like the other
  hooks, since this is a passive read submodule code makes at any time.
- **`services/dialogs.ts` is the one place the dialog default is injected.** A
  `defaultPath ?? projectRoot.effective()` there covers cadHost *and* every mesh
  dialog, because esbuild aliases `vscode` to the shim and the shim funnels
  `defaultUri` through it — so this needs no submodule edit. `??` and not `||`:
  a caller that knows better always wins, which is what keeps mesh's
  document-relative save/export defaults intact. **`services/editor.ts` is the
  one bypass** — it calls Electron's `dialog` directly, parented to the window
  for its dirty-buffer modality, so it applies the same default itself.
- **The terminal picks up a root change on its next shell, never the running
  one.** node-pty has no chdir and the cwd is read once at spawn, so a change
  toasts what actually happened instead of appearing ignored — the same contract
  the neighbouring `terminalShell` setting already states.
- **Recents are recorded at exactly one choke point.** `openFile()` in
  `index.ts`, which is why every user-facing open is routed through it. The
  three `host.openPath()` callers that bypass it — crash replay in
  `recoverView`, `openLatestResults`' new-tab branch, and `onMeshExported` —
  and session restore all deliberately record **nothing**: none is "the user
  opened this file", and recording them would let a crash silently reorder the
  list or a derived artifact outrank the model actually opened. De-duplication
  is by path with the `mode` refreshed, so a format both modes read
  (`.stl`/`.obj`/`.ply`) is one row remembering where it was last opened, not
  two rows one of which reopens in the wrong mode. `services/recentFilesCore.ts`
  reuses `recentKey`/`recentLabel`/`recentDescription` from the submodule's
  vscode-free `mesh/src/recentMeshesCore.ts`, but **not** its
  `recordRecent`/`parseRecentList`, which construct a bare `{path, openedAt}`
  and would drop `mode`. mesh's own `RecentMeshStore` still runs (both providers
  take it as a constructor arg) but drives no UI.
- **The mesh extension's `globalState` is unprefixed, so its keys are reserved
  app-wide.** `mesh/meshHost.ts` maps `globalState` straight onto `stateStore`
  with no namespace (only `workspaceState` gets a `workspace.` prefix), so
  `recentMeshes`, `sceneTheme` and every other key the submodule writes share
  one flat space with KKSS's own — and a mesh bump can claim a new one. **Check
  a new key against the submodule tree before using it**; `recentFiles`,
  `session` and `restoreSession` were chosen that way.
- **Recovery is offered, never applied, and ownership is pid + start time.**
  `services/recovery.ts` (glue) over `recoveryCore.ts` (pure) checkpoints a dirty
  mesh tab's operation recipe and the dirty editor buffer into
  `<userData>/recovery/<pid>-<startSeconds>/` through `atomicWrite.ts`, clears
  them on save/revert/close, and removes the folder on a clean `will-quit`. A
  folder is orphaned when its pid is dead **or reused** (a different start
  time); an unreadable start time on a live pid keeps the folder — a kept
  orphan is tidy-up, a deleted live checkpoint is lost work. Orphans (plus the
  legacy flat files `saveForShutdown` writes) are listed on Home with Restore /
  Show / Discard, keyed by an opaque string main re-validates; they stay until
  the user decides. A mesh restore opens a **new** tab through the provider's
  own `restoreOpsFromBackup` (the shim's `Uri.parse` round-trips `file://`
  strings for exactly this), is refused when the source changed or vanished, and
  discards the old entry only after the restored tab has re-checkpointed. The
  editor restore refuses over unsaved editor text and never writes the user's
  file. Restores record nothing in recents. CAD tabs need none of it. Task codes
  stored with a checkpoint (`kratosRun`) are translated by the Home renderer,
  never stored as prose. Chat parity: none.
- **Session restore is opt-out, prunes first, and never records.** Gated by
  `KKSS_E2E` (the e2e harnesses launch the real app, so a restore would perturb
  every case and screenshot unless `KKSS_E2E_RESTORE=1` opts in), `KKSS_NO_RESTORE=1`, and **Settings ▸ Restore Last
  Session**; the gate covers restoring only — recording and saving stay live, or
  the docs' home-screen shot would have an empty recents list. It persists each
  mode's files plus the focused **path** (tab ids are a per-process counter; an
  index shifts when pruning drops an earlier file) and degrades a stored
  `"editor"` screen to `"home"` at capture time, since that buffer is
  `EditorService`-owned and unpersisted. Missing paths are pruned **before**
  anything opens: both hosts' `openPath()` is synchronous and never stats the
  file, so a vanished path becomes a ghost tab whose error only ever appears as
  an in-pane banner. Restore opens with `openPath()` (append, mode already
  known, no recording) and closes the blank starter tab. The one exception to
  "prune first" is an evicted **cloud** document whose ref the session carries:
  it keeps its slot as a placeholder tab and is downloaded in the background (see
  the cloud invariant above). `saveSession()` must
  run **before** `stateStore.flushSync()` in `will-quit` — that call sets the
  store `stopped`, after which queued writes return early. A launch-time file
  wins, taking the screen and its own tab so it never overwrites a restored
  document, and it still flows through the single deferred-open mechanism.
- **Menu bar holds app-level items only.** Viewer actions (quality, fields,
  find entity…) live in the submodules' own toolbars — don't duplicate them
  in the native menu. Customisable accelerators are the table in
  `services/keybindingsCore.ts` (pure): `keybindings.json` in userData maps
  command ids to accelerators, validated once at startup (unknown id,
  duplicate against the effective assignment, OS-reserved and malformed
  entries dropped with a problem each, listed in Help ▸ Keyboard Shortcuts),
  and `menu.ts` applies overrides only through its `accel(id, fallback)`
  helper. The Shortcuts window's table is walked from the built menu itself
  (`Menu.getApplicationMenu()`), so it cannot drift from what runs. App preferences go in the settings registry (Settings
  page, see the invariant below), persisted via
  `stateStore` (`sceneTheme` is shared with the mesh viewer's own theme
  toggle; it reaches views through `initialState` on their next file load).
  The one deliberate exception is **Edit** (`services/editMenu.ts`, pure template
  builders, tested in `test/editMenu.test.ts`): clipboard roles plus Undo/Redo
  routed by focus (`historyRoute`: a focused text field or the editor screen gets
  the native command, a Post-Processing tab the mesh history, a CAD tab
  `CadHost.dispatchHistory`, which posts the viewer's `undo`/`redo`). The two
  items are stateful, not static: mesh 5.43.0's `historyState` embedder event
  (posted on `ready` and on every history change) rides the fake panel's
  existing `onPost` seam — the one that mirrors `documentInfo.dirty` — into
  `MeshHost`, whose `historyState()` plus a `kkss-focus` page report
  (`app/renderer/view/shim.ts` posts editable-focus changes through the shared
  `__kkss` bridge; `viewPreload.ts` relays it on the mode channel; CadHost
  consumes and ignores it) feed `index.ts`'s `editMenuState()`, which resolves
  the surface through `services/editSurface.ts` (pure, `test/editSurface.test.ts`):
  a focus report wins while it still names a surface that is on screen, and the
  current screen otherwise — a headless launch (Xvfb, no window manager)
  delivers no report at all, and a shell report never wins, so Undo must not
  fall back to the native command while a document screen is what is shown. The menu is
  static once built, so every webContents `focus` event (`MainWindowHooks.
  onFocusChanged` from `wireView`'s existing listener), history report and page
  focus change funnels into `refreshHistoryMenuItems()` — fingerprint-gated, so
  a background tab's op rebuilds nothing. The items read "Undo <operation>" /
  "Redo <operation>" (the viewer's own op label, untranslated upstream content)
  and disable with "(nothing to undo)"/"(nothing to redo)" only on the mesh
  route; a CAD tab reports no history and stays enabled, and every native-text
  surface stays enabled because the click-time `routeHistory` — not the static
  `enabled` — is what decides where the key goes. The old **File ▸ Undo/Redo
  Mesh Operation** items and their `Ctrl+Alt+Z`/`Ctrl+Alt+Shift+Z` accelerators
  are gone. The Window menu and, on macOS only, the application menu
  live there too. Without roles, macOS Cmd+C/V/X/A/Z reach no text field.
- **The command palette searches existing commands; it adds none.** `services/palette.ts` over the pure `paletteCore.ts` (menu walk, item building, `MANUAL_PAGES` mirroring the VitePress sidebar with a drift test) opens the quick-pick window in a new `filterable` mode (shared subsequence scorer `app/shared/fuzzyScore.ts`; disabled rows shown, skipped by keyboard navigation). Menu picks invoke the built MenuItem's real click handler (the walk and the click-resolver walk must skip exactly the same nodes); settings picks jump via `SettingsToWebview.focusEntry` (queued until the ready handshake, form control focused — the row head's reset button precedes it in the DOM and is hidden, so focus must prefer `input,select,textarea`). **View ▸ Command Palette…** (`view.commandPalette`, remappable) is the accelerator path; `Ctrl+K` rides `wireView`'s `before-input-event` and passes through untouched when a viewer tab has focus, because the viewers' own command search owns the chord there. While a mode screen is focused the palette also lists that viewer's presentation commands through the same `viewCommands.filterPresentationCommands` allowlist as `app__view_commands` (cad catalogue is a webview round-trip, raced at 3 s in `palette.ts` so a slow viewer degrades to no viewer section rather than a late palette; the screen guard in index.ts keeps Home/editor from lending the last mode's hidden view) and invokes them via `invokeFocusedViewCommand` (mesh re-filters at invoke time). `F1` in the filterable picker posts a `help` reply that `openPicker` routes to the caller's `onHelp` without closing the window (`paletteHelpTarget` in paletteCore: manual→itself, settings→its configuration section, viewer/tab/recent→mode page, example→its tutorial, menu→screen help). `tools/e2e/palette.mjs` covers filter/pick/settings-jump, F1 help (manual opens, palette stays), the Ctrl+K pass-through, cad listing + invocation (the shortcut sheet opens) and mesh listing — note CDP-synthesized keys never reach native menu accelerators or `before-input-event`, so the scenario invokes the built item directly and emits `before-input-event` on the target webContents.
- **Buoyancy's thermal half needs its own model part.** `ThermallyCoupledSolver` clones the fluid model part into the thermal one (`ConnectivityPreserveModeler`) during import, resetting the destination first — with both solvers on `ThermalModelPart` (the old builtin shape) the clone empties the volume submodelpart and the fluid solver finds no elements. The builtin therefore sets a distinct thermal part (`ThermalModelPartThermal`): fluid solvers keep `ThermalModelPart`, the clone populates the thermal copy (nodes shared, so Boussinesq reads the thermal temperatures), thermal processes are remapped onto it, and `BuoyancyMaterials.json` names it. CHT composes this builtin and re-roots the problem-domain list at its own `FluidThermalModelPart` — and there the thermal copy must be a ConnectivityPreserveModeler **clone** (with reference element/condition names so conditions duplicate into the interface SubModelPart): CHT's AdvanceInTime advances only the fluid part and relies on the clone's shared ProcessInfo pointer, so a direct second MDPA import leaves the thermal part at DELTA_TIME = 0 and its transient solve NaNs every free DOF (the mapper also refuses a clone without conditions). With gravity on, the heated-channel circulation diverges the fluid Newton iteration within ~20 steps and the coupling explodes; the shipped `conjugate-channel` tutorial therefore runs forced convection (gravityVector [0,0,0]) on a resolved interface mesh. Verified live by that tutorial (3000/3000 coupling convergences). Enclosed-cavity buoyancy cases also need a one-node `pressureConstraints` datum (the monolithic pressure is singular without one) and an assigned thermal initial temperature. Verified live on the pinned runtime by the `buoyancy-cavity` tutorial (Nu within 10% of de Vahl Davis scaled, 0 non-convergences).
- **Chat sidebar: main process owns network + processes; MCP servers ship
  as-built.** `app/main/services/chat/` runs the LLM agent loop and spawns
  the four stdio MCP servers (cad, mesh, kratos, pdf); the chat renderer keeps the strict CSP and
  never sees an API key. Placement contracts of the unmodified server
  bundles: `cad/dist/mcp-server.js` is copied to
  **`out/cad-runtime/dist/mcp-server.js`** (its `extensionPath` = the
  bundle's `dirname/..`, and the OCCT/Gmsh WASM already live there) and
  `mesh-host/dist/mcpServer.js` to **`out/mcpServer.js`** (it reads
  `__dirname/mmg-core.wasm`). Spawn the Node bundles with
  `process.execPath` + `ELECTRON_RUN_AS_NODE=1` (no system Node in packaged
  installs), and **always pass `{...process.env}` to `StdioClientTransport`**
  — the MCP SDK otherwise strips env to a minimal set, silently losing PATH
  (breaks `uvx kratos-mcp-server`). The kratos server is **pinned** to
  `KRATOS_MCP_VERSION` in `kratosMcpVersion.ts` (`uvx --with "mcp<2" kratos-mcp-server@<v>`) — bump
  that constant to upgrade; its tools + resources + prompts are discovered
  at runtime. Update the Docker requirement and hash lock alongside the pin.
  `McpManager` also aggregates MCP
  resources/prompts (surfaced to the chat as synthetic `mcp__*` tools via
  `chatTools()`). API keys go through `services/chat/secrets.ts`
  (safeStorage-encrypted in the stateStore) — never store them
  plaintext-by-design or ship them to a renderer.
- **Kratos runtime recovery is app-owned and user-initiated.** `kratosRuntime.ts`
  probes `<userData>/runtimes/uv/uv`, PATH's `uvx`, then `uv tool run` (with
  `.exe` on Windows). Discovery never downloads. The chat's Install button
  invokes the official pinned uv 0.12.10 installer in unmanaged mode into a
  temporary sibling directory; only a verified executable is promoted. No
  PATH/profile changes, administrator privileges, or automatic upgrades.
  `McpManager.retryKratos()` shares in-flight attempts, keeps CAD/mesh alive,
  closes failed transports, clears stale tools/resources, and aborts setup on
  shutdown. Prompts are resolved dynamically and have no cached ownership.
  Current availability rides the context suffix, not the static system prompt;
  newly ready tools join the next user turn's snapshot. Failure categories are
  conservative, with bounded stderr; unfamiliar errors remain unknown.
  Kratos connect/listTools each get five minutes; tool-call timeouts are unchanged.
  **Live finding:** server 0.3.0 — and still the pinned 0.10.0 — needs `mcp<2`, since MCP Python 2.x removed its
  `mcp.server.fastmcp` import. Keep that constraint when resolving the pinned
  server unless a newer server has been verified compatible.
  Linux: real official installer + MCP handshake (40 tools at 0.3.0; the published 0.10.0 advertises 113 tools,
  19 resources and eight prompts), and live Electron
  missing-runtime → recovery checked in an isolated profile. Windows/macOS:
  mocked command coverage only; real installation remains unverified.
  `test/kratosRuntime.test.ts`, `test/kratosStartup.test.ts`, the chat IPC tests,
  and `tools/kratosStartup.e2e.mjs` cover the new paths. Screenshots include
  `chat-kratos-setup.png`, generated from the live sidebar.
- **Chat transcripts are durable, per conversation, and a turn is bound to the
  one it started in.** `<userData>/chats/` holds one `<id>.json` per
  conversation plus an `index.json` of the sidebar's history rows; each file is
  its own `JsonStore` (atomic write, own writer chain, `flushSync()` from
  `will-quit` via `ChatService.flushSync()`), and only the active conversation
  is resident — `TranscriptStore.close()` flushes and drops the rest.
  `transcriptStoreCore.ts` is the pure half (versioned blobs, repair-on-parse,
  title derivation, caps), `transcriptStore.ts` the fs glue — the
  `sessionCore.ts`/`session.ts` split. `CHAT_STORE_VERSION` is ignored wholesale
  on mismatch and an index row whose file is gone (or unreadable) is pruned at
  read time; there is deliberately **no transaction across the two files**.
  Entries are written on append boundaries with a 1 s debounce — never per
  stream delta, since a tool result is `RESULT_CHARS` = 50 000 chars — plus
  undebounced on each user message and at the end of a turn; `flushSync()`
  **lands** a still-pending debounced save rather than cancelling it. **Stored entries
  keep the full tool-result text; `toWire()`/`PREVIEW_CHARS` in `transcript.ts`
  stays the single truncation point**, so a persisted transcript never becomes a
  second one. Since `compaction.ts` there is a second *request-shaping* point —
  it never touches the store either, and it is the only place where what the
  model reads and what the user reads deliberately differ. The binding rule is the correctness core: `run()` captures the
  active conversation once, every append targets that object, and every message
  is gated on it still being on screen — switching or deleting the *active*
  conversation aborts the turn and awaits its unwind first (recorded as an
  appended `stopped` assistant entry carrying the streamed partial, **never** a
  flag set on the previous entry, which would mislabel a finished turn), while
  deleting a *background* one leaves the running turn alone. An untouched
  conversation is never written or listed, so **New** archives at no cost.
- **Tool calls are gated by a KKSS-side policy table, and the gate must always
  settle.** `services/chat/toolPolicy.ts` is a pure module mapping the **full
  namespaced** tool name to `read`/`write`; unlisted ⇒ `unknown` ⇒ ask. It is
  deliberately **not** derived from MCP `annotations` — the SDK's own type
  declarations say a client must never make tool-use decisions from a server's
  annotations, and no cad/mesh tool declares any anyway — nor from name or
  description heuristics (`mesh__problemtype_list` reads like a listing and
  actually *executes* workspace problemtypes). Read ⇒ auto, write/unknown ⇒
  prompt inline in the transcript. **Settings ▸ LLM Assistant ▸ Tool Approval**
  (`llmToolApproval`, default `askOnWrite`; `never` is confirmed once by
  dialog). Three rules are load-bearing: **(1)** `awaitApproval`'s promise
  resolves `"deny"` on `signal.abort` and in `flushSync()` — `settleTurn()`
  *awaits* the turn and five paths reach it (Stop / New chat /
  selectConversation / deleteConversation-on-active / `will-quit`), so a promise
  that could hang deadlocks every one of them; **(2)** a denial still appends a
  `toolResult` (`ok:false`), because `transcript.ts` drops a `toolCall` with no
  matching result — a silent denial makes the model re-emit the same call and
  burn an iteration; that `ok:false` is load-bearing a second time over, since it
  is what keeps compaction from clearing the "do not retry" text and inviting the
  model to re-run the very call the user refused; **(3)** a *pending* approval is **never persisted** — it
  rides `ChatToWebview`'s `state.pendingApproval` and is replayed on
  `chatReady`, so a renderer reload resumes a blocked turn instead of stranding
  it, while a hard crash cannot replay dead buttons. The *decision* persists as
  an optional `approval` field on the `toolCall` entry, needing **no
  `CHAT_STORE_VERSION` bump** (a bump discards every stored conversation; an
  optional field degrades in both directions). "Always allow in this
  conversation" lives in a service-level `Map<conversationId, Set<string>>`,
  **not** on `LiveConversation` — `store.close()` drops that object on every
  conversation switch, so a grant there would silently expire. **"Always allow in
  project folder" is a second, narrower grant** (`scopedAllow`, same lifetime and
  key as `alwaysAllow`; `ApprovalDecision` gained `allowScoped`). It is offered
  only when an *explicit* project root is set and `toolPaths.ts`'s
  `scopedCallPaths` can account for **every** path in the call, and every later
  call re-checks against `projectRoot.explicit()` at the gate (so clearing the
  folder revokes it with no bookkeeping). `SCOPED_TOOL_PATH_ARGS` is a
  fail-closed per-tool table of path argument names: no row ⇒ ask; a
  path-looking argument the table does not know (name heuristic, suffix
  `path|file|dir|folder|…`, minus `format|ext|type|name|id|mode|kind`) ⇒ ask;
  relative paths ⇒ ask (the server resolves them against its own cwd);
  symlinks are resolved on the nearest existing ancestor. Tools that *execute*
  (solver/job/study tools, `mesh__case_run`, `problemtype_*`, scripts) and
  tools with nested-path documents (`plot_dataset`) are deliberately unlisted.
  `toolPolicy.ts` stays free of `node:*` — the inside-check is injected into
  `gateFor`. A new write tool defaults to unscoped; the unscoped set is pinned
  in `test/toolPaths.test.ts`. **The HTTP meta server is
  gated by an access setting, not a prompt** — an external client has no user to
  ask, so `metaServer/accessPolicy.ts` (pure, reusing `classifyTool`) allows or
  refuses each call per **Settings ▸ MCP Server ▸ Allowed Tools** (`readOnly`
  default, `readListed` with `metaServerAllowedTools`, `all`); `buildServer.ts`
  filters `tools/list`, refuses with an MCP error naming the setting, and an
  `unknown` tool is never allowed unless listed. Installs that already had the
  server configured migrate once to `all` (`metaServerAccessMigrated` flag —
  the default value is stored as an absent key, so the flag, not the key, is
  what prevents re-promotion); fresh installs start read-only. Every
  submodule or `KRATOS_MCP_VERSION` bump must re-check the table:
  `unclassifiedTools()` logs the names a bump added, and
  `test/chatToolPolicy.test.ts` pins the exact 499-name key set, including the 113 `kratos__*` rows reviewed against `KRATOS_MCP_VERSION` (`KRATOS_TOOLS_REVIEWED_VERSION` must be moved with the pin — the test fails otherwise) and the 12 `pdf__*` rows reviewed against `PDF_MCP_VERSION` (`PDF_TOOLS_REVIEWED_VERSION`, all `read`).
- **A dry run is a check for the human, and is the one chat message that
  deliberately does NOT settle the gate.** `dryRunTool` re-issues the blocked
  call with `toolPolicy.ts`'s `DRY_RUN_PARAM` key forced true (`dryRunArgs()` is
  the single decision point — it also declines a tool with no row, unparseable
  or non-object args, and a call the model already marked `dryRun: true`, and
  that same null check is what decides whether the button is offered at all).
  Three properties make it safe next to the "must always settle" rule above:
  it never touches `awaitApproval`'s promise, so all five `settleTurn()` paths
  are unchanged; `run()` **never awaits it**, so it cannot delay an abort; and
  it **never calls `append()`**, so the model is never handed a result for a
  call that did not happen — which is what removes the semantics problem the
  roadmap item was blocked on, and why no `contextSuffix()` or system-prompt
  change was needed. Its result is gated twice, because the handler runs outside
  `run()` and has neither value in scope: the turn's `convo` and `signal` are
  carried on the `pendingApproval` record and re-read on completion, so a Stop,
  a conversation switch or a delete drops the report instead of painting it into
  whatever is on screen. `awaitApproval`'s `finish()` nulls that record, which is
  also what makes an in-flight dry run stale — one line covering Deny, Allow (a
  late report would otherwise race the real call's own writes), abort and
  `flushSync()`. Re-entrancy is guarded on **main**, not by disabling the button:
  a `state` replay rebuilds the prompt with a fresh enabled one. The report is
  worded narrowly on purpose — cad gates its OCCT replay on the same flag it
  gates its writes on, so it says which ops parse and are legal, never what the
  geometry would become. Hence **Validate (dry run)**, not "Preview".
- **User attachments (images and PDFs) are the opposite of tool-result images:
  stored, capped, and refused up front by code.** A user message carries
  `attachments?` + `attachmentsEvicted?` (optional ⇒ no `CHAT_STORE_VERSION`
  bump). `services/chat/chatAttachments.ts` (pure) owns every decision: mime
  allow-list (never SVG), base64 + `%PDF-` magic checks, caps, all-or-nothing
  `validateAttachments` (the renderer is untrusted on every `send`), the
  16 MiB per-conversation budget that evicts the oldest message's files whole
  and never the newest, and `attachmentSupport(provider, kind, optIn)` — the
  single who-may-receive-what decision (Anthropic: images + native PDF;
  OpenAI-compatible/OpenCode: images only behind `llmImageInput`, never PDF —
  `pdfNeedsMcp`; subscription runtimes: nothing). **`toWire()` must strip the
  bytes**: user entries used to pass through by identity, which would put every
  stored file on every `state`/`entry` message. Image bytes travel as their own
  `userImages` message, replayed from the stored entries. Refusal reasons are
  codes the renderer maps through `t()`; a refused `send` answers
  `sendRefused` *before* appending (the draft was already cleared). The same
  decision guards the request copy (a provider switched mid-conversation must
  not be sent files it cannot take), `seedPrompt` (no base64 in a subscription
  prompt) and the overflow retry. Text-only requests stay byte-identical: the
  OpenAI `content` is a string unless an image is present, and Anthropic never
  gets an empty text block.
- **The PDF reader is a fourth uv-launched server that shares Kratos's
  recovery.** `pdf-insight-mcp` pinned in `services/chat/pdfMcpVersion.ts`
  (chosen by a real `uvx` handshake; MIT, PyMuPDF/AGPL launched out-of-process,
  never bundled). `McpManager`'s `UV_SERVERS` = kratos + pdf share runtime
  discovery and the five-minute first connect; only Kratos installs uv
  (one banner, one button) and `revivePdf()` retries a down PDF server after
  a Kratos retry. A failing PDF server never blocks the others. The
  Docker image's bundled Kratos launcher does not apply to it. All twelve tools
  are `read` (no scope row needed); bumping the pin means re-reading the tool
  list and moving `PDF_TOOLS_REVIEWED_VERSION` with it.
- **Tool-result images are session-only, and never ride a `ChatWireEntry`.**
  `mcpManager.extractImages()` forwards `{type:"image"}` blocks for display;
  `flattenContent()` is deliberately untouched, so the model keeps seeing its
  `[image content]` placeholder and the two views cannot drift (a routing test
  pins the pairing). That is also why they are not stored:
  `transcriptStoreCore.ts` holds "the full tool-result text **the model was
  given**", and the model is not given the bytes — so `ChatEntry`, `parseEntry`
  and `CHAT_STORE_VERSION` are all unchanged, and `<id>.json` never carries
  megabytes of base64 through the whole-file atomic rewrite. They travel as their
  own `toolImages` message, sent after the entry and replayed after `state`,
  because `sendState()` fires on far more than a reload (`chatReady`, an empty
  New chat, re-selecting the active conversation, rename, every switch) and
  `webContents.send` structured-clones synchronously on the main thread. The
  cache is one `Map<callId, ChatImage[]>` for the **active conversation only** —
  not keyed by conversation, since `sendState()` only ever replays the active one
  — cleared in `switchTo()`, which makes `IMAGE_BUDGET_BYTES` the global bound by
  construction. The per-image byte cap is small because it bounds the *transfer*,
  not the decoded bitmap (a 2 MB PNG can be 20000² pixels); the renderer creating
  its `<img>` lazily on the chip's `toggle`, and `live` on the wire so a replay
  never force-opens a chip, are the other half of that bound. SVG is excluded
  from the mime allow-list and `dataBase64` is shape-validated: it is
  interpolated into a `data:` URL by a page with no `'unsafe-inline'`.
- **Token accounting is measured, priced from a reviewed table, and never
  transmitted.** `TurnResult.usage` is optional and **absent** when a provider
  reports nothing — "no data" and "cost nothing" must stay distinguishable.
  `TurnUsage.input` means *uncached* input on both providers, which takes work
  on each: Anthropic bills `cache_read_input_tokens`/`cache_creation_input_tokens`
  **in addition to** `input_tokens`, so the context figure is the sum of all
  three; OpenAI counts cached tokens *inside* `prompt_tokens`, so
  `parseUsageChunk` subtracts them back out. That chunk arrives with an **empty
  `choices` array**, which is why it is parsed *before* the `delta` guard that
  skips choice-less chunks — and it is only sent at all because the request now
  carries `stream_options: {include_usage: true}`, which a stricter gateway may
  reject, hence the retry-without-it (the same shape as Anthropic's conservative
  retry). `services/chat/modelInfo.ts` is a deliberate table in the
  `toolPolicy.ts` mould: **an unknown model resolves to `null` and the sidebar
  shows token counts with no cost and no context percentage** (unless the user
  entered the five `llm.custom*` Settings rows: `resolvePricing` applies them only
  when the reviewed table has no row, needs both input and output prices to show a
  cost, and sets `ChatUsage.userSupplied`), which is the
  normal case for the OpenAI-compatible provider and is the honest answer rather
  than a gap to fill by guessing. Cache rates are stored per row, not derived
  from input (Fable 5.1 reads at a flat $0.25/MTok, and a pricing rule with one
  exception acquires more). Cumulative usage is an **optional field on
  `StoredConversation`** — the `approval` precedent again, so **no
  `CHAT_STORE_VERSION` bump**, which would discard every stored conversation;
  it is persisted rather than session-only because a lifetime cost that reset on
  restart is worse than none. `lastInput` is *replaced* per turn, not summed: it
  answers "how full is the window", a different question from what the
  conversation has cost. This readout is **not** the telemetry the roadmap rules
  out — it is computed main-side and shown only to the user whose key paid for it.
- **Compaction clears old tool-result text from *requests*; it never summarizes
  and never touches the store.** `services/chat/compaction.ts` replaces the
  `text` of the oldest successful `toolResult`s with a placeholder, on the copy
  `requestEntries()` builds — `convo.entries`, the sidebar and `<id>.json` keep
  the full text, which is why the sidebar still shows every result and the
  disclosure line exists to say the model is no longer being sent them. The
  substitution is **structurally invisible** to both wire formats: `groupTurns`
  matches a result to its call by `callId` alone and the "answered" filter is a
  `Map.has`, so the message list stays role-for-role identical. That is what
  removes the cut-point rule, the orphan-`tool_result` hazard and the model call
  that summarizing would have needed. It only holds for **tool results** —
  blanking an *assistant* entry can delete a whole message on either path. Only
  `ok === true` results are cleared (see the approval bullet above).
  `applyCompaction` **always allocates** and never mutates an entry: the tempting
  `capEntries` same-array fast path would let `requestEntries()`'s context suffix
  accumulate in the stored transcript.
- **The compaction boundary is a count, not an id, and it only ever grows.**
  `StoredConversation.compactedResults` = "the oldest N clearable results are
  cleared" — optional, so no `CHAT_STORE_VERSION` bump, and it needs a line in
  `parseConversation`, which rebuilds field by field and would otherwise drop it
  on every restart *and every conversation switch*. An id anchor was the obvious
  design and is wrong twice: the anchor vanishes when `capEntries` trims the
  front, and tool-call ids are **not unique** on the OpenAI-compatible path,
  where a gateway that streams no ids gets synthetic `call_<index>` values that
  repeat every iteration — so an id-anchored boundary could move *backwards*.
  The invariant: **a stale boundary must never clear less than before.**
  `nextCount` halves what remains rather than stepping a fixed amount, because a
  fixed step keeps firing when prose is the real consumer and blanks the whole
  tool history, after which the model re-runs the tools and regrows the context.
- **Two triggers, and the reactive one does the real work.** Proactive: after the
  *per-iteration* usage fold (one turn can run 25 iterations and overflow without
  finishing), when `lastInput` passes 70% of a known window. With every non-Haiku
  model at 1M that rarely fires — the reactive trigger is what matters. Reactive:
  a `context` `ProviderError` advances the boundary and retries, and it is the
  only path that helps a model whose window KKSS does not know. It wraps **only
  the `streamTurn` call**, never the loop body: `assistantStart` opens a fresh
  bubble in the renderer, so re-entering the loop would strand an empty one. It
  retries **once by construction** — the second call has no catch — and cannot
  deadlock a `settleTurn()` caller (the approval gate is further down the loop,
  so no promise is outstanding) or double-count usage (a throwing request returns
  no `TurnResult`). `advanceCompaction` returning false when the boundary did not
  move is what stops a pointless retry of a byte-identical request.
- **What compaction does not fix, stated so it is not rediscovered.** "Tool
  results dominate" is empirical, not a bound — one maximal assistant message
  (16k output tokens) is larger than one maximal tool result (`RESULT_CHARS`
  ≈ 12.5k). Two consumers are untouchable: the ~75 tool schemas re-sent every
  iteration, and `toolCall.argsJson`, which nothing truncates and which cannot be
  blanked because `parseArgs` and the OpenAI `arguments` field need real JSON.
- **`capEntries` cuts at a turn boundary, and `toAnthropicMessages` strips
  orphans.** A blind front-slice could leave a transcript starting mid-tool-turn;
  the first-message-user trim then dropped the assistant message holding the
  `tool_use` blocks and left a user message opening with an orphan `tool_result`,
  which Anthropic rejects. `capEntries` now snaps its cut forward to the next
  `user` entry (keeping the below-cap same-reference fast path a test pins), and
  the trim **strips** leading `tool_result` blocks rather than dropping the
  message — consecutive same-role messages are merged, so that first user message
  routinely carries the orphan *and* the first real thing the user said.
- **The Anthropic request carries one prompt-cache breakpoint, and that is what
  the byte-stable system prompt was always for.** `cache_control` sits on the
  `system` block; the render order is `tools` → `system` → `messages`, so that
  single breakpoint covers the whole MCP toolset — which is where the value is,
  since every tool schema is re-sent on each of up to `MAX_ITERATIONS`
  iterations. **It covers tools + system and nothing else: `messages` are always
  uncached**, so compaction neither helps nor harms the cache, and any claim that
  reshaping the transcript protects it is wrong. `ChatService.run()` snapshots
  `mcp.chatTools()` once per user turn, reusing that list for every iteration
  and context-overflow retry. It starts with the tools already available rather
  than waiting for all servers; servers that connect later join the next turn.
  The unclassified-tool check uses the same snapshot. This prevents asynchronous
  server startup from invalidating the tools + system prefix mid-turn, including
  the first turn. `test/chatService.test.ts` covers startup during a tool round
  trip, a compaction retry, and refreshing the list on the next turn. Actual
  provider cache hits still depend on provider eligibility; no paid API probe
  is part of this verification. **Changing `SYSTEM_PROMPT`, or moving volatile context into it
  instead of onto the newest user message via `contextSuffix()`, now has a
  measurable cost** rather than a theoretical one; `cache_read_input_tokens`
  reading zero across repeated turns means a silent invalidator. The conservative
  retry drops `cache_control` along with `thinking`, so a model old enough to
  reject one degrades the way it already did.
- **The composer strip's model and thinking level are global settings, not
  conversation state, and absent means unchanged.** `setModel`/`setThinking`
  write the same `llm*` keys as Settings and the menu (main validates and refuses
  a managed key); `ChatService` repaints the strip from `stateStore.onDidChange`
  on any `llm*` key. `StreamTurnOptions.thinking`/`maxOutputTokens` are omitted for
  `auto`/unset so default requests stay byte-identical. Anthropic `off` **omits**
  `thinking` (never `{type:"disabled"}`); `low`/`high` add `output_config.effort`;
  the conservative retry drops `thinking`, `output_config` and `cache_control`
  together. OpenAI-compatible extras (`stream_options`, `reasoning_effort`,
  `max_tokens`) are dropped together on one retry. Subscription runtimes get no
  thinking control. Provider/thinking glyphs are our own drawings, never vendor
  trademarks.
- **`ChatErrorKind` gained `context` and `rateLimit`, and every kind must be
  listed in `transcriptStoreCore.ts`'s `ERROR_KINDS`** — a kind missing there is
  not rejected on read, it is silently rewritten to `"other"`, so the banner
  loses its explanation. A context overflow also **suppresses the Anthropic
  conservative retry**: it is a 400, but a smaller `max_tokens` cannot shorten an
  over-long prompt, so retrying only bought a second round trip and then reported
  the retry's error instead of the real one. There are now two retry layers and
  they must not be confused — the provider's conservative retry (an older model
  rejecting `thinking`/`cache_control`) and the service's compaction retry (the
  request itself is too big). The OpenAI-compatible classifier deliberately does
  **not** require a 400: llama.cpp and vLLM have both reported an overflow as a
  500, and the wording is the reliable signal.
- **OpenCode Zen and Go are preset OpenAI-compatible providers, not a new
  protocol.** `opencode-zen` (`https://opencode.ai/zen/v1`) and `opencode-go`
  (`https://opencode.ai/zen/go/v1`) reuse `createOpenAiCompatProvider`'s
  `chat/completions` + SSE path, so per-model `/responses` and `/messages`
  endpoints (Muse Spark, GPT, Claude, Qwen Max) are out of scope until they get
  their own adapters. One shared `llmKeyOpencode` unlocks both; there is no
  keyless mode and no Base URL override (managed config rejects it). Go's
  required routing headers ride `StreamTurnOptions.sessionId` (`convo.id`) as
  `x-opencode-session` plus a `KKSS/<version>` User-Agent — gated behind
  `sendSessionHeader` so a conversation id never leaks to a generic gateway.
  `modelInfo.ts` rows are restricted to ids where Zen and Go publish identical
  rates; divergent ids stay unlisted (tokens-only) rather than mispriced, and
  free-tier rows cost exactly 0. `SYSTEM_PROMPT` needed no change: it already
  says "API providers", so the prompt cache prefix survived.
- **One shared McpManager, two front-ends.** `McpHub`
  (`services/chat/mcpHub.ts`) owns the single `McpManager`; both the chat loop
  and the optional **HTTP meta MCP server** (`services/metaServer/`) call
  `hub.ensureStarted()`, so the four children are spawned once (constructed in
  `index.ts`, disposed on `will-quit`). `ensureStarted()` must call `start()` in the
  same turn it constructs the manager — raw callers (Home, the meta server) call
  `callToolRaw()` straight after it, which only waits on connections `start()` has
  already registered; deferring it, even behind an awaited `setUserServers()`,
  answers "not connected" (`test/mcpHub.test.ts`, caught by `home-workflows`). The meta server re-exposes the same
  aggregated toolset (+ resources/prompts) over `127.0.0.1:<port>/mcp`
  (`StreamableHTTPServerTransport`) for an external LLM client — **off by
  default, bearer-token + Host-checked** (these tools touch disk). Wired via
  **Settings ▸ MCP Server**. New stateStore keys: `metaServerEnabled`,
  `metaServerPort`; secret: `metaServerToken`. Still ships no `node_modules`
  (SDK server subpaths bundle into `out/main.js`).
- **User- and project-configured MCP servers keep the one gate and the one trust record.**
  The sidebar's MCP manager (`chat/userServers.ts` pure, `folderTrustCore.ts` pure,
  `userServerStore.ts` glue; `McpManager.setUserServers`) adds servers beyond the four
  built-ins. Non-negotiable: **(1)** ids are `^[a-z][a-z0-9-]{0,31}$` and
  `cad|mesh|kratos|pdf|app|mcp` are reserved — classification is keyed by the full name,
  so a user `cad` server would inherit `cad__list_layers`' read row; **(2)** every call
  still passes `executeTool`; a user tool is `unknown` ⇒ ask unless the *user* marked it,
  via `GateOptions.classify` (the built-in `toolPolicy.ts` rows and their test pin stay
  untouched) — never from a tool name or MCP annotations, and **marks are bound to the
  launch fingerprint** (command+args / url) so an edited server loses them, and are
  **never read from a project file**; **(3)** definitions hold names only — env values
  and bearer tokens live in `chat/secrets.ts` and are resolved lazily at connect, so no
  status, row or IPC message carries one; **(4)** stdio user servers get the SDK's default
  environment plus their named variables, never `process.env` wholesale, and HTTP servers
  use `redirect: "error"` and refuse a token over cleartext off the loopback; **(5)** a
  project's `.kkss/assistant/mcp.json` is untrusted until the user clicks Trust — the
  record is keyed by `projectRoot.explicit()` (never `effective()`), holds a **hash of
  every file `assistantFiles.readAssistantTree` reads** (`mcp.json`, `hooks.json`,
  `instructions.md`, `skills/*/SKILL.md`, `prompts/*.md`), is
  re-verified in `preflight()` before **every** spawn, and there is deliberately no
  model-reachable path to granting it; **(6)** resources and prompts of user servers are
  excluded from the `mcp__*` tools and the meta server (those are classified `read`);
  the meta server exposes user tools only through its allow-list, marks do not widen it;
  **(7)** `ChatServerStatus.key` is a `string`, built-in statuses carry no
  `source`/`transport`, and the error of a refused manager request is sent *after* the
  refreshed rows so a repaint cannot swallow it.
- **Standing instructions, skills and prompt templates are text, and stay text.**
  `chat/assistantDefs.ts` (pure), `assistantDefsStore.ts` (glue), `assistantFiles.ts`
  (the one reader, shared with the trust hash). Non-negotiable: **(1)** none of them can
  execute code, add a tool or loosen the gate — instructions are worded to the model as
  guidance that "does not change what any tool may do or how approvals work", and the
  only tool is the **read-class** `app__skill_load`, which returns text; **(2)** they
  ride `contextSuffix()` on the request copy (`turnDefsSuffix`, one snapshot per turn),
  **never `SYSTEM_PROMPT`** — its bytes are the prompt-cache prefix, and `test/chatService.test.ts`
  pins that the prompt is identical with and without definitions; they never accumulate
  in the stored transcript; **(3)** a `/name` template is expanded in `run()` *before*
  the user entry is appended, so the transcript holds the text the model saw (only a
  *defined* name expands, so `/tmp/x.stl` passes through; `//` escapes); **(4)** the
  project's files apply only while `UserServerStore.trustedProjectFiles()` — a fresh
  read verified against the recorded hash — returns them, so an edit or a new file
  after trust drops them on the next message and `app__skill_load` cannot reach them;
  **(5)** instructions are capped (6000 chars) and the skill catalog is budgeted, because
  both are re-sent uncached every turn — the readout shows the estimated cost; **(6)**
  the SKILL.md header is parsed by a `key: value` reader, never a YAML engine; **(7)**
  `llmAssistantDefs` off ⇒ nothing sent, nothing expanded; the subscription runtimes get
  these only through the same context path (their own skill discovery stays off).
- **Lifecycle hooks can deny or ask, never approve, and every one is killable.**
  `chat/hooks.ts` (pure: schema, caps, glob, the exit-code decision table),
  `hookRunner.ts` (one child process: JSON on stdin, exit code and capped output
  back, detached process group killed on timeout/abort), `hooksStore.ts` (the
  `HookEngine`: reads `hooks.json` from `<userData>/assistant` and, **only while
  the folder is trusted**, from `.kkss/assistant`; the file is part of the trust
  hash via `readAssistantTree`). Events: `PreToolUse` (before the gate; exit 2
  denies, exit 3 forces a prompt), `PostToolUse` (observes; an opted-in hook's
  stdout is appended to the result, labelled `[Hook output: name]`),
  `UserPromptSubmit` (exit 2 refuses the message) and `TurnEnd` (observes).
  Non-negotiable: **(1)** a hook's only outcomes are no opinion, deny and ask —
  the force-prompt is OR-ed with `gateFor`'s answer *outside* `gateFor`, so
  `toolPolicy.ts` and its pin are untouched and exit 0 on a write tool still
  prompts; **(2)** `PreToolUse` fails closed (timeout, crash, missing program or
  any exit code other than 0/2/3 denies; an unreadable user assistant folder that
  holds a `hooks.json` denies too), the other events only log; **(3)** a denial
  appends the `toolResult ok:false` the gate already requires, carrying the hook's
  name and a "do not retry" text, and is recorded as an optional `hook` field on
  the `toolCall` entry (the `approval` precedent — no `CHAT_STORE_VERSION` bump);
  **(4)** the settle rule holds: `PreToolUse`/`PostToolUse`/`UserPromptSubmit` take
  the turn's `AbortSignal` (so all five `settleTurn()` paths kill the child),
  `TurnEnd` is fire-and-forget so Stop never waits on an observer, and
  `ChatService.flushSync()`/`dispose()` call `killAll()` because `flushSync` runs
  *before* the `will-quit` abort listener; **(5)** `run()` is synchronous up to
  `busy = true`, so awaiting `UserPromptSubmit` needs `promptHooking` in the busy
  guard and in `settleTurn()` (the abort controller exists before the hook runs),
  otherwise a second send passes during the await; **(6)** hooks start with the
  MCP SDK's minimal environment plus `KKSS_HOOK_EVENT`/`KKSS_PROJECT_ROOT`, never
  `process.env`, and the command is run directly, not through a shell; **(7)** the
  HTTP meta server runs `PreToolUse`/`PostToolUse` too (`MetaHooks` injected into
  `buildMetaServer`), but has nobody to prompt, so an *ask* there is a deny; Home's
  and Jobs' `callToolRaw` calls are user-initiated UI and fire no hooks, and a dry
  run (`dryRunTool`) fires none either since it appends nothing and writes nothing;
  **(8)** the vendor CLIs' own hooks stay off (`settingSources: []`,
  `CODEX_RESTRICTIONS`) — KKSS hooks reach the subscription runtimes only through
  `executeTool`. The system prompt gained one sentence (a result saying it was
  blocked by the user's hook is final); **Settings ▸ LLM Assistant ▸ Lifecycle
  Hooks** (`llmHooks`, default on) turns the engine off. Tests: `hooks.test.ts`,
  `hookRunner.test.ts` (real children), `hooksStore.test.ts` (real files, trust,
  processes) and the "lifecycle hooks" block of `chatService.test.ts`.
- **Kraty is presentation only.** `app/renderer/chat/kratyCore.ts` (pure state → expression tables) and `kraty.ts` read only state the sidebar already receives; the one setting (`llmKraty`, off by default) rides `ChatComposerState.kraty`. Bubble text is fixed `t()` strings — never model, tool or conversation text — and animation is class/attribute driven because the page CSP allows no `style=`. It must never change the system prompt, `toolPolicy.ts`, the context suffix or any stored data; unprompted tips are out of scope. Documentation captures seed `llmKraty` through the e2e scenarios' `shot` env vars only.
- **Update feed is two-part — keep both halves.** The `publish:` block in
  `electron-builder.yml` makes electron-builder emit `latest*.yml` update
  metadata and embed `app-update.yml` in each package; the release workflow
  uploads `release/latest*.yml` + `release/*.blockmap` to the GitHub Release.
  electron-updater (About dialog, `app/main/services/updates.ts`) needs both;
  it and `semver` are devDeps **bundled into out/main.js** — the package
  still ships no node_modules. The selected stable/prerelease channel is
  persisted as `updateChannel`; stable excludes prerelease tags and all
  comparisons use full SemVer. In-app install remains limited to win-NSIS and
  AppImage (and a future verified signed macOS build); unsigned macOS falls
  back to the releases page, while deb/rpm installs download their matching
  package from About (`services/updatePackage.ts`: asset by electron-builder's
  artifact name for the dpkg/rpm distribution and arch, sha512 verified
  against `latest-linux.yml` before the system installer is handed it;
  unverified downloads are deleted, never opened).

- **External launch and native associations share one router.** `app/main/launch.ts`
  validates command-line, Finder, second-instance and `kkss://open?file=…`
  inputs against `modeForFile`, while `LaunchQueue` keeps them until the main
  window and restored tabs are ready. `electron-builder.yml` registers the
  same extension families plus the `kkss` protocol and Linux MIME entries;
  compound suffixes such as `.post.msh` remain intact.

- **Distribution metadata follows the routing tables.** `electron-builder.yml`
  ships associations for all 106 CAD/mesh-readable suffixes, including compound
  GiD names, registers the `kkss` scheme, and builds AppImage, deb and rpm
  targets. `npm run check:packaging` parses the two upstream registries and
  fails if the packaging list drifts. The Flatpak work is intentionally a
  probe (`npm run flatpak:probe`): unpacked workers/WASM, node-pty and external
  solver execution still need a sandbox contract before an artifact can ship.

- **Streamed VNC sessions are single-viewer by policy.** `docker/entrypoint.sh`
  passes `-noshared -dontdisconnect` to x11vnc and `NeverShared=1`,
  `DisconnectClients=0`, `AlwaysShared=0` to TigerVNC. Xvfb/SwiftShader remains
  the default; TigerVNC resize and hardware-renderer acceptance require the
  native runners tracked in `doc/roadmap.md`.
- **Screens vs modes.** `Screen = "home" | "editor" | Mode`
  (`app/main/ipc.ts`): the home screen (`app/renderer/home/`, config-driven
  buttons in `homeConfig.ts`; full-window) and the text editor
  (`app/renderer/editor/`, CodeMirror 6; body bounds under the toolbar) are
  extra WebContentsViews next to the mode views; `MainWindow.setScreen()`
  only toggles visibility, so every view keeps its state across switches
  (this is also why the editor needs no dirty-prompt on navigation — only on
  window close and open-over-unsaved), and `mode()` keeps returning the last
  active mode on non-mode screens (the router and File-menu actions rely on
  that). Opening a file (CLI arg included) jumps straight to the owning
  mode. The editor's fs work stays in `app/main/services/editor.ts` — its
  renderer never touches the filesystem.
- **Window bounds arithmetic lives in `app/main/layoutMetrics.ts` (pure, `test/layoutMetrics.test.ts`); `layout()` only applies it.** Panel sizes are drag state with the same home: stored CSS-px sizes (`terminalHeightCss`/`sidebarWidthCss` in `windows.ts`, seeded from the session's `panels` and clamped by `clampTerminalHeight`/`clampSidebarWidth` in layoutMetrics — a minimum body is always kept) are adjusted by two 6px splitter overlay views (`renderer/splitter/`, `splitterPreload` keyed by `--kkss-splitter=`; pointer drag with capture, arrow-key steps, sender-guarded `splitter:toHost`), re-raised above their neighbours on every layout, and persisted debounced through `onPanelSizesChanged` → `saveSessionSoon`; View ▸ Reset Layout restores the defaults. Splitters are deliberately not wireView views (stateless; zoom re-asserted directly) and not F6 regions. The right sidebar stacks two panels (`displayedRightPanels`/`toggleRightPanelFlag` in windows.ts over `stackedPanelRects` in layoutMetrics): opening a second panel on a tall window (sidebar ≥ 640 CSS px) keeps the first on top at 55 % and puts the new one below; a third opening evicts the oldest; on a short window the mutual-exclusion fallback shows only the first (open states persist in the session either way, so enlarging or relaunching restores the stack). `regions()` lists both displayed panels, so F6 reaches each. Presentation mode (`MainWindow.setPresentation`, **View ▸ Presentation Mode**) is a flag that zeroes the shell bar, tab strip, terminal and sidebar there, hides those views with `setVisible(false)` and reduces `regions()` (the F6 cycle) to the content view. Panels keep their state; every `toggle*` ends the presentation first; it is never persisted. Esc leaves it through a menu item that exists only while it is on, because a permanent Esc accelerator would compete with every dialog.
- **Interface scale is one global zoom factor, chrome included.**
  `MainWindow.setZoom()` (`app/main/windows.ts`) calls `setZoomFactor` on
  *every* view (shell, home, editor, both modes, terminal, chat), and because
  `setZoomFactor` scales content but not bounds, `layout()` multiplies the
  fixed chrome constants (`SHELL_HEIGHT`/`TERMINAL_HEIGHT`/`CHAT_WIDTH`) by the
  same factor — change one, change the other or the toolbar clips. Electron
  drops a view's zoom to 1 on navigation, so each view re-asserts it on
  `did-finish-load` (mode views reload on file open). Driven by the shell's
  scale picker (`ShellToHost.setZoom`/`ShellToWebview.zoom`) and **View ▸ Zoom
  In/Out/Reset** (`Ctrl +`/`Ctrl -`/`Ctrl+Shift+0` — `Ctrl+0` is Home);
  persisted under the `uiZoom` stateStore key and re-applied via
  `createMainWindow(__dirname, zoom)` on launch. `ZOOM_PRESETS` is the source
  of truth — the shell renderer mirrors the same list to build the dropdown.

- **Settings have one registry, and it is the only place a setting is
  declared.** `app/main/services/settings/registry.ts` (pure) drives the Settings
  page (`settingsWindow.ts` + `app/renderer/settings/`), the native menu's quick
  radios (`menu.ts`'s `enumRadio`) and the shim's `getConfiguration` (an entry's
  `vscode: {section, key}` mapping; dotted sections like `kratos.flowgraph` are
  matched on the joined id). A new setting is a registry row, never a new
  `stateStore.get` with its own literal default. `test/settingsRegistry.test.ts`
  parses **both submodules' `contributes.configuration`** and fails until every
  property is mapped (same type/enum/default) or listed in `NOT_APPLICABLE` with
  a reason — **re-check it on every submodule bump**, the `toolPolicy.ts`
  precedent. Pre-existing keys kept their names (`cadUpAxis`, `sceneTheme`,
  `meshSummaryThresholdMb`, `terminalShell`, `llm*`, `metaServer*`, …); new
  mesh-backed keys are `kratos.*`, checked against mesh's unprefixed globalState
  keys. `toStored()` deletes the key for a default or empty value (the old
  "empty clears" contract); `normalize()` accepts numeric strings because the old
  menu stored two numbers that way. Writes with side effects (zoom, update
  channel, MCP server, cloud, the "Never ask" confirm) go through the same
  functions the menu calls. **The settings renderer never receives a secret** —
  only `isSet`. `stateStore.onDidChange` is the one change event (page rows,
  menu rebuild — registry keys only, since mesh's globalState and the session
  also write the store — appearance broadcast, `onDidChangeConfiguration`).
- **Interface color schemes.** `appearance.colorScheme` and `appearance.accentColor` use the existing snapshot and preload. The palette overrides in `vscode-vars.css` apply on both html and body outside Classic and high contrast. An accent change must not reinitialize a 3D scene. Both viewers draw `kkss-common/navigationCube`.
- **The UI theme uses VS Code's four body classes.** `services/appearance.ts` resolves `uiTheme` via
  `nativeTheme` to `vscode-dark`/`-light`/`-high-contrast`/`-high-contrast-light`;
  every preload imports `app/preload/appearance.ts`, which fetches it
  synchronously (first paint is right) and applies it as a class +
  `data-vscode-theme-kind` on `<html>` and `<body>`, then follows the
  broadcast to **all** webContents (so dialogs and new tabs need no list). cad
  re-palettes itself (its `viewer.css` keys on the classes, a MutationObserver
  re-reads them); mesh's *auto* scene only samples the body background when a
  theme is applied, so `app/renderer/view/shim.ts` re-fires mesh's hidden
  `#theme-select` change while it reads `auto` — no submodule change.
  `vscode-vars.css` holds one block per kind; `check-theme-vars.mjs` fails
  unless each redefines exactly `:root`'s colour variables (fonts excluded). A
  new page needs nothing beyond importing `./appearance` in its preload. An
  ID-specific CSS font rule would override the editor's preference theme (it
  once did). `KKSS_UI_THEME` locks it (forwarded by the Docker broker/k8s lists).
- **One Navigation Preset drives both viewers.** The registry row keeps its `cadPreview.navigationPreset` id and vscode mapping (the registry test pins mapped defaults), but lives in General and names both viewers: cad reads it through viewerDefaults on open (`nextOpen`), and `MeshHost.applyNavPreset()` posts the same value as the mesh viewer's embedder `setNavPreset` (validated by mesh's own `isNavPreset`, sent once per change per tab — on the first `documentInfo`, guarded by `navPresetSent` reset per document — and live from `index.ts`'s stateStore change handler). There is still no one up-axis setting: mesh has no up-axis embedder input, so `cadUpAxis` remains CAD-only. Cross-mode camera linking waits on the split view (roadmap, *Tab ergonomics and a side-by-side view*). **The Kratos run environment reaches the chat's Kratos server too.**
  `services/settings/kratosEnv.ts` spreads `computeKratosEnv(installPath,
  extraEnv)` — mesh's own vscode-free helper, same as the Run button — over the
  Kratos MCP spawn env on every (re)start (`McpManager`'s injected `kratosEnv`);
  `restartKratos()` reconnects even when ready. `kratos.pythonPath` is
  deliberately not applied there: that server runs in uvx's isolated env.

### Study panel, managed solver runtime and headless runs

- **The study panel is navigation, never a document.** `services/studyPanelCore.ts` (pure) derives the chain from the workflow snapshot; `services/studyPanel.ts` only forwards validated `select`/`open` messages to `app__study_select`/`app__study_open`, so the readiness, ownership and approval rules live in one place. It is the third lazy right-hand `WebContentsView` (`kind: "study"`), mutually exclusive with Chat and Jobs and in the F6 order; `pushWorkflows()` keeps it current while hidden, and the shell learns its pressed state from the `panels` message, never from its own click. Chat parity: none (the same data is the `app__study_*` tools). The Project panel follows the same shape (`kind: "project"`, `services/projectPanel.ts` + pure `projectPanelCore.ts`, sender-guarded `project:toHost`/`project:toWebview`, visibility persisted in the session like Jobs/Study, F6 order after Study, Esc hides); it reloads its tree on ready/Refresh/project-folder change instead of on every workflow push, and its Open goes through `openFile` so routing, dirty guards and recents apply as usual. Chat parity: `app__project_tree` (read) is the same tree for the assistant.
- **The managed Kratos runtime follows the uv bootstrap's rules.** `services/workflows/solverRuntime.ts`: user-initiated and confirmed, no PATH/profile change, no administrator rights, no automatic upgrade; a failed or cancelled install deletes what it made and touches no setting; a verified runtime is reused; `kratos.pythonPath` is set only after the import check and, if it already holds another value, only on the user's answer. It installs from the `requirements.in`/`.lock` esbuild stages into `out/kratos/` — the image's own files, never a second list. **The lock is x86-64 glibc Linux, CPython 3.12 only:** that is the one platform that installs with `--require-hashes`; others install the pinned versions unhashed and the result names the weaker guarantee. Verified live on Linux (`test/solverRuntimeLive.test.ts`, opt-in); Windows/macOS are mocked (the roadmap item *Verify the Kratos runtime installers on real Windows and macOS*). The system prompt says the action exists and that the assistant cannot start it.
- **`kkss --headless study run` never creates work; `study plan` / `study enqueue` never start it.** `study run` resumes the exact plan revision persisted in `.kkss/project.json` (an explicit `--plan` must equal it) and never previews, enqueues or edits; exit code 0 means every task *succeeded*, not that the solver converged — each run's review `convergence` is in the report and `--require-converged` makes "not established" fail. `study plan` prints the portable plan document (`headless/studyPlanCore.ts`: approval fingerprint, sweep-file shapes) and writes nothing; `study enqueue --plan` validates it (self-consistency, the approval fingerprint, no drift since the preview) and persists it verbatim through the same `queue.enqueue`, paused. `study replay <project> <journal>` rebuilds one study from a journal `app__study_journal_export` printed: `workflows/studyJournal.ts` owns the version-1 schema (every path project-relative, sidecars verbatim, plan kinds + `replayable` flag), `studyReplayPreview` validates the ordered steps against the target project without writing anything, and `headlessReplayDocument` copies the source and its sidecars into `.kkss/sources/` (the read file is only ever read), rebuilds through `buildQueueTasks` (the Home preview path), checks the rebuilt kinds against the recorded shape, and enqueues paused through the same `queue.enqueue`. Replay into the source project is refused; a geometry-sweep row (`study.geometry`) or continued study (`restart.from` in the case settings) exports with `replayable: false` and stops the preview at the plan step. A sweep or a second solve is never created by replay — one journal replays one study chain. `index.ts` runs all four as commands: no single-instance lock, no window, a throwaway Electron profile unless `--user-data-dir`, and the Kratos runtime settings come from `--settings <state.json>` read-only, so they can never rewrite a live `state.json`. A plan frozen with a different runtime is refused by the queue's own runtime-fingerprint check. Only the cad and mesh servers start (plan/enqueue/replay need none); with `--settings` naming `remote.kratosHost` the runner uses the same `solveRunner` selection as the app. A task `held` after a resume was refused by validation. Chat parity: the two read-class tools (`app__study_journal_export`, `app__study_replay_preview`) with `toolPolicy.ts` rows; the prompt names the export, the preview and the replay command.
- **Review findings carry a `target`, and Home offers Show.** `workflows/review.ts` stamps `mesh`/`case`/`results` on the findings that point at something to open; `renderer/home/findings.ts` (pure) re-validates it (the value crosses IPC) and `showArgs` builds the `study_open` call. A Show click leaves the review on screen. **Import Project Archive…** now asks, per study whose geometry is gone, for the replacement through `WorkflowService.relinkSource` — the one code path behind `app__study_relink_source`; mesh/handoff/run references are only listed.

### Engineering checks, session usage and vault index

- **Conservation balances ride the verdicts pipeline, not a new tool.** `workflows/contracts.ts` extends `StudyLimit` with `kind: "conservation"` and `ConservationTerm`, plus optional `terms`, `normalization` (`maxAbsTerm` default / `sumAbsTerms` / `fixed`), positive `reference` (required for `fixed`), `nearZeroReference` (default `1e-12`), `absoluteTolerance` and `signConvention`; `field`/`component` became optional for this kind. A term has a unique label, explicit `sign` (`+1`/`-1`), optional nonzero `coefficient`, optional `origin`, and a source: `{kind:"quantity", field, component, region?, unit?}` selecting the latest-time current saved quantity, or `{kind:"setting", path, unit}` reading a finite numeric dotted `caseSettings` path from the run (with a declared unit). `sanitizeStudyLimits` (`workflows/verdicts.ts`) keeps 2–12 terms, drops invalid terms/limits, defaults tolerance to 5% and clamps at most 20 limits; `project.ts` accepts conservation limits with at least two terms and no `field`/`component`, and `review.ts` passes `run.settings` to `computeVerdicts`. All terms must resolve and carry the same declared unit; a missing boundary/term, null quantity, absent or non-numeric setting, or mixed/undeclared unit returns `not-assessed` with the missing labels/details and never substitutes zero. Residual is `Σ sign × coefficient × value`; reference is the largest absolute contribution (`maxAbsTerm`), the sum of absolute contributions (`sumAbsTerms`) or the fixed positive reference, and imbalance is `|residual| / reference × 100`. Pass is `imbalance ≤ tolerancePercent`, marginal is up to 1.5× tolerance and fail is above; `abs(residual)` is checked against `absoluteTolerance` when the reference is at or below `nearZeroReference` (imbalance null, never a division by zero; without it the verdict is `not-assessed` asking for an absolute tolerance). Each verdict carries `terms` (label, origin, sign, coefficient, source, value, contribution, unit, time and missing reason), `residual`, `reference`, `imbalancePercent`, normalization, sign convention and tolerance, and its detail lists every term's signed contribution/origin and the convention; the review HTML/summary/JSON include the same block. Tests: `test/verdicts.test.ts` (load/heat/transient-mass balances, scaling, missing term/null/unit cases, near-zero/absolute handling, normalization, sanitizer) and the `app__study_limits_set` service test in `test/workflows.test.ts`. Docs: `getting-started.md`'s **Conservation balances in review** worked transient control volume.

- **Fatigue assessment is uniaxial, sample-indexed and never extrapolates.** `workflows/fatigue.ts` (pure, `test/fatigue.test.ts`) parses 2–200,000 stress samples (numbers or `{time, value}` with strictly increasing times; mixing forms or non-finite values fails) and 2–100 S–N points (`stressRange` > 0, `cycles` > 0, unique increasing ranges and strictly decreasing cycles; stress is a RANGE, peak minus valley). Turning-point compression (equal consecutive values collapse, non-turning interior points drop) feeds the standard four-point rainflow rule: full cycles count 1, residual boundary cycles count 0.5, and each cycle keeps range, mean, count and turning-point sample indices. Zero-range cycles are excluded with a finding; a constant history has zero cycles and damage 0. `cyclesToFailure` interpolates `log10(N)` linearly in `log10(stressRange)` between supplied points only, returning undefined outside them (never extrapolating). Optional `goodman`/`gerber` corrects the range to `range / (1 − mean/Su)` or `range / (1 − (mean/Su)²)` with a required positive `ultimateStrength`; negative means use the same formula and a non-positive denominator is reported out of range rather than infinite. Standard `none` leaves range unchanged. Damage is `Σ count / cyclesToFailure`; any out-of-range amplitude or invalid mean-stress denominator lands in `outOfRange` with its reason, `damage` is `null`, `partialDamage` sums only in-range cycles and `complete` is false. `controllingCycles` lists highest-damage cycles (default 200, `cycleLimit` 1–5,000 only caps returned lists, never the damage sum), sorted by damage then range then sample index. Result includes `snCurve` with `log10Range`/`log10Cycles`, formula, inputs, assumptions (uniaxial only — multiaxial, plasticity, environmental effects excluded; S–N curve and Miner linear damage assumptions; damage is an index, never a safety factor/crack-life prediction), exclusions (no smoothing/filtering/resampling; only non-zero ranges), findings (out-of-range, zero-range, constant, undeclared stress unit) and stress `unit` label only (never converted). The read-class `app__run_fatigue_assessment` tool wrapper lives in the same file; `workflows/analysisTools.ts` registers it beside `app__run_wake_statistics`, `index.ts` adds `analysisTools()` to the app registry, and `SYSTEM_PROMPT` names both tools. Tests pin a hand-counted nested spectrum, boundary halves and sample indices, log-log interpolation/no extrapolation, Goodman/Gerber formulas and invalid denominators, constant history, list capping, out-of-range withholding, and that the `[10,−10,10,−10,10]` 20 MPa/100-cycle case gives damage 0.02 and doubling the history gives 0.04. Docs: `getting-started.md` **History analyses** and `known-limitations.md` applicability limits.

- **Unsteady wake statistics disclose discarded intervals and withhold spectra unless sampling supports them.** `workflows/wakeStatistics.ts` (pure, `test/wakeStatistics.test.ts`) parses 4–50,000 `{time, value}` samples with strictly increasing times and selects an optional inclusive `window: {start?, end?}` (start < end; at least four selected samples), reporting requested/actual bounds and discarded before/after counts with time ranges. Uniform sampling requires the maximum `|dt − medianDt|/medianDt` ≤ 2% and medianDt > 0; it reports median/mean dt, jitter and Nyquist, and irregular sampling leaves spectral and autocorrelation unavailable with a reason (no resampling). Fluctuations report mean, RMS, standard deviation, min/max, peak-to-peak, and `fluctuationIntensity = std/|mean|` which is `null` with a reason when `|mean| ≤ 1e-12 × max(|mean|, rms)` instead of dividing by zero. Equal-count block means (2–20 blocks, default 4) give `relativeBlockMeanDrift = (max block mean − min block mean) / rms` compared with `stationarityTolerance` (default 0.2); a non-stationary window emits a finding. The spectrum uses a Hann window over the mean-removed signal, FFT zero-padded to `nextPow2(max(256, n×8))`, largest magnitude bin with parabolic log-magnitude interpolation, reporting peak frequency, amplitude `2×magnitude/windowSum`, sample rate, native `resolutionHz = fs/n`, zero-padded resolution, Nyquist, samples per cycle, and `aliasingRisk` when peak frequency ≥ 0.8 × Nyquist (reason says verify cadence, <2.5 samples/cycle possible). Autocorrelation is the normalized linear FFT ACF of the centered signal, returning lag seconds/values up to `lagLimit` (1–1,000, default 100), first positive-to-nonpositive zero crossing (linearly interpolated), first negative local minimum and integral time up to the first nonpositive lag; unavailable whenever spectral inputs are withheld (irregular sampling, constant signal, fewer than eight samples, no peak). Strouhal is `f × L / U` only when both `characteristicLength` and `velocity` are supplied positive; otherwise `number: null` with the reason (never inferred). Result carries formula, exclusions (inclusive window, only constants removed, time units as given so seconds give Hz, no interpolation/resampling/filtering/overlap averaging/transient removal, lift history scalar only) and findings. Tests cover a 2 Hz signal after a 1 s startup transient (100 discarded, 401 samples, resolution 100/401, peak ≈ 2 Hz, St = 0.2, zero crossing ≈ 0.125 s, first minimum ≈ 0.25 s), irregular sampling withholding, near-Nyquist aliasing at 4 Hz/10 Hz sampling, constant and zero-mean handling, and input validation. Tool `app__run_wake_statistics` plus registration/prompt as above. Docs: `getting-started.md` **History analyses** (cadence/window-length example) and `known-limitations.md`.

- **Incremental local vault index — metadata only, rebuildable, bounded.** `shared/vaultQuery.ts` (pure, no Node builtins) parses Markdown/BibTeX notes (`parseVaultNote`): YAML front matter `title`, `aliases`/`alias`, `tags`/`tag`, `status`, arbitrary properties (scalars/list items, quoted values, booleans/numbers), body `#tags`, headings, wiki links/embeds (`[[…]]`, `![[…]]`), Markdown links/embeds, BibTeX keys, and attachment references (wiki/embed targets or Markdown links whose basename has a non-md extension; URLs/fragments/absolute prefixes ignored, deduped by kind+target). `unread` is true when status is `unread`, property `unread` is true, or an `unread` tag exists. `resolveVaultRelations` resolves attachments by relative/root path (case-insensitive path) or unique asset basename, keeps missing ones with `exists: false`, increments `unresolvedAttachments`, and builds backlinks by exact path/stem/basename, unique alias or exact duplicate-file tie-break (ambiguous targets stay unresolved, self-links skipped) with O(1) indexes so 50k notes resolve fast. Query syntax (`parseVaultQuery`): `tag:`/`tags:` and `#tag` (case-insensitive; tag filter also matches `tag/child` names), `status:`, `unread:true|false` (or a status value), `property:`/`prop:` (`key` or `key=value`, case-insensitive exact string against scalar/array values), `alias:` (substring), `attachment:`/`att:` (substring of target or resolved path), `path:`/`file:` (substring), quoted tokens, free terms; multiple filters/terms AND together. Free terms match metadata only (path, title, aliases, tags, headings, property keys/values) via `matchNote`; `queryVaultNotes` returns notes, per-note reasons and `metadataOnly = hasFilters`, and `filterVaultNotes` filters an existing parsed query on metadata. `studio/vaultIndex.ts`: canonical realpath root → SHA-256 digest; cache file `defaultVaultCacheFile(userData, root) = <userData>/vault-index/<digest>.json` written via `writeFileAtomic`; cache holds `{version:1, rootDigest, updatedAt, files: {kind, mtimeMs, size}, notes: ParsedNote[], truncated, warnings}` and **never note text**; walker skips hidden entries (`.*`), symlinks and common output dirs (`build|bin|dist|out|venv|node_modules|__pycache__`), caps at 100,000 files / 2 MiB per note / 256 MiB total note bytes with truncated+warnings (oversized/unreadable entries skipped with reasons), and stores assets as stat-less entries so attachment existence works without reading them. `refreshVaultIndex` loads a previous in-memory index or the cache (corrupt/wrong-version/wrong-digest cache is ignored and rebuilt), reuses note metadata when `kind` + `mtimeMs` + `size` are unchanged, re-parses edits/additions, drops deletions, recomputes relations and reports `stats` (`elapsedMs`, counts, `parsed`, `reused`, `added`, `removed`, `truncated`, `cacheFile`); `writeVaultIndexCache`/`readVaultIndexCache` validate shapes and sanitize warnings; `vaultNotes` returns sorted notes compatible with `Note`. `studio/host.ts` holds one in-memory index per linked root (`vaultIndexFor`), handles `queries` (saved queries), `saveQuery` (name 1–80, query 1–400, replaces case-insensitively, keeps newest 20, stored in `stateStore` key `studio.vaultQueries.<sha256(root)>`), `deleteQuery` (case-insensitive name removal), `notes` (returns `{index: vaultNotes(index), truncated, stats}`) and deletes the cache file + state key + in-memory copy on root removal; `shutdown()` clears indexes. `app__vault_search` keeps the original content scan for plain-text queries and, when filters are present, refreshes the index, enforces the AI grant before and after (including realpath re-check), selects notes with `filterVaultNotes`, then reads matching notes to return up to 30 excerpt lines containing the free-term text (or the first non-empty line if no terms). `renderer/studio/research.ts` filters via `queryVaultNotes`, uses resolved backlinks/`resolveVaultTarget` for graph/new-note targets, and adds saved-query buttons + Save/Delete controls (save shown only with a non-empty filter). `npm run bench:vault-index` (`tools/bench-vault-index.mjs` bundling `tools/bench-vault-index.ts`) generates 50,000 multilingual Markdown notes across 50 folders and measures cold build, cache reload, unchanged incremental refresh, edit/add/delete incremental refresh, clean rebuild parity and 30 query runs: observed on this Linux x64 machine — cold 2,433 ms, cache reload 1,379 ms, unchanged incremental 1,027 ms, edited incremental 1,017 ms (2 parsed, 1 removed, 49,999 reused), clean rebuild 2,139 ms, `tag:turbulence status:unread` matched 5,001 notes with median 20.69 ms / mean 20.553 ms, and the incremental result equalled the clean rebuild. Tests: `test/vaultIndex.test.ts` (parsing, query syntax/reasons, relations/backlinks/attachments, incremental reuse/edit/add/delete parity with clean scan, corrupt/old cache rebuild, cache reload) and `test/studioPermissions.test.ts` (grant/revocation for content and metadata-filter searches, saved query CRUD/limits). Docs: `studio.md` (syntax, local cache, limits, deletion), `development.md` and `getting-started.md`.

- **Session usage and reviewed record are measured, main-side and redacted.** Shared `shared/chatMetrics.ts` owns `ChatQuotaWindow`/`ChatQuota`, `TurnTokens`/`TurnMetric`, `ConversationMetrics` (version 1, `MAX_TURN_METRICS` = 200), `quotaUnavailable`/`quotaView`, `cloneTurnMetric` and `summarizeSessionMetrics` (turns, total/median/last latency from explicit `latencyMs` or `completedAt − startedAt`, total tool ms/calls, last tool ms, models grouped by provider+model, mixed providers/models flags; absent latencies stay null/absent, never zero-filled). `services/chat/quota.ts` parses response headers via injected `HeaderReader`: OpenAI-compatible `x-ratelimit-limit/remaining/reset-{requests,tokens}`, Anthropic `anthropic-ratelimit-{requests,tokens,input-tokens,output-tokens}-{limit,remaining,reset}`; numbers must be non-negative decimals, reset accepts RFC 3339 timestamp, pure seconds (relative to `observedAt`, >1e11 treated as epoch ms) or compound durations (`20ms`, `6m0s`, `1h2m3s`), dedup keeps provider-specific windows last, and no recognized window returns undefined (missing/malformed omitted, never zero). `providers/types.ts` adds optional `TurnResult.quota`; `anthropic.ts` reads headers from `stream.response.headers`, `openaiCompat.ts` from the response headers, passing `parseRateLimitQuota` with `observedAt = Date.now()`. `ChatService.run()` creates one `TurnMetric` per user turn with `startedAt`, provider and chosen model; `executeTool` wraps the actual `mcp.callTool` in try/finally to add elapsed `toolMs` and increment `toolCalls` only on genuine invocation (not approval waits/denials/dry-run), for both API and subscription paths; `recordUsage` sets per-turn usage/billingMode (`api`/`subscription`/mixed when a turn folds both) and folds subscription `onUsage` calls; each API iteration captures `result.quota` onto the turn; `finally` sets `completedAt`, `latencyMs`, `outcome` (`done`/`error`/`stopped`), sets `quotaUnavailable()` when no quota was reported, and (only if conversation still alive) appends the turn to `convo.metrics` capped at 200 while replacing `quota` with the latest turn's quota (a later turn without headers replaces prior windows with unavailable). `StoredConversation.metrics` is optional so **no `CHAT_STORE_VERSION` bump**; `transcriptStoreCore.ts`'s `parseMetrics`/`parseTurnMetric`/`parseQuota`/`parseTurnTokens` repair by dropping malformed turns/windows, cap at 200, keep older files without metrics and preserve the latest quota. `ChatUsage` (`ipc.ts`) gains `metrics`/`quota`; `usageFor` attaches `summarizeSessionMetrics(convo.metrics)` and `quotaView(convo.metrics?.quota)`; `sessionSummary()` includes `quota`; renderer chat tooltip and Project Session panel display turns, latency (last/median), tool time, models when >1, and quota windows or `unavailable (provider did not report)` via new en/es i18n keys. `ChatService.sessionUsage()` returns `{conversationId, ...sessionSummary(), notes}` where notes define token/cost/latency/tool/quota meanings and cost is explicitly an estimate when present or unavailable for unpriced/mixed modes; `sessionRecord()` calls `buildSessionRecord(convo, {now, pricing: model => resolvePricing(model, readCustomPricing())})` and returns `{record, digest}`. `services/chat/sessionMetrics.ts` (`buildSessionRecord`, `recordDigest`): record version 1 has `exportedAt`, conversation id/createdAt/updatedAt/titleChars/titleSha256, `models` rows per provider/model + turn counts + mixed flags + `modelsUnavailableReason`, totals (turns, latency total/median/last, tool total/last/calls, cumulative tokens/cache read share, `costUsd` only when every turn has price and no subscription/mixed billing — always flagged `costEstimated: true` — `costComplete`, quota view), per-turn entries (provider/model/billing/outcome, timing, tool counts, tokens, estimated cost, quota), inputs (user message index/chars/sha256 and attachment kind/MIME/bytes/sha256; tool-result count/chars; error count; disclosure count), actions (index, server, tool, `argumentsSha256`, decision `allowed`/`denied`/`not-required`, approval/hook name+decision, result `{ok, chars}`), decisions list (user allow/deny or hook deny/ask), summary metrics and an explicit `redactions` list. It omits conversation title, all user/assistant/message/tool result text, attachment bytes/names, tool argument text, hook reasons, error message prose and credentials; `recordDigest` hashes the JSON without `exportedAt` so preview digests are stable across wall-clock timestamps. `services/chat/sessionTools.ts` exposes `app__session_usage` (read, empty schema, returns `source.usage()`) and `app__session_record_export` (write, unscoped): requires `outputPath` resolving with `.json` suffix, previews without `apply: true` returning `{written:false, outputPath, digest, record, note}`, and with `apply: true` requires `expectedDigest` equal to the current digest (refuses if the conversation changed), creates parent directories and writes pretty JSON via `writeFileAtomic`. `index.ts` registers `sessionTools({usage: () => chat.sessionUsage(), record: () => chat.sessionRecord()})` with `[...workflows.tools(), ...analysisTools(), ...sessionTools(...), ...]`; `toolPolicy.ts` has read rows for `app__run_fatigue_assessment`, `app__run_wake_statistics`, `app__session_usage` and write for `app__session_record_export`; `test/chatToolPolicy.test.ts` pins 454 names / 129 app tools / explicit writes list; `SYSTEM_PROMPT` gained one session-usage/record sentence and one fatigue/wake sentence (plus existing conservation text updated). Tests: `test/sessionMetrics.test.ts` (quota header parsing/missing, summary medians/totals/models/mixed, record redaction of title/prompt/attachment/tool/hook/error/API key content, actions/decisions, cost completeness, unavailable quota, digest excluding `exportedAt`, transcript repair, preview/digest/apply), `test/chatService.test.ts` token-accounting cases (per-turn latency/tool time/quota/persistence, later unavailable quota replaces windows, mid-session provider change keeps per-turn models and unavailable cost), `test/verdicts.test.ts`, `test/fatigue.test.ts`, `test/wakeStatistics.test.ts`, `test/vaultIndex.test.ts`, `test/studioPermissions.test.ts`, `test/workflows.test.ts`. Docs: `getting-started.md` (**Tokens, context and cost**, **Reporting the session to the assistant**, **History analyses**, **Conservation balances in review**), `studio.md`, `development.md`, `known-limitations.md`.

### Engineering budgets, alignment and audits

- **Experimental sensor alignment is linear, shared-support only and never hides exclusions.** `workflows/experimentalAlignment.ts` (pure, `test/experimentalAlignment.test.ts`) parses a CSV header `time,value[,uncertainty]` with quoted-field support and up to 100,000 rows (finite values, non-negative uncertainty, distinct times after sorting), applies calibration `gain*raw + offset` (default 1/0), combines each row's raw uncertainty × gain with constant calibrated `uncertainty` in quadrature, converts sensor/simulation value units through explicit dimension tables (length, time, force, stress, mass, velocity, acceleration, power, energy; identical unknown labels pass through factor 1), subtracts `sensor.timeOrigin`, converts both time units (`s`/`ms`/`min`) to seconds, and sorts samples. Reviewed `exclusions` (`{from,to,reason?}` in aligned seconds, ≤200) remove matching samples from both series before alignment; no samples left or no overlap throws with the reason. It computes shared support `[max(minTimes), min(maxTimes)]`, detects gaps > `maxGap` (default 5 × median sensor step; option positive) in sensor/simulation times overlapping support, linearly interpolates the sensor at simulation timestamps only inside support and only when bracket span ≤ `maxGap` (exact matches counted separately; no extrapolation/smoothing/filtering), and reports counts/aligned/exact/interpolated/skippedGap/skippedOutsideSensorRange/skippedExcluded, missing intervals, applied exclusions counts, residual stats over aligned points (`sensor - simulation`: mean offset, RMSE, max absolute, sample standard error of offset, mean uncertainty, within-one-sigma fraction; up to 5,000 points with truncation flag), formula, assumptions/exclusions/findings and `suggestedExclusions` from missing gaps. Probe transform: `sensor.probe` in `probeUnit` (`m|cm|mm`) rotated actively by `Rz*Ry*Rx` degrees and translated (`translationUnit` default m, converted to metres), output in `simulation.probeUnit ?? "m"`; distance to `simulation.probe` when both exist. `experimentalAlignmentTool` exposes read-class `app__run_experimental_alignment`; docs include a lab-data dictionary, downloadable synthetic CSV (`doc/public/examples/lab-data/synthetic-load-sensor.csv`) and residual plot SVG showing the recovered 500 N offset.

- **Scaling and cost reports aggregate supplied measurements and keep missing metrics visible.** `workflows/scalingReport.ts` (pure, `test/scalingReport.test.ts`) parses `measurements` max 5,000 with unique ids/caseName (default `default`), mode `strong|weak`, positive integer workers, positive `solveMs`, optional non-negative `setupMs`/`outputMs`/`queueDelayMs`/`peakMemoryBytes`, positive `partitionCells[]`, positive `workUnits`, optional `warmup` boolean; options `efficiencyThreshold` (default 0.75), `imbalanceThreshold` (default 1.1), `queueDelayFraction` (default 0.25). Warm-ups are excluded and counted per config; repeats for one `(caseName, mode, workers)` summarize median solve/setup/output/total timings with min/max/mean/relative range, phase shares (of medians), separate `coreHours` (`workers * wallHours`, solve always, total only when every repeat has complete phases), proportional/optional metrics that require every repeat (otherwise null with a missing or partial reason; `missing` lists field+reason, `partial` names partial fields), partition imbalance `max/mean` (1 = even) with worker-count mismatch flag, and workUnits. Per-group baseline is lowest workers: strong `solveSpeedup = baseSolve/solve`, `solveEfficiency = speedup/(workers/baseWorkers)`, total analogs only with totalMs; weak `solveEfficiency = baseSolve/solve`, totalEfficiency = baseTotal/total, throughputSpeedup `(workUnits/solve)/(baseWorkUnits/baseSolve)` when workUnits exist, solveSpeedup null with reason; incrementalSolveEfficiency between consecutive configs as `(prevSolve/currSolve)/(currWorkers/prevWorkers)` for strong or `prevSolve/currSolve` for weak (null/non-positive reason). Last config projects doubling workers only as an explicit estimate from last incremental efficiency: strong `solveMs*(workers/nextWorkers)/incremental`, weak `solveMs/incremental`, projected solve core-hours `nextWorkers*projectedSolveMs/3_600_000`; fewer than two configs gives null reason. Bottleneck observations flag efficiency drops/below threshold, partition imbalance above threshold, queue delay fraction above threshold, setup/output share >20%, partition worker mismatch; findings report missing/partial metrics and warm-ups. `scalingReportTool` exposes read-class `app__run_scaling_report`; docs give the warm-up/repeat/variability benchmark protocol and explain bottlenecks/projection are observations/estimates, not scheduling guarantees.

- **Dimensional audit converts explicit declarations, flags untagged values and catches scale errors.** `workflows/dimensionalAudit.ts` (pure, `test/dimensionalAudit.test.ts`) supports systems `m-N-s` (m, m², m³, s, kg, N, Pa, kg/m³, m/s², m/s) and `mm-N-s` (mm, mm², mm³, s, tonne, N, MPa = N/mm², tonne/mm³, mm/s², mm/s) across dimensions length/area/volume/time/mass/force/stress/density/acceleration/velocity; explicit normalized unit table includes cm/mm, ms/min/h, g/t/tonne, kN/MN, kPa/GPa, N/m², kN/m², N/mm², g/cm³, t/mm³, tonne/mm³, kg/mm³, mm/cm per s/s². Each input `{path, dimension, value, unit?}` max500 unique paths: missing unit is `untagged` (assumed expected declared unit for preview, factor 1, finding and reviewRequired true), supplied compatible unit converts to declared system with `conversionFactor = sourceFactorSI/targetFactorSI` and to SI value/unit (`convertedValue`, `convertedUnit`, `siValue`, `siUnit`; converting status finding/reviewRequired true), known-but-wrong dimension/unknown units throw. Optional `scaleChecks` max100 unique names `{name,leftPath,rightPath,expectedRatio? default1,tolerance? default1e-6,note?}` evaluate `left/right` converted values, `relativeError`, pass ≤ tolerance, report ratio/mismatch factor and a finding naming the 1000× unit/length example when failing; right zero yields ratio null/failed reason. Result includes declaredUnits, inputs, scaleChecks, reviewRequired, findings, formula, assumptions, exclusions; nothing is written or applied. `dimensionalAuditTool` exposes read-class `app__run_dimensional_audit`; docs include the m-N-s vs mm-N-s steel-beam consistent-unit worksheet (including density 7850 kg/m³ ↔ 7.85e-9 tonne/mm³ and E 210 GPa ↔ 210000 MPa) with a 1000× scale error case.

- **Hydraulic pressure-loss budget separates static, kinetic and elevation terms and checks laminar pipe flow.** `workflows/flowBudget.ts` (pure, `test/flowBudget.test.ts`) parses density >0, optional dynamicViscosity >0, gravity (default 9.80665), optional pipe {length,diameter} >0 (requires dynamicViscosity), nearZeroFluxTolerance (default 1e-9), fluxTolerancePercent (default 1), and sections (1–50, unique names, role inlet/outlet, at least one of each; 1–100000 samples each with positive area, finite pressure/normalVelocity, optional finite elevation default0, optional non-negative speed default |normalVelocity|). Convention: normalVelocity is signed along each section's outward normal; inlet directed velocity is `-normalVelocity`, outlet `+normalVelocity`. Per section and inlet/outlet side it sums area, signed outward flow, role-directed flow, mass flow, area-weighted static pressure, reference velocity (`flow/area`), flow-weighted static/kinetic/elevation/total pressure using `w = rho*area*directedVelocity` (undefined with reason when signed flow near zero), reversed sample count/area fraction (`directed < 0`), and near-zero flux (`absFlux === 0 || |flow| <= tolerance*absFlux`). Summary reports inlet/outlet areas, flows, mass flows, throughput `(Q_in+Q_out)/2`, absolute section flux, net outward flux, flux imbalance percent (`|Q_out-Q_in|/max(|Q_in|,|Q_out|)*100`, null when both zero), nearZeroNetFlux, reversed. PressureBudget exists when both flow-weighted total pressures exist: totalDrop = inletPt-outletPt exactly equals static + kinetic + elevation components (inlet minus outlet each), with identityResidual. Pumping power is `Q_mean*totalDrop` W only when not near-zero and Q_mean >0; reasons name withholds. Optional pipe check computes `A=πD²/4`, `U=Q_mean/A`, `Re=rho*|U|*D/mu`, laminar `0 < Re <= 2300`, Hagen-Poiseuille `128*mu*L*Q_mean/(πD⁴)`, measured total pressure drop and relative error; non-laminar/near-zero/non-positive flow withholds comparison with finding/reason. `flowBudgetTool` exposes read-class `app__run_flow_budget`; docs give the outward-normal convention, total-pressure formula and pumping-power example (`P = Q Δp_t = rho g Q H`, 0.1 m diameter water pipe laminar check).

- **Thermal budget resolves signed mechanisms/regions, hotspot histories and interface resistance explicitly.** `workflows/thermalBudget.ts` (pure, `test/thermalBudget.test.ts`) requires at least one of terms/histories/resistanceNetwork, temperature unit `K|C` (default K); `limitTemperature` requires histories. Terms (1–200 unique labels ≤120, region default global, mechanism generation/storage/conduction/convection/contact/other, finite heatRateW, optional positive areaM2, optional finite deltaTK): sign convention non-storage positive enters the region/control volume; storage positive means stored thermal energy increasing/cooling negative; `residualW = sum(non-storage) - storage`, tolerance default `max(1e-9, 1e-6*totalAbsHeatRateW)` (`toleranceW` optional non-negative), status balanced when |residual| ≤ tolerance; reports byMechanism totals, byRegion totals with residualContributionW, per-term sign (+1/-1/0), heatFluxWPerM2 when area given, deltaTK and thermalResistanceKPerW `deltaTK/heatRateW` plus arealResistanceM2KPerW `deltaTK*area/heatRateW` when deltaTK/area given (zero heatRate null resistance with reason), contact findings and imbalanced region findings. Histories (1–50 unique names ≤120, optional region/location [x,y,z], 2–100000 strictly increasing finite time/temperature samples) compute per-history peak (earliest tie), global hotspot across histories with region/location/time, and with limitTemperature strict `> limit` exceedance intervals via piecewise-linear crossing interpolation: timeAboveLimitSeconds, fractionOfWindow, firstCrossingTime, intervals, exceeded; limit result reports exceeded/exceededHistories or unavailable reason without limit. Resistance network (1–50 unique layers with positive thicknessM/conductivityWPerMK/areaM2; either two-layer shorthand interfaceResistanceKPerW or explicit interfaces `{afterLayer 1..layers-1, resistanceKPerW >=0}` but not both, non-negative interface resistance) computes `R_layer = thickness/(k*area)`, layer/interface sums, totalR, `totalDropK = heatRateW*totalR`, per-segment drop/share and node endTemperature starting at startTemperature, explicit interface finding; mesh item 109's thin-layer contact generation is acknowledged in docs and resistance remains explicit/never auto-extracted. `thermalBudgetTool` exposes read-class `app__run_thermal_budget`; docs cover steady/transient energy balance signs, two-layer wall numbers and interface resistance (`350 -> 349.375 C` without, `-> 349.275 C` with 0.001 K/W interface), and no radiation/phase-change/temperature-dependent properties are inferred.

### Refinement studies, change review and transport diagnostics

- **Independent space and time refinement reuses the Richardson/GCI solver and names excluded levels.** `workflows/refinementStudy.ts` (pure, `test/refinementStudy.test.ts`) parses explicit runs (1–200 unique ids; positive `timeStep`, optional positive `meshSize`, optional `meshRevision`; 1–10,000 strictly increasing samples with finite-or-null values; optional `state` and `compatible`) and reuses `refinement.ts`'s `richardson`. Runs sharing a `meshRevision` form temporal sequences (`h = timeStep`); runs sharing a `timeStep` form spatial sequences (`h = meshSize`). At least three usable runs with distinct levels are required: runs with a non-succeeded state, `compatible: false`, no finite samples or (spatially) missing `meshSize` are excluded with reasons; duplicate/conflicting levels and no common matched time make a sequence unqualified. Physical sampling times are matched across every usable level within `timeTolerance` (default 1e-9, relative/abs); unmatched samples are listed with reasons and never interpolated. Each matched-time estimate returns levels sorted by `h`, ratios, observed order (search 0–100), `extrapolatedValue`, `gciPercent` (safety factor 1.25, null zero finest value) or withholds all numbers for oscillatory/degenerate triples (sign-inconsistent differences) or `non-asymptotic` consecutive orders differing by more than `orderTolerance` (default 0.1; four or more levels). A spatial sequence coarser than the finest qualified temporal step (or `maxSpatialTimeStep`) sets `sufficientTimeStep: false` with a finding. `refinementStudyTool()` exposes read-class `app__run_refinement_study`; tests pin a second-order temporal diffusion sequence at two matched times (order 2, extrapolated 0.6/0.7, GCI values), four-level consistency, non-asymptotic withholding, oscillatory withholding, spatial sequences/time-step warning, excluded/unmatched reporting and input validation. Docs: `getting-started.md` **Refinement studies, change review, load resultants, solver comparison and scalar transport** (worked refinement table) and `known-limitations.md`.
- **Engineering change review deep-diffs explicit revision bundles and keeps inputs separate from outputs.** `workflows/changeReview.ts` (pure, `test/changeReview.test.ts`) parses `before`/`after` bundles (`id`, optional study identity/savedAt, required JSON-object `settings`, optional JSON `materials`/`supports`, `geometryDigest`/`meshDigest`, non-negative-integer `regionCounts`, reference `quantities` matched by field/component/optional kind/region/time/reduction, `solverRevision`, `runState`/`runId`) and up to 500 comments (`text`, optional id/author, target `{kind:"parameter", path}` or `{kind:"run", runId}`). It deep-diffs settings, materials, supports and region counts as leaf paths with separate presence flags; records geometry/mesh digest and solver revisions; keeps inputs, outputs and context (`solverRevision`) separate; matches quantities with missing values as `null` (never zero), withholds deltas for missing values, differing units or near-zero before values; flags support changes (explicit `supports` plus case-setting/material keys matching support/constraint/restraint/clamp/roller/fixed) with a finding even when both recorded solves succeeded; and when the solver revision differs reports `classification: "solver-revision-changed"` plus a finding that output changes cannot be attributed to inputs alone. Output-only changes at an unchanged solver revision get `outputs-changed-without-input-change`. Comments link by exact/parent/child changed path, unchanged existing parameter (with a note) or run id/quantity `runId` in either revision, else unlinked with the reason. Result includes structured changes, quantity deltas, comment links, attribution, summary, findings and a `draftReview` Markdown draft; `changeReviewTool()` exposes read-class `app__run_change_review`. Tests pin settings/materials/digests/regions/supports/quantities comparison, missing/null/unit/zero handling, comment linking/unlinked cases, both-solves-succeeded support finding, solver-change input/output separation and validation. Docs: `getting-started.md` two-clone review exercise and `known-limitations.md`.
- **Load resultants integrate constant pressures/tractions over boundary facets with explicit side and frame conventions.** `workflows/loadResultants.ts` (pure, `test/loadResultants.test.ts`) parses nodes and 3/4-node facets (fan-triangulated into planar triangles), right-handed orthonormal `localFrame` axes (validated unit/orthogonal/handedness), `loads` (pressure with scalar or traction vector in global or local `tractionFrame`, optional `normalReference`) and coverage checks (unique region, positive expected area, tolerancePercent default 1). Per triangle of area `A` and centroid `x_c`: geometric normal `n` from winding; outward normal is `+n` for `side: "positive"` (default) and `-n` for `side: "negative"`; pressure traction is `-p n_out` (positive pushes against loaded face, flipping side flips it), traction is used explicitly; `dF = t A`, `F = Σ dF`, `M = Σ (x_c - origin) × dF`; reports per-region and total force/moment globally and in local components (`dot(axis, vector)`), coverage results (`areaOk` and `loadApplied`), `invertedFaces` (dot < 0 against normalReference, never flipped), unknown load region findings, degenerate facet findings and a closed-surface check: all edges shared by exactly two facets with opposite winding required, signed volume `Σ p0·(p1×p2)/6` positive for outward, negative flagged as inward, inconsistent winding reported separately. `loadResultantsTool()` exposes read-class `app__run_load_resultants`; tests pin the tilted unit-square plate by hand (global/local force and moment), closed cube zero net force/moment and signed volume +1, reversed-winding inward flag, shell-side flip, normalReference inversion, local traction transform/origin shift, coverage/unknown-region/degenerate findings and validation. Docs: `getting-started.md` tilted-plate walkthrough and `known-limitations.md`.
- **Solver comparison ranks supplied records only against explicit accuracy, observable and resource limits.** `workflows/solverComparison.ts` (pure, `test/solverComparison.test.ts`) parses one declared system (`size`, `symmetry`, optional `constrained`, non-negative `rhsNorm`, optional `singular`, optional `physicalObservable: {name, reference, unit?}`), 1–100 unique candidates (`id`, `solver`, optional `preconditioner`, `method`, `matrixSize`, `symmetryAssumption`, optional `constrained`/`converged`/`singularDetected`, non-negative `setupMs`/`solveMs`, optional non-negative integer `iterations`/non-negative `memoryBytes`, non-negative `finalTrueResidual`, optional `physicalObservable`) and limits (at least `relativeResidual` or `absoluteResidual`, plus optional `maxTotalMs`, `maxMemoryBytes`; `physicalObservableTolerancePercent` required with a reference). `totalMs = setupMs + solveMs`; `relativeResidual = finalTrueResidual / rhsNorm` for positive norm and `null` with a reason at zero norm (never divided by zero; zero RHS needs `absoluteResidual`); observable relative error is compared to its tolerance when a reference exists (zero reference marks unrankable without dividing). Mismatched matrix size/symmetry/constraint, non-convergence, singular detection, failed accuracy/observable/time/memory checks mark `failed`; unassessable accuracy, zero observable reference or missing memory under an explicit limit mark `unranked`; eligible candidates rank by totalMs, solveMs, finalTrueResidual, id. Declared `singular: true` returns per-candidate diagnostics but withholds all ranking with a reason; missing optional metrics stay `null` with findings; iterative candidates without iterations are noted. `solverComparisonTool()` exposes read-class `app__run_solver_comparison`; tests pin accurate direct above fast inaccurate iterative, assumption mismatches, observable tolerance/units/missing/zero reference, zero RHS with/without absolute limit, singular withholding/detection, missing memory/iterations, resource limits and validation. Docs: `getting-started.md` ill-conditioned diffusion example and `known-limitations.md`.
- **Scalar transport diagnostics keep phase error separate from amplitude loss and compare at matched time/Courant.** `workflows/scalarTransport.ts` (pure, `test/scalarTransport.test.ts`) parses positive `domainLength`, finite `velocity`, a uniform periodic `initialProfile` (8–100,000 finite points, grid `dx = domainLength / points`), optional `bounds` (`min`/`max`, default initial range), tolerances (`timeTolerance` 1e-9, `courantTolerance` 1e-6, `massTolerancePercent` 1), thresholds (`lowFraction` 0.1, `highFraction` 0.9, 0 < low < high < 1) and 1–100 unique runs (`id`, `discretization`, positive `timeStep`, 1–500 strictly increasing-time profiles with non-negative cumulative `injected`/`discharged` budgets (default 0)). Per profile: periodic mass `dx × Σ values`; expected mass `initial + injected - discharged`; absolute and relative drift (`null` with near-zero threshold reason when expected mass is near zero; `withinTolerance` uses the absolute threshold there); overshoot/undershoot against allowed bounds with findings; circular first-moment centroid and wrapped phase (`expectedShift = wrapSigned(velocity × time, L)`, `actualShift`, `phaseError = wrapSigned(actualShift − expectedShift, L)`, null with reason for zero/cancelling profiles, ambiguity finding beyond half a domain); `amplitudeRetention = peak / initialPeak` and `loss` (null reason when initial peak not positive); linear-interpolated front widths at high/low fractions on both sides of the peak (`leftWidth`, `rightWidth`, mean, pulse widths, crossings; unavailable reason for non-positive peak or never crossing). Profiles group by matched physical time and Courant `|velocity| × timeStep / dx`; groups with at least two distinct runs form comparisons with row metrics and spreads (phaseError, amplitudeRetention, massDriftPercent), otherwise unmatched profiles are listed and a finding notes it. `scalarTransportTool()` exposes read-class `app__run_scalar_transport`; tests pin a periodic Gaussian exact shift vs half-amplitude phase-lagged profile at t=0.25/CFL=1.28, time/Courant matching and unmatched reporting, budget/near-zero mass, overshoot/undershoot/front widths, phase wrap ambiguity, zero/constant profile withholding and validation. Docs: `getting-started.md` reproducible advection–diffusion case and `known-limitations.md`.

### Restraint, error-budget, near-wall, adjoint and stress-recovery audits

- **Restraint and constraint audit projects rigid-body constraints and keeps contact restraint unresolved.** `workflows/restraintAudit.ts` (pure, `test/restraintAudit.test.ts`) parses nodes (1–50,000 unique ids, optional `region`), element connectivity (2–27 node ids each; union-find components), 0–200 restraints (`nodes` or `region` exactly one; prescribed `directions` of x/y/z or 3-vector with opposite directions folded into canonical sign and value; optional `value`, closed `timeInterval` start/end; or `kind:"contact"`), `analysisType` (`static` default / `modal`), `valueTolerance` (1e-9) and `rankTolerance` (1e-9). Each component's six rigid modes use its arithmetic-mean centroid `r0`: a prescribed unit direction `u` row is `[u, ρ_i × u]` with `ρ_i = r_i − r0`; RREF gives rank and nullspace (orthonormal basis = `survivingModes`), and canonical projections onto the nullspace classify `Tx,Ty,Tz,Rx,Ry,Rz` as `free`/`coupled`/`constrained` (projection ≈1/0/between). Status is `contradictory` if contradictions exist, else `fully-constrained` (rank 6), `unconstrained` (rank 0) or `under-constrained`; component regions/constraint ids/free directions are reported and findings name floating/under-constrained regions (modal rank-0 wording is free-free expected for modal, not floating). Contradictions pair prescribed occurrences on the same node with parallel canonical directions, differing values beyond `valueTolerance`, and overlapping closed intervals (null unbounded bounds reported), listed per component and globally. Contact restraints are `contactRestraints` with nodes/regions/components and excluded from rank (`contactUnresolved`), with findings stating conclusions count only prescribed restraint. `restraintAuditTool()` exposes read-class `app__run_restraint_audit`; tests pin roller-supported base free Tx/Ty/Rz with Tz/Rx/Ry constrained, full clamp rank 6, disconnected fixed/floating bodies and modal free-free wording, overlapping/disjoint/opposite-direction contradictions, contact-only/mixed unresolved behavior, unmatched region issues and validation. Docs/assumptions state the rigid-mode limit: internal mechanisms require kinematic/stiffness analysis and are not detected from connectivity. Docs: `getting-started.md` **Restraint audit, error budgets, near-wall, adjoint and stress recovery** and `known-limitations.md`.
- **Spatial and temporal error budget isolates refinement axes, never passes an incomplete budget and projects next refinement cost.** `workflows/errorBudget.ts` (pure, `test/errorBudget.test.ts`) parses 1–200 runs (`id`, positive `meshSize`, `timeStep`, `iterativeTolerance`, optional state/compatible/cost `{wallMs?, solveMs?, dofs?}` and strict increasing samples with finite-or-null values; non-succeeded/incompatible/no-finite runs excluded with reasons), target tolerance `{value>0, kind: absolute|relativePercent}`, optional explicit base `{meshSize, timeStep, iterativeTolerance}`, `timeTolerance`/`axisTolerance` (1e-9), `orderTolerance` (0.1) and `interactionRatio` (2). Groups hold fixed `(timeStep, iterativeTolerance)` spatial sequences (varying meshSize), fixed `(meshSize, iterativeTolerance)` temporal sequences (varying timeStep) and fixed `(meshSize, timeStep)` iterative sequences (varying tolerance; at least two distinct levels). Spatial/temporal sequences require three distinct levels, match sampling times across usable runs without interpolation, reuse `refinement.ts`'s `richardson` per matched time, and report levels, triples, observed order, extrapolated value, GCI, `errorEstimate=|f_fine−extrapolated|`, `conservativeError=1.25×errorEstimate`, relative GCI percent, and cost growth (`finest`/`previous`, wallMs preferred over solveMs), withholding oscillatory/degenerate/non-asymptotic estimates. Iterative sequences use the tightest tolerance as reference and report absolute/relative error for each looser tolerance plus tightest/base cost ratio. Base selection uses the explicit base when it has qualifying spatial/temporal/iterative sequences (finest spatial mesh, finest temporal step, tolerance appearing with a tighter reference) or auto-selects the most refined common candidate. Each common matched time builds a linear budget from spatial conservative error, temporal conservative error and base-tolerance iterative error against the target; `complete` requires all three assessable, `withinTolerance = sum <= target`, incomplete budgets have `withinTolerance: null`, null combined sum, status `incomplete`, no pass claim and unavailable reasons. Dominant axis is the largest single contribution with share; next recommendation projects spatial/temporal error as `currentError / refinementRatio^observedOrder` or iterative suggested tolerance `baseTolerance × allowable/currentError` under first-order tolerance scaling, with `predictedNextCostMs = currentCost × measuredCostGrowth` (reasons when order/cost missing). Strong interactions flag spatial error across different timeSteps or temporal error across different meshSizes at one time/tolerance when max/min exceeds `interactionRatio` (or min 0 and max > threshold). `errorBudgetTool()` exposes read-class `app__run_error_budget`; tests pin a manufactured transient field with known spatial/temporal order 2 and a deliberately loose linear tolerance dominating the budget (suggested tolerance/predicted error/cost), within-tolerance stopping, spatial-dominant mesh recommendation and cost projection, incomplete no-tighter-reference budget, oscillator withholding/no-base reason, interaction flagging and relative-percent/cost-missing/validation cases. Docs: `getting-started.md` refinement matrix/stopping rule and `known-limitations.md`.
- **Near-wall audit maps y+, wall treatment ranges, unresolved/near-separation area and measured-basis sizing.** `workflows/nearWallAudit.ts` (pure, `test/nearWallAudit.test.ts`) parses positive fluid density/dynamic viscosity (`nu = mu/rho`), `treatment` (`low-re` 0–1 or `wall-function` 30–300), optional user `yPlusRange` and per-patch `patchRanges` (min/max validated, patch > user > treatment precedence), optional `targetYPlus`, and 1–50 meshes (unique optional ids, names, 1–5,000 samples each with unique patch name, positive area, optional non-negative wallDistance/wallShearPa/frictionVelocity/yPlus, optional nearSeparation). Per sample y+ precedence is explicit `yPlus` (with frictionVelocity derived from y+/distance when wallDistance > 0 and no shear/friction supplied), else `frictionVelocity`, else `sqrt(wallShearPa/rho)` with wallDistance required; missing wall shear/friction/y+ (or missing wallDistance when computing) is `unresolved` with reason and never zero. `nearSeparation` is true when declared or wall shear/friction velocity is exactly zero. Classification against effective and treatment ranges uses inclusive bounds (`below/in/above/unresolved`), and patches/meshes sum area-weighted fractions (`outsideFraction = (below+above)/totalArea`; unresolved separate), near-separation/missing-shear area and fractions, area-weighted mean/median/min/max y+, treatment in-range fraction and mean friction velocity from non-near-separation positive samples. Per-patch sizing suggestion `targetYPlus × nu / meanUTau` uses explicit targetYPlus or bounded-range midpoint and is labelled measured-basis for a revised mesh, never a pre-solve prediction, with basis area fraction and unavailable reasons. Pairwise successive-mesh comparisons report matched-patch and overall outsideFraction delta/status (improved/worsened/unchanged/incomparable with reasons), mean-y+ ratio, unresolved and treatment fractions, added/removed patches and findings. `nearWallAuditTool()` exposes read-class `app__run_near_wall_audit`; tests pin a channel with two first-layer heights (y+ 0.5 vs 10 under low-re), treatment/user/patch ranges and inclusive bounds, missing wall shear/unresolved area/near-separation/zero shear, sizing basis areas and unavailable reason, unchanged/improved/patch-set/incomparable comparisons and validation. Docs: `getting-started.md` channel example and `known-limitations.md` distinguish computed y+ and measured-basis sizing from pre-solve estimates.
- **Adjoint gradient verification checks central differences with scaling, evidence, suspect perturbations and truncation trends.** `workflows/adjointGradient.ts` (pure, `test/adjointGradient.test.ts`) parses objective/unit labels, `designVariable` (`name`, optional `value`, positive `scale` default 1), `adjoint` (`derivative`, optional convergence `{converged, residual?, iterations?}` and meshQuality `preserved|degraded|unreported`), 1–50 unique finite-difference steps (`h>0`, `forward`, `backward`, optional `base`, `topologyChanged`, `contactStateChanged`, `meshQuality`, `convergence`), explicit `tolerance` (`absolute` and/or `relative` non-negative; at least one), `expectedOrder` (2) and `orderTolerance` (0.5). Each step reports `centralDerivative = (forward−backward)/(2h)`, raw/scaled derivatives (`centralDerivativeScaled = central × scale`; adjoint `scaledDerivative = derivative × scale`) and `relativeStep = h/scale`, absolute/relative error (relative null with near-zero reason when adjoint derivative is near zero), mesh-quality/convergence evidence, `evidenceComplete`, and reasons. Topology/contact-changing perturbations are `suspect` and excluded from usable/best/trend; degraded mesh quality or non-converged primary solve marks a step untrusted/unusable; missing mesh-quality/convergence evidence is carried and finding-noted but not fabricated. Best step is the usable step with smallest absolute error (tie larger h); verification is unassessed when no usable step remains, adjoint convergence is false, adjoint meshQuality is degraded, or relative tolerance is requested with a near-zero adjoint derivative; otherwise it passes only when every supplied absolute/relative limit passes, reporting `evidenceComplete` (true only if adjoint and all usable steps report converged + preserved). Trend over usable steps computes observed order `ln(error_coarse/error_fine)/ln(h_coarse/h_fine)` between adjacent coarse→fine sizes, consistent with `expectedOrder ± orderTolerance`, detects error increasing at the smallest step as round-off/cancellation suspicion, flags non-smooth/wrong order, and marks `smoothTrend`. `suspectSteps` lists flagged perturbations with reasons; findings include adjoint issues, suspect steps and missing evidence. `adjointGradientTool()` exposes read-class `app__run_adjoint_gradient`; tests pin a smooth compliance response (`x^4` around `1`) with order 2 and scaling, topology/contact suspect exclusion and all-suspect withholding, cancellation/wrong-order trends, degraded/failed/missing evidence, near-zero derivative relative tolerance unassessable vs absolute pass, tight-tolerance failure and validation. Docs: `getting-started.md` smooth-compliance table and `known-limitations.md`.
- **Stress recovery compares methods by material and contrasts circular-hole convergence with re-entrant-corner singularity growth.** `workflows/stressRecovery.ts` (pure, `test/stressRecovery.test.ts`) requires at least `recovery` or `pathStudy`. `recovery.points` (1–10,000 unique ids or generated `point-N`, optional location/region/material, finite integrationPoint/extrapolated/nodalAverage values with at least one, optional `nodalAverageMaterials`, optional `recoveryTolerancePercent`) records spread/maxDifference/maxRelativeDifferencePercent (near-zero denominator undefined) and tolerance exceedance per point; a nodalAverage whose `nodalAverageMaterials` has more than one distinct material is flagged `discontinuityMixed`, kept on point methods, excluded from nodalAverage stats/comparisons, and listed as a `discontinuityViolations` finding. Stats are stratified by material (`groups` with per-method count/min/max/mean/maxPoint carrying convention and pairwise mean/RMS/max-absolute/max-relative differences for extrapolated−integrationPoint, nodalAverage−integrationPoint and nodalAverage−extrapolated, excluding mixed nodal averages); `mixedMaterials` finding says no cross-material averaging. `maximumByMethod` reports each method's maximum point and convention, and `globalMaximum` reports value/convention/point/material; findings report tolerance exceedances. `pathStudy` parses geometry `kind` (`circular-hole|reentrant-corner|other`, optional note), positive `distanceFromConcentration`, 2–100 unique levels (`id`, positive `meshSize`, finite `peakStress`, non-zero `remoteStress`, optional finite/null `pathStress`, optional peak/path conventions), optional tolerances (`remoteStabilizationTolerancePercent` 1, `peakGrowthTolerancePercent` 5, `pathConvergenceTolerancePercent` 2) and optional reference Kt + tolerance (10). Levels sort finest-first by meshSize; each computes Kt = peak/remote and `reportedMaximum` names the largest peak's level, meshSize and convention; findings flag mixed peak conventions across levels. Trend values are coarse→fine: remote variation = 100×(max−min)/|mean| (near-zero guarded) and `stabilized = variation <= limit`; peak `monotonicIncreasing`, `finestRelativeGrowthPercent`, `overallGrowthPercent`, `growthExceedsTolerance`, `peakGrowing = monotonic && growthExceedsTolerance`, and `growingPeakFlagged = stabilized && peakGrowing` with reason when remote is not stabilized or peak not growing. Path stress requires every level (`available`, missing ids, values, mean, relative spread, finest relative change, `converged = |finestChange| <= limit`, reasons); referenceComparison compares finest Kt to the reference with relative error/tolerance/consistency and finding when inconsistent. `singularityAssessment` is `consistent-with-singularity` with `singularityLikely: true` for a flagged growing re-entrant-corner peak, `consistent-with-finite-concentration` with false for a circular hole whose remote stress is stable and peak growth is within tolerance, `unexpected-growth-for-smooth-geometry` with false for a flagged growing circular hole (finding warns a smooth hole should converge, e.g. Kt≈3), else `inconclusive` with null; findings report peak growth/singularity wording, remote instability, path non-convergence/missing levels and reference mismatch. `stressRecoveryTool()` exposes read-class `app__run_stress_recovery`; tests pin material stratification/mixed nodal exclusion/pair stats/max conventions/tolerance exceedance, growing re-entrant-corner singularity with converging path stress, converging circular hole with reference Kt and mixed-convention finding, unexpected circular-hole growth and unstable remote stress withholding the flag, missing/non-converged path stress and validation. Docs: `getting-started.md` **Restraint audit, error budgets, near-wall, adjoint and stress recovery** and `known-limitations.md`.

- **Material point test bench evaluates 1D constitutive histories with explicit measures and SVG curves.** `workflows/materialPointBench.ts` (pure, `test/materialPointBench.test.ts`) accepts `law` (`linear-elastic`, `bilinear-hardening`, `elastic-perfectly-plastic`), `mode` (`tension`, `compression`, `shear`), positive `E`, law-appropriate `yieldStress`/`tangentModulus` (bilinear requires positive tangent < E; EPP requires 0 explicit or default; linear rejects yield/tangent), optional `thermalExpansion`/`referenceTemperature`, and a strictly time-ordered history of `{strain, temperature?, time?}`. Each state runs 1D radial return with thermal strain `α(T − T_ref)`, mechanical strain `ε − ε_th`, trial stress `E(ε_m − ε_p)`, yield `σ_y + H α_p` where `H = E E_t/(E − E_t)` with `E_t` in `(0, E)`, plastic increment `Δγ = (|σ_tr| − σ_y)/(E + H)` for `|σ_tr| > σ_y`, plastic/accumulated plastic strain, elastic energy `σ²/(2E)`, dissipated/plastic work `0.5(σ_y before + |σ|) Δγ`, total and mechanical trapezoidal work, and `yielded` per step. Measured `elasticSlopeMeasured` comes from the initial elastic points, `postYieldSlopeMeasured` from plastic-loading increments, `yieldStressMeasured` from the first transition, `permanentStrain` from the final plastic strain, max/min/max-abs stress, temperature change, energy balance residual, and `null` measures carry reasons (e.g. history begins yielded or linear law has no yield/post-yield branch). Outputs states, stress/plastic/mechanical-strain/thermal/energy curves, inline three-panel `plotSvg` (stress–strain, plastic strain, dissipated energy), findings, formula, assumptions and exclusions. `materialPointBenchTool()` exposes read-class `app__run_material_point_bench`.
- **Nonlinear iteration inspector aligns attempts and preserves rejected traces.** `workflows/nonlinearIteration.ts` (pure, `test/nonlinearIteration.test.ts`) consumes explicit attempts `{step, attempt, outcome?: converged|rejected|diverged|incomplete|unknown, timeStep?, iterations: [{iteration, residual?, incrementNorm?, lineSearchFactor?, tangentRebuilt?, activeContactCount?}]}`, validates unique positive `(step, attempt)`, strictly increasing iteration numbers and non-negative norms/finite positive line-search factors. Each attempt reports aligned rows with missing optional fields kept `null` plus `availableFields`/`unavailableFields` and partial-field findings; diagnostics include first/last/min/max residual, last/first ratio, tangent rebuild count, line-search min/max, active-contact min/max, significant reversals and last-window relative change. Residual traces classify using explicit `stagnationWindow`, `stagnationTolerance`, `oscillationTolerance` and `divergenceFactor` as `diverging` (positive first residual grows by divergence factor), `oscillating` (≥2 significant direction reversals), `stagnating` (last-window relative change ≤ stagnation tolerance), `decreasing`, `increasing`, `flat`, or `unavailable` (fewer than two finite residuals, with reason); findings cite the affected attempt/iteration and suspected pattern. Step summaries name attempts/outcomes/accepted converged attempt and cutback presence; `cutbacks` link consecutive attempts after rejected/diverged/incomplete outcomes with `recovered` true/false/null; flat `replay` keeps every attempt (`preserved: true`) and `preservationCheck` counts rejected/diverged/incomplete attempts as preserved, never discarding a failed attempt after recovery. `nonlinearIterationTool()` exposes read-class `app__run_nonlinear_iteration_inspector`; no solver is run.
- **Time-step selection and cutback policy plans constraints and replays feedback.** `workflows/timeStepPolicy.ts` (pure, `test/timeStepPolicy.test.ts`) takes `startTime`, positive `endTime > startTime`, `initialTimeStep`, optional `minTimeStep`/`maxTimeStep`/`accuracyTimeStep`, `cfl: {waveSpeed, elementSize, maxCourant}` (time step `maxCourant × elementSize / waveSpeed`, kind `stability`), `nonlinear: {targetIterations}` (next-step cap `previousAcceptedDt × cutbackFactor` after an accepted step exceeding target, kind `stability`), ordered `outputTimes`, `discontinuities: [{time, label?}]` (inside `(startTime, endTime]`, distinct), `cutbackFactor` in `(0,1)`, `growthFactor >= 1`, positive integer `retryLimit`, optional JSON `initialState`, sequential `feedback: [{accepted, iterations?, state?}]` and `maxAttempts`. Every proposal lists active candidates with `kind` (`stability`, `accuracy` or `bound`), value and target time when applicable, selects the minimum with fixed priority (load-discontinuity → output-event → end-time → nonlinear-iterations → cfl-stability → accuracy-max → max-step → step-size) and `selected: true` on exactly one; winning discontinuity/output/end events advance exactly to their target time so a short load pulse between output times is never stepped over. Accepted feedback commits optional state snapshot, updates `lastAccepted`, next `dt = selected dt × (nonlinear cutback ? cutbackFactor : growthFactor)` capped by `maxTimeStep`, records `nonlinearCutbackApplied`; rejected feedback advances no time, records `rolledBack: true` with `rollbackTo` last accepted time/state, cuts `dt × cutbackFactor`, counts consecutive rejections and stops at `retryLimit` with `status: stopped-retry-limit` preserving `lastAccepted`; other statuses are `completed`, `stopped-min-time-step` (with a pending record for the too-small proposal), `awaiting-feedback` (feedback shorter than plan; pending proposal with reason), and `max-attempts`. Reports all attempts, acceptedSteps, `lastAccepted`, reached `outputTimes`/`discontinuities`, settings, findings, formula, assumptions and exclusions. `timeStepPolicyTool()` exposes read-class `app__run_time_step_policy`; no integrator or solver runs.
- **Mode tracking pairs modes by mass-weighted MAC, handles subspaces, reports participation and evaluates harmonic response.** `workflows/modeTracking.ts` (pure, `test/modeTracking.test.ts`) accepts `reference`/`candidate` mode sets `{modes: [{id?, frequencyHz, shape[], dampingRatio?}], dofs?, masses?}` with compatible DOF count and matching declared `dofs` labels; reference diagonal `masses` (default unit) weight `MAC(r,c) = <φr,φc>_W²/(<φr,φr>_W<φc,φc>_W)` and a differing candidate mass vector is reported with a finding. Consecutive sorted frequencies within `degeneracyTolerance × max(1, |f|)` form repeated-mode groups; degenerate groups pair only as subspaces via mass-weighted Gram-Schmidt bases, principal cosines from singular values of `AᵀWB`, and `subspaceMac = Σσ² / max(rankA, rankB)`, flagging dimension/rank mismatch and dropped linearly dependent shapes. Singletons pair greedily by descending MAC at/above `matchThreshold`; ambiguity is flagged when the top-two gap on either side is below `ambiguityMargin`, with reasons/findings. Tracked pairs report frequency ratio/shift, `crossed` and `crossings` detect frequency-order inversions between tracked pairs; unmatched reference/candidate modes (including unmatched degenerate groups) stay explicit. Optional `influenceVector` computes participation `Γ = <φ,ι>_W/<φ,φ>_W`, effective mass `<φ,ι>_W²/<φ,φ>_W`, retained fraction vs total `ιᵀWι`, and `truncated` modal mass below `modalMassCoverage` with finding; omission reports participation unavailable with reason. Optional `response` evaluates an analytical damped SDOF oscillator (`mass`, `stiffness`, `damping` or `dampingRatio` not both, `forceAmplitude` default 1, `frequenciesHz`) with natural frequency `√(k/m)/(2π)`, damping ratio/c, static compliance, analytical peak frequency `f_n√(1−2ζ²)` when ζ < 1/√2, resonance amplitude `F/(cω_n)` (null undamped), or a modal superposition (`model`, `dof`, `forceVector`, `frequenciesHz`, optional `dampingRatios`) at frequency `ω = 2πf` with receptance `H = 1/(k − mω² + i cω)` and generalized modal terms; rows report amplitude, real/imag, wrapped phase `atan2(Im H, Re H)` in `(−π, π]` (negative = lag) and unwrapped phase stepped by the smallest delta in `(−π, π]`, with undamped pole rows `null` and reason; units Hz/degrees. Inline SVG plots render participation bars and response magnitude/unwrapped phase; `modeTrackingTool()` exposes read-class `app__run_mode_tracking`.
- **Design limits evaluate signed, absolute, duration and combined rules with probe-aware evidence.** `workflows/designLimits.ts` (pure, `test/designLimits.test.ts`) takes `cases` `{id, complete?, samples: [{time, location?, values}], probeSamples?: [...]}`, `units?` field→unit declarations and rules: signed `max` (`x <= limit`), `min` (`x >= limit`), non-negative `absMax`, `band` (`lower <= x <= upper`), `duration` (`metric: above|below|absAbove`, `threshold`, positive `maxDurationSeconds`, excursions of consecutive active samples with observed duration `lastActiveTime − firstActiveTime`) and recursive `combined` (`mode: all|any`, child rules, cases applicability only), each with optional inclusive `appliesTo: {startTime?, endTime?, locations?, cases?}` and unit (must equal declared `units[field]` when both set). Margins are raw (`limit − x`, `x − limit`, `limit − |x|`, `min(x − lower, upper − x)`, duration margin `maxDuration − longest`) and `normalizedMargin = margin / scale` (scale `max(|limit|, |x|, 1e-12)` or band bound maximum); smaller normalized margin is worse, zero at the limit. Each case result reports sampled evidence (`worstSample`, `firstCrossing`, `violatingSamples` with `sampleRef` `source:case:location@time`, source/case/location/time/value/field/unit/margin), evaluated/missing/outside counts, reasons, duration excursions, and status: observed violation fails even with missing/incomplete evidence (`complete: false` reflects it), absence of an observed violation with missing field values or `complete: false` is `indeterminate`, empty applicability is `not-applicable`; `max`/`min`/`abs`/`band` `firstCrossing` is the earliest violating sample, duration `firstCrossing` the earliest active crossing with its excursion evidence. Higher-frequency `probeSamples` must be additional times (no saved duplicate per location) and merge with saved frames only for the combined verdict while retaining `source: saved|probe`; `probeComparison` reports saved-only vs combined status, worst samples/first crossings, `detectedBeyondSaved` when a failing probe result is more severe/definite than saved frames, and nearest saved frames before/after the probe worst sample; findings report the probe sample at its actual time separately from neighbouring saved frames. Combined statuses follow conservative child logic: `all` fails if any child fails, else is indeterminate if any child is indeterminate, else passes; `any` is indeterminate if any child is indeterminate, else passes if any child passes, else fails. Top-level reports `summary`, `governing` (smallest normalized margin with ruleId/leafRuleId/case/time/location/source/value/unit/margin/status), overall `firstCrossing`, `temporalResolution` affected rules, findings, formula, assumptions and exclusions. `designLimitsTool()` exposes read-class `app__run_design_limits`.
- **Section cuts integrate stress/internal-force resultants, transform to local axes and check free-body equilibrium.** `workflows/sectionCuts.ts` (pure, `test/sectionCuts.test.ts`) accepts `cuts: [{id?, normal, referencePoint? (default origin), localFrame?: {x, y, z?}, stressFacets?: [{nodes: 3–8 points, stress: 6 Voigt [σxx,σyy,σzz,σxy,σyz,σzx] with σzx=σxz, label?}], internalForces?: [{point, force, moment?, label?}], externalTerms?: [{kind: applied|reaction|inertia, point?, force?, moment?, label?, unresolved?, reason?}]}]`, shared `relativeTolerance` (default 1e-6) and `absoluteTolerance` (default 1e-9). The cut normal is the isolated side's outward normal into the removed part (normalized with a finding if non-unit; reversing it flips every resultant sign). Facet polygons fan-triangulate with positive area magnitude, degenerate zero-area facets are skipped and counted, traction `t = σ n` integrates over area with area-weighted centroid, and moment is about `referencePoint`: `M = (x − r) × F + freeMoment` for facets/internal/external terms. Right-handed local axes default to global x/y/z (localFrame x,y unit/orthogonal, z = x × y, provided z checked right-handed) and components are `axial = F_local_x`, `shearY/Z = F_local_y/z`, `torque = M_local_x`, `bendingY/Z = M_local_y/z`. External terms are summed by kind (applied/reaction/inertia) and total, globally and locally; inertia is an explicit caller-supplied inertial force/moment (D'Alembert load), never derived from mass/acceleration. Balance residuals are `F_cut + ΣF_external` and `M_cut + ΣM_external` with scales `|F_cut| + Σ|F_external terms|` / `|M_cut| + Σ|M_external terms|`, relative residuals divided by max(scale, 1e-12), balanced when norm <= absoluteTolerance + relativeTolerance × scale; `includedStatus` reports balance of known terms while `status` becomes `indeterminate` whenever unresolved terms exist or `externalTerms` was omitted (`[]` explicitly defines zero external terms), otherwise balanced/unbalanced. `terms` lists every included facet/internal/external contribution (point, force, freeMoment, momentAboutReference, category/kind/label) and every unresolved contribution with available vectors and reason; `unresolvedTerms` lists them separately. `sectionCutsTool()` exposes read-class `app__run_section_cuts`. Tests pin a cantilever cut from two stress facets at three stations (constant shear −10 and linear bending −15/−10/−5), reversed cut normal with opposite-side tip load, rotated local axes and unbalanced residuals, unresolved/omitted indeterminate cases and degenerate facet skipping. Wiring: `workflows/analysisTools.ts` registers all 23 read-class tools (the six new names are `app__run_material_point_bench`, `app__run_nonlinear_iteration_inspector`, `app__run_time_step_policy`, `app__run_mode_tracking`, `app__run_design_limits` and `app__run_section_cuts`); `toolPolicy.ts` adds their six read rows (425 policy rows, 100 app-owned tools); `SYSTEM_PROMPT` names them; docs: `getting-started.md` **Constitutive bench, numerical diagnostics, mode tracking, design limits and section cuts** and `known-limitations.md`.

- **Load combinations superpose explicit scalar responses with factor/sign/exclusivity previews and direct-solve checks.** `workflows/loadCombinations.ts` (pure, `test/loadCombinations.test.ts`) consumes `cases` `{id, actionType: permanent|variable|accidental, label?, stiffnessRevision, changeContact?, plasticity?, geometricNonlinearity?, responses: [{id, value: number|null, unit?, label?}]}`, `combinations` `{id?, label?, factors}`, optional `exclusivityGroups`, `signRules` (`positive|negative|either`), `units`, `directSolves` and `comparisonTolerancePercent` (default 1e-5). The factor table fills omitted factors with zero (zero omits a case; non-zero is active); active factors must obey sign rules and at most one member per exclusivity group may be active, otherwise the combination is `excluded` with reasons and omitted from envelopes. All active cases must share one `stiffnessRevision` (else `incompatible-stiffness` with no superposed values); compatible linear responses are `R_comb = Σ f_c R_c` per response id with null/absent active-case responses and partial/conflicting units left null with reasons (never zero). Contact-change, plasticity or geometric-nonlinearity cases set `requiresDedicatedSolve` with triggering reasons and refuse linear superposition; a matching-revision direct solve is required for envelope values, while a mismatched direct-solve revision is rejected (`rejected-stiffness-mismatch`) and its result rejected. Matching-revision direct solves compare against linear responses (`difference = direct − linear`, relative percent vs max |linear|,|direct|, absolute 1e-9 floor when both near zero) and report `withinTolerance`; dedicated matching solves are accepted without linear comparison only when all responses are present. Outputs include `actionSummary`, `solveCounts` preview (combinations, excluded, linear, dedicated combinations/provided/missing, comparisons, rejected), per-response combination results/statuses, min/max `envelopes` with governing combination/status/source/factors/factor signs, a full factor/status/responses `table`, findings, formula, assumptions and exclusions. `loadCombinationsTool()` exposes read-class `app__run_load_combinations`; tests pin the user-defined combination table (G/Q1/Q2 factors, sign violation, exclusivity exclusion, governing extrema), dedicated contact/plasticity/geometric cases and mismatched direct-solve rejection, null/unit-mismatch/incomplete comparisons and validation. Docs: `getting-started.md` load-combination table example and `known-limitations.md`. `workflows/beamRunCases.ts` fills `responses` from a case's `run: {path, frame?}` (`beam-results.jsonl`, displacements and member forces named once in the top-level `responses`) before that pure step, and takes the stiffness revision from the model of the run (`test/beamRunCases.test.ts`).
- **Manufactured-solution suite solves 1D diffusion/axial elasticity and measures L2/energy convergence rates.** `workflows/manufacturedSolution.ts` (pure, `test/manufacturedSolution.test.ts`) accepts `caseKind: diffusion|elasticity`, positive `length`, `diffusivity` (diffusion) or `elasticModulus`+`area` (elasticity, coefficient `EA`), `exactField.terms` of polynomial monomials (power 0–6) and/or sin/cos harmonics with at least one non-zero coefficient, `levels` `[{elements 1–20000 distinct, quadratureOrder?: 1|2|3, forcingSign?: 1|-1}]`, optional `samplePoints` and `orderTolerance` (default 0.35). Analytic derivatives produce `governingEquation` (`-κu''=f` or `-(EA)u''=f`), `substitution`, `sourceExpression`, exact Dirichlet `boundaryData` with end flux (`-κu'` diffusion, `EAu'` elasticity) and `sourceSamples`. Each uniform P1 mesh assembles stiffness `k/h [[1,-1],[-1,1]]`, integrates source load with the declared Gauss order, imposes exact Dirichlet end values, solves the tridiagonal interior system and integrates squared/norm L2 and energy errors (`∫(u_h−u_exact)²`, `∫k(u_h'−u_exact')²`) with independent sixth-order Gauss quadrature, plus relative errors, exact norms, solution-sign correlation and observed rates coarse→fine (`log(Ec/Ef)/log(hc/hf)`). Expected P1 rates are L2 2 and energy 1; `ratesConsistent` checks all finite rates within `orderTolerance` (null with reason when single level or errors vanish), `forcingSign: -1` produces an opposite-sign solution with correlation below −0.5 and `signErrorDetected: true` plus explicit findings pointing at forcing/boundary signs, and `verificationPassed` requires consistent rates without sign error. `manufacturedSolutionTool()` exposes read-class `app__run_manufactured_solution`; tests pin smooth sine recovery (L2 rates ≈2, energy rates ≈1, `verificationPassed: true`), elasticity quadratic exact rates, sign-flip detection with non-converging errors, single-level/zero-error null rates and validation. Docs: `getting-started.md` derivation and pinned 4/8/16/32-element example table, `known-limitations.md`.
- **Buckling and post-buckling diagnostics separate eigen factors, Euler recovery, scaled imperfections and nonlinear limit-point traversal.** `workflows/bucklingPath.ts` (pure, `test/bucklingPath.test.ts`) accepts positive `referenceLoad`, optional `linearized` `{levels: [{meshSize distinct positive, criticalLoadFactors[] positive, label?}], euler?: {elasticModulus, secondMomentArea, length}}`, optional `imperfection` `{selectedMode, positive amplitude, unit?, shape: [{location unique, value}]}`, optional `paths` `[{id?, branch?, imperfectionSign?: 1|-1|0, continuation: {method: arc-length|pseudo-arclength|load-control|displacement-control|none, stepSize?, maxIterations?}, points: [{step?, displacement, load, converged?, arcLength?}]}]` and `eulerTolerancePercent` (default 5). Linearized levels sort coarse→fine (descending meshSize), pick the lowest positive factor × referenceLoad as `criticalLoad`, and compare against `P_E = π²EI/L²` with errorPercent, absolute error, observed error rates and `eulerRecovered` within tolerance. Imperfection scaling normalizes the selected shape by `max |value|` and multiplies by physical amplitude, returning `scaleFactor`, `scaledValues`, and ±amplitudes. Path points in continuation order count non-converged points separately; converged points supply max-load point, displacement range, last load and limit points: with load tolerance `1e-12×max(1,max|load|)`, an interior converged point whose neighbor load differences over the full point sequence change sign is a maximum/minimum limit point (a non-converged point just past a maximum can reveal a stopped branch); the largest-load maximum is reported `limitPoint`, `limitPointPassed` requires converged points after its original index, and `postLimitPoint` reports beyond-point counts/loads/displacement. `arc-length`/`pseudo-arclength` are supported continuation methods (`continuation.supported`); `load-control` reaching/overrunning a limit point and unsupported methods beyond a limit point produce findings, with branchStatus `passed-limit-point`/`stopped-at-limit-point`/`no-limit-point-found`/`insufficient-converged-points`. First positive and negative branches give `imperfectionComparison` (peaks, signed/absolute peak difference, asymmetry percent, limit-point load difference, governing sign/branch/peak), and missing opposite-sign branches or an eigenvalue-only interpretation are flagged; findings state an eigenvalue alone does not establish ultimate capacity. `bucklingPathTool()` exposes read-class `app__run_buckling_path`; tests pin Euler recovery over three refinements (16/8/4% errors, rate 1, recovered at 5% and not at 1%), shallow-arch positive/negative branches with arc-length pass-through, load-control overrun warning, stopped limit point via non-converged neighbor, insufficient converged points, missing sign comparison and validation. Docs: `getting-started.md` pinned Euler/shallow-arch example and `known-limitations.md`.
- **Nonmatching interface verification checks geometry, units, mapping reproduction and conservation.** `workflows/nonmatchingInterface.ts` (pure, `test/nonmatchingInterface.test.ts`) accepts `source`/`target` patches `{units?: {length?, traction?}, referenceNormal?, facets: [{id?, nodes 3–8 [x,y,z], traction?, velocity?}]}`, explicit `mapping` `{method: consistent|conservative, transfers: [{target, weights: [{source, weight}]}]}`, optional `tolerance` (default 1e-6), `normalTolerance` (default 0.9) and moment `origin`. Facets fan-triangulate into area/centroid/unit-normal measures; patch reference normal comes from explicit referenceNormal or the area-weighted normal (fallback largest facet), flipped facets are those with negative dot against it, and source/target patch normals must align to normalTolerance. Unit labels compare length/traction across patches: equal is `match`, differing declared pairs are `mismatch`, one-sided declarations are `partial` with findings, both undeclared is assumed compatible with finding; no conversion happens. Projected triangle clipping in the source plane gives overlapArea, uncovered areas, covered fractions and `planeSeparation`; facets with no overlap list as unmapped, and uncovered/fraction metrics expose in-plane offset patches. Mapping validation rejects duplicate/unknown ids and empty rows; target facets without rows and source facets without non-zero references are mapped coverage gaps. `rowSums` drive constant reproduction (`|ΣW−1| ≤ tolerance` per target) and centroid-coordinate linear reproduction (`max absolute error ≤ tolerance × characteristicLength`, largest centroid span min 1), with worst/failed targets. Optional source traction/velocity vectors map via `t̂_t = Σ W_ts t_s` and `v̂_t = Σ W_ts v_s`; force `Σ area t`, moment about origin `Σ (centroid−origin)×(area t)` and interface work `Σ area t·v` compare target vs source with relative residual over max magnitude (or 1e-12 floor), reporting unavailable reasons when vectors are missing/partial. The method comparison line always reports both constant/linear reproduction and conservation results so consistent (point-value) versus conservative (integral/resultant/work) behavior is compared explicitly. `nonmatchingInterfaceTool()` exposes read-class `app__run_nonmatching_interface`; tests pin a 4-quad→1-quad conservative coarsening mapping with exact force `(0,0,10)`, moment `(5,-5,0)`, work `0.02` and `allChecksPassed`, an offset/flipped/mismatched-units mapping with uncovered 0.25/0.25 and failed reproduction, unmapped facets, missing mapping rows, partial vectors and validation. Docs: `getting-started.md` coarsening and offset examples plus consistent/conservative comparison and `known-limitations.md`.
- **Partitioned coupling convergence compares schemes, work, rollbacks and first inconsistent exchanges.** `workflows/partitionedCoupling.ts` (pure, `test/partitionedCoupling.test.ts`) accepts `schemes` `[{id, scheme: fixed-relaxation|aitken|iqn-ils|mvqn, relaxationFactor? (required (0,1] for fixed, rejected otherwise), steps: [{timeStep, fromTime, toTime, attempts: [{attempt, outcome: accepted|rejected|diverged|incomplete, stopReason?, rollback?: {fluidTime, structureTime}, exchanges: [{subiteration, residual, fluidTime?, structureTime?, consistent?, fluidWork?, structureWork?}]}]}]}]`, `convergenceTolerance` (default 1e-6) and `timeTolerance` (default 1e-9). Steps require `toTime−fromTime = timeStep` within tolerance, strictly increasing times, strict positive unique attempt numbers and strictly increasing subiterations; each step allows at most one accepted attempt. First fixed-relaxation scheme is base; `stepGrid.equalTimeSteps` checks identical ordered step keys across schemes and lists mismatches. Attempts report residual first/last/min/max/trace, subiteration count, convergence (`last ≤ tolerance`), inconsistent exchanges (explicit `consistent:false` or differing participant times), rollback checks (rejected/diverged require fluid and structure times both equal to the previous accepted time or step.fromTime within tolerance), work totals/ratio/relative imbalance (both fluidWork & structureWork required per exchange; unavailable otherwise), and findings. Steps fail on accepted-but-nonconverged residual, failed rollback, inconsistencies or no accepted attempt; scheme summaries count accepted/rejected/diverged/incomplete attempts, accepted subiterations/exchanges, rollback checks/verified/all reconciled, inconsistent exchanges/first, retry proposal, work totals and allStepsPassed. Comparisons base vs other over shared keys with accepted attempts report base/other accepted subiterations, difference/percent change, work difference/percent change, fasterScheme and pass flags; unavailable comparisons carry a reason. Retry proposals identify the first inconsistent exchange (or rollback/failed step) and propose a reviewed retry from the last common accepted time (step.fromTime) naming scheme/step/attempt/subiteration/reason; the tool never retries. Focus step (highest total accepted subiterations across schemes) residual traces drive an inline SVG with three panels: log10 interface residuals, subiterations per step, and relative work imbalance per step. `partitionedCouplingTool()` exposes read-class `app__run_partitioned_coupling`; tests pin fixed vs Aitken/MVQN equal-step comparison (7/5/4 subiterations, work 21/10/8, faster other, rejected attempt rollback verified, SVG panels), first inconsistent exchange with reviewed retry proposal, failed rollback/unavailable work, unequal-grid comparison unavailability and validation. Docs: `getting-started.md` termination/coupling timeline example and `known-limitations.md`.
- **Field differences on dissimilar meshes separate coverage, interpolation error and physical difference.** `workflows/fieldDifferences.ts` (pure, `test/fieldDifferences.test.ts`) accepts `runA`/`runB` `{id?, time?, nodes 2D, deformedNodes?, elements: [{nodes:[i,j,k], region?}], field: {name, unit?, values}}`, optional `frame: reference|deformed`, `timeTolerance` and `mask: {excludeRegions?}`. Runs must have distinct ids, same field name, matching declared units (mismatch refused, no conversion), matched times within tolerance (mismatch refused), consistent counts, non-zero-area triangles and finite values; `reference` uses reference nodes even if deformedNodes exist, `deformed` uses deformedNodes when supplied (fallback reference) and reports coordinateSource. Masking removes elements with excluded region labels from both runs and reports masked counts/areas. Overlap area uses triangle clipping; covered fractions/uncovered areas are reported. Three interior sample points per triangle with weights (2/3,1/6,1/6) permutations and area/3 weights locate in the other mesh by barycentric containment and evaluate P1 fields `Σλ_i f_i`; outside points are unmapped samples (counts/fractions/area estimates/examples) and never extrapolated. `fieldDifference` reports combined and per-direction A→B/B→A RMS, mean absolute, max absolute and maxDifferenceAt (direction/point/valueA/valueB/signed A−B difference) over mapped samples; `interpolationError` separately reports gradient-jump P1 estimates `h_e|∇f_e−∇f_patch|` combined and per direction (`sqrt(½(e_A²+e_B²))` RMS/max), with linear fields giving zero difference/estimate and a constant offset leaving the interpolation estimate unchanged while changing field difference. `coverageSummary`/findings quote covered fractions alongside norms; regions list only-in-A/only-in-B and masked exclusions. `fieldDifferencesTool()` exposes read-class `app__run_field_differences`; tests pin zero difference/interpolation for a linear field on coarse-two-triangle vs fine-eight-triangle square, unmasked removed-region unmapped counts/examples vs masked complete coverage, quadratic-plus-offset separation of interpolation estimate from physical RMS (same estimate with/without offset), reference vs deformed frame overlap changes on constant field, required matching/error validation and tool invocation. Docs: `getting-started.md` reference/deformed coordinates, linear-field and masking examples and `known-limitations.md`. Wiring: `workflows/analysisTools.ts` registers all 29 read-class tools (the six new names are `app__run_load_combinations`, `app__run_manufactured_solution`, `app__run_buckling_path`, `app__run_nonmatching_interface`, `app__run_partitioned_coupling` and `app__run_field_differences`); `toolPolicy.ts` adds their six read rows (431 policy rows, 106 app-owned tools); `SYSTEM_PROMPT` names them; docs: `getting-started.md` **Load combinations, manufactured solutions, buckling, interfaces, coupling and mesh differences** and `known-limitations.md`.

- **Staged loading validates explicit stage chains, state transfers, elastic split paths and plastic-coupon retention.** `workflows/stagedLoading.ts` (pure, `test/stagedLoading.test.ts`) consumes `stages` `{id, kind: gravity|preload|unloading|service, label?}` in order, optional `restraints`/`loads` `{id, label?, startStage, endStage?}` with half-open stage-index activation `[startStage, endStage)`, and one `states` snapshot per stage `{stageId, meshRevision, solverRevision, stateSource: initial|continue|restart, checkpoint?, transferredVariables?, deformation?, stress?, historyVariables?}` with first stage `initial` and later stages `continue`/`restart`. `stageTimeline` lists active/activated/expired restraint and load ids per stage; a preload stage with no active restraint is flagged for possible rigid-body motion. Each transition reports source/checkpoint presence, mesh/solver revisions and `revisionsMatch`, previous non-zero history keys, current keys, declared transfers, missing transferred/history variables and missing deformation/stress fields, `supported` and every reason. Continue requires previous history keys and field names to survive; restart additionally requires a non-empty checkpoint, equal mesh/solver revision strings and every previous non-zero history key in `transferredVariables`. Unsupported transitions are collected in `unsupportedTransfers` with `allTransfersSupported`; no checkpoint is read and revision changes are flagged rather than projecting state. Optional `elasticPath` accumulates per-response increments (`continuous`, `splitStages`, `tolerancePercent` default 1e-5) into `cumulativeByStage` and compares `difference = splitSum − continuous`, `relativeDifferencePercent = 100 × difference / max(|splitSum|, |continuous|)` (absolute 1e-9 near-zero check), with matching declared units and null reasons for missing/mismatched responses. Optional `plasticCoupon` compares the peak-|plasticStrain| record with the last unloading-stage record (or final record when none is labelled unloading): `plasticStrainRetained` requires same non-zero sign and |difference| ≤ `tolerance × max(1, |peak|)` (default 1e-9); `stressReduced` compares unloaded |stress| with peak magnitude; reset/reversed/insufficient cases report reasons/findings. `stagedLoadingTool()` exposes read-class `app__run_staged_loading`; tests pin the preload timeline/transitions/supported restart, elastic zero-difference split, plastic retention, unsupported reasons, unit/missing/mismatched elastic failures, plastic reset failure, null unavailable sections and validation. Docs: `getting-started.md` **Staged loading, fracture, free-surface, particle and ROM validity analyses** and `known-limitations.md`.
- **Fracture benchmark recovers plane-stress/plane-strain mode-I K_I from explicit contour values and rejects invalid contours.** `workflows/fractureBenchmark.ts` (pure, `test/fractureBenchmark.test.ts`) accepts `geometry` `{crackLength, plateWidth, thickness, elasticModulus, poissonRatio, condition: planeStress|planeStrain, remoteStress, referenceStressIntensity?}` (0 < a/W ≤ 0.6, 0 ≤ ν < 0.5) and `refinements` `[{id?, meshSize (distinct), contours: [{id?, energyReleaseRate?: number|null, touchesBoundary?, boundaries?, touchesMaterialDiscontinuity?, materialInterfaces?}]}]`, plus `spreadTolerancePercent` (2) and `referenceTolerancePercent` (5). Reference `K_I,ref` is explicit `referenceStressIntensity` or the single-edge-tension polynomial `Y(α) = 1.12 − 0.231α + 10.55α² − 21.72α³ + 30.39α⁴`, `K_I,ref = Y σ sqrt(π a)`; effective modulus is `E' = E` plane stress or `E' = E/(1 − ν²)` plane strain; `G_ref = K_I,ref²/E'`; contour `G = J`, `K_I = sqrt(G E')`, per-advance `G × thickness`. Contours with missing output, boundary flags/names or material-discontinuity flags/names are `rejected` with reasons, excluded from all statistics and listed in `rejectedContours`. Usable contour rows report `relativeErrorPercent`, absolute error and within-reference; each refinement reports count, mean G/K_I, min/max/range/rangePercent (`100 × (max−min)/mean`), mean/max relative error, `spreadAssessable` (needs ≥2 usable with reason otherwise, `spreadWithinTolerance` false with reason when unassessable), `referenceRecovered` and adjacent usable contour comparisons; `refinementTrend` sorts descending meshSize, `refinementChanges` reports signed relative change over `max(|from|, |to|)` against spread tolerance, and `convergence` is assessable only with ≥2 refinement levels (finest id/meshSize/means, all reference/spread flags). `plotSvg` is an inline deterministic SVG bar chart of mean G per refinement with min/max whiskers and dashed reference G (no scripts/external assets). `fractureBenchmarkTool()` exposes read-class `app__run_fracture_benchmark`; tests pin the α=0.1 Y≈1.183719, K_I,ref≈20.980873 MPa√m, G_ref≈2096.176342 J/m² plane-stress values, coarse/fine recovery/spread/convergence, boundary/material/missing rejects, explicit reference, plane-strain wrong-modulus +4.828% error versus correct recovery, single-contour/near-zero/all-rejected reasons and validation. Docs: `getting-started.md` cracked-plate reference + convergence table and `known-limitations.md`.
- **Free-surface benchmark checks declared lake/dam-break histories, front arrivals before reflection and threshold sensitivity.** `workflows/freeSurfaceBenchmark.ts` (pure, `test/freeSurfaceBenchmark.test.ts`) accepts 1–50 `cases` `{id?, formulation: shallow-water|two-fluid, wettingThreshold (>0), reconstruction, meshSize?, arrivalThreshold?, lakeAtRest: {snapshots: [{time, level, wetArea, volume}]}, damBreak: {gauges: [{id?, location, samples: [{time, level}]}], analyticalInterval: {min, max}, reflectionTime, snapshots: [{time, wetArea, volume}], thresholdSensitivity?: [{threshold, wetArea, volume, frontArrivalTime?}]}}` plus `timeTolerance` (1e-6) and `tolerances` (level 1e-9, lakeAtRestWetAreaPercent/lakeAtRestVolumePercent 1e-6, damBreakVolumePercent 1). Lake snapshots (≥2, strict times, positive wet area/volume) compare every frame to the first: max absolute level drift, wet-area/volume drift percents, per-tolerance flags, `preserved` and failing reasons. Dam-break snapshots (≥2, strict times, non-negative wet area, positive volume) report per-frame/volume drift max/final, `volumeConserved`, wet-area initial/final/min/max and final/max change percents (null+reason when initial wet area zero). Gauge arrival is the first linear-interpolated crossing of `arrivalThreshold` (default wettingThreshold) using only samples `time ≤ reflectionTime + timeTolerance`; later samples are counted with `excludedTimeRange`; statuses are `within-window`/`too-early`/`too-late` against inclusive analytical interval ± timeTolerance, `excluded-after-reflection` (raw crossing after cutoff, arrival null), or `not-arrived`, each with reasons; `frontArrival` summarizes within-window/excluded counts, earliest/latest arrivals and reason when not all pass. `thresholdSensitivity` compares each row's wet area/volume/optional arrival against nominal final wet area/volume and earliest valid nominal arrival (`wetAreaChangePercent`, `volumeChangePercent`, `frontArrivalShift`, per-row reasons, max absolute changes); omitted/empty rows yield `available: false` with reason. `comparisons` groups by formulation with thresholds/reconstructions/mesh sizes, all lake-volume flags, final wet-area min/max/spread and volume-drift range; differing thresholds or reconstructions warn before attributing to mesh dependence, multiple mesh sizes with consistent settings are noted, single-case comparisons say unavailable. `freeSurfaceBenchmarkTool()` exposes read-class `app__run_free_surface_benchmark`; tests pin lake drift preservation/failure, gauge interpolated arrival with excluded crossing/sample counts and too-early/too-late reasons, volume drift/conservation, wet-area zero-initial fallback, threshold sensitivity rows/empty unavailable, cross-case consistent/differing comparisons and validation. Docs: `getting-started.md` lake/gauge/dam-break example and `known-limitations.md`.
- **Particle and large-deformation validation covers DEM rebound/energy/loss and MPM mass/runout histories.** `workflows/particleValidation.ts` (pure, `test/particleValidation.test.ts`) accepts optional `dem` and/or `mpm` (at least one) plus `tolerances` `{restitutionPercent (2), energyPercent (1), massPercent (1), particleLossPercent (0), runoutDifferencePercent (5)}`. DEM `{particleMass, gravity? (9.80665), dropHeight, restitutionCoefficient (0..1), frames: [{time, height, velocity, kineticEnergy?, potentialEnergy?, dissipatedEnergy?, particleCount?, wallImpulse?}]}` (≥2 frames): KE defaults 0.5 m v², PE m g h, cumulative dissipatedEnergy 0; impact is earliest minimum-height frame, observed rebound height max height strictly after impact, `observedRestitutionCoefficient = sqrt(reboundHeight/dropHeight)`, predicted rebound height `e² × dropHeight`; relative difference percent (or absolute 1e-9 when predicted near zero) compared with `restitutionPercent`, null/unavailable reason when no post-impact frame or negative rebound. Energy frames summarize initial total, residual = KE+PE+dissipated − initial total, residual percent/within tolerance and `dissipationSupplied`; exceeded residual without dissipation states unresolved collision dissipation or particle loss. `particleLoss` requires `particleCount` on every frame (missing -> `available:false` with missing count reason while reporting available counts, never zero); `wallImpulse` reports history/initial/final/change with partial/unavailable reasons. MPM `{referenceNormalizedRunout?, resolutions: [{id?, meshSize (unique), initialColumnHeight, runout, frames: [{time, kineticEnergy, potentialEnergy, materialPointMass?, particleCount?, dissipatedEnergy?, wallImpulse?}]}]}` (≥1 resolution, ≥2 frames): `normalizedRunout = runout/initialColumnHeight`, per-frame energy balance, `massBalance` when `materialPointMass` and `particleCount` exist on every frame (`totalMass = materialPointMass × particleCount`, initial/final/min/max, max drift percent, `conserved` vs massPercent, reasons/empty frames when unavailable), `particleLoss` (`initialCount − minimumCount`, fraction, tolerance), wall impulse availability/partial, then coarse→fine (descending meshSize) `successiveComparisons` with signed relative change over `max(|fine|,|coarse|)` (null+reason near zero), `convergence` (assessable only ≥2 resolutions, max absolute change, tolerance, reason), optional `referenceComparison` rows per resolution against `referenceNormalizedRunout` with relative errors and finest summary, or `available:false` reason with null columns. Method-specific `methodAssumptions` ride each result. `particleValidationTool()` exposes read-class `app__run_particle_validation`; tests pin DEM zero-residual pass at predicted 0.25 with observed e=0.5 and constant particles/wall impulse, failure −36%/84% unresolved energy/missing count unresolved/partial and unavailable wall impulses/no-post-impact/zero-restitution absolute check; MPM three-resolution normalized runout 1.6/1.8/1.9 changes 11.11%/5.26% at 15% converged, reference 1.95 errors, mass drift 20%/particle loss 20% failure, zero-runout null-relative convergence false/reference unavailable, missing materialPointMass unresolved, partial wall impulse and validation. Docs: `getting-started.md` DEM/MPM worked example and `known-limitations.md`.
- **ROM validity maps partition by region/trajectory, check held-out metrics, cost speedup/break-even and query envelopes.** `workflows/romValidity.ts` (pure, `test/romValidity.test.ts`) accepts `snapshots` `[{id?, trajectoryId, region, parameters, fieldNorm (>0), peakResponse (>0), romFieldNorm?, romPeakResponse?, loadingRegime?, meshId?}]`, `partition` `{holdoutTrajectories, trainingTrajectories?}`, optional `queries` `[{id?, parameters, loadingRegime?, meshId?}]`, `costs` `{offlineSeconds, onlineSecondsPerQuery (>0), fullOrderSecondsPerQuery (>0), queryCount?}`, and `fieldNormTolerancePercent`/`peakResponseTolerancePercent` (5). Snapshots are grouped deterministically by sorted region then trajectory into training/hold-out roles before any training; unknown partition ids or unassigned trajectories error, overlap ids are `leakedTrajectories` with `leakageFree:false` and held-out precedence excluding them from training. `coverage` reports training snapshot/trajectory/region ids, inclusive parameter envelopes `{name,min,max,trainingSnapshotCount}`, distinct recorded loadingRegimes and meshIds. `heldOut.rows` compare supplied `romFieldNorm`/`romPeakResponse` against full-order values as absolute relative percent error and tolerance, keeping missing predictions null with reasons (`available` true only when both exist); `heldOut.fieldNorm`/`.peakResponse` summarize compared/missing counts, mean/max error, worst snapshot id, tolerance and `allWithinTolerance` (null when no comparisons; false when rows missing while others compare), top-level `available`/`reason` for held-out rows. `cost` computes at `queryCount ?? queries.length` (positive integer; required when no queries): ROM total = offline + online×Q, full-order total = full×Q, net savings, speedup including offline (full/ROM), online-only speedup, break-even `offline/(full − online)` when full per-query > online else null with never-recovered reason, and `breakEvenWithinPlannedQueries`; speedup <1 adds a finding. Query checks compare parameters to training inclusive boxes (missing trained/unknown/out-of-range reasons), and loadingRegime/meshId to training recorded labels: trained metadata requires query match (missing -> `missing`, unseen -> `outside`), unrecorded metadata with query omitted -> `not-recorded`/inside, query declaring unrecorded metadata -> `outside` unverified; no training snapshots -> checks `unavailable` with reasons. `outsideReasons` drive `insideEnvelope`/status and recommendation: inside -> `use-rom` with `fullOrderFallback {required:false, confirmed:false, kind:null, suggestedTool:null, reason:null}`; outside -> `full-order-fallback` with `{required:true, confirmed:false, kind:"full-order-solve", suggestedTool:"mesh__case_run", reason}` (never executed or queued). `querySummary` counts inside/outside and fallback ids; findings disclose partition/leakage/coverage, held-out summaries/missing rows, per-query recommendations and cost/break-even. `romValidityTool()` exposes read-class `app__run_rom_validity`; tests pin 4-snapshot region/trajectory partition, held-out 2% errors, coverage p∈[0.1,0.8]/q∈[1,3], offline-inclusive speedup/break-even 5 and net savings, inside/out-of-range/unseen-regime/changed-mesh/missing-metadata/missing-parameter-unknown-parameter queries, leakage exclusion + no-training unavailable checks, never-break-even cost, unrecorded metadata not-recorded/unverified, explicit queryCount with zero offline, held-out unavailable/leakage/missing-prediction reasons and validation. Docs: `getting-started.md` validity-map example and `known-limitations.md`. Wiring: `workflows/analysisTools.ts` registers all 34 read-class tools (the five new names are `app__run_staged_loading`, `app__run_fracture_benchmark`, `app__run_free_surface_benchmark`, `app__run_particle_validation` and `app__run_rom_validity`); `toolPolicy.ts` adds their five read rows (436 policy rows, 111 app-owned tools); `SYSTEM_PROMPT` names them; docs: `getting-started.md` **Staged loading, fracture, free-surface, particle and ROM validity analyses** and `known-limitations.md`.

- **Uncertainty propagation and sensitivity uses deterministic seeded designs and explicit observations.** `workflows/uncertaintySensitivity.ts` (pure, `test/uncertaintySensitivity.test.ts`) accepts 1–20 `inputs` (`uniform` min/max, `normal`/`lognormal` mean/stdDev, `triangular` min/mode/max), optional `correlations` pair list (`|rho|<1`, positive-definite Gaussian-copula matrix), `outputs`, `design` (`monteCarlo`/`latinHypercube`, samples 1–100000, integer seed, maxSolves, costPerSolve, budget), `observations` keyed by `sampleIndex` (outputs number|null, failed, failureReason), confidenceLevel, varianceIndices, varianceBins, correlationTolerance and includeSampling. `design` reports `effectiveSamples = min(samples, maxSolves, floor(budget/costPerSolve))`, estimated/requested cost, truncation flags, withinBudget, seed, generator, deterministic `samplesDigest`, `samplePreview`, optional full `samples` and observed `sampleRankCorrelations` (target/observed Spearman, error, tolerance, reason). Sampling uses mulberry32, inverse marginal CDFs and Gaussian-copula/Iman-Conover rank rearrangement (`gaussian rho = 2 sin(pi rho/6)` reorders sorted quantiles via Cholesky-correlated normal scores); same seed/design reproduces identical digest/samples for interrupted resume. Failed samples (failed flag or any missing/null/non-finite declared output) are excluded whole and listed with reasons; unobserved sample indices are pending (first 20/count). `outputStatistics` gives count/mean/sample stdDev/standardError/normal-approximation CI/min/max; `rankCorrelations` gives Spearman values/absolute values/ranks (null reason for constants); `varianceBased` gives binned conditional-mean first-order indices (`Var_bin(E[y|bin])/Var(y)` with equal-count rank bins, ranks, sumFirstOrder, residualVarianceFraction) only for independent inputs (unavailable for non-zero correlations, varianceIndices false, too few samples or zero variance). `uncertaintySensitivityTool()` exposes read-class `app__run_uncertainty_sensitivity`; tests pin deterministic LHS seeds/digests, analytic linear `10 x1 + x2` rank/variance ordering, correlated rho=0.8 sample check and variance unavailability, failed/null/pending accounting and varianceBins threshold, budget/solve-cap truncation/refusal, distribution bounds, zero-variance/constant reasons and validation. Docs: `getting-started.md` **Uncertainty, calibration, experiment selection, quantities, benchmark cards, manifests, claims and manuscript evidence** and `known-limitations.md`.
- **Bounded calibration with held-out validation exposes non-identifiability.** `workflows/calibrationValidation.ts` (pure, `test/calibrationValidation.test.ts`) fits `predicted = offset + Σ β_j × feature_j` over `parameters` `{name, feature?, min, max, initial?, unit?}` and `observations` `{id?, split: training|validation, features, observed, weight?}` (must include training and validation rows, positive weights, every parameter feature present/finite) with optional rankTolerance, correlationThreshold (0–1), maxIterations and tolerance. Training-only weighted least squares is solved by deterministic box-clipped coordinate descent from initial values (default midpoint); convergence/maxCoordinateChange/maxIterations report non-convergence. `splits` records counts/ids and validationExcludedFromFit; `parameters` records bounds/initial/fitted/atLowerBound/atUpperBound/activeBound; `metrics.training`/`.validation` report count, weightSum, weightedSse, RMSE, unweighted MAE, maxAbsResidual and R² (null with zero-variance reason); `residuals` lists per row and `objective` training weightedSse/halfSse. Identifiability uses weighted training design: zero columns list, normalized column correlation matrix eigen-decomposition (eigenvalues, rank > rankTolerance, conditionNumber), `identifiable` only if no zero columns and rank = parameter count; `columnCorrelations` weighted cosines always report strong flags, `parameterCorrelations` reports estimate correlations from inverse R normalized when full-rank and unavailable with reason otherwise; findings state one bounded solution for non-identifiable fits. `approval` records presetChangeRequiresApproval true/applied false. `calibrationValidationTool()` exposes read-class `app__run_calibration_validation`; tests pin E/H recovery (210/10 GPa) with zero training/validation residual and rank2/condition1, validation exclusion invariance, upper-bound active fit and RMSE, weighted K=11 metrics (weighted RMSE3/MAE5/R²0, single-row R² null), offset fit, non-convergence stop, identical-column rank1 unidentifiable rejection with column correlation1/parameterCorrelations unavailable, zero-column B, and validation. Docs: `getting-started.md` inverse-problem examples and `known-limitations.md`.
- **Adaptive experiment selection proposes confirmation-only Pareto batches under a hard budget.** `workflows/experimentSelection.ts` (pure, `test/experimentSelection.test.ts`) accepts `objectives` `{name, direction minimize|maximize, unit?}` (1–4), `constraints` `{name, op le|ge, limit}`, `candidates` `{id?, parameters?, predictions, errors, constraints?, constraintErrors?}`, `batchSize` 1–50, `budget` `{maxSolves, solvesUsed?}` and `solvedCandidateIds`. Predictions/errors require every objective (errors non-negative); constraint keys must exist; robust feasibility uses le: value+error<=limit, ge: value−error>=limit with missing values unresolved/infeasible reasons, reporting margin/robustMargin/robustFeasible. For feasible candidates per-objective performanceLoss normalizes best..worst predictions (0 best; zero when range 0), normalizedError divides by max feasible error (zero when max 0), acquisitionScore = 0.5×(1−meanPerformanceLoss)+0.5×meanNormalizedError. Dominance is feasible-only all-no-worse plus strict improvement; `paretoFront`/`dominatedBy`/`paretoOptimal`/`alreadySolved` are reported. remainingBefore = max(0, maxSolves − solvesUsed); remainingBefore 0 gives batch status budget-exhausted/hardStop and empty selection; otherwise unsolved Pareto feasible candidates sort by descending acquisitionScore (input-order ties), take min(batchSize, remainingBefore, eligible.length) with status proposed/truncated-by-budget/truncated-by-eligibility/no-feasible/no-eligible and reasons. Each selected row has requiresConfirmation true/confirmed false/selectionReason and a confirmation `{required:true, confirmed:false, status:"awaiting-confirmation", reason}`; approval.required/confirmed:false and note never starts a solve. batch/budget fields report selectedCount, remainingAfter, hardStop, batchUsesFinalBudget. `experimentSelectionTool()` exposes read-class `app__run_experiment_selection`; tests pin mass/peakStress Pareto a/b selection scores 0.625, dominated c 0.25, infeasible too-thin/robust-fail constraints, budget-exhausted/hard-stop/truncated cases, solved-candidate exclusion, maximize objective selection, zero-error/zero-range ties, no-feasible/missing-constraint and validation. Docs: `getting-started.md` selection example and `known-limitations.md`.
- **Reusable quantities of interest replay stored definitions across mesh entity ids.** `workflows/quantityInterest.ts` (pure, `test/quantityInterest.test.ts`) accepts `definitions` `{id, name?, region, frame reference|deformed, dimensions 2|3, field, component?, unit, reduction mean|weightedMean|integral|min|max, timeWindow {start,end,includeStart?,includeEnd?}, interpolation linear|nearest|exact}` and `datasets` `{id, dimensions 2|3, regions [{name, entityId string|number}], frames [{time, fields [{name, component?, unit, frame?, regions [{region, samples [{value, weight?}]}]}]}]}` plus optional `comparisons`/`timeTolerance`. Linear unit table covers dimensionless, pressure/stress, velocity, length, force, area and volume; unknown units refuse, incompatible dimensions make evaluations unavailable with reasons. Region lookup resolves logical name to each dataset's entityId; spatial reductions are sample statistics (mean, weightedMean/integral requiring all weights and positive sum, min, max), per-frame target conversion factor = sourceFactor/targetFactor, siValue = result×target factor. Time window filters frames (inclusive flags, excluded count); linear gives trapezoid average over selected frames (single frame value), nearest selects closest to window midpoint (ties earliest, notes unused frames), exact requires boundary frames within timeTolerance (missing names reason; start=end single value). Evaluations report result/unit/siValue/unitConversion/sourceUnits/regionReductionByFrame/selectedTimes/usedTimes/actualTimeRange/inputs/formula/exclusions; comparisons block with blockedReasons/reason on any unavailable side (missing region, dimensions conflict, incompatible units, missing fields/samples/weights, exact-boundary miss) and otherwise calculate difference=b−a, absoluteDifference, signed relativeDifferencePercent=100×difference/max(|a|,|b|) and withinTolerance. `quantityInterestTool()` exposes read-class `app__run_quantity_interest`; tests pin outlet pressure coarse (entityId7, Pa) vs fine (entityId12, kPa) both 101 kPa/SI101000 and comparable difference0, Pa-target factors, missing region/dimension blockers, weighted sample reductions mean15/weightedMean17.5/integral70/min10/max20, nearest/exact/missing-boundary, missing weights, incompatible/mismatched units and frame/field exclusions, and validation. Docs: `getting-started.md` outlet-pressure/SI examples and `known-limitations.md`.
- **Benchmark cards check pinned solver/load/reference/tolerance records and provenance.** `workflows/benchmarkCard.ts` (pure, `test/benchmarkCard.test.ts`) accepts `cards` `{id, starter, title?, solver {name, version}, reference {value, unit, calculation, samplingRule, location, inputs, tolerances {relativePercent?, absolute?}}}` (at least one tolerance) and `replays` `{id?, cardId, reproducedBy, build {solverName, solverVersion, appVersion?, platform?, revision?}, inputs, observed {value number|null, unit, location, rawResults? [{path, revision?}]}}`. Checks compare solver name/version, input keys/values (changed/added/missing inputs invalidate old comparison with old/new values), named point exact equality, linear unit conversion/compatibility and tolerance (relative OR absolute; zero reference relative undefined needs absolute), with status priority solver-version-mismatch → invalid-load-case → location-mismatch → unit-mismatch → missing-observation → failed/passed; each check records reasons, rawResults/rawResultSummary (unavailable when none), tolerance outcomes and numeric differences. Passed checks only populate card `reproductions` (reproducedBy/build/observed/reference/rawResults) and card status reproduced/failed-checks/not-reproduced; findings record accepted reproductions and failed/missing/invalid checks with raw-result references. `benchmarkCardTool()` exposes read-class `app__run_benchmark_card_check`; tests pin cantilever card walkthrough (1.0mm tip tolerance 2%/.005, Alice 1.01 pass, Heidi 0.001m=1mm pass, Bob load200 invalid, Carol1.05 fail, Dave null missing, Eve base location mismatch, Frank kPa unit mismatch, Grace10.4.2 solver mismatch, thermal no-replay finding), changed-load-only failed-checks, zero-reference absolute-only pass/relative failure, added/missing input reasons, unit conversions and validation. Docs: `getting-started.md` author/reviewer walkthrough and `known-limitations.md`.
- **Manuscript stale-evidence scanning distinguishes missing/changed/superseded/frozen/unresolved references.** `workflows/manuscriptStaleness.ts` (pure, `test/manuscriptStaleness.test.ts`) accepts `documents` `{path, format? markdown|latex (inferred by extension), text, submittedText?}` and `evidence` `{id, kind table|figure|scalar, label?, path?, sourcePresent?, recipe? {name?, revision, currentRevision?}, run? {id?, status?, supersededBy?}, frozen?, frozenReason?, frozenRevision?, currentDisplay?, currentPath?, currentLabel?}`. Scans Markdown `{{id}}` tokens and links/images by target path; LaTeX `\ref`/`\autoref`/`\cref`/`\Cref`/`\eqref{label}` by label/id, `\includegraphics`/`\input`/`\include{path}` by path and `\evid`/`\evidence`/`\scalar{id}` by id. Evidence precedence: missing-source, deliberately-frozen (preserved, never stale, reason with revision), changed-recipe (revision≠currentRevision), superseded-run (status superseded or supersededBy), current; unknown targets unresolved. References report line/column/context/kind/raw/target/status/issues/reasons and suggestedReplacement from currentDisplay/currentPath/currentLabel for stale tokens/path/label; `affectedPassages` lists stale/unresolved only and `proposedReplacements` lists review-required from->to advisory replacements (never applied). Optional submittedText produces `{digest sha256, textLength, referenceCount, preserved:true, note}` separate from changes; documents carry currentDigest and reports; summary/findings list counts and preserved snapshots. `manuscriptStalenessTool()` exposes read-class `app__run_manuscript_staleness`; tests pin full Markdown/LaTeX fixture counts (16 refs, 12 affected, 6 changed/2 missing/1 superseded/3 unresolved, 2 frozen, 2 current, 8 proposals), line/column/context/status/replacement details, frozen/submitted findings, one-input change highlighting only the 3 e-conv passages, and validation. Docs: `getting-started.md` revision checklist example and `known-limitations.md`.
- **Searchable simulation manifests migrate legacy records and separate missing/estimated cost data.** `workflows/manifestSearch.ts` (pure, `test/manifestSearch.test.ts`) accepts schema-2 canonical manifests (name, problemType, assumptions, applications, author, license, runtime {value, unit s|min|h, source?}, memory {value, unit MB|GB, source?}, referenceQuantities, readme, snapshot {revision, createdAt?}, package {singleFile?, digest?, path?}) and schema-1 legacy flat fields (problem_type, governing_assumptions, required_applications, runtime_seconds/runtime_source, memory_mb/memory_source, reference_quantities, readme_preview, snapshot_revision/created_at, single_file, package_digest). Legacy migration maps fields deterministically, preserves single-file package and older snapshot metadata and reports migrationNotes/legacyIds; unknown versions refused; missing cost source defaults unknown. Normalized manifests include readmePreview (first 12 lines/600 chars, truncated/lineCount/charCount), normalized runtime seconds and memory MB, costBasis and package/snapshot. Search filters are conjunctive: query tokens substring across metadata/readme preview, exact problemType/author/license, substring assumptions/applications, memoryLimit MB/GB (1GB=1024MB) and runtimeLimit s/min/h limits; metadata matches with missing memory/runtime route to missingCostData with missingFields/reasons, over-limit/metadata mismatch route to excluded with values/reasons, matches carry matchReasons and costWarnings for estimated/unknown sources (never promoted to measured). `manifestSearchTool()` exposes read-class `app__search_simulation_manifests`; tests pin measured/estimated/legacy/missing/over/transient search yielding matches measured/estimated/legacy, missingCostData missing, excluded over/transient with reasons, legacy migration preserving single_file/sha-legacy/rev-1/createdAt, README truncation 600 chars/15 lines, estimated cost warnings, runtime-limit search including unknown-source legacy, unknown-source findings, metadata-only search and validation. Docs: `getting-started.md` manifest schema/migration example and `known-limitations.md`.
- **Claim-evidence audit keeps unreviewed links out and surfaces conflicting validity ranges and obsolete curves.** `workflows/claimEvidence.ts` (pure, `test/claimEvidence.test.ts`) accepts `claims` `{id, statement}`, `observations` `{id, kind experiment|simulation|literature|calculation, result {value, unit?, description?}, validity {quantity, min, max, unit}, source {kind passage|run, reference}, materialCurveId?}`, optional `materialCurves` `{id, revision, currentRevision?, obsolete?, supersededBy?}`, `links` `{id?, claimId, observationId, stance supporting|conflicting|inconclusive, review? {decision accepted|rejected|pending, reviewer?, reason?}}`, `queryObsoleteMaterialCurveId` and `rangeTolerance`. Links default pending; only accepted links count/affect status or obsolete dependencies; pending links appear in pendingReviewLinks/review.pendingLinkIds with requiresReview and reasons, rejected links recorded but ignored. Claim statuses supported/contradicted/conflicting-evidence/inconclusive/awaiting-review/no-evidence follow accepted counts; assessmentReason, acceptedCounts, pending/rejected ids, competingEvidence summaries (result/validity/source/materialCurveId) are reported. For each supporting×conflicting accepted pair, disagreements show both results/sources; shared validity requires matching quantity case-insensitively and identical/convertible linear units (else available:false+reason), converts conflicting range into supporting unit, computes overlap with tolerance, overlapExists/outsideSharedRange and explicit outside-shared-range vs overlapping-disagreement interpretations. Curves obsolete via obsolete=true, revision≠currentRevision or supersededBy; claims depend on accepted linked observations naming obsolete curves; obsoleteMaterialCurves groups affected claims/observations/pending links and obsoleteCurveQuery answers a queried curve. `claimEvidenceTool()` exposes read-class `app__run_claim_evidence`; tests pin 7 accepted/2 pending/1 rejected review counts, C1 conflicting-evidence with o1/o2 disjoint range (outsideSharedRange true) and o1/o3 overlap [500000,1000000], C4 pressure kPa/Pa overlap [150,200] kPa, C2 supported with rejected link ignored, C3 awaiting-review, obsolete steel-elastic query affecting C1/o1, different-quantity/incompatible-unit unavailable reasons, contradicted/inconclusive/no-evidence statuses, pending obsolete-link reporting, and validation. Docs: `getting-started.md` disputed-claim example and `known-limitations.md`. Wiring: `workflows/analysisTools.ts` registers all 42 read-class tools; `toolPolicy.ts` adds their eight read rows (444 policy rows, 119 app-owned tools); `SYSTEM_PROMPT` names them; docs: `getting-started.md` **Uncertainty, calibration, experiment selection, quantities, benchmark cards, manifests, claims and manuscript evidence** and `known-limitations.md`.
- **Dependency lock audit checks declared edges, dynamic declarations, Ed25519 signatures, cache/install previews and pinned/offline replay.** `workflows/dependencyLock.ts` (pure, `test/dependencyLock.test.ts`) accepts `dependencies` (`id`, `role` driver/json/material/mesh/sidecar/solver/dynamic/other, path, digest, sizeBytes?, revision?, publisher/keyId/signature/signedAt?, cached?, cacheDigest?), optional `discovered` edges, `dynamicFiles`, `unresolved`, `trustedKeys` (`publisher`, `keyId`, Ed25519 `publicKey`, status active/retired/revoked), `requireSignatures`, `upstreamUpdates` and `replay {offline?, pinned?}` (defaults true). Locks canonically sort entries by id and hash them with SHA-256; discovered edge kinds trace driver/JSON/material/mesh/sidecar/solver references, edges to unknown ids and undeclared/unmatched dynamic files become unresolved and make the lock incomplete, and unreferenced non-driver ids are listed. Signature payload is UTF-8 `id\npath\ndigest`; active/retired keys verify (retired accepted as rotation-compatible and listed in `retiredAccepted`), revoked/unknown/tampered signatures fail (`signatures.failed`/`anyFailed`), and unsigned entries pass only when `requireSignatures` is false. Cache state is intact when `cached=true` and `(cacheDigest ?? digest) === digest`, corrupt when declared cache digest differs, missing otherwise; `cache.repairPlan`/`installPlan` preview `fetch`/`replace-corrupt` entries with expected locked digest, size, upstream-changed flag, source (`upstream` or `pinned-mirror-or-backup`) and `requiresApproval: true, approved: false, executed: false` without fetching/installing/repairing. Upstream update comparison refuses unpinned changed dependencies and pinned changed dependencies whose cache is not intact; pinned replay can ignore an upstream change only when the locked digest is cached intact (`usedCachedPinnedIds`), offline replay refuses every non-intact cache, online uncached-unchanged returns `needs-install-approval`; `executionAllowed` is always false. Tests pin active/retired signature acceptance, repair/install preview, upstream pinned ready vs unpinned/uncached refusal, online install approval, required-signature failure, revoked/tampered/unknown keys, unresolved dynamic/references, validation and tool invoke. Docs: `getting-started.md` dependency-lock example and `known-limitations.md`.
- **Selective result transfer plans selection, budgets, chunk resume and atomic finalization without moving bytes.** `workflows/selectiveTransfer.ts` (pure, `test/selectiveTransfer.test.ts`) accepts `revision`, `transferId?`, `artifacts` (`id`, kind model/scalarHistory/timeStep/fullField/other, path, sizeBytes, digest, timeStep?, available?, unavailableReason?, chunks? consecutive 0..n-1 summing to sizeBytes), `request` (includeModel/includeScalarHistory/timeSteps/includeFullFields at least one, allowPartial?, maxBytes?, quotaBytes?, destinationFreeBytes?), `resumeFrom {transferId?, sourceRevision, receivedChunks}`, and `destination {stagingPath?, existingFiles?}`. Selection reports selected/unselected ids, selected artifacts with chunk counts/timeStep, `missingRequested` for requested kinds/time steps without artifacts, and `availability` (unavailable selected artifacts, `allowPartial` proceeding with the available subset or blocking). Received chunks verify only when source revision is unchanged, not explicitly unverified, and declared digest/actualDigest/size match expected `(artifactId,index)`; corrupt/unverified chunks remain required, unrelated/unselected chunks are listed, fresh plans have no progress, and totals report selected/verified/remaining bytes, percentVerified, cleanup bytes and single-copy disk estimate. Budget compares total selected bytes to maxBytes/quotaBytes/destinationFreeBytes with freeAfterBytes; existing destination files are complete only when complete, digest matches, and revision is absent/equal else conflict blocks. A `resumeFrom.sourceRevision` differing from `revision` marks every received chunk stale, `sourceReplaced/canResume:false/restartRequired`, remaining bytes = total, mixed revisions cannot finalize/open complete, and stale/corrupt/unrelated `.part` paths fill cleanupPlan. `finalization.ready` true only with no blockers, non-replaced resume, planned artifact and zero missing/corrupt/stale chunks; steps describe staging/digest+revision recheck/fsync/atomic rename+manifest/cleanup, and `executionAllowed`, `finalized`, `openedAsComplete` are false. Tests pin partial availability/budget/disk/fresh plan, verified+corrupt+unrelated resume (70% verified, cleanup candidates), ready-to-finalize all-verified with destination check, mixed-revision stale refusal, validation and tool invoke. Docs: `getting-started.md` transfer example and `known-limitations.md`.
- **Build identity and full checkout acceptance evaluates explicit records with path redaction, clean/incremental attempts and shadow detection.** `workflows/buildIdentity.ts` (pure, `test/buildIdentity.test.ts`) hashes a canonical normalized record (sourceRevision, localChanges, compiler, cmakeCache, enabledApplications, pythonAbi, platform, customApplication, loadedLibraries) with SHA-256, redacting roots to `<root>` and home to `~` in displayed paths and mismatch messages (longest-root-first prefix replacement) while the digest uses unredacted paths. Record completeness gaps list missing compiler id/version, cache, enabled apps, Python ABI, loaded libraries and platform; `expectedComparison` checks exact scalar/compiler/CMake subset values and enabledApplications set equality naming missing/extra apps; shadow normalizes slashes/trailing slash (Windows case-insensitive) and detects observed-vs-expected module path mismatch (`beforeSolveReady:false`). `buildAcceptance` requires a succeeded clean and incremental attempt per declared platform (default Linux/macOS/Windows) with matching revision and custom application; attempt compiler evidence must agree when supplied; Windows with `requireMsvcDiscoveryOnWindows` requires both attempts' `msvcDiscovery.found === true` and non-empty toolchain (sdkVersion/vswherePath reported). `acceptancePassed` requires complete record when enabled, no expected mismatch, no shadow and satisfied build acceptance (unless `requireCleanAndIncremental` disabled); otherwise `requiresConfirmedRebuild` and findings request a confirmed rebuild with reasons, with redacted paths. Tests pin the passing three-platform record with MSVC evidence and redacted paths, all mismatch/shadow/failed-attempt/wrong-app/missing-MSVC cases requesting rebuild, record gaps/disabled requirements, no-redaction, validation and tool invoke. Docs: `getting-started.md` checkout example and `known-limitations.md`.
- **Portable workspace profiles sanitize local-only state, reopen under a new home and suggest review-required mappings.** `workflows/workspaceProfiles.ts` (pure, `test/workspaceProfiles.test.ts`) accepts a profile (`name`, schemaVersion 1, roots with role/path/marker/required, buildPresets, applications with relativePath, launchTargets application or program+rootRole, pathAliases) with POSIX paths and `${HOME}` / `${ROOT:<role>}` templates, optional `localState` (trustGrants, credentials, privateVaultLocations, machinePaths) and `reopen {homeDirectory, roots map, applicationMappings map, files}`. `portable.profile` excludes localState entirely; `localOnly` reports counts/excluded keys; literal absolute paths without `${HOME}` yield `portable:false` warnings. Roots resolve by mapping or template expansion; markerVerified checks exact `<root>/<marker>` membership in reopen.files, missing roots get candidate suggestions from marker basenames, applications resolve relative under root or remapped path and missing apps get candidate files whose basename equals app name or relativePath suffix, launch targets share application paths or require existing raw program files, and relative references lexically escaping their declared root are unresolved. `unresolvedRoles/unresolvedApplications/unresolvedReferences` block `ready` (only required roots block), mapping suggestions carry `requiresReview: true`, and nothing is read/written/launched. Tests pin sanitized profile/remapped root+application/verified markers/programs and home-relative alias, missing-app suggestion then remapping verified, root marker suggestions and optional non-blocking missing root, escape/missing-launch/missing-ref errors, literal absolute portability warning, validation and tool invoke. Docs: `getting-started.md` profile example and `known-limitations.md`.
- **Test explorer and numerical regression bisection keeps compile failures/flaky outcomes separate and plans bounded midpoint runs.** `workflows/regressionBisection.ts` (pure, `test/regressionBisection.test.ts`) groups unique test names by application/framework, filters by selection/tags, resolves selected tests and an advisory lldb/debugpy debug plan requiring exactly one selected test for debug. Regression tolerance uses allowedDeviation = (absolute ?? 0) + relativePercent/100 × |baselineValue| with baseline precedence explicit value, explicit revision value, earliest passing finite value, earliest buildable finite value else unavailable; revisions oldest→newest classify failed/compile-error as compile/unbuildable failures, skip as skipped, missing target as missing, mixed pass/fail repeats or repeated measurements straddling tolerance as flaky (separate from deterministic regression), status fail as bad (`numerical` when tolerance exceeded else `status-failure`), and status pass outside tolerance as bad numerical. `firstRegression` records earliest bad with previous good and unbuildable/flaky revisions between; `interval` summarises good/bad/between/adjacent; summary counts each classification. Bisection observations map ordered revisions to good/bad/unbuildable/flaky/skip; earliest bad and latest earlier good bracket the interval, unobserved midpoints exclude already-observed revisions choosing the one nearest the midpoint, and status is converged (adjacent), unresolvable-between (no unobserved midpoint), budget-exhausted (runsRemaining 0), next-run-proposed (confirmation-only proposedRun with requiresApproval/executed false), no-bad-observation or unbracketed with reasons; estimatedRunsToConverge is ceil(log2(badIndex−goodIndex)). Tests pin grouping/filters/debug plans, the r1–r7 tolerance/compile/flaky/missing/skipped sequence, explicit baselineRevision status failure/no-regression, sparse midpoint proposal/budget exhaustion/converged/unresolvable/unbracketed/no-bad, validation and tool invoke. Docs: `getting-started.md` regression example and `known-limitations.md`.
- **Storage retention audits protected vs cleanup candidates, stale cleanup previews and restored-run verification without deleting or restoring.** `workflows/storageRetention.ts` (pure, `test/storageRetention.test.ts`) protects artifacts with any review/manuscript/runningJob/other reference or `pinned:true` (protection reasons retained; pinnedReason requires pinned), sums totals/protected/reclaimable bytes, and hashes preview state sorted by id (`previewDigest`). Cleanup via selectedIds on a copy of previousPreview states reports `preview-only` (empty selection/no cleanup), `preview-required` (no prior preview), `stale-preview` (size/digest/referenced/pinned changes or missing prior entry), `blocked` (selected protected artifacts) or `ready-for-local-deletion` (all eligible; eligibleIds, selectedReclaimableBytes, canProceed true) while requiringLocalUserAction/deletionPerformed always true/false and executionAllowed false. Restore matches manifest entries to target by artifactId then path, treats present false/absent as missing, requires target digest present and equal and optional target size equal, reports rows/reasons/unmatched targets, and status verified only when all rows verify else mismatch if any digest/size mismatch else incomplete, with restoredByTool false. Tests pin summary/preview digest/protection reasons, ready/empty/required/stale/missing-entry/blocked cleanup states, verified restore, digest/size/unverified/missing/unmatched/incomplete restore statuses, validation and tool invoke. Docs: `getting-started.md` retention example and `known-limitations.md`.
- **Literature review tables link populated cells to excerpts, flag conflicts/missing metrics and treat embedded instructions as untrusted data.** `workflows/literatureReview.ts` (pure, `test/literatureReview.test.ts`) accepts explicitly selected papers or authorized vault excerpts (scope `authorized-vault-search` requires vault `authorized: true`), fixed method/assumptions/datasets/error row cells with value string/finite number/null and optional excerptId/unit/definition (excerpt must belong to row source), and claims with evidence links/draft. Table rows report linked/missing/unsupported cells and excerpt text/page, missingCells/unlinkedCells lists, and Markdown table; non-empty definition strings per field grouped case-insensitively produce definitionConflicts and conflictFree false when multiple. Excerpts are scanned against documented instruction-like patterns (ignore previous instructions, system prompt/role override, citation suppression) into untrustedInstructions with source/excerpt/page/matched labels and treatment data-only; instructions ignored. Claims are supported only with at least one evidence link where every cell is populated, linked to excerpt and matches any link excerptId; unsupported reasons name missing/unlinked/mismatch/no links; citations preserve source/title/doi/page/excerpt, draftResponse/draftStatus and top-level submission report requiresReview true/toolSubmitted false and drafts never submitted. Tests pin the p1/p2/r1–r3 table (9 populated, 3 missing, 1 unlinked, L2-vs-H1 definition conflict), injected excerpt pattern match ignored, supported claim with citations/draft, excerpt-mismatch/unlinked+missing/no-evidence unsupported claims, authorized-vault scope and case-insensitive definition equality, validation and tool invoke. Docs: `getting-started.md` literature example and `known-limitations.md`.
- **Multi-file manuscript diagnostics parses include graphs, labels/refs/citations/figures, compiler logs, SyncTeX and stale PDFs.** `workflows/manuscriptDiagnostics.ts` (pure, `test/manuscriptDiagnostics.test.ts`) validates relative unique tex/bib/figure files (tex/bib text required), traverses `\input`/`\include` from root resolving relative targets with `.tex` append and cycle/missing-include diagnostics, lists unreachable tex files, strips unescaped `%` comments, reports duplicate labels naming first location, undefined `\ref`-family targets, BibTeX keys from kind bib files (duplicate-bib-key warning), `\bibliography`/`\addbibresource` declarations with bibtex/biber engine and missing-bibliography, `\cite*` uses missing citations naming command/engine, and `\includegraphics` missing figures with fileKind/generated metadata when present. Compiler log `file:line[:col]: error|warning:` and TeX `!` + following `l.<line>` map to sourceLine with proposedFix or are flagged unmapped (originalFile preserved); SyncTeX records map file/line bounds to source text or unmappedSyncTex reasons. Build `status=succeeded` and `producedByThisBuild !== false` is fresh; failed/non-fresh build with a PDF sets stalePdfVisible true with stale-pdf warning naming the old revision, missing PDF emits missing-pdf. Tests pin the nested main/intro/details/method include tree, duplicate/undefined/missing citation/duplicate bib key/missing figure diagnostics, mapped/unmapped compiler/SyncTeX entries, failed old-PDF stale report and fresh/draft/missing-PDF paths, cycle/missing bibliography/excluded recipe cases, biber citations and generated figure metadata, validation and tool invoke. Docs: `getting-started.md` manuscript example and `known-limitations.md`.
- **Reviewer response workspace keeps the submitted snapshot immutable, validates cited evidence and flags unresolved pagination changes in escaped letters.** `workflows/reviewerResponse.ts` (pure, `test/reviewerResponse.test.ts`) hashes canonical submitted `{revision, blocks}` with SHA-256 into submittedSnapshot (preserved true, immutable note), maps comments to submitted/revised passages (explicit revisedBlockId or same id) with pageReference {submittedPage, revisedPage, pageChanged, reason}, passageMissing/textChanged, linked commit/experiment records and drafts. Passage citations use `submitted:<blockId>`/`revised:<blockId>`, commit/experiment refs match supplied ids; draft citations record valid/label/reason, evidenceComplete/valid require at least one citation and all valid, and issues list missing/invalid evidence; comments resolve only when revised passage exists and a draft has resolved:true with complete valid evidence, else status draft/open with unresolvedReasons. paginationChanges lists moved/missing passages with unresolved flag; unresolvedCommentIds and unresolvedAfterPaginationChange summarize unresolved comments; responseLetter renders Markdown and a self-contained HTML-escaped document with submitted digest, revised page/moved references, linked evidence, draft texts, cited evidence, statuses and unresolved summary; requiresAuthorReview true/submitted false/submissionStatus draft/executionAllowed false. Tests pin the 5-comment example (moved b2/b3new, missing b4 unresolved after pagination, invalid citations unresolved, resolved c1–c3, HTML escaping, 11 citations/8 valid), no-draft open, draft without citations, resolved minimal case, validation and tool invoke. Docs: `getting-started.md` reviewer example and `known-limitations.md`.
- **Archival packages build RO-Crate metadata, preview exclusions without leaking content, audit completeness/clean-room replay and gate a manual deposit.** `workflows/archivalPackage.ts` (pure, `test/archivalPackage.test.ts`) validates package name/files (unique paths, 64-hex SHA-256 digests)/authors ORCID/optional license/citation/environment locks/figure recipes (sourceRunDigest/outputDigest SHA-256), cleanRoom recipe/fileDigests/produced values and deposit state. Exclusion preview classifies privateNote (visibility/private path), credential (visibility/credential filename or credential-shaped contentSample), restrictedData (visibility or redistributionAllowed false) and machinePath (absolute/home/drive path or /home,/Users,/mnt,/opt/drive in contentSample/originalLocation), reporting categories/reasons only and never returning contentSample/flagged content; included files populate RO-Crate 1.1 `@context`/`@graph` (metadata CreativeWork, Person with https://orcid.org/ identifier, Dataset name/description/license/author refs/hasPart/citation, File additionalType/contentSize/encodingFormat/sha256/optional license) and metadata (authors, citation, environment locks, figure recipes, included checksums, excluded categories). Completeness blocks missing authors/license/no included files and warns missing ORCID/citation/environment locks/figure recipes; offline checks included files/checksums/recipe input inclusion/exclusion preview; cleanRoomReplay verifies environment locks, sourceRunDigest, archive/clean input digest equality, declared values (`1e-9` relative tolerance scale ≥1, strings exact) and output digest (null when not declared) — missing cleanRoom is available false/verified false; deposit requirements require no completeness blockers, valid offline archive, verified clean-room replay, reviewerDecision approved and authorConfirmed, while readyForManualPublication also requires status publish-requested and allowedToPublish/published/toolSubmitted are always false. Tests pin the full two-author/ORCID archive RO-Crate graph/checksums/locks/recipe/digest staging, verified clean-room and publish-requested manual readiness, draft-stage readiness note, four-category exclusion preview with no secret/path leakage and missing rights blockers, failing clean-room checks values/digests, missing recipe input offline issue, validation and tool invoke. Docs: `getting-started.md` archive example and `known-limitations.md`. Wiring: `workflows/analysisTools.ts` now registers all 52 read-class analysis tools (the ten new names are `app__run_dependency_lock`, `app__plan_selective_transfer`, `app__run_build_identity_check`, `app__run_workspace_profile_check`, `app__run_regression_bisection`, `app__run_storage_retention_audit`, `app__run_literature_review`, `app__run_manuscript_diagnostics`, `app__run_reviewer_response` and `app__run_archival_package`); `toolPolicy.ts` adds their ten read rows (454 policy rows, 129 app-owned tools); `SYSTEM_PROMPT` names them; docs: `getting-started.md` **Dependency locks, transfer plans, build identity, workspace profiles, regression bisection, storage retention, literature review, manuscript diagnostics, reviewer responses and archival packages** and `known-limitations.md`.

- **Case implementation traces resolve explicit registry/build records, not live Python.** `workflows/caseImplementation.ts` (`test/caseImplementation.test.ts`) accepts `target`, `projectParameters`, `classRegistry` (qualified names, applications, factory/binding/C++ locations with file/line/column/symbol, optional parameter schemas) and `build` (id/revision, enabled applications, optional schema/defaults overrides). Class matching resolves exact qualified name, unique short-name suffix or exact short name and labels `ambiguous-class` across candidates, `unavailable-plugin` when the application is not enabled, and `class-not-found`; resolved reports return the candidate locations and factory -> binding -> C++ chain. Target lookup reports missing segments, present value/type or a reason; schema source prefers the selected build override over registry schema; schema diff reports added/removed/changed parameters (type/required/default/enum/description); completion derives defaults from the schema (build defaults override schema defaults), lists missing required parameters without defaults, checks value types and enum membership and flags undeclared parameters in `parameter-issue`; nothing executes Python, reads files or edits the case. Test pins resolved boundary-condition trace, build-vs-registry schema diff/completion/defaults, missing/type/enum/undeclared issues, ambiguous/unavailable/not-found classes, registry-only/no-schema fallbacks, validation and tool invoke. Docs: `getting-started.md` **Case implementation traces...** and `known-limitations.md`.
- **Component-registration planning produces reviewable marker-anchored scaffold edits.** `workflows/componentRegistration.ts` (`test/componentRegistration.test.ts`) accepts component metadata (`className`, `application`, `kind` process/condition/variable/other, optional `namespace`/`sourcePath`/`testSuiteName`), four targets (`cmake`, `registry`, `binding`, `test`) with path and optional marker (defaults `# kkss:component-sources`, `// kkss:component-registry`, `// kkss:component-binding`, `// kkss:component-tests`), file snapshots (`path`, `revision`, `text`), optional `expectedRevisions`, `allowGenerated` and build/load validation evidence. It counts canonical registrations (CMake source line, `KRATOS_REGISTER_<KIND>(qualifiedName);`, `py::class_<qualifiedName>(m, "className");`, `KRATOS_TEST_CASE_IN_SUITE(classNameTest, suite)`), previews insert-after-marker lines with contextual `@@ path:line @@` previews when no occurrence exists, treats exactly one existing occurrence per target as idempotent `already-registered` with no edits, and blocks missing/ambiguous markers or duplicate registrations with reasons; stale expected revisions reject the whole set before apply, validation requires succeeded build + non-empty minimal case + loadedComponents naming the class or qualified name (failed evidence withholds apply), and rollback lists each target base revision plus restore steps. Nothing is edited, built or loaded. Tests cover all previews/rollback, custom markers/namespace conditions, idempotence, marker/duplicate blockers, stale rejection, build/load validation outcomes and validation. Docs: `getting-started.md` registration walkthrough and `known-limitations.md`.
- **Safe multi-file refactor planning journals text for undo and simulates interrupted writes.** `workflows/multiFileRefactor.ts` (`test/multiFileRefactor.test.ts`) accepts rename metadata, roots, file snapshots (`path`, `root`, `revision`, `text`, optional `dirty`/`closed`/`generated`), 0-based LSP-style range `edits` (`newText`, optional `expectedText`), optional `expectedRevisions`, `reviews` (`accept`/`reject`), `allowGenerated` and `interrupt: {writtenFiles, externalEdits?}`. It validates ranges, rejects out-of-bounds/reversed/overlapping ranges, expected-text mismatches, stale expected revisions and disallowed generated sources, emits deterministic line hunks with `@@ path line:col @@` old/new previews, flags dirty/closed status, requires explicit file-level review before `readyToApply`, and builds a deterministic SHA-256 `journalId` whose entries embed `originalText`/`proposedText`, digests, review decision and state for undo after restart. Interrupted simulation marks written files whose content matches `proposedDigest` `written-intact` (rollback-safe), pending unchanged files `pending-intact` (resume-safe), and any external edit or pending revision/content drift `external-edit-conflict`/`stale-before-write` with conflict paths and advisory steps; nothing is written. Tests pin hunks/dirty-closed/generated flags, journal/undo, review gating, conflicts/stale, interrupted simulation and external edits to headers, validation and tool invoke. Docs: `getting-started.md` recovery example and `known-limitations.md`.
- **Cross-project Obsidian link repair preserves aliases, anchors and code.** `workflows/linkRepair.ts` (`test/linkRepair.test.ts`) accepts projects, vault (`root` optional prefix; notes with optional aliases/headings/blocks; attachments), completed `moves` (`note-move`, `directory-move`, `attachment-rename`), project file snapshots (`path`, `project`, `revision`, `text`) and optional per-file `reviews`. It inverse-maps moves to old paths, resolves path-qualified wiki targets relative to vault root and unqualified targets by note basename (with/without `.md`) or attachment basename, and resolves Markdown/images by normalizing relative paths current-first then old; repairs `[[target#anchor|alias]]`, `![[embed]]` and Markdown/image target paths while preserving aliasPart, anchors (`#Heading`, `#^block`), labels, angle brackets, titles and `./` prefixes; fenced code blocks and inline backtick spans are counted as preserved links and never rewritten; external scheme/`//` links are ignored. Duplicate current/pre-move targets are `ambiguous` (candidates listed) and missing targets `unresolved`, both block `readyToApply`; per-file replacement hunks require explicit accept decisions. Nothing is read or written. Tests pin note/directory/attachment moves across projects, anchors/aliases/titles/code preservation, duplicate-filename/pre-move ambiguity and unresolved blockers, clean status with preserved code, validation and tool invoke. Docs: `getting-started.md` Obsidian round-trip checklist and `known-limitations.md`.
- **Paper-library reconciliation retains keys, reviews DOI conflicts and round-trips accents without external lookup.** `workflows/paperLibrary.ts` (`test/paperLibrary.test.ts`) parses `bibtex`/`better-bibtex` text (braced/quoted/bare values, # concatenation, @string macros, comments, balanced braces; raw field values/order retained), `csl-json` arrays (citation-key/citationKey/citekey/id fallback, type, title, author/editor shapes, issued date-parts, container/DOI/URL/status/note/archive) and `zotero-json` `{items}` (attachment/note/annotation skipped, citation key from citationKey/extra Citation Key/item/data key, creators, date year, publication/DOI/url/status/archive). Each record is classified `preprint`/`accepted`/`correction`/`retraction` by deterministic type/status/archive/note markers and grouped; `protectedKeys` mark keyProtected flags. Duplicate normalized DOI groups compare title/authors/year/container/status after common LaTeX accent decoding, case/whitespace normalization and brace removal; differing metadata (or >1 distinct protected key) yields `conflict-needs-review` with conflict values and `proposedMerge: null`, while matching duplicates yield `ready-to-merge` with proposed primary key (single protected key favoured) and retained citationKeys list — merging is never applied. Duplicate citation keys with differing identity are `keyCollisions`. Round-trip BibTeX emits every record with original key and raw fields/accents/Unicode in deterministic `@type{key, field = {value}}` form preserving protected keys; external DOI/metadata/retraction lookups are never performed (`performed: false`, `requiresConsent: true`). Tests pin BibTeX/CSL/Zotero parsing, accented round-trip/protected keys, duplicate DOI conflicts/mergeable groups/key collisions, protected-key conflicts, zero-base/no issues, validation and tool invoke. Docs: `getting-started.md` restricted-library guidance and `known-limitations.md`.
- **PDF evidence auditing re-anchors unique quotes, distinguishes OCR and withholds unauthorized excerpts.** `workflows/pdfEvidence.ts` (`test/pdfEvidence.test.ts`) accepts documents (`id`, 64-hex digest, optional revision, pages with width/height, rotation 0/90/180/270, optional scanned, optional `ocr: {status, engine?, confidence?}` and blocks with displayed-coordinate bboxes and optional text-layer/OCR source/ocrConfidence), anchors (`documentId`, pinned digest, page, bbox, quote, optional links to method/equation/open-question/claim/other, optional reading status/priority), `quoteExcerptsAllowed` (default false) and `ocrConfidenceThreshold` (0.8). Rotated 90/270 pages swap displayed width/height; scanned pages require performed local OCR before blocks exist and OCR blocks require performed OCR with engine; scanned pages without performed OCR resolve with an OCR-specific (`not-performed`/`unavailable`) reason. Whitespace-normalized quote containment matches unique blocks (or unique same-page bbox-overlapping block among duplicates): same page+overlap is `valid` even with rotated coordinates, a unique match elsewhere is `moved` with a review-required re-anchor proposal page/bbox/block, multiple candidates are `ambiguous`, no match `unresolved`, bbox outside displayed bounds `out-of-bounds`; missing document reported; digest mismatch adds `digest-changed` review flag. OCR anchors record engine/confidence with low/unknown confidence review flags; excerpt equals anchor quote only for valid/moved anchors when `quoteExcerptsAllowed: true` (with page reference), otherwise null with a reason and unauthorized quotes never leak into findings. Links are summarized per kind/target and unfinished reading queue ordered by priority/status/input order; tests pin all statuses, rotated-page bounds, OCR confidence/unknown/unavailable, unauthorized leak check, authorized excerpts, clean ok status, validation and tool invoke. Docs: `getting-started.md` annotation portability and `known-limitations.md`.
- **Lab notebook auditing drafts editable Markdown preserving observations and reopens recorded runs.** `workflows/labNotebook.ts` (`test/labNotebook.test.ts`) accepts entries (`id`, date, kind hypothesis/experiment/decision/negative-result/weekly-review/follow-up, title, verbatim observation, optional hypothesis/expectedOutcome/actualOutcome/approach/rationale, rejectedApproaches, decision with unique decisionId, followUps, links, experiment with study/run/settings JSON/result/artifacts/decisionId), optional `draft` (`experiment-note`, `weekly-review`, `negative-result`; experiment-note requires study; decisions from links/study/decision must agree on ≤1 id), optional `reopens` (`noteId`, `checkedOn >= note.date`, `currentSettings`, `currentArtifacts`) and `asOfDate` (UTC overdue days). Audit outputs decisions with linkedEntryIds, hypotheses, flat rejectedApproaches, followUps with overdue flags/days, and linkIssues for unresolved related entries/decision links. Drafts build deterministic editable Markdown with original observation copied verbatim (`originalObservationPreserved: true`), experiment-note rendering hypothesis/expected outcome, approach/rationale, study/run/status/result, original settings JSON block, artifacts, decision-changed block (recorded decision lookup or missing-decision issue), rejected approaches and follow-ups; weekly-review gathers open notebook follow-ups plus new tasks; negative-result renders tried/failed/evidence/decision/rationale/rejected/follow-ups; auto draft ids `draft-<template>-<date>` suffix on collision and existing ids refused. Reopens return deep-copied originalSettings (or missing-settings issue), currentSettingsMatches when supplied, per-artifact rows (`available`/`missing`/`revision-mismatch`/`digest-mismatch`/`revision-unreported`/`digest-unreported` with reasons), missing/mismatch/unreported path lists, linked decision lookup, and statuses `recovered`/`missing-settings`/`missing-artifacts`/`missing-settings-and-artifacts`/`not-an-experiment`/`note-not-found`; nothing is written or restored. Tests pin audit/draft/reopens examples, weekly/negative templates, missing decision issues and id collision, validation and tool invoke. Docs: `getting-started.md` templates and `known-limitations.md`.
- **Cluster-array planning reconciles lost submissions and gates restarts on checkpoint compatibility.** `workflows/clusterArrays.ts` (`test/clusterArrays.test.ts`) accepts scheduler slurm/pbs, campaignId (identifier pattern), ordered rows (`id`, optional JSON parameters, state, exitCode, logPath/logs, checkpoint path/64-hex SHA-256 checksum/meshRevision/solverRevision/optional rowId), optional indexStart/maxConcurrent/logPathTemplate (default `logs/{campaign}/{row}-{index}.log`), resources (cpus, memoryMb?, walltimeSeconds -> HH:MM:SS, partition?, account?), environment mesh/solver revisions, and optional `submission {arrayJobId?, responseLost?}` (responseLost forbids arrayJobId). Outputs map rows to consecutive indices, per-row log paths/expected log found/complete, resource request, `--array=start-end[%N]` SLURM or `-J start-end[%N]` PBS specs and directive lines/script preview. Only rows state `failed` get restart actions: no checkpoint `restart-fresh`, compatible checkpoint `restart-from-checkpoint`, incompatible checkpoint `checkpoint-refused-restart-fresh` with refusal reasons and fresh fallback; non-failed rows are skipped with reasons. Checkpoint checks compare rowId/meshRevision/solverRevision string equality. Reconciliation (when submission supplied) reports state counts, observed/unobserved indices, `submission-unknown`/`partially-completed`/`partially-observed`/`all-observed`/`not-submitted`, partial observation/completion booleans, duplicateSubmissionRisk and doNotResubmitWholeArray, per-row dispositions/actions, and scheduler query hints (squeue/sacct or qstat with campaignId/arrayJobId), with blockers for lost responses/partial observations. Nothing is submitted, queried, cancelled or restarted. Tests pin SLURM preview/reconciliation preview, PBS directives/restart compatibility refusals/observed partial completion, lost-response partial reconciliation/blockers/query hints, validation and tool invoke. Docs: `getting-started.md` scheduler recovery drills and `known-limitations.md`.
- **Reviewed patch application separates search grants from write approval and simulates the accepted subset.** `workflows/patchReview.ts` (`test/patchReview.test.ts`) accepts roots (`id`, normalized POSIX path, optional label), proposal (`id?`, `title?`, `createdAt?`, files with `path`, `root`, `baseRevision`, `baseText`, `proposedText`, optional `searchGrant`/`writeGrant` each `{granted, expiresAt?, rootIds?}`) and review (`now` timestamp, optional per-file `decisions accept/reject`, optional `currentFiles`). It resolves paths lexically under roots (out-of-root escapes, absolute/backslash/drive paths and root-directory targets are conflicts), computes line-based unified-style hunks with context between base/proposed text, and reports per-file base/current revisions/digests/hunks/conflicts/readiness. Search grants always report `authorizesWrites: false` and never approve writes; write-grant conflicts cover missing/`granted:false` (`write-not-approved`), `now >= expiresAt` (`expired-grant`) and rootIds exclusion (`root-not-allowed`). Apply-time conflicts also include missing current files, changed revision, changed text content, and are evaluated per file; accepted conflict-free files form the simulated `applyResult.files` (proposed text, beforeText, before/after digests, revision) with accepted/applied/rejected/pending/conflict/untouched paths, while rejected/pending/conflicting files stay untouched in `untouchedFiles` (current text/digest/reason). Undo steps describe restoring accepted files from beforeText/digests; nothing is read/written. Tests pin hunks/decisions/accepted subset/untouched denied edit/undo, missing write grant with search grant, denied/expired write grants, search-expiry separation, root scope, changed revision/content and missing file, out-of-root targets, pending/all-rejected statuses, validation and tool invoke. Docs: `getting-started.md` review/revocation/undo guidance and `known-limitations.md`.
- **Isolated agent experiment planning owns worktrees, budgets, cancellation and reviewed-patch integration as advisory output.** `workflows/agentExperiments.ts` (`test/agentExperiments.test.ts`) accepts base `{revision, tests?, quantities?}` and 1–50 experiments (`id`, unique `branch`, optional `worktreePath`/`outputDir` defaulting to `worktrees/<id>`/`outputs/<id>`, model provider/name, unique non-empty tool allowlist, positive time/cost ceilings, optional usage/toolCalls/state running/completed/cancelled/failed/timed-out/budget-exceeded/tests/quantities/changedFiles/patchReview) plus optional `actions {cancel?, integrate?}`. It reports per-experiment isolation metadata, budget `timeExceeded`/`costExceeded` status (`within`/`time-exceeded`/`cost-exceeded`/`both-exceeded`/`unknown`), allowlist violations (`toolPolicyStatus`) and cancelRequested; compares tests against base by name (same/regression/improvement/changed/new-test/missing and status counts) and quantities (delta/absoluteDelta/relativeChangePercent with zero-base reason, unit-mismatch refused without conversion, missing/null preserved, no-base/missing base rows appended, missing values never zero); reports file overlaps (all vs active non-effectively-cancelled). Cancellations record `cancel-requested` for running tasks or `already-terminal` with cancelled=false; integrationPlan gates on completed non-effectively-cancelled experiment, changedFiles non-empty, no allowlist violations, every changedFile decision `accept` (missing/pending/rejected block), and no active overlap while cancelled/cancel-requested overlaps are listed separately and do not block; ready-to-integrate lists included paths target base revision, otherwise refused with reasons/included empty/excluded paths and blockers. cleanupPlan gives advisory per-experiment steps (no deletion), status is conflict for active overlaps or refused integration, review-required for budget/allowlist/regression/cancellation/integration signals, else ok. Nothing starts/cancels/merges/writes/deletes. Tests pin worktrees/model/allowlist/budget, test and quantity comparisons (zero base, units, missing/no-base), overlap cancellation/integration ready/cancelled overlap, refused integration for active overlap, cancelled candidate/violations/pending/rejected/non-completed/empty changes, clean ok and budget statuses, validation and tool invoke. Docs: `getting-started.md` cleanup/human-integration guidance and `known-limitations.md`. Wiring: `workflows/analysisTools.ts` now registers all 62 read-class analysis tools (the ten new names are `app__run_case_implementation_trace`, `app__plan_component_registration`, `app__plan_multi_file_refactor`, `app__plan_link_repair`, `app__run_paper_library_reconcile`, `app__run_pdf_evidence_audit`, `app__run_lab_notebook`, `app__plan_cluster_arrays`, `app__run_patch_review` and `app__run_agent_experiments`); `toolPolicy.ts` adds their ten read rows (464 policy rows, 139 app-owned tools); `SYSTEM_PROMPT` names them; docs: `getting-started.md` **Case implementation traces, component registration, multi-file refactors, link repair, paper libraries, PDF evidence, lab notebook, cluster arrays, patch review and agent experiments** and `known-limitations.md`. Roadmap items closed and renumbered to 36.

- **Runtime-installer evidence, release self-tests and child environments are pure audits.** `workflows/runtimeInstaller.ts` (`test/runtimeInstaller.test.ts`) audits declared native Windows/macOS/Linux x64/arm64 records for the managed solver and uv bootstrap: hash-locked `require-hashes` is accepted only for `linux/x64`, every other target declares `pinned-unhashed` and reports `weakerGuarantee`, mocked/emulated/failed evidence is a gap, and nothing installs or runs. `workflows/releaseSelfTest.ts` (`test/releaseSelfTest.test.ts`) checks per-target packaged self-test records (CAD/mesh fixtures, complete native menu with reasons, layout 720/1280/1920 with injected off-page control, natural quit), required installer executions (version/launch/cleared AppImage `continueOnError`) and a `-kratos` tutorial solve; missing targets produce explicit installer reports/blockers and nothing is launched, installed or demoted. `workflows/childEnvAudit.ts` (`test/childEnvAudit.test.ts`) reuses `services/childEnv.ts`'s `externalProcessEnv` for external-program expected environments, raw-environment Node MCP children (`ELECTRON_RUN_AS_NODE=1`) and SDK-minimal hooks/project MCP (platform allowlist), rejects forbidden overrides, checks observed env keys/values, refuses `env-u` on Windows, requires `live-solve-receipt` with `liveSolve: true` for `localSolve` and plans `test-results/packaged-env-<platform>-<arch>.json` without reading/writing/spawning.
- **Python/native debug sessions are read-only attach/breakpoint/stop/detach plans.** `workflows/debugSession.ts` (`test/debugSession.test.ts`) accepts user approval, process owner/pids/python/script, loaded module/buildId/symbols digest, expected identity, debugpy line/LLDB line-function-pending-library breakpoints, before/after source snapshots, stop frames, expressions and detach. It checks pending-load vs mismatch symbol identity, maps line breakpoints by LCS diff (moved/deleted/out-of-range conflicts), keeps pending-library breakpoints pending until load, verifies driver-first stop ordering/pid matching, explains explicitly shared cpp frames (same `nativeFrameId` or module+buildId+function+address), gates expressions on user approval and plans detach without killing user-owned processes (`killOnDetach` refused); nothing attaches, sets, evaluates or detaches.
- **Trusted SSH development roots map lexically and reconcile interruptions before retrying.** `workflows/sshDevRoots.ts` (`test/sshDevRoots.test.ts`) requires absolute POSIX local/remote root pairs (longest-prefix mapping, ties ambiguous), trust/fingerprint declarations, a connected probe record for the selected alias and five capabilities, operations (cmake-configure/build, language-server, debug-adapter) with separate host-bound execution approval and `ssh -o BatchMode=yes` command previews. Build comparison reuses `buildIdentity.evaluateBuildIdentity` and compares canonical identities after root redaction (`<root>`), while reference results require equal unit strings and explicit limits; interruption reconciliation matches host/command plus recorded pid/startedAt and offers a reviewed retry only when reconnected with zero candidates and no present build output (unverified/busy/dead/ambiguous/mismatched-host all block). Nothing connects, builds, probes or retries.
- **Git remotes/worktrees/merges and interrupted-push recovery never run Git.** `workflows/gitWorktrees.ts` (`test/gitWorktrees.test.ts`) checks HTTP/SSH/local/other transports, requires a non-`none` helper for HTTP(S), rejects embedded credentials but redacts secret userinfo/token query in output, reports fetch history and plain supplied incoming/outgoing commit previews, and gates each push plan on a `remoteWriteConfirmations` entry while `executionAllowed` stays false. Branch changes are blocked by declared unsaved tabs/active runs/occupied or locked worktrees (force cannot bypass, same-branch is already-on-branch); worktree requests preview `git worktree add` and reject collisions/duplicate branches; three-way merges use a line LCS diff over base/ours/theirs with ours/theirs markers and manual-only binary conflicts; large-file checks flag regular blobs over threshold and LFS pointers missing OID/size match/upload; interrupted pushes trust declared refs/status/lock and classify applied/not-applied/diverged/indeterminate/stale-lock, offering retry only for a reachable unchanged remote without a lock (still fresh confirmation).
- **Authenticated team sessions are recorded-state audits, not a server.** `workflows/teamSessions.ts` (`test/teamSessions.test.ts`) validates members/roles (owner/maintainer/member/viewer permission table), devices and revocation authority (unrecorded revokers accepted as out-of-band; already-revoked or unpermitted revokers flagged), invitations (creator permission, expiry/revocation timing, accepting-device revocation and role match; status revoked>accepted>expired>pending), presence clearing for revoked devices, threaded messages linked to revisions (parent existence/self/same-thread, viewer-posting and revoked-at-sentAt flags, body counted not echoed), reconnect replay (`seq > resumeFromSeq`; duplicates include repeated ids and already-seen seq, missing/unexpected/decreasing order/seq mismatch, revoked devices must receive nothing), reservation intervals (per-path overlap across different devices, viewer/revoked holders), sequential in-memory study edits (sorted by `at`/input order; stale-base and active-reservation conflicts, only accepted edits advance revisions) and handoffs (source-thread message ids, reviewed flag/reviewer, active non-viewer reviewer, default attribution `<member> (<device>)`, no body copy). Nothing sends, revokes, replays, reserves, edits or transfers.
- **Remote companion plans pair/scope/notify/approve/audit without connecting.** `workflows/remoteCompanion.ts` (`test/remoteCompanion.test.ts`) checks a self-hosted HTTPS/TLS gateway (URL-credential redaction), one-time pairing tokens (reuse/expiry/project/usedBy issues), devices with expiring scoped credentials (`read-progress`/`pause`/`cancel`/`approve`), pending decisions and desktop gates (`gateFor` semantics: never auto, askAlways prompt, askOnWrite read auto, pre-allowed auto), read-only progress visibility and reconnect/pending-decision notification plans. Reads/actions deny cross-project bindings, `at >= revokedAt` immediate revocation, before-issue/at-expiry, missing scopes, duplicate action id/nonce replays, stale approvals, non-user-decision remote resolutions, wrong project/target and already-resolved decisions; allowed approval actions record the acting remote device in the decision resolution. Every revocation/read/action yields a hash-chained audit record; gateway/pairing gaps are blockers while denied requests are enforcement outcomes. Denied requests include reasons and `executionAllowed` stays false; nothing connects, notifies, reads, acts, approves or revokes.
- **Figure/table recipes preview SVG/CSV/raster dimensions and compare relocated plots.** `workflows/figureRecipes.ts` (`test/figureRecipes.test.ts`) validates source run SHA-256 digests, measurement metadata, raw samples, ordered per-series transformations (`convert-unit` over a fixed linear SI-factor table, `scale`, `offset`, `normalize` modes setting unit `"1"`, `absolute`, `negate`, stable `sort-x`, inclusive `filter`, trailing finite `moving-average`), axis labels/units/limits/scales, style size/dpi and palette, annotations and relocation raw series. It reports palette contrast (≥3 at threshold 3) and simulated normal/deuteranopia/protanopia/tritanopia CIE76 DeltaE (≥10 for Okabe-Ito blue `#0072B2`/vermillion `#D55E00`), renders deterministic escaped inline SVG markup (no scripts/external assets), a JSON/CSV table retaining transformed/null/clipped values, a PNG dimension plan (`round(inches×dpi)`, `printResolution` at dpi≥300, no bytes) and path-hint export choices; relocation reruns transformations, checks digest/path/x-unit/final-unit/sample-count and per-sample x/y tolerance with mismatch reasons. Nothing is written or rasterized.
- **Contact/friction/joint verification checks histories, balance and refined inclined-plane Coulomb thresholds.** `workflows/contactVerification.ts` (`test/contactVerification.test.ts`) accepts tied/frictionless/frictional interfaces (friction coefficient/cohesion), contact pairs (area/initial gap) and load steps with applied normal/tangential loads and observations. Per step it tracks netGap/pressure/reactions/state/dissipation, flags negative/leaking-open quantities, `contactPressure×area` mismatch, tied state/dissipation violations, frictionless tangential/dissipation violations and frictional stick/slip Coulomb limit breaches, checks `sum reactions - applied` normal/tangential residuals and percentages, and lists affected pairs; inclined-plane studies compute `atan(mu)+asin((cA)/(mg sqrt(1+mu^2)))` when `cA<mg`, verify expected normal/driving reactions plus stick/slip/tied/frictionless state around the threshold, and compare sorted successive refinement levels (`interfaceElements`, shared angle set) for reaction change/error reduction/convergence with single-level gaps flagged. Nothing solves, meshes or refines.

**Runtime installers, release self-test, child environments, debug sessions, SSH roots, Git worktrees, team sessions, remote companion, figure recipes and contact verification wiring (3.13.0).** `workflows/analysisTools.ts` now registers all 72 read-class analysis tools (the ten new names are `app__run_runtime_installer_audit`, `app__run_release_self_test_audit`, `app__run_child_env_audit`, `app__plan_debug_session`, `app__plan_ssh_dev_roots`, `app__plan_git_worktrees`, `app__run_team_session_audit`, `app__plan_remote_companion`, `app__run_figure_recipes` and `app__run_contact_verification`); `toolPolicy.ts` adds their ten read rows (474 policy rows, 149 app-owned tools); `SYSTEM_PROMPT` names them; docs: `getting-started.md` **Runtime installers, release self-test, child environments, debug sessions, SSH roots, Git worktrees, team sessions, remote companion, figure recipes and contact verification** and `known-limitations.md`. Roadmap items closed and renumbered to 26.

- **Live MPI verification is a pure audit over supplied records.** `workflows/mpiVerification.ts` (`test/mpiVerification.test.ts`) checks the MPI environment probe (`mpiAvailable` + exact `KratosMultiphysics.mpi`/`TrilinosApplication`/`MetisApplication` modules), required rank counts (default `[2, 4]`) with native/live runs on the tutorial case, `problemData.parallel_type: "MPI"`, succeeded receipts whose `effectiveRanks` match, threaded-baseline comparisons in identical units with absolute/relative-percent tolerance (missing MPI values stay unavailable; other statuses `unit-mismatch`/`outside-tolerance`), partition `cellsPerRank` max/mean imbalance with `aboveTenPercent` at 1.10 and optional weighted re-partition attempts (at most four, must reduce initial imbalance), a partial-rank kill record that must read `uncertain` with fewer effective ranks, and an explicit `single-node-only` multi-node scope reason. Gaps become blockers; no MPI launcher, solver, host connection, rank kill or weighted decomposition runs.
- **Live scheduler verification checks SLURM/PBS traces without contacting a cluster.** `workflows/schedulerVerification.ts` (`test/schedulerVerification.test.ts`) audits a native live cluster record with settings, a solve trace (expected `sbatch`/`qsub` accepted submission with job id, queued/running/final state events, at least one downloaded output whose expected/actual SHA-256 match and `verified` flag is true, succeeded final receipt with exitCode 0) and a cancellation trace (expected `scancel`/`qdel`, queued/running→cancelled states, `markerWrittenBeforeSignal`/`markerObservedByScript`/`scriptTrapRecordedCancelled`, final receipt `cancelled`). Fixed SLURM/PBS spelling tables map states; any unrecognized spelling is recorded in `unrecognizedStates` and must map to `uncertain` (never another mapping and never `autoRetry`), with invalid mappings/auto-retry becoming issues. No scheduler binary, ssh, polling, marker write, signal, download or checksum runs.
- **Accessibility acceptance audits axe, manual screen-reader and upstream-rule records.** `workflows/accessibilityAudit.ts` (`test/accessibilityAudit.test.ts`) requires the 8 axe app-page combinations (four themes × `en`/`es`, zero violations, passed, no duplicates/missing combos), both `cad` and `mesh` viewer axe records covering both languages and all themes with passed status/zero violations/no `upstreamIssueIds`, one recorded manual session per `linux`/`windows`/`macos` platform (screen reader, ISO timestamp, status passed/issues-found/failed/not-recorded, every finding `filed: true` with a non-empty `roadmapItemId`), and implemented `meshForcedColors`/`cadReducedMotion` rules with evidence. Nothing runs axe/browsers/screen readers/issue trackers or verifies roadmap items/CSS implementation; this is structured acceptance, not manual certification.
- **Display-scaling and task-state acceptance is a pure record audit.** `workflows/displayScalingAcceptance.ts` (`test/displayScalingAcceptance.test.ts`) requires the five task states (`narrow-project-rail`, `hub-review`, `paused-debugger`, `split-markdown-preview`, `pending-vault-write`) across `vscode-dark`/`vscode-light` × `en`/`es` with long-label clipping checks, keyboard traversal, reachable/non-clipped/non-overlapping named controls, canceled-dialog focus return, reviewed screenshots and reviewed semantic JSON digests, plus the 8-combination scaling matrix (`deviceScaleFactor` 1/1.25/1.5/2 × app zoom 1/1.5) with clipped/unnamed/overlapping flags and terminal-toggle click success. Missing/duplicate combinations and failed checks become blockers; no Electron/browser, screenshot capture/review or digest comparison runs.
- **Remote guided-workflow acceptance checks sshd and client records.** `workflows/remoteClientVerification.ts` (`test/remoteClientVerification.test.ts`) takes optional `requiredPlatforms` (default `windows`/`macos`), a live native `sshd` record (host, loopback informational note, `openFile`/`saveFile`/`remoteShell`/`queuedSolve`/`checksumVerified`/`cancel` flows), native/live client records with all six flows, per-platform `connectionSharing` (`supported`/`batchRelyOnSharing`) and scope flags (`portForwardingRemoteUi`, `remoteWasmKernels`). Windows OpenSSH sharing must be declared unsupported and batch calls must not rely on it (nor any unsupported sharing); missing platforms/failed flows/claimed out-of-scope flags become blockers. Nothing opens ssh, stages files, verifies checksums or runs commands.
- **macOS signing audit checks explicit workflow, artifact and updater records.** `workflows/macosSigning.ts` (`test/macosSigning.test.ts`) requires workflow credential gate/optional signing inputs/notarization credentials/hardened runtime/unsigned fallback evidence, `dmg` and `zip` artifacts (no duplicates, `Developer ID Application:` signing identity, hardened runtime, notarized, stapled, codesign verify and Gatekeeper assess all true) and an updater with `signedBuildPathEnabled`+`signedBuildPathVerified` and `unsignedFallback: "releases-page"`. It never runs codesign/notarytool/stapler/spctl, reads credentials/keychains, contacts Apple or packages anything; the identity check is a prefix/remainder check only.
- **Streamed-desktop acceptance checks the backend matrix, defaults and Electron flags.** `workflows/streamedDesktopAcceptance.ts` (`test/streamedDesktopAcceptance.test.ts`) requires native/live `x11vnc` and `tigervnc` records on `amd64` and `arm64` (exclusive second-client rejection with first connection preserved, reconnect, CAD/mesh rendering and TigerVNC resize), a verified defaults record `xvfb` + `swiftshader`, and identical normalized flag sets across `entrypoint`/`smoke`/`e2eShared` matching `REQUIRED_STREAMED_DESKTOP_FLAGS` (`--no-sandbox`, `--enable-unsafe-swiftshader`, `--disable-gpu-sandbox`, `--use-gl=angle`, `--use-angle=swiftshader`, `--disable-gpu-compositing`, `--disable-dev-shm-usage`); missing/duplicate/extra/mismatched flags and failed checks become blockers. No VNC/Xvfb/container/Electron process or script inspection runs.
- **Update-channel planner validates release metadata and previews user-level package manifests.** `workflows/updateChannels.ts` (`test/updateChannels.test.ts`) checks `tag === v<version>`, at least one Linux `.deb` and `.rpm` artifact (plus macOS `.dmg`, Windows NSIS `.exe`, Linux `.AppImage`) with 64-hex SHA-256 and 128-hex SHA-512, matching `latest-linux.yml` version + filenames/sha512, and About's `verifiesLatestLinuxYml`/`deletesUnverified`/`neverOpensUnverified` flags. It emits deterministic review-only Homebrew cask, winget manifest and AUR recipe previews from selected artifact checksums/urls (`x64` preferred), evaluates repository decision `signed-published` (requires signingKeyId and apt+dnf signed/published/verified) or `deferred-needs-signing-key` (always adds a blocker and rejects claimed key/flags), and requires Flatpak `probe-only` only while `sandboxContractWritten` is false (`published` needs the contract; probe-only with written contract is an issue). Nothing downloads, hashes files, signs, publishes, writes manifests or runs package managers/installers.
- **Container and GPU acceptance audits supplied Docker/GPU/default/local evidence.** `workflows/containerGpuAcceptance.ts` (`test/containerGpuAcceptance.test.ts`) requires a native live Docker runner with boot/login/stop/reconnect, offline Kratos import and MCP simulation; a native live Intel/AMD GPU runner with `/dev/dri` present, eglinfo passed, driver token matching `iris`/`radeonsi`/`crocus`, hardware rendering/CAD/mesh/TigerVNC resize passed; and when `devicePresent` is false, reports the missing `/dev/dri`/EGL/graphics gap while requiring a `failureMessage` naming `/dev/dri`, EGL or graphics. It also requires defaults `xvfb` + `swiftshader` verified and local `typecheck`/`unit`/`go`/`yaml`/`docs` checks passed. Nothing starts Docker/containers, probes `/dev/dri`/EGL/GPU, runs VNC/Electron or executes local checks.
- **Tauri host feasibility probe is a read-only decision gate over explicit platform records.** `workflows/tauriProbe.ts` (`test/tauriProbe.test.ts`) follows `doc/tauri-migration.md`: assessment path/present/sourceInspectionVersion/`electronRemainsReleaseTarget`, disposable `src-tauri/` and Electron-build-kept-working preconditions, required platforms default `linux`/`macos`/`windows` (one record per OS; architecture, native/live, webview/version, OS/driver/hardware/commit, inputHashes, buildFlags), acceptance checks (Home/viewers, Node sidecar host, STEP/mesh/MDPA/VTK workflow, split/modes/state/history, graphics/WASM/JSPI parity, security/protocol, desktop integration, automation, Linux Wayland+X11) and measurements (STEP/large-MDPA open ratios ≤1.10, VTK FPS ratio ≥0.90, camera regression/frame-times, stateLosses 0, idle-memory reduction > run-to-run variation, installer/installed size bytes+percent). Decision `pass` requires all three platforms equivalent + non-empty `phasedPlan` (all platform gaps become blockers); `partial` requires gaps confined to exactly one OS, `failingOs` matching it, non-empty `failingCases`/`failingVersions` and `repeatProbeYearly`; `fail` requires `moveToNonGoals` and non-empty `reopeningConditions`; plans are disallowed outside pass. `phasedPortAllowed` is true only for a complete reviewable pass; nothing builds Tauri/Electron, starts sidecars/webviews/benchmarks or migrates anything.

- **Pre-solve preflight is pure and read-only; it never reads ready without a mesh.** `workflows/preflight.ts` (`test/preflight.test.ts`) checks a study's recorded case settings against its attached MDPA text (`parseMdpaGeometry`: nodes, element/condition connectivity, SubModelPart membership). Blocking: a region used by an assignment that is missing from or empty in the mesh, a `parts` region with no material at or above its path (or non-positive `YOUNG_MODULUS`/`DENSITY`), a floating or under-constrained body (the `restraintAudit.ts` rigid-mode projection of the `displacement` supports, static structural solves only, ≤ 50,000 nodes/elements), and a reversed pressure face (a non-zero `surfacePressure` region whose facets' node-order normals point into the single adjacent solid element; interior or unmatched facets are unclassified; mixed orientation is advisory). Advisory: a suspected mixed unit system from `sqrt(E/ρ)` outside the m-N-s and mm-tonne-N-s ranges, plus an extent/units hint. A VTK or STL mesh (`meshShapeRead.ts`) has only its element shapes checked, with the file named in `incomplete`. A check that cannot run (no mesh, unreadable or unsupported mesh, too large) is listed in `incomplete` and the status is `incomplete`, never `ready`. Geometry-sweep and adapted rows, whose meshes no preview saw, refuse the solve on inside-out or folded elements (`shapeFindings().broken`); a sweep row's review also carries its shape warnings. `app__study_preflight` (read) exposes it through `WorkflowService`; Plan previews carry it (`planAdvice.ts`), and Home asks **Run anyway** when it blocks.

- **Solver diagnosis is read-only and never retries.** `workflows/solverDiagnosis.ts` (`test/solverDiagnosis.test.ts`) classifies a terminal run from its recorded receipt (`guard`, state) and convergence monitor samples — `cancelled`, `guard`, `diverged` (last accepted and first failed step), `stagnated`, `failed-without-monitor`, `uncertain` — never from the exit code. It lists restart labels and proposes a retry as a settings diff (halved `timeStep`, more `maxIteration`, `lineSearch`) and/or `continueFrom` the latest restart; nothing is written or enqueued and the original run is unchanged. `app__run_diagnose` (read) exposes it. `app__queue_derived_retry_preview` (read-class preview like the other plan previews) builds a NEW study over the same mesh with the proposed (or an explicit) diff applied to its case settings — every path must already exist, prototype keys are refused — and shows old → new in the summary; enqueue and start stay separate confirmations. Home's **Diagnose** and **Derived retry** buttons on a failed/cancelled run row call the two tools (`tools/e2e/solver-diagnosis.mjs`, in `npm run e2e`, drives them on a seeded diverged run with recorded monitor evidence — not a live solver divergence). The diagnosis `correlation` block relates the failed step's `nonlinearIteration` count to `maxIteration` and counts time-step cutbacks from sample times; the monitor records one sample per solve step, so per-iteration residual patterns (the nonlinear-iteration inspector's input) are not available and are said to be so.

**MPI verification, scheduler verification, accessibility acceptance, display scaling, remote clients, macOS signing, streamed desktop, update channels, container/GPU and Tauri probe wiring (3.14.0).** `workflows/analysisTools.ts` now registers all 82 read-class analysis tools (the ten new names are `app__run_mpi_verification_audit`, `app__run_scheduler_verification_audit`, `app__run_accessibility_acceptance_audit`, `app__run_display_scaling_acceptance`, `app__run_remote_client_acceptance`, `app__run_macos_signing_audit`, `app__run_streamed_desktop_acceptance`, `app__plan_update_channels`, `app__run_container_gpu_acceptance` and `app__run_tauri_feasibility_probe`); `toolPolicy.ts` adds their ten read rows (484 policy rows, 159 app-owned tools); `SYSTEM_PROMPT` names them; docs: `getting-started.md` **MPI verification, scheduler verification, accessibility acceptance, display scaling, remote clients, macOS signing, streamed desktop, update channels, container/GPU and Tauri probe** and `known-limitations.md`. Roadmap items closed and renumbered to 16.

**Fit levels follow the measurements.** On the optimized hook (22 236 triangles, meshio++ 18.1.0) the kernel defaults leave 94.7 % of the area faceted; `refineSegmentation` + `refineTolerance 0.002` leaves 41.9 % in ~3 min (deviation ~0.4 % of the diagonal); `featureAngle`/`minPatchCells`/`segmentMethod: "primitive"` do not help; `freeformMode` (`adaptive`/`network`/`auto`) is 8–12× slower on a 3 000-triangle copy with a larger deviation, did not finish `auto` in 45 minutes on the full skin, and `refineSegmentation` + `adaptive` exceeds the CAD kernel worker's 300 s watchdog. So the picks (mesh `pickStepFit`, CAD Fit to CAD…, mirrored in `cadHost.handleFitMeshToCad` through `cad/src/fitToCadLevels.ts`) offer only *defaults* and *refine* — defaults first — and the freeform modes stay MCP options. `tools/e2e/optimization-run.mjs` passes the refine options so the tutorial's CAD figure shows analytic faces; `KKSS_OPT_FIT_MODE` / `KKSS_MCP_TIMEOUT_MS` are its experiment knobs.

## Verified submodule integration (Tier 0)

KKSS development pins CAD 4.10.0 (`6f419e1c`), Mesh 6.12.0 (`0c19fb43`) and
Problemtypes (`21f29398`). Vectorized CFD uses the generated Python driver and requires a matching Kratos solver installation. Keep MPI off for both backends. Stage Problemtypes over Mesh before installing
the host dependencies. The MCP policy covers 578 tools (155 CAD,
85 Mesh, 4 MCP, 209 app, 113 Kratos and 12 PDF). Send
`setUpAxis` before the first mesh frame. CAD rotates display geometry and
Mesh rotates cameras, so linked poses must transform both position and up.
Exercise both bundled servers with `node tools/tutorials/cadHandoff.mjs`.
The opt-in Electron checks are in `tools/e2e/{project-materials,mesh-submodule-features,viewer-workflow,plot-budget}.mjs`.

Mesh 6.12.0 (`3ad27e82`) bundles FlowGraph 1.1.0. Its provider forwards companion exports, preflight and notices through the existing KKSS mesh host.

**Cracked parts.** `crackedPart.ts` owns `app__study_cracked_copy` (copies of a study with `insertCrack` in the mesh, one per element size; the solver goes from automatic to AMGCL) and `app__study_crack_set`. `Study.crack` (part, toughness) is not fingerprinted. `readCrack` calls `mesh__mesh_crack_intensity` once per result at review time, taking stiffness and face pressure from the case; `crackInputs` refuses what the method does not cover before anything is meshed. The verdict joins `review.verdicts` and stays `not-assessed` without a user-given toughness. A mesh op that cannot act answers with `noop` and a message, not an error: check it. Live check: `test/tier4CrackedPart.test.ts`.

**CAD 4.10.0 (`a54019e3`) and mesh 6.11.0 (`4bf2d4b1`) on kkss.dev.** CAD surface diagnosis and repair run on the compute worker. The new repair output must be a new STL. Policy now covers 150 CAD + 82 mesh + 4 MCP + 207 app + 113 Kratos + 12 PDF = 568 tools. Both locks resolve meshio++ 23.0.0. Keep existing CSS repairs and artifact staging. The command finder uses the submodules' own ribbon catalogues. Verify navigation without dispatch in both viewers with `--command-finder-only`.

CAD v3.0.0 (`2efd1eb`) and mesh v4.0.7 plus its UI redesign through `kkss.dev`
(`55cf1ca`, also the `redesign` branch) are the integrated baseline. Later
workflow changes on the designated branches are recorded below. The recurring
release-bump checklist lives in `doc/guide/development.md` under **Submodule
release maintenance**; repeat it for every bump, including live MCP tool
discovery (current sets: 141 CAD + 76 mesh + 4 aggregation + 113 kratos + 12
pdf, plus 162 app-owned tools, 508 policy rows) and the 3.18.0 notes below.

**Mesh `f15bbdb1` (meshio++ 23.0.0).** The staged tree is 23.0.0 with the same eight files and format counts. `mesh_derive` gains `delaunay3d` and the operations gain surface adaptation, inside existing tools, so no policy row changes. Rank hot spots takes several finer meshes. CAD still declares `^21.3.0`, so the two MCP runtime tests are the gate.

**CAD `a89e21e` and Mesh `edcdfb60` (meshio++ 22.0.0).** The Variables panel’s range button (`variableRangeRequest`) is answered by `runVariableRange` in `services/cadVariableSweep.ts` over cad’s pure `variableRange.ts`. The later merges add `mesh__mesh_flow_scorecard` (`read`; 566 policy rows: 148 CAD + 82 mesh), a `preserve: total` choice on field transfer, concrete and soil fields in the Field panel, beam sections from the handoff table, a physical-time column on series probes, and CAD section hatch patterns, a read-only `solve_sketch analyze` mode and a mesher warning for unresolved Part volumes. None needs host code. CAD adds keep-solid/keep-empty Part roles, extrude both ways with an optional taper, Pattern at Points and the wall-layer fit check; the host answers its `wallFitRequest` through `cadWallFit.ts`; ISO 286 fit classes (`check_tolerance`, `pin_annotation`) and `import_variables` (write, scoped to `path`) need no host code. `feature_sizes`, `find_waterline` and `find_variable_range` and `check_hex_readiness` are `read` rows (565 policy rows: 148 CAD; `check_sketch` is `read`, and multi-edge `sweep` needs no host code). The `patternPath` op needs no host code. PDF drawing sheets are one more row in `drawingSheetFormatChoices`. Mesh adds repair, remote force, cylinder loads, hot spots, `mesh_free_motions` (write, scoped to `path`/`outputPath`; 560 policy rows: 143 CAD + 81 mesh + 4 mcp + 207 app + 113 kratos + 12 pdf), factor sliders in load combinations and a side-by-side topology cut view. CAD still declares meshio++ `^21.3.0` while the staged tree is mesh's 22.0.0, so both runtime tests are the gate.

**Shorter ribbons (CAD-Preview#246, VSCode-MDPA-Preview#286).** Each ribbon section shows its everyday commands and lists the rest behind its name, with pins instead of stars. While the ribbon is shown the floating toolbar is gone and its menu parts live in the section lists.

- **Settings:** `cadPreview.ribbonCommands` and `kratos.preview.ribbonCommands` (`essential`/`full`, store keys `cadRibbonCommands`/`meshRibbonCommands`, both `nextOpen`) are ordinary mapped rows, unlike the two Ribbon rows. `sendViewerDefaults()` posts the CAD one and `applyRibbon()` writes `data-ribbon-commands="full"` on the mesh page.
- **Scripts must not click `#toolbar` or a menu by selector.** With the ribbon on those controls are hidden or moved. Use `meshCommand(page, action)` and `cadCommand(page, id)` from `tools/viewerCommands.mjs`, which run a command from the bar, a section's list, a menu or the toolbar, wherever it is.
- Both viewers take `ribbonTools`, `panelNavigation`, `menuFolds` and `navigationCube` from `kkss-common`. A unit test here checks that they all pin one version.

**CAD 4.10.x (`6e7c394`) and Mesh 6.10.0 (`7bdc0b5d`) integrated.** Shorter ribbons with a "Ribbon Commands" setting per viewer (`cadPreview.ribbonCommands` seeded with the other viewer defaults, mesh through `data-ribbon-commands` on the page); both viewers draw secondary buttons with `--vscode-button-secondaryBorder`, defined in `vscode-vars.css`.

**Mesh `98dac893` (field calculator units, topology densities).** The calculator takes optional `units` (`mesh/src/parser/fieldCalcUnits.ts`) and `mesh__mesh_formula_preview` (read) runs the same check: 556 policy rows. Kratos 10.4.3 names every model part's optimisation VTU after the root, so the case generator writes the primal solution to `Optimization_Solution/`, apart from the design fields. No host change.

**CAD 4.9.x (`8c0338d`) and Mesh 6.9.x (`31bcad20`, VTK-wasm 9.7.20261220) integrated.** meshio++ stays 21.3.0 (counts 80/65, 114/74 suffixes, 139 associations with `.foamcloud`; `tools/format-registry.mjs` now also reads `IN_FILE_TIMELINE_EXTENSIONS`). New setting `cadPreview.parallelJobs` (0–4, store key `cadParallelJobs`): the interactive host does not use kernel lanes (its sweep runs on its own compute worker, so `cadMeshSweep.ts` passes a placeholder `Pipeline`), the value is the env twin `CAD_PREVIEW_PARALLEL_JOBS` for the assistant's cad child (`cadParallelJobsEnv`). `variableSweepRequest/Cancel` is ported (loop in `services/cadVariableSweep.ts`, cancellation set cleared in `disposeSession`); drawing-sheet `detailViews` stay MCP-only. Staged: `compute-worker.js` (cad's `computePool`, beside `out/main.js` and in `out/cad-runtime/dist/`), `streamlineSeedWorker.js` and `seriesStepWorker.js` (mesh pools, beside `out/main.js`) — all preflighted. A `.foamcloud` marker routes to mesh (not routed by cad) but has no cloud-staging companion rule: its `lagrangian/<time>/<cloud>` tree is deeper than `MAX_TREE_DEPTH`. Policy adds four read rows (`cad__sweep_variables`, `mesh__mesh_mass_properties`, `mesh__mesh_geodesic_path`, `mesh__mesh_critical_points`): **514 rows = 142 CAD + 79 mesh + 4 mcp + 164 app + 113 kratos + 12 pdf**. The GeoMechanics problemtype (24th built-in) needs `KratosGeoMechanicsApplication==10.4.3` in `docker/kratos/requirements.in` + lock, the Dockerfile import check and `check-licenses.py`.

**CAD 4.5.0–4.8.0 (`d38c6634`, v4.8.0) and Mesh 6.8.0–6.9.0 (`aecd041c`, v6.9.0-6, reproducible mdpa-core WASM) integrated in KKSS 3.18.0.** Both submodules now declare `@meshioplusplus/wasm ^21.3.0` (the staged tree stays 21.3.0; eight staged files and format counts 80/65 readable/writable, 114/74 suffixes, 138 associations unchanged). New setting: `cadPreview.frameProfileLibraryPaths` (string list, default `[]`, mapped to `cadFrameProfileLibraryPaths`), read when a viewer opens to merge caller frame-profile JSON libraries over the bundled starters. Policy adds six CAD rows (`cad__list_frame_profiles` read; writes `cad__cut_to_symmetry_half`, `cad__frame_cut_list`, `cad__import_dxf`, `cad__shrinkwrap_mesh`, `cad__sketch_dimension`, all scoped in `toolPaths.ts`): **505 rows = 141 CAD + 76 mesh + 4 mcp + 159 app + 113 kratos + 12 pdf**.

- **CAD host port (cad 4.5–4.8).** `cadHost.ts` ports `frameProfiles` on ready (configured paths resolved against the model folder, later files win, unreadable/empty warn and are skipped), `sketchCreateRequest` (click-to-place ops + inferred constraints, solve, persist together), `sketchUnderlayRequest` (session-only PNG/JPEG/WebP/SVG picker payload, 10 MB cap), `sketchDimensionRequest` (document variable + `expr`-bound constraint, only a clean non-skipped solve writes variable+constraint+ops) and forwards `sketchSolveRequest.drag` plus evaluated document variable values. `sketchState` carries `canDraw` for B-rep documents. `runHandleBRep` re-bases `midSurfaceFacts` by `bakedThrough`, posts them on the geometry message and returns the latest tail fact; `runAutoCreateMidSurfaceParts` creates one `thicknessMm` Part per distinct thickness only into an empty Parts sidecar (the mid-surface op must be the last replayed tail op). New `Part` fields `thicknessMm`/`symmetryFraction`, handoff `sections`/`symmetryFraction`, placement-aware XCAF reads and deterministic named-Part STEP colours ride cad's own parsers/protocol imports. Upstream adds six MCP tools (`list_frame_profiles`, `cut_to_symmetry_half`, `frame_cut_list`, `import_dxf`, `shrinkwrap_mesh`, `sketch_dimension`), scan-cleanup Mesh Ops (`filterPoints`/`subsamplePoints`/`denoiseSurface`, plus `repair`/`smoothField`/`extractSkeleton`/`deformFfd`/`deformRbf`), mesh-format `show_preview`, expanded sketch constraints, CAD `cad-core` WASM kernels and the English/Spanish webview string catalogue.
- **Mesh 6.8–6.9 needs no host, shim, settings or markup code.** The release ports many parser/analysis kernels into `crates/mdpa-core` (with TypeScript oracles/fallbacks and parity tests) and makes the WASM streaming parser wait for the read stream to close before rejecting on abort/error (Windows early-preview cancellation fixes). The committed node and web `mdpa_core_bg.wasm` binaries were regenerated with Rust 1.100.1, the official wasm-bindgen 0.2.130 Linux x64 musl CLI and `RUSTFLAGS=--remap-path-prefix=${CARGO_HOME}=cargo` so CI's `verify-wasm.sh` rebuild matches (the release commits had embedded local cargo paths and had been produced with a different local wasm-bindgen build). Staged paths are unchanged; both MCP runtime parity tests remain the gate. `doc/guide/getting-started.md`, `roadmap.md`'s language item and `development.md` note the partial CAD localization progress.
- **Verified:** typecheck; full build with the refreshed staged trees; full unit suite (2642 passed, 11 skipped); `check:packaging`, `check-wasm`, `docs:build`, `smoke` and both staged CAD/mesh MCP runtime tests; MCP probes through the staged CAD server exercised `list_frame_profiles`, `import_dxf`, `cut_to_symmetry_half`, `sketch_dimension` and `shrinkwrap_mesh` on temporary fixtures. `cad-submodule-features` passes with the X11 session env; on this desktop Wayland session the e2e run hit a clipboard/tab-replacement app close and `output-panel` timed out at terminal scrollback replay after panel reload (neither path touched by this bump).

**CAD 4.2.0–4.4.0 (`f9f4148`, v4.4.0) and Mesh 6.5.0–6.7.0 (`eb6ca38c`, v6.7.0 merge + reproducible mdpa-core WASM) integrated in KKSS 3.15.0.** meshio++ moves to **21.3.0** (staged by mesh's bundle; the bindings/reader/writer keys are unchanged — 80/65 readable/writable identifiers, 114/74 suffixes, 138 associations; eight staged WASM files unchanged) while cad 4.4.0 still declares `^21.2.0`, reopening the pin skew: the staged tree wins at runtime and both `cadMcpRuntime`/`meshMcpRuntime` tests remain the gate. New settings: `cadPreview.detailEdgeAreaRatio` (default 0.01, mapped to cad's registry key; 0 disables Hide detail edges classification) and `kratos.run.launchMode` (`output` default / `terminal`, mapped to `kratos.run.launchMode`, no longer `NOT_APPLICABLE`); `kratos.preview.autoSave` remains deliberately not applicable (KKSS has no auto-save loop).

- **CAD host port (cad 4.2–4.4) and the new things it reaches.** `cadBRepCache.ts` accepts and `cadHost.ts` passes `detailEdgeAreaRatio` to both the main B-rep load and op previews. `namedPoses`/`joints` hydrate with Parts at `ready` and post on Part sidecar writes (preserving both through `cadSidecars.ts`'s `readPartsFile`/`writeParts` wrappers over cad's `parsePartsFile`/`serializePartsFile`); `sketchState` also carries `curves` for trim/extend; `sketchTrimExtendRequest`, `recommendedSizeRequest`, `sizeMapFileRequest`, `rebuildBrepButtonClicked`, `interfacesRequest` and `smallFeaturesRequest` are ported message-for-message against `provider.ts`; `viewerDefaults` includes `uiLocale`; the recorded turntable flow takes the kind (`turntable`/`explode`/`configuration-sweep`) for its title, slug and default filename. `cadCompute.worker.ts` spreads `brepRefit`, `interfaceDetection` and `smallFeatureHost`; `cadComputeClient.ts` binds `rebuildBrepFromSurface`, `findInterfaces`, `findSmallFeatures` and `readSizeFieldSamples`. `esbuild.mjs` preflights and stages cad 4.4's `dist/fonts/Barlow-Regular.ttf` + `OFL.txt` to `out/cad-runtime/dist/fonts/` (the kernel worker + MCP child's `add_text`/OpenSCAD `text()` render). Policy adds twelve CAD rows (`check_pose_sweep`, `find_interfaces`, `find_small_features`, `show_preview`, `recommended_mesh_size` read; `rebuild_brep_from_surface` write; Parts/sketch writes `add_text`, `delete_joint`, `delete_named_pose`, `set_joint`, `set_named_pose`, `trim_extend_sketch`, scoped in `toolPaths.ts`). Upstream capabilities: host-side Three.js loaders make Collada/AMF/USD/VRML/FBX comparable while only 3MF stays display-only; VRML export for B-reps; Hide detail edges; recommended/acoustic/physics size presets, `recommended_mesh_size`, curvature elements, structured grading, narrow-region sizing, Size map pick; 3D `add_text` (OFL Barlow font, bundled OpenSCAD WASM); sketch trim/extend, arc/circle constraints, plane-local solves and solver drag; named poses and checking-only revolute/slider joints with `set_*`/`delete_*`, `check_pose_sweep` (single-parse batch kernel) and Parts-panel pose/joint preview pickers; `rebuild_brep_from_surface`, `find_interfaces`, `find_small_features`; `show_preview` MCP App inline WebGL page (2 MB / 200 000-triangle ceiling falls back to `render_snapshot` PNGs); explode/configuration-sweep recordings; manifest recommended-size handoff reader; cad localization/UI strings remain mostly English (host quick-picks and notifications now route through `vscode.l10n.t`; webview panels stay English; the app still ships en/es).
- **Mesh 6.5–6.7 host side needs almost no code.** `mesh__companion_mesh_convert`/`mesh__companion_export_dataset` (write) and `mesh__companion_compare_prediction` (read) are added to the policy (76 mesh tools; 499 rows total). The bundled mesh viewer gains early/block-wise LOD preview for large MDPA files, shared canonical UI recipes/keyframes, resample plot transforms and legacy-evidence run binding, native polyhedral exterior-boundary plotting, persistent plot-cache directory shortcut, local accessibility names and staged-provider/packaged hot-exit checks entirely inside the submodule bundle/providers; `meshBody()` needs no edit (no `webviewChrome.ts` change). The `kratos.pythonCompanionPath` row and `mesh_capabilities.pythonCompanion` remain; nothing is installed or automatically invoked.
- **Design layer closed (roadmap *One design layer*).** `design/ui-tokens.json`, `design/ui-recipes.json` and `scripts/ui-tokens.mjs` are copied from cad and already matched mesh's canonical files; `app/renderer/theme/kkss-ui.css` now renders its token and all-eleven-recipe blocks from them via `npm run ui:tokens`, with KKSS-only tokens/aliases preserved around the markers and `test/styleTokens.test.ts` pinning verbatim equality across `design/`, `cad/design/` and `mesh/design/` plus generator drift failures. `app/renderer/theme/vscode-vars.css` gained the two `--vscode-*` variables cad 4.2–4.4 consumes (checked by the theme guard).
- **Stable Part identity and region carry-over closed (roadmap *Region references survive geometry and mesh changes — CAD half*).** See the region-reference invariant above and the details below; `app/main/services/partIdentity.ts` is a small KKSS-side identity matcher because `cad/src/partsDiff.ts` contains NUL bytes and must not be imported by parent glue. `IntentPart.id`/`formerNames`, `SimulationIntent.deletedParts`, `carryIntentIdentities`, `intentHistoryEvents`, `partEvents`, `possibleRenameBasis`/`partId`/`deletedPart`, auxiliary references (monitors/quantities/view layers/sweeps/queued states), non-MDPA listings (handoff manifest or `mesh__mesh_info`), pre-export `regionCarryOver` prediction with summary note, and the interactive delete guard (`CadHostHooks.confirmPartRemoval`, `referencedPartsForSource`) ship; `attachMesh`/`persistTerminalQueueRuns` carry identities forward. Tests: `simulationIntent.test.ts`, `regionReferences.test.ts` and the new end-to-end cases in `workflows.test.ts`.
- **Terminal launch mode closed (roadmap submodule-features item).** `TerminalService.openHostTerminal/writeSession/disposeHostTerminal` create a shell-backed embedder terminal with title, cwd and an overlay over `externalProcessEnv(process.env)`; `vscodeShim.ts` now implements `window.createTerminal` (string name or `{name,cwd,env}` normalized, throwing when no hook is configured), and `index.ts`'s `createTerminal` hook shows the bottom panel's Terminal tab via `OutputPanel.showTerminal()` (refusing past `MAX_TERMINALS` with the limit named), sends text and disposes with the session. `kratos.run.launchMode` is a registry row (`output`/`terminal`, applies next run) mapped to the submodule's setting; the generated driver still writes its sidecar and stop sentinel, so terminal runs show progress/convergence/Stop and a hand-started run in the same terminal is adopted as a manual run. `kratos.preview.autoSave` remains deliberately not applicable in `NOT_APPLICABLE`.
- **Two-way thermo-mechanical verification closed.** mesh 6.4's real-solver acceptance (`verify-thermal.json`) verifies the shared-mesh generator: four-element steel bar free expansion αΔT = 1.2e-4 (max relative strain error 3.3e-8, near-zero stress 2.4e-7 Pa), clamped |σ| = EαΔT = 24 MPa with zero relative error, plain elastic law refused naming its missing `THERMAL_EXPANSION_COEFFICIENT`, clean two-way preflight and steady 300→400 K linear field to 9e-5 K with mean tip expansion 0.00068193 m against analytic 0.00068220 m (0.04%). `doc/guide/problemtypes.md` now distinguishes staggered feedback from sequential thermal loading and removes the stale "not yet verified" sentence; roadmap item removed.
- **Roadmap now has 13 items** (closed items removed: CAD-half region references, shared design layer, two-way thermo-mechanical studies; the submodule-features item narrowed to the 3MF triangle path with launchMode/autoSave notes). `CHANGELOG.md` 3.15.0 records this round; `doc/guide/configuration.md` regenerated from the settings registry (`UPDATE_DOCS_REFERENCE=1`).

**CAD 4.1.1 (`7ba73ce`, v4.1.1) and Mesh 6.2.0 (`2c110c0`, v6.2.0) on kkss.dev — meshio++ 21.1.0 → 21.2.0 — needed no host, protocol, policy or markup change.** Both releases are dependency/build-only: meshio++ 21.2.0 is a runtime-only perf/memory bump (typings, JS wrapper, notices and format lists unchanged — read 100 / write 98, same staged filenames, FULL wasm 44,319,460 → 44,358,792 bytes) and both submodules now declare `^21.2.0`; cad 4.1.1 adds CI-side cad-core rebuild verification (committed `src/wasm/` bytes unchanged) and dev-dependency security bumps; mesh 6.2.0 compiles its Rust core in release CI and makes `esbuild.js` fail on a missing `mdpa-core` output (the committed files are present). KKSS side: `npm run submodules:install` (pulls 21.2.0 into both), `npm run build` re-stages `out/meshio/` at 21.2.0 (eight files + notices), AGENTS/development pin prose updated; routing counts (80/65 readable/writable, 114/74 suffixes, 138 associations), policy rows (400) and screenshots unchanged. Verified: typecheck, `check:packaging`, settings-registry/tool-policy/webview-pages and both staged-runtime MCP tests, full unit suite (2231 passed), `node tools/check-wasm.mjs`, smoke, `docs:build`.

**CAD 4.1.0 (`55fa0ea`) and Mesh 6.1.0 (`759f871`) on kkss.dev.** Manifold 4 uses the existing runtime locations. The mesh viewer supplies isovalue shape history and constraint inspection through its existing fragments. Keep the shared-mesh `thermoMechanical` case in the chooser and the assistant guidance. The three Rust cores still reproduce with Rust 1.100.1. Retain the mesh CSS repair for `.pt-flash`.

**The mesh 6.0.0 → 6.1.0 follow-up (cad stays 4.0.0) needed only the renderer-default flip.** mesh 6.1.0 (8525676) makes VTK-wasm the default renderer (VTK-wasm 9.7.20261206 re-pin; `vtkwasm:fetch` + `vtkwasm:prepare` + `npm run package --prefix mesh-host` refresh the staged tree, which the parent build then mirrors as before) and fixes quadratic mid-edge NaN parity between the TS oracle and the WASM kernel. No webview-markup, shim, host or MCP-tool change (33 files, renderer + docs only). KKSS side: the `kratos.preview.renderer` registry row follows upstream (default `vtkwasm`, enum order and labels, description), `test/rendererPage.test.ts`'s unset-setting expectation follows `DEFAULT_RENDERER`, and the smoke/renderer-probe menu-default assertions read "VTK-wasm (default)". Verified: typecheck, settings-registry + rendererPage + mesh-MCP-runtime tests, app build, smoke.

**Two kkss.dev fixes the shake-table tutorial needed (mesh 9dcb4ef + 10315a6).** (1) MDPA nodal vectors are written per-component (`POINT_LOAD_X/Y/Z`): Kratos 10.4.x segfaults in `ReadNodalVectorialVariableData` on the tuple form, in both writers; both parsers fold complete component groups back. (2) Modal harmonic composition: the strategy reads eigenmodes from the shared model part and damping from material Properties, compares `λ − TIME²`, and mass-normalized modes are assumed — generated modal cases now auto-compose a mass-normalized eigen pre-stage (≥20 eigenvalues) on the shared part, map the sweep to TIME = ω = 2πf, load every node's lumped mass (support-only loads give Φᵀf = 0), and carry Rayleigh/system damping into the materials file via the new `materialProperties` hook. Measured on the pinned runtime (`shake-table` tutorial): peak within one sweep step of the excited mode, amplification 22.7 vs 1/(2ζ) = 25 at ζ = 2 %, low-frequency response 0.4 % from static. The frequency-response reader still expects real/imaginary pairs (modal output packs amplitude+phase into DISPLACEMENT/REACTION).

**The potential-flow 3D wake is generation-correct but lift-broken on the pinned solver (mesh `ecf4036`).** `potentialFlow`'s `wake3d`/`wakeUpper`/`wakeLower`/`wakeRoot`/`wakeTip` assignments feed a `postProcess` that injects `define_wake` + `Define3DWakeOperation` parameters into the far-field process; the shed surface is offset epsilon below the trailing-edge plane (`wake_translation_direction: [0,0,-0.0001]`) because without it the distance calculator marks below-TE elements WAKE instead of KUTTA (0 kutta elements measured; 42 with the offset on the 11k-node probe mesh). Verified end-to-end on that mesh: marks, skin parts and element freestream values all survive solver initialization, yet CL stays ≈0 at any α on Kratos 10.4.3 — the solver's own wake-condition checker reports violations on most shed/STL wake elements (its hand-made conforming test mesh fulfils; upstream tests assert marking only). Do not debug this from the generation side again: the remaining routes are a conforming wake surface in the CAD mesh or an upstream assembly fix (roadmap item *Finite wing lift against lifting-line theory*). The conforming route is confirmed capable — upstream's own conforming mesh at α = 0.35 rad solves with **zero** wake-condition violations and a TE potential jump of +10.6/+10.2 across the span ends — but cad cannot produce such a mesh today: there is no free-face edit op, and volume-conforming needs Gmsh `embed`, which cad's `gmshEmbed` deliberately avoids for points/lines (measured quality damage, ill-shaped tets in 3D). Building it is a cad feature (free wake face + embed in the 3D mesher + Part plumbing), not a bump-sized change. **Prototype update:** the conforming geometry itself needs no cad feature — two half-fluids from rotated wedge-box intersects (wake plane offset 5–10 mm below the TE line; tetgen PLC-fails at 0 offset and at 125 mm, cad export stack-overflows at 175 mm, 250 mm works) export with 100% wake-face conformity and zero wake-condition violations under the mesh-face STL, yet lift still does not materialize (TE jump ≈ −0.39 at α = +0.1 vs lifting-line Γ₀ −1.30, ≈0.00 at α = 0 despite camber; Cp recovery through wake elements reads ≈0 — use Kratos's `ComputeLiftProcess` when this unblocks). Generation-time STL extraction would also need the MdpaModel in GenContext, which hooks do not receive today. Side findings worth keeping: `cad__export_mesh` stack-overflows at 200 mm sizing on the wing-in-box geometry (250 mm exports 11,394 nodes), and tet-gradient Cp extraction must solve with edge vectors as ROWS (`A g = Δφ`, not `Aᵀ`).

**The cad 4.0.0 → 4.1.0 follow-up (mesh stays at its local `ecf4036`) needed no host, protocol or policy change.** The diff is webview-only (extrude parameter-handle drag with proxy preview in `viewer.ts`/`handleDrag.ts`; an instancing prototype confined to `scripts/`) plus cad aligning its meshio++ pin to `^21.1.0` — the two-submodule skew is closed (both declare 21.1.0), with the staged-runtime parity tests still the gate. No new MCP tool, setting or theme variable; the generated CAD page is unchanged (no `viewerDom` diff) and the handle is transient (shown while an extrude form is being dragged), so no screenshot impact was expected. Verified: cad build (`esbuild` + typecheck), parent `build:app` + theme guard, `cadMcpRuntime`/`webviewPages`/`cadKernelStatus`/`settingsRegistry` tests and cad's own `handleDrag` suite.

**The cad 3.47.0 → 4.0.0 + mesh 5.45.0 → 6.0.0 jump (constrained sketches on PlaneGCS, curvature/symmetry/sheet-metal/flow-volume panels, STEP PMI facts and layer-Parts, NACA/wing/wake builders, kernel-memory ceiling; modal mass, harmonic frequency response, adaptive remeshing, meshio companion probe; KKSS 2.45.0) needed one staged tree, one licence allow-list addition, a full CAD host port, two settings and twelve policy rows. mesh needed no host, shim or markup code, and the `.pt-flash` CSS defect is still present in 6.0.0 (`tools/lib/cssRepair.mjs` stays).**

- **planegcs is staged like MMG, and both workers find the one tree.** `cad/dist/planegcs/` (glue + `planegcs.wasm`) lands in `out/planegcs/`, with the LGPL-2.0-or-later `LICENSE` copied from `cad/node_modules/@salusoft89/planegcs/`; esbuild preflights both. cad's `runtimePackage.ts` tries an installed package first, then `<bundle dir>/planegcs`, then two levels up — so `cadCompute.worker.js` (from `out/`) and `out/cad-runtime/dist/kernel-worker.js` (MCP) converge on the same tree, the MMG/Meshio shape. `tools/check-licenses.mjs` admits `LGPL-2.0-or-later` (AGPL-compatible) and checks the staged notice. There is no KKSS-side shim: `sketchSolver.ts` resolves it upstream.
- **CAD host port, message-for-message.** `contextLost` logs; `sketchSolveRequest` (a clean solve writes the solved numbers into the ops + edits sidecar, `postEdits` replays, conflicts are named and numbers unchanged); `curvatureRequest`, `sheetRequest`, `symmetryRequest` (B-rep only, refused by name); `flowVolumeExtract` (save dialog, NEW STEP + role-set Parts sidecar, source-name check); `recordTurntable`. Sketch constraints thread exactly like configurations: `currentSketchConstraints` hydrated at `ready` and at the save-settle re-read, reset in `disposeSession`, the last report cleared on `editsChanged`, and passed at every `writeEdits` call site (autosave, flush, watermark commit, sketch solve, preprocess import) — the recovery callback still omits it, so an interrupted-save recovery keeps what is on disk. Every `postEdits` also posts `sketchState`. `handleBRep` now returns `{csgColors, stepLayerFacts}`: for an unedited STEP it posts the display-only `stepPmi` list (empty clears once ops replay) and returns the layer/material facts, which `loadModel` chains into `autoCreateStepLayerParts` under the `color()` guards (edit-free tail, empty Parts sidecar checked on disk). `meshingResult` forwards the crinkle-cut `tetIndices`/`tetQualities`.
- **Worker/client.** `curvature`, `flowVolume`, `sheetMetal` and `sketchSolver` join the worker's spread modules; `computeSymmetry` arrives through the already-spread `massProperties`. `readStepLayerFacts`/`readStepPmiFacts` are **bound by hand** (`*ForBytes` entry points under the DocumentPipeline keys, collision-guarded), exactly like `readStepFaceColours` — their modules export oc-level twins. `cadComputeClient` binds all seven; `kernelActivity.ts` already keys them (`solveSketch` is kernel-free), so `cadKernelStatus` needs no alias.
- **Settings and their env twins.** `cadPreview.kernelMemoryLimitPercent` (number 0–90, `cadKernelMemoryLimitPercent`) and `kratos.pythonCompanionPath` (`meshPythonCompanionPath`) are registry rows. The assistant's cad/mesh children cannot read the registry, so `McpHub` passes `toolServerSettings` (`services/settings/toolServers.ts`, the `kratosEnv.ts` split) into `buildServerSpecs`, whose `resolveEnv` maps them to `CAD_PREVIEW_KERNEL_MEMORY_LIMIT_MB` (percent-of-RAM → MB, upstream's own arithmetic, in pure `chat/toolServerEnv.ts`) and `MDPA_PYTHON_COMPANION` at every (re)connect.
- **Policy: 123 CAD + 73 mesh + 4 mcp + 58 app + 113 kratos + 12 pdf = 383.** Reads: `cad__check_curvature`, `cad__find_symmetry`, `cad__inspect_step_pmi`. Writes scoped to `path`: `cad__solve_sketch` (a write because a clean solve persists into the edits sidecar — not an outputPath write), `cad__naca_section`, `cad__wing_from_sections`, `cad__create_wake_region`. Writes scoped to `path`/`outputPath`: `cad__extract_flow_volume`, `cad__unfold_sheet_metal`, `mesh__case_modes`, `mesh__mesh_frequency_response`, and `mesh__mesh_adapt` (plus `sizeMapPath`).
- **Verified:** typecheck; `test/cadMcpRuntime.test.ts` calls `check_curvature`/`find_symmetry`/`inspect_step_pmi` and a real `solve_sketch` write-back (end `[3,0,0] → [5,0,0]`) through the staged kernel worker — the pin that `out/planegcs` resolves there; `test/meshMcpRuntime.test.ts` calls `mesh_adapt`, `case_modes` (unnormalised shape → reason, no invented mass) and `mesh_frequency_response` through the staged mesh server; theme guard, license gate and packaging check pass.

**Ribbon settings (cad `cadPreview.ribbon`, mesh `kratos.preview.ribbon`).** Both submodules default theirs OFF upstream (cad flipped to off in 3.46.0) while KKSS wants them ON, and `settingsRegistry.test.ts` requires mapped defaults to agree, so both are in `NOT_APPLICABLE` and KKSS owns each default through its own unmapped row (`meshViewer.ribbon` → `meshRibbon`, `cadPreview.ribbon` → `cadRibbon`, both default true); `rendererPage.ts`'s `applyRibbon` writes `data-ribbon="1"` into the generated mesh page per load, `CadHost.sendViewerDefaults()` carries the CAD one from the literal store key (no `vscode` mapping, so `CAD_DEFAULT_KEYS.ribbon` is the string `"cadRibbon"`), and `tools/webviewMarkup.ts` `meshBody()` mirrors `RIBBON_HTML` (between the menubar and `#main`). Both need the submodule bumps (the registry test fails on a missing contributed property until the gitlinks move).

**The cad 3.46.0 → 3.47.0 + mesh 5.44.0 → 5.45.0 jump (meshio++ 21.0.1 → 21.1.0, the Rust/WASM compute cores, sampled B-rep self-intersection, STEP face colours, run guards, sliver collapse, applyDisplacement, strain gauge, Medit `.sol`; KKSS 2.44.0 candidates) needed staging, one CSP change, two CAD host ports, five settings, one router test change and one Rust consumer — no new tool names (355 policy rows unchanged).**

- **Both Rust cores are staged, optional upstream and always shipped here.** `cad/dist/cad-core/` lands in `out/cad-core/` (compute worker `__dirname`), `out/cad-runtime/dist/cad-core/` (kernel worker + MCP) and, `.wasm` only, `out/renderer/dist/cad-core/` (the viewer derives `../dist/cad-core/cad_core_bg.wasm` from its script URL — the Draco/Manifold shape). mesh's webview `mdpa_core_bg.wasm` (`mesh-host/media/mdpa-core/`) lands in `out/renderer/mesh/mdpa-core/` and `out/media/mdpa-core/`; the glue is bundled into `webview.js`. Preflight entries make a missing tree a build failure here (upstream falls back silently); `test/stagedRustCores.test.ts` pins every landing place.
- **The mesh CSP changed, and the rewrite moved with it.** mesh 5.45.0's `buildCsp` carries `'wasm-unsafe-eval'` for every renderer, so `tools/webviewMarkup.ts`'s `MESH_CSP` does too and `rendererPage.ts`'s `applyRenderer` no longer touches the CSP (it would double the token); `applyMdpaCore` adds `data-mdpa-core-base="./mdpa-core"` per load when the binary is staged. The CAD page already allowed wasm and `connect-src kkss:`. Never `'unsafe-eval'`.
- **CAD host ports.** `brepHealthRequest` forwards `selfIntersection === true`; `loadModel`'s B-rep path posts `faceColours`. STEP colours, PMI, layers and the deferred assembly tree were all switched off or limited to one read per session because `tools/e2e/cad-save.mjs` and `cad-submodule-features.mjs` died in CI on a later read. CAD-Preview freed the XCAF application twice (fixed in `newXcafDocument`), which damaged the kernel's memory on every such read; the limits are gone. If one of these scenarios dies again, look for a new place that deletes an application. `readStepFaceColours` is **bound by hand** in `cadCompute.worker.ts`: `xcafColours` also exports an oc-level function of that name, so the module is deliberately not spread. Live-verified with `tools/e2e/cad-brep-health.mjs` and the staged-server `check_brep_health` assertions in `test/cadMcpRuntime.test.ts`.
- **Live sketches.** `cadLiveSketches.ts` wires cad's `LiveSketches` for one open document. `CadHost.loadModel` goes through it, so a model is shown only after the sketches that depend on a variable or a model edge are solved. Everything that rebuilds the model with other values (sweep, range, tolerances, rules) asks `replayedWith`; do not call `resolveEditOps` for that, because the sketches would stay behind. `*Request` and `export*` messages wait for `idle()`. `postEdits({ followed })` carries the number of `editsChanged` messages seen, so numbers that are older than the last change of the window are ignored there. Live-verified with `tools/e2e/cad-live-sketch.mjs`.
- **Settings.** `cadPreview.showStepColors` plus the four `kratos.run.guard*` rows (`integer` in the upstream schema maps to a `number` row; `test/settingsRegistry.test.ts` accepts it). `RunManager` is shared and unchanged; guards and terminal-run adoption need no shim code.
- **Routing.** mesh now claims `.csg` (meshio++ 21.1.0 `openscad`, full artifact) plus `.sol`/`.solb`. `.csg` stays `occt` on the cad side, so the overlap rule lets the active mode win like `.step` (`router.test.ts`); `.scad` stays CAD-only. Counts are 80 readable / 65 writable (114 / 74 suffixes, 138 associations).
- **Rust/Wasm in KKSS workflows.** The mesh gitlink supplies `WasmModalMass` and `nearestGauss`. Keep both exports available when updating the submodule. Reuse the staged mesh core through `workflows/meshCounts.ts`. Run counts and large MDPA region listings share its streaming summary scanner. Region listings below 256 KiB use text directly. Preserve the service's revision checks, diagnostic fallback and Wasm fault retirement. Keep `mdpaCounts` and `listMdpaRegions` as text references and compare fixtures in `test/meshCounts.test.ts`. Run `npm run bench:wasm` for isolated timings and peak RSS. Ordinary builds use the committed `kkss_core.wasm`. After changing `crates/kkss-core`, run `npm run build:kkss-wasm` and commit the binary with its source. Keep the divergence fallback, restart boundaries, full review evidence and Home's Wasm-free plotting path in sync with `test/convergenceCore.test.ts`. `diagnosticsCore.crc32` uses Node's native `zlib.crc32` with the table loop kept as `crc32Table`. The same core carries the workflow numeric kernels dispatched through `workflows/kkssCore.ts` (`wake_kernel`, `fatigue_kernel`, `scalar_profile_kernel`, `interface_overlap_kernel`, `field_differences_kernel`, `closed_surface_kernel`, `mac_matrix_kernel`, `sensor_csv_kernel`, `rank_stats_kernel`, `manufactured_level_kernel`). `rank_stats_kernel` must stay bit-identical to `rankStatsTs`, and uncertainty sampling stays in TypeScript because `samplesDigest` is a reproducibility ID. Enable SIMD per function, never through build flags. Use `reserveInput` in `kkssCore.ts`, since `reserve` can detach an earlier memory view. Heavy pure analyses run in `workflows/analysisPool.ts`'s workers; keep `analysisTools.ts`'s `pooled()` list and `workflowAnalysis.worker.ts` in step, keep analyses that read main-process state (`childEnvAudit`) inline, and never retry a crashed worker's job inline. Every caller keeps a TypeScript `*Ts` oracle/fallback and `test/workflowWasmParity.test.ts` pins parity; `sensor_csv_kernel` is a fast path only and falls back to `parseSensorCsvTs` on unusual/invalid input so diagnostics stay TypeScript's. `tools/bench-wasm-worker.ts`/`tools/bench-wasm.mjs` add `workflow-wasm-parity` rows that compare compact numeric summaries and fail on divergence.
- **Prompt + docs:** `SYSTEM_PROMPT` gained one additive sentence block (self-intersection, collapseSlivers, applyDisplacement, strainGauge, monitorPair, meditSol, `.csg` in mesh, run guards, flow-through end time); `cad-mode.md`, `mesh-mode.md`, `file-formats.md`, `development.md` updated. Upstream CSS defect still present in 5.45.0: keep `tools/lib/cssRepair.mjs`.

**The cad 3.45.0 → 3.46.0 + mesh 5.43.0 → 5.44.0 jump (meshio++ 20.1.0 → 21.0.1, filled prism layers, rule-defined SubModelParts, headless `view_render`, shell/beam sections, contact authoring, multi-stage analyses, temporal values and field initials; KKSS 2.43.0) needed two registry/host seams, one policy row, one sidecar, one results-folder default, one staged media tree, format associations and a runtime application.**

- **Ribbon default flip:** cad 3.46.0 flipped `cadPreview.ribbon`'s default to `false` while KKSS keeps it ON — the `kratos.preview.ribbon` precedent. `cadPreview.ribbon` moves to `NOT_APPLICABLE`, loses its `vscode` mapping, and `CAD_DEFAULT_KEYS.ribbon` becomes the literal `"cadRibbon"` (`cadKey()` resolves through the mapping and would throw at module load). Store key unchanged, so no stored-value migration.
- **Mesh host seams:** `index.ts`'s `openLatestResults` defaults to mesh's vscode-free `lastStageOutputFolder(caseDir) ?? "vtk_output"` (multi-stage roadmap item 57: one `vtk_output_<stage>/` per stage, opening means the last stage). No other host or shim code: the new `kratos.mdpa.shellSections`/`localAxes` commands are `activate()`-only like the 3.45.0 trio, and rule re-derivation, contact pairs, stages, temporal values and field initials all ride existing tools (`case_write_state`/`case_generate`/`case_validate`/`problemtype_describe` response fields and `mesh_info` `ruleParts`).
- **Headless rendering:** `view_render` (write) renders a saved/inline/sidecar/template view to a PNG via headless Chromium, or answers `supported: false` with the reason. Its page loads `media/webview.js` + the two stylesheets through `findMediaDir` (walk-up from the server's directory), unreachable in KKSS's layout — so `esbuild.mjs` stages `out/media/` (the same three `mesh-host/media/` files; the style copy gets the same `cssRepair` pass), with a flatpak-probe entry. Deliberately unscoped in `toolPaths.ts` (`viewPath`/`workspaceDirs` are arbitrary paths, the `mesh_combine` precedent).
- **Policy: 114 CAD + 70 mesh + 4 mcp + 45 app + 110 kratos + 12 pdf = 355.** `mesh__view_render` write and unscoped.
- **Cloud:** `<stem>.kratosrules.json` joins `sidecarSuffixes.ts` + `cachePathCore.sidecarNamesFor`/`isSidecarOf` (the `.kratosview`/`.kratosmonitors` precedent) so rule sidecars survive Drive/Dropbox/OneDrive/ssh round-trips instead of silently degrading to frozen ids.
- **Formats:** meshio++ 21.0.0 adds 14 readable / 11 writable formats (79/65; 113/74 suffixes, 138 routed associations): ADCIRC, ANSYS Fluent, FreeSurfer, GIFTI, LAS, Nek5000, OpenVDB, Plot3D, PyFR, SELAFIN, UGRID NetCDF, parallel VTK XML; 3MF reads natively and joins the STEP/glTF active-mode overlap (`router.ts` unchanged; `.3mf` pinned in `router.test.ts`). `electron-builder.yml` gains 23 associations; format tables and counts updated.
- **Runtime:** `KratosContactStructuralMechanicsApplication==10.4.3` joins `docker/kratos/requirements.in` (+ regenerated hash lock), the Dockerfile import check, `check-licenses.py` and the tier-4 venv (RANS precedent) — guided contact solves need it at the solver.
- **Prompt + docs:** `chatService.ts` gains the 5.44 capability sentences (view_render, rule parts, contact, stages, temporal values, field initials, shell/beam/axes, MP4) and the CAD prism-fill note; `cad-mode.md`, `mesh-mode.md`, `file-formats.md`, `development.md` (21.0.1 pin, eight-file tree, `out/media/`, `NOT_APPLICABLE` ribbon, `cssRepair` 5.40–5.44 note) updated. Live multi-stage verification deferred (upstream ran fluid stages only) — recorded here, not run.
- **Upstream CSS defect still present in 5.44.0:** keep `tools/lib/cssRepair.mjs` and the 5.40–5.44 note in `development.md`.

**The cad 3.44.0 → 3.45.0 + mesh 5.42.0 → 5.43.0 jump (KKSS 2.42.0) needed two CAD host handlers, one setting, four policy rows, three theme variables and CAD Undo/Redo.**

- **CAD host:** `resolveSelectorRequest` and `selectEntitiesRequest` are ported over `replayTail(effectiveEdits(), bakedThrough)` (a bucket query's op is re-based by the watermark); `selectEntitiesBRep` is bound in `cadComputeClient.ts`; `viewerDefaults` carries `keymap` (registry row `cadKeymap`, `stringMap`, an empty value unbinds). The new Part, plane and view fields round-trip through cad's own sidecar parsers.
- **Mesh:** no host or shim code. The three new `kratos.mdpa.*` commands are registered only by mesh's `activate()`; the menu buttons act in the webview.
- **Undo/Redo:** `CadHost.dispatchHistory` posts the viewer's existing `undo`/`redo` messages. The viewer reports no history state, so the items stay enabled. The rest of the 3.45.0 embedder contracts (command catalogue, selection, focused panel, camera) and mesh's are not wired.
- **Policy: 114 CAD + 69 mesh + 4 mcp + 45 app + 110 kratos + 12 pdf = 354.** `select_entities` read; `mesh_section_resultant`/`mesh_linearize_stress` write and scoped; `mesh_combine` write and deliberately unscoped (nested source paths).
- **Theme:** `--vscode-charts-blue`, `--vscode-charts-red`, `--vscode-contrastActiveBorder`. `cssRepair.mjs` is still needed.

**The cad 3.43.0 → 3.44.0 + mesh 5.40.0 → 5.42.0 jump (Browser sketch rows and per-helper Origin eyes, Document-group tessellation row; per-case additional solver settings, Overridden condition badges, history-following dirty dot, Rust/WASM `mdpa-core`, formula name completion; KKSS 2.40.0) needed three host seams, one command route, one staged artifact, prompt text and docs — no new setting and no policy row.**

- **CAD host seam:** cad 3.44.0's Browser gives every unconsumed sketch/2D op its own row, keyed by the free face/edge ids that op produced. `CadHost` now destructures `sketchEntities` from the B-rep load, re-bases each `op` by `currentBakedThrough` exactly like `opOutcomes`/`opBuckets` (so a sketch keeps its row after a save bakes the prefix), and posts the list only when non-empty — the webview treats absent and empty alike. `sendViewerDefaults()` also carries `tessellationQuality`, which the Document group re-reads on every geometry post; the setting already existed, so the registry is untouched.
- **Mesh dirty state:** mesh 5.41.0's tab dot follows the history back to the save point, but the provider no longer fires `onDidChangeCustomDocument` on the clean transition — it runs VS Code's `workbench.action.files.revert` instead. `FakeWebviewPanel` gained an `onPost` hook; `MeshHost.resolveProviderFor` mirrors `documentInfo.dirty` onto `setDirty()` (the reporter's own comparison against the saved prefix), so undo-to-clean, **Clear** and the close/quit prompts agree.
- **Revert command:** `vscodeShim`'s `workbench.action.files.revert` routes to the new `revertMesh` hook, and `index.ts` runs `activeMeshHost()?.revertDocument()` → `revertCustomDocument`. The session recognizes its own marker-token call (dot clearing, history already at the save point) and no-ops it, keeping the redo tail and not re-reading the file; a real **File ▸ Revert File** still drops the edits and reloads.
- **Packaging:** mesh 5.42.0's Rust/WASM core is a second beside-main.js tree. `esbuild.mjs` preflights `mesh-host/dist/mdpa-core/{mdpa_core.js,mdpa_core_bg.wasm}` and copies the directory to `out/mdpa-core/` (the loader resolves `__dirname/mdpa-core/`); `tools/flatpak-probe.mjs` probes it, `electron-builder.yml` ships `out/**` unchanged, and `test/meshMcpRuntime.test.ts` asserts `runtime.mdpaBackend === "rust-wasm"` plus `solverDocuments`/`overrides`. TypeScript remains the fallback.
- **Policy: 113 CAD + 66 mesh + 4 mcp + 44 app + 110 kratos + 12 pdf = 349, unchanged.** Additional settings ride existing `case_validate`/`case_write_state`/`case_generate` arguments; the new `case_validate.overrides` and `problemtype_describe.solverDocuments` are response fields, and formula completion is webview-only.
- **Upstream CSS defect still present in 5.42.0:** keep `tools/lib/cssRepair.mjs` and the 5.40–5.42 note in `development.md`.

**The cad 3.42.0 → 3.43.0 + mesh 5.39.0 → 5.40.0 jump (meshio++ 20.0.0 → 20.1.0, CAD `meshiopp` volume engine, Adapt tetrahedra, `computeNormals`, `decimateVolume`, interface/adjacency kernels, `mesh_contact_pairs`; KKSS 2.39.0) needed one host field, one policy row, prompt text, one markup anchor and docs.**

- **CAD host seam:** `CadHost`'s `meshingResult` forwards `meshiopp` beside `octree`/`octreeMesh`/`meshcad`; the cad webview already binds `msg.meshiopp` (`cad/src/webview/main.ts`) and renders `meshioppSummary` in the FE Mesh status line. No worker or client binding changes: the engine runs inside cad's own compute path.
- **Policy: 113 CAD + 66 mesh + 4 mcp + 44 app + 110 kratos + 12 pdf = 349.** `mesh__mesh_contact_pairs` is `write` because its optional `outputPath` writes `.json`/`.csv`; scoped to `path`/`outputPath` in `toolPaths.ts`. The new mesh kernels are arguments of existing tools, so no other policy row is needed.
- **Mesh page:** `webviewChrome.ts`'s imported sidebar fragment carries `#av-form` (`av-hmin`, `av-size`, `av-metric`, `data-op="adaptVolume"`); anchors are pinned in `webviewPages.test.ts`. No `tools/webviewMarkup.ts` change.
- **Upstream CSS defect still present in 5.40.0:** keep `tools/lib/cssRepair.mjs` and the 5.40.0 note in `development.md`.

**The cad 3.40.0 → 3.42.0 + mesh 5.37.0 → 5.39.0 jump (meshio++ 18.3.0 → 20.0.0, sidebar Browser, Zebra, refinement regions, element/condition labels, exploded view, scan metrology and surface editing, DXF; KKSS 2.38.0) needed policy rows, one markup mirror, one packaging row and prompt text — no host code, no new vscode API, no new setting.**

- **Policy: 113 CAD + 65 mesh + 4 mcp + 44 app + 110 kratos + 12 pdf = 348.** Reads: `cad__check_tetrahedra`, `cad__find_symmetry_plane`, `mesh__mesh_check_tetrahedra`, `mesh__mesh_measure`, `mesh__mesh_symmetry_plane`. Every other new tool takes an optional `outputPath` (or writes STEP) and is `write`; the CAD ones are scoped to `path`/`outputPath` (`analyze_deviation` also `referencePath`). `mesh__mesh_fit_cad_iterate` is deliberately unscoped (its `options` can carry a `stepPath`), pinned in `test/toolPaths.test.ts`.
- **mesh page:** `meshBody()` mirrors the find-bar `#find-label` button and the `#label-bar` (`#label-source`); the Browser panel, Zebra group, thickness/hole-fill fields and Explode/ID menu items arrive through the imported fragments (anchors in `webviewPages.test.ts`).
- **Upstream CSS defect, repaired at build time.** mesh 5.39.0–5.40.0's `webview/style.css` lacks the closing `}` of `.pt-flash`, which nested the whole ribbon block inside it (unstyled ribbon, overlapped nav dock). `esbuild.mjs` runs `tools/lib/cssRepair.mjs` over that one file on copy (warns, byte-identical when balanced; `test/cssRepair.test.ts`). Delete the helper once the mesh gitlink moves past the fix.
- **Formats:** `dxf` joins meshio++'s reader and writer keys (65 readable / 54 writable, 89/63 suffixes, 115 routed associations); `.dxf` routes to mesh mode and `electron-builder.yml` gained the association. Re-run `npm run package --prefix mesh-host` after the bump so `out/meshio/` is 20.1.0.

**The cad 3.38.0 → 3.39.0 + mesh 5.33.0 → 5.36.0 jump (history folders, drag reorder/`move_edit_op`, ribbon hide, docked form; parent SubModelParts include descendants, vtk.js 38, Recovered flux, Quantity Across Runs; KKSS 2.34.0) needed one policy row and prompt text — no host code.**

- **Policy: 96 CAD + 61 mesh + 4 mcp + 43 app + 110 kratos + 12 pdf = 327.** `cad__move_edit_op` is `write`, scoped to `path`. `set_edit_op_state` gains `folder`/`toIndex`. Folder and drag state ride the op/`view.json` sidecars the host already round-trips; `rebindPartsOnChange` compares JSON so a reorder rebinds through the existing path.
- **mesh: Recovered flux reuses the staged `analysisWorker.js`;** the menu item arrives with `ADVANCED_MENU_HTML` (anchor in `webviewPages.test.ts`). **Quantity Across Runs… is deliberately unported** (TreeView-bound `runTreeView.ts`); `mesh__case_run_quantity` and `app__run_quantity_reevaluate` cover it for the assistant.

**The cad 3.37.0 → 3.38.0 + mesh 5.32.0 → 5.33.0 jump (configuration op suppression, Report Issue, touchpad preset, mirror plane picker, Nodal revolved integrals, wavelength advice; KKSS 2.32.0) needed one correctness port, one handler, one setting value and prompt text — no new tool names (325 policy rows).**

- **cad: suppression is an overlay, threaded through every replay like `bakedThrough`.** `CadHost.effectiveEdits()` = `applySuppression(currentEdits, activeConfiguration)`; every `replayTail(...)` consumer uses it, while the sidecar write, the `edits` post and the rebind diff keep `currentEdits` (the user's ● toggle stays independent). `runSave` refuses via `configSuppressionSaveRefusal()` before any bake — baking would drop the op from every configuration. A missed replay site silently shows unsuppressed geometry.
- **cad: `rebindPartsOnChange` order flipped** (rebind, then `resolvePartSelectors`) to match the provider; the old order dropped a rule-defined Part's new-state faces.
- **cad: `reportIssueRequest`** → `CadHost.reportIssue` (modal review, `shell.openExternal` only on click; no model bytes). `cad-preview.openSample` and the walkthrough stay unported (Help ▸ Examples covers samples). **Decision:** that coverage is the intended substitute for cad's Welcome walkthrough and samples — Help ▸ Examples plus the New simulation wizard are KKSS's onboarding surface, and no separate walkthrough page will be built.
- **Setting:** `cadPreview.navigationPreset` gains `touchpad`. mesh: no host code (`meshBody()` imports the mirror-plane fragment; `case_validate`/`mesh_field_integrate` params are server-side).

**The cad 3.36.0 → 3.37.0 + mesh 5.31.0 → 5.32.0 jump (meshio++ 18.1.0 → 18.3.0, navigation presets, history suppress/rename, `diagnostics_report`, cut cells, ALE panel, mirror/revolve/sector views; KKSS 2.30.0) needed one setting, two policy rows and prompt text — no host port.**

- **Setting:** `cadPreview.navigationPreset` (`default|fusion`, `nextOpen`) is a registry row plus a `CAD_DEFAULT_KEYS` entry sent by `sendViewerDefaults()`; the rest of the CAD changes are webview-side. `rebindPartsOnChange` already compares JSON, so a suppressed/renamed op rebinds correctly through the existing `editsChanged` path.
- **Policy: 95 CAD + 61 mesh + 4 mcp + 42 app + 110 kratos + 12 pdf = 324 (325 with the later `app__messages_tail`, see the bottom-panel bullet).** `cad__diagnostics_report` is `read`; `cad__set_edit_op_state` is `write`, scoped to `path`. Mesh adds no tool names (new parameters only). `cad-preview.reportIssue` is a VS Code command and stays unported (Help ▸ Export Diagnostics covers the GUI path).
- **Runtime:** `npm ci` in both submodules then `npm run package --prefix mesh-host` is what moves `out/meshio/` to 18.3.0 (the stale `node_modules` copy was 18.1.0). No new worker; the ALE panel reuses `seriesScanWorker`.

**The cad 3.34.0 → 3.36.0 + mesh 5.30.0 → 5.31.0 jump (meshio++ 18.1.0, ribbon + command search, Configurations, Parameters table, eleven Mesh Ops/`transform_mesh` operations, seven mesh forms, `mesh_graph`; KKSS 2.29.0) needed one data-integrity port, one export handler, one setting, six policy rows, six theme variables and tests.**

- **cad: Configurations must be threaded through every `writeEdits`.** cad 3.35.0 stores named variable-override sets (`configurations`, `activeConfiguration`) in `<model>.edits.json`. KKSS's local `writeEdits` in `cadHost.ts` predates them, and `serializeEditsJson` would have written an empty set on every autosave — silently erasing a design table another process (or the webview) created. `CadHost` now carries `currentConfigurations`/`currentActiveConfiguration` (hydrated at open and after recovery, posted with `edits`, validated from `editsChanged` through `validateConfigurationState`, reset in `disposeSession`, copied by the preprocess import) and passes `configState()` at every write site; macro run resolves variables through `effectiveVariables`. A caller that omits the argument keeps what is on disk — the extension's own `editsStore.writeEdits` rule. Resolution itself is webview-side, so ops are never rewritten.
- **cad: `exportVariables`** (Parameters table CSV/JSON export) is a webview-serialised string the host only writes: `promptSaveAndWrite`, 1 MB cap, as `provider.ts` does.
- **cad: `cadPreview.singleKeyCommands`** is a registry row (`cadSingleKeyCommands`, `nextOpen`), `CAD_DEFAULT_KEYS` entry and `sendViewerDefaults` field. The ribbon, Ctrl+K command search, two-tone icons, Parameters table, `f(s) Curve` form and named materials are webview-only (ribbon tab/compact and the Edits grid toggle ride the existing view sidecar, default-omitted).
- **Theme guard:** the command palette uses `--vscode-quickInput-*` and `--vscode-editorSuggestWidget-*`; all four theme blocks define them.
- **mesh: no host code.** The seven 18.1 forms arrive through `SIDEBAR_HTML` (`meshio181Forms.ts`), so `meshBody()` needs no edit (anchors in `webviewPages.test.ts`); compressed input, length units and the new derive kinds run in the reused providers/workers. No setting, `globalState` key or `vscode.*` API.
- **Policy: 93 CAD + 61 mesh + 4 mcp + 42 app + 110 kratos + 12 pdf = 322.** `cad__set_configuration` (write, scoped `path`), `cad__mesh_adjacency` (write, `path`/`outputPath`), `cad__register_meshes` (write, `path`/`targetPath`/`outputPath`), `mesh__mesh_graph` (write, `path`/`outputPath`) and `cad__analyze_surface_geometry` (read). The runtime tests call `mesh_adjacency`, `register_meshes`, `analyze_surface_geometry` and `mesh_graph` against the one staged 18.1.0 tree.

**The mesh 5.29.0 → 5.30.0 bump (live saved monitors, Inspect Evaluation table, revolved `mesh_field_integrate`, hex20/quad8/wedge15 contours; KKSS 2.28.0; cad stays 3.34.0) needed no host code.** `RunManager` (shared, constructed in `index.ts`) now refreshes a live run's Monitors through a 2 s `MonitorRefreshThrottle` driven by its existing file watcher, using only `AbortController` — no new shim surface. No new tool names (315 policy rows unchanged), setting, worker, `globalState` key or markup; `test/meshMcpRuntime.test.ts` pins the new `revolveAbout` schema property and the prompt names it.

**The cad 3.33.0 → 3.34.0 + mesh 5.28.0 → 5.29.0 jump (meshio++ 18.0.0, three CAD surface analyses, `mesh_intersections`, region selection, wall thickness, polyhedral dual/MMG/Hessian derives; KKSS 2.27.0) needed four policy rows, one prompt sentence and tests — no host code.**

- **cad: MCP-side only.** `analyzeSurfaceMesh` is one kernel-worker function behind `find_mesh_intersections`, `measure_mesh_thickness` and `select_mesh_region`; `kernelActivity.ts` keys it to meshio++ upstream and `cadComputeClient.ts`/`cadCompute.worker.ts` need no binding because no host handler calls it. The five new Mesh Ops operations are `meshioOpsRequest` payloads and Mesh Ops panel fields already served by the shared bundle; `provider.ts` is unchanged.
- **mesh: markup arrives through the imported fragment.** `webviewChrome.ts` gained the **Select region** and **Wall thickness** forms and the `optimizeVolume` objective/ring fields inside the imported sidebar fragment, so `meshBody()` needs no edit (anchors added in `test/webviewPages.test.ts`). No new `vscode.*` API, `globalState` key, setting, worker or theme variable.
- **meshio++ 18.0.0 on both sides** (major, no reader/writer key change). The full artifact now links MMG 5.8 (LGPL-3.0-or-later) and Netgen (LGPL-2.1) — GPL-3.0-or-later compatible, licence unchanged; ELAS is excluded so `move` throws. The shared `out/meshio/` tree is still gated by the two runtime parity tests.
- **Policy: 89 CAD + 60 mesh + 4 mcp + 40 app + 110 kratos + 12 pdf = 315.** `cad__find_mesh_intersections`, `cad__measure_mesh_thickness`, `cad__select_mesh_region` and `mesh__mesh_intersections` are `read` (no output path; `mesh_derive findIntersections` is the already-`write` twin). A thickness ray that reaches nothing reports `null`, never 0 — keep that wording in the prompt.

**The cad 3.32.0 → 3.33.0 + mesh 5.27.0 → 5.28.0 jump (rule-defined Parts, `addParametricCurve`, unit-suffixed expressions, revolved measures, four new mesh tools; KKSS 2.26.0) needed one host port and four policy rows.**

- **cad: legacy mesh-option notes.** `provider.sendMeshOptions` now posts `Mesh options: <note>` status lines for fields the stored sidecar predates; `cadHost.ts` ports it with a `readMeshOptionsWithNotes` twin over `parseMeshJsonWithNotes` (the plain `readMeshOptions` stays for the other callers). Rule re-evaluation already flows through `resolvePartSelectors`' warnings, which the host posts; the Rule… dropdown, `addParametricCurve` and unit expressions are webview/kernel-side. SpaceMouse stays unported.
- **mesh: no host code.** `webviewChrome.ts` is unchanged, so `meshBody()` needs no edit; the new Field-panel keys ride the `view` sidecar key.
- **Policy: 86 CAD + 59 mesh + 4 mcp + 40 app + 110 kratos + 12 pdf = 311.** `mesh__mesh_recover_flux`, `mesh__mesh_ale_quality`, `mesh__mesh_fit_primitives` and `mesh__case_run_quantity` are `write` (optional mesh or .csv output); the first three are scoped to `path`/`outputPath` in `toolPaths.ts`, `case_run_quantity` is deliberately unscoped (run directories + an opaque monitor), pinned in `test/toolPaths.test.ts`.

**The cad 3.30.0 → 3.32.0 + mesh 5.22.0 → 5.27.0 jump (Surface Tools, `meshcad` engine, hanging-node octree + MPCs, partitioned MDPA export, mesh kernel ops, hanging-node constraint ops, `projectToCad`, polyhedral `.vtu`, meshio++ 17.23.0; KKSS 2.25.0) needed one host port, two worker modules, three policy rows and one theme variable.**

- **cad: host port, message-for-message from `provider.ts`.** `cadHost.ts` gained `surfaceToolRequest` → `handleSurfaceTool` (project: mesh picker then save; prism: save; replies `surfaceToolResult`/`surfaceToolError`, epoch-guarded, never writes either input), `meshConstraints` on `loadMeshBytes` for `.mdpa` (`parseMdpaConstraintLinks`, `dropInterfaceFacets`, `mdpaConstraintSummary`; the interface facets leave the displayed surface and the Parts correlation uses the trimmed regions), `meshcad`/`constraintLinks` on `meshingResult`, the `mdpaRanks >= 2` branch of `meshingExport` (stem dialog first, mesh second, overwrite confirm for the siblings the dialog never named) and `constraintExportWarning` after a non-MDPA export. `cadCompute.worker.ts` spreads `meshProjectCad` and `prismLayers`; `cadComputeClient.ts` binds `exportMdpaPartitioned`, `projectMeshToCad`, `growPrismLayersModel` (`kernelActivity.ts` already keys them to meshio++).
- **Policy: 86 CAD + 55 mesh + 4 mcp + 33 app + 110 kratos + 12 pdf = 300.** `cad__project_to_cad`/`cad__grow_prism_layers` are `write` (new mesh at `outputPath`; scoped in `toolPaths.ts`), `cad__check_mesh_conformity` is `read`. The mesh tool list is unchanged (new ops ride `mesh_derive`/`mesh_transform`). `test/cadMcpRuntime.test.ts` runs all three through the staged kernel worker.
- **mesh: no host code.** The new Advanced entries (`menuExportTessellated`, `menuExportKernelOp`) are webview messages the reused providers already handle; no shim, menu, setting or `meshBody()` change. cad's `viewer.css` uses `--vscode-contrastBorder`, now defined in all four theme blocks (transparent in dark/light).
- **Screenshots:** `tools/screenshots.mjs` captures `cad-surface-tools.png` (Advanced expanded on `bull.stp`; the actions need native dialogs). With no `xvfb-run` the harness runs on the real display, and the final `optimizationRunScenario` (a real Kratos run) can stall `--mesh-only` after every capture has been written.

**The cad 3.29.0 → 3.30.0 + mesh 5.20.0 → 5.22.0 jump (Fill Surface/Round Corner/open-profile sheets, B-rep free boundaries + signed volume, `octreemesh`, `mesh_cad_surface`, mesh octree/CAD-surface/generate/segment/refine, curved quadratic cells, host/webview localisation, meshio++ 17.13.0; KKSS 2.24.0) needed two cadHost fixes, one shim/locale/page seam, one policy row and docs.**

- **cad: two host fixes.** `meshingResult` now forwards `octree` (a pre-existing omission) and `octreeMesh`; Fit to CAD's summary prints `n/a` for the now-nullable `volumeRatio` (native backend, no OpenCASCADE — this was a typecheck failure). Fill Surface, Round Corner, open profiles, `splitFace.projectDir`, B-rep health facts, view snaps and the `octreemesh` option are webview/kernel-side (`MeshOptions` passthrough). `cad__mesh_cad_surface` is a `write` policy row (required `outputPath`) scoped `["path","outputPath"]` in `toolPaths.ts`: 83 CAD + 55 mesh + 4 mcp + 33 app + 110 kratos + 12 pdf = 297.
- **Help ▸ Examples ships the tutorial zips.** `esbuild.mjs`'s `exampleCopies()` stages `doc/public/examples/tutorials/<id>.zip` (not the all-in-one `tutorial-cases.zip`) plus `LICENSE` into `out/examples/`; `services/examplesCore.ts` (pure: catalogue, `planExample` — refuses any member outside `<id>/`, traversal, absolute/drive paths, >500 files/100 MB) and `services/examples.ts` (folder picker, overwrite confirm, write, `openFile` on the geometry — else `mesh.mdpa`). It never changes the project root and opens no results (solver output isn't shipped). Labels are i18n keys typed through `Message`. Separately, `sshCore.statCommand` forces `LC_ALL=C`: `%F` is localised (`directorio` on es_ES), which made every remote folder read as a file.
- **mesh: localisation seam.** The shim's `env.language` is a getter over the app locale (`en`/`es`), `configureLocale()` calls mesh's `setRuntimeLocale`, and `meshPage()` runs `applyLocale()` AFTER `applyRenderer()` (which still needs a bare `<body>`): `<html lang>`, `data-locale` (non-English only) and `localizeHtml` over the body, never the head; English is byte-identical. fr/de/pt ship upstream but are not reachable from `uiLanguage`. New Advanced actions, derive kinds and ops ride the provider; no new settings, workers, format keys or `meshBody()` edit.
- **deps:** meshio++ 17.13.0 on both sides (`out/meshio/` ~91 MB raw, KaHIP linked); the runtime tests (`mesh_cad_surface` on `block.stp`) gate the shared tree.

**The cad 3.28.0 → 3.29.0 + mesh 5.18.0 → 5.20.0 jump (USD/VRML/FBX display-only imports, decimal-comma Edits fields, selective mesh field reads, staged large-MDPA field delivery, timeline frame cache, webview-chrome localisation foundation, retained remesh part tree, wind-tunnel empty-part fix, VTK.js 37.4.4) needed one dialog/filter update, six packaging rows, one mesh setting, two MCP schema assertions and docs.**

- **cad: the new display-only formats ride the existing three.js pipeline.** 3.29.0's USD/VRML/FBX formats join `routeFile` on strategy `three` and `DISPLAY_ONLY_MESH_FORMATS`; the host adds them plus the previously missing `amf` to `CAD_OPEN_FILTER`, adds the six suffixes to `electron-builder.yml`, and pins all six in `test/router.test.ts`. The decimal-comma rule is Edits-panel-only and needs no host port.
- **mesh: one setting, staged fields through the reused provider.** 5.20.0's `kratos.preview.frameCacheMb` is a registry row with the same type/default and a shim-served live mapping. Staged `fieldsPending`/`modelField` delivery stays inside the reused `MdpaEditorProvider`; selective `fields` reads are MCP-side and pinned by schema assertions in `test/meshMcpRuntime.test.ts`. The localisation foundation, retained part tree, wind-tunnel fix and VTK.js 37.4.4 need no host branch.
- **deps/policy:** no meshio++ format-key change, so reader/writer doctexts remain 64/53; MCP tool counts remain 82 CAD + 55 mesh (plus aggregation/app-owned tools, 296 policy rows).

**The cad 3.26.0 → 3.28.0 + mesh 5.17.0 → 5.18.0 jump (draft/undercut analysis, hole callouts, variable-radius fillets, octree mesher, derived-mesh/partition worker, KaHIP, part measures/transforms, formula seeds, Volume view, fitted-STEP deviation, meshio++ 17.11.0, VTK-wasm 9.7.20261018) needed two host seams, one client/worker port, one quick-pick, one policy row, two runtime tests and docs.**


- **cad: the Draft panel rides the compute worker.** 3.28.0's `draftAnalysisHost.checkDraft` reduces any source to welded triangles (B-rep through fine tessellation with `face-N` ids, mesh through the host parsers) and returns facts plus a per-corner overlay. `cadCompute.worker.ts` spreads `draftAnalysisHost`, `cadComputeClient.ts` binds `checkDraft`, and `cadHost` handles `draftRequest` message-for-message from `provider.ts` (B-rep via `readOcctSource` + replayed tail, mesh via `msg.stl`, `DISPLAY_ONLY_MESH_FORMATS` refusal, `overlay: true`, encoded buffers, epoch guard). The Draft panel markup arrives through the submodule bundle; `test/webviewPages.test.ts` anchors `draft-panel` and `test/cadMcpRuntime.test.ts` calls real `check_draft` through the staged MCP server. `kernelActivity.ts` already keys the kernel to OCCT, so no status change.
- **cad: hole callouts are a host quick-pick.** 3.28.0's `exportDrawingSheet({holeCallouts})` needs the B-rep's cylindrical faces, so the native sheet flow asks after the layer filter (B-rep sources only; mesh sources keep the plain path) and passes the flag through. Sections stay MCP-only (KKSS has no sheet form). `check_draft` is a read policy row (82 CAD + 55 mesh + 4 mcp + 33 app + 110 kratos + 12 pdf = 296).
- **cad: variable fillets and the octree engine ride through.** `FilletOp.radius2` and `MeshOptions.octreeMaxLevel`/`octreeSnap` are kernel/webview-side (op validation, `MeshOptions` passthrough); the host adds only prompt + guide wording. The entity-point snap correction is submodule-internal.
- **mesh: one runner config, one staged worker.** 5.18.0's `configureDerivedRunner(runDerivedInWorker)` in `meshHost.ts` moves slice/isosurface/grid/decimate and curve/KaHIP partition export off the host thread (same beside-`main.js` contract as the MMG/streamline fleet); `esbuild.mjs` stages `mesh-host/dist/derivedWorker.js` → `out/derivedWorker.js`, serving `out/main.js` and `out/mcpServer.js` alike. `test/meshMcpRuntime.test.ts` drives a real slice through the staged worker and asserts KaHIP serves from the full artifact (`partitioning.backends.kahip: full`). Part measures/transforms, formula seeds, Volume view, the clip handle, angle measure, lighting/spheres/beams rendering, colormap presets and node labels are webview/MCP-side — prompt + `mesh-mode.md` wording only, plus the `data-action="volume"` anchor.
- **deps: meshio++ 17.11.0 on both sides, VTK-wasm 9.7.20261018.** Additive binding diff (no reader/writer key change: still 81/82 lean, 83/82 full; no new settings, sidecars or format keys), so format counts and the router stay put at 64/53. `npm run submodules:install` refreshes the `meshioplusplus` tree (the stale 17.3.0 `node_modules` copy is what the pre-bump install left); `vtkwasm:fetch` + `vtkwasm:prepare` re-pin the runtime (`mesh/out/vtk-wasm/prepared` self-verifies, so a plain build never refreshes it). `check:packaging` gates the eight-file `out/meshio/dist/` tree plus `out/derivedWorker.js`.
- **cad: OpenSCAD WASM-first, staged like MMG.** 3.26.0's `scadWasmService.convertScadViaWasm` runs in the kernel worker (MEMFS staging, Manifold default, `ScadWasmFallbackError` declines for import()/surface()/missing includes/caps); `scadService.convertScadToCsg`/`resolveEffectiveSource` take an optional `wasm` and 3.26.0's `kernelIpc`/`kernelClient` propagate the error *name* so the host can tell a decline from a failure. `cadCompute.worker.ts` spreads `scadWasmService`, `cadComputeClient.ts` binds `convertScadViaWasm` and rebuilds `{message, name?}` worker errors (the pre-3.26 string-only post would have broken every fallback), and `cadHost.readOcctSource` passes `wasm: {extensionPath: runtimePath, convertScadViaWasm}` — every occt path goes WASM-first with the binary setting as fallback-only. `kernelActivity.ts` gains the sixth `openscad` kernel (the tracker imports it verbatim, so the status bar reads `OpenSCAD ready` with no host change). Staging mirrors MMG: `cad/dist/openscad-core.wasm` → `out/cad-runtime/dist/` (explicit `wasmBinary`, separately replaceable) plus the glue tree `cad/node_modules/@loumalouomega/openscad-wasm/dist/` → `out/openscad/dist/` minus the bundled wasm copy, with `LICENSE`/`NOTICE`/`THIRD_PARTY_NOTICES.md` beside it (GPL-3.0-or-later, same as cad's VSIX carve-outs) — one tree serves both workers through `runtimePackage.ts`'s two candidates. Pinned live: WASM `minimal.scad` output byte-identical to the 2021.01 binary, `import()` probe declines with the class name intact, and `convert_scad` through the staged MCP server answers `supported:true` with no `openscad` on `PATH`. Registry/i18n reword the binary setting as fallback-only; chat prompt + `cad-mode.md`/`file-formats.md` say WASM-first; new `tutorial-openscad.md` (committed `bracket.scad` example, two captured shots, `--openscad` in `manual.mjs`) is linked from the cad guide, the formats page and the sidebar.
- **cad: B-rep saves join the shared journal.** 3.26.0 renames `meshSaveRecovery.ts` → `saveRecovery.ts` (`begin/endSave`, `savePaths`, `recoverInterruptedSave`, `SAVE_IN_PLACE_FORMATS` = mesh + `BREP_SAVE_IN_PLACE_FORMATS`). `cadSaveInPlace.ts` migrates both paths and wraps the B-rep bake in `beginSave`/`endSave` (journal + one-deep `.bak` before the temp+rename, watermark, compare-before-delete close); `cadHost.ts` renames the consumer, gates recovery on `SAVE_IN_PLACE_FORMATS`, and settles before the occt save too (provider.ts parity). `brepTempName` stays exported for the tests (same `<base>.save-tmp.<ext>` scheme as `saveTempFileName`). A recovered B-rep save warns that highlights may need re-checking (the rebind is not repeated by recovery).
- **cad: measured boundary layers, meshio facts, sections ride through.** `generateMesh` returns `boundaryLayers?` (2-D B-rep only) — `cadHost` forwards it on `meshingResult` and the webview appends it to the Part's Layer row (no panel port). `get_mass_properties`/`measure`/`compare_models` accept meshio-only sources as `surfaceDerived` boundary facts — MCP-side only (the interactive compare keeps its format filter; inspect/health/promote/repair/silhouette still refuse), so the host needs no branch, only prompt + guide wording. `export_drawing_sheet`'s `sections`/`viewSections` likewise need no host branch (KKSS has no sheet form; the MCP path works via rebuild) — documented, not wired. `splitFace`/`sizeField` are webview/kernel-side (op validation, `MeshOptions` passthrough, sidecar round-trip all imported, not reimplemented).
- **deps: meshio++ 17.8.0 on both sides.** Cad pins `17.8.0` (was `^17.7.0`), mesh `^17.8.0`; additive binding diff (`octree` op, ABI 30), no reader/writer key change (still 81/82 lean, 83/82 full), so format counts and the router stay put. `out/meshio/` refresh comes from `npm run package --prefix mesh-host` as usual.
- **mesh: run comparison as a study tool, then a button.** 5.17.0's `kratos.runs.compare` is vscode-TreeView-bound (no KKSS counterpart — `meshHost` never registers the runs view), so the port is service-level: `app__run_compare` (`studyId` + two `runId`s → solve-task `runDirectory`s → shared `compareRuns` core → `renderRunComparisonMarkdown`, pure imports, never throws on incomparable pairs) plus a Home **Compare runs** button (selected run is left, form picks right from the study's other runs, Markdown renders in the run-review area). **Policy grows one row** (81 CAD + 55 mesh + 4 mcp + 32 app = 294): `app__run_compare` read. OpenFOAM multi-region/decomposed/zones in-place, the wall-y+ condition output, the refit wind-tunnel estimate and the panel-dock fix are submodule-internal (no host branch — `meshHost` is a passthrough) — chat prompt + `mesh-mode.md`/`file-formats.md` wording only. VTK-wasm re-pin rides the optional `out/renderer/mesh/vtk-wasm/` copy.

**The cad 3.22.0 → 3.24.0 + mesh 5.15.0 → 5.16.0 jump (meshio++ 17.7 on both sides, Nastran OP2 round-trip, promote merge-facets, 2-D boundary layers, isolated run workspaces + run comparison) needed one host port, two settings, one policy row, one router test row and docs-only packaging.**

- **cad: Merge-facets promote, ported message-for-message.** 3.24.0's `promoteToBrepButtonClicked` carries `mergeFacets?` and `handlePromoteToBrep` takes the flag; the MCP `promote_mesh_to_brep` gains the same `mergeFacets` param plus a `merge` report block. `cadHost.ts` passes `{ mergeFacets: validateMergeFacets(true) }` only when merging so a plain promote stays byte-identical; no `cadComputeClient.ts`/worker change (the RPC types off the submodule signature). The checkbox arrives wholesale through `viewerBodyHtml()`; `test/webviewPages.test.ts` anchors `mesh-health-merge`.
- **cad: 2-D boundary layers ride through.** `Part.meshBoundaryLayer` (`validateMeshBoundaryLayer`/`boundaryLayerPlan`/`boundaryLayerAlgorithmProblem`), `set_part`'s new field and the meshing panel's Layer toggle are webview/kernel-side — no host port beyond the imported `Part` type and the existing `generateMesh` parts passthrough. `Part.meshBoundaryLayer` joins the unit-rescale in `scalePartsMeshSizeForUnit` automatically.
- **cad: Nastran OP2 result writer adopted.** meshio++ 17.4.0's writer (adopted with the 17.7.0 bump): new `nastran_op2` format, `op2` route, `EXPORT_EXTENSION`/`EXPORT_LABEL` row and FE-mesh export target. `router.ts` needs no code change (`routeFile` → `meshio` strategy → mesh mode); `electron-builder.yml` already had the `op2` association, and the format counts stay 64/53, 88/62 suffixes, 108 associations (mesh already counted `.op2`). Docs (`cad-mode.md`, `file-formats.md`, `README.md`) name it with the 17.4.0/17.7.0 version, and `test/router.test.ts` pins `a.op2` to mesh mode.
- **deps: meshio++ 17.7.0 on both sides, gmsh-wasm 0.4.0.** Both submodules now declare `^17.7.0` (17.4.0–17.7.0 deepen result-writer fidelity with no new reader/writer keys), closing the skew; cad lifts `gmsh-wasm` to `^0.4.0` plus `draco3d`/`manifold-3d` patch bumps. No staging change (`out/meshio/` 8 files + notices, `out/mmg/dist/`, draco/manifold trees unchanged); the two MCP runtime parity tests are the gate.
- **mesh: two settings, one tool, no panel work.** `kratos.run.isolate` (bool, `false`) + `kratos.run.runsFolder` (string, `runs`) are registry rows with `vscode` mappings (`ptController` reads them via the shim — no shim change). **Policy grows one row** (81 CAD + 55 mesh = 293): `mesh__case_compare` (read — `left`/`right` run dirs, never writes, so no `toolPaths.ts` scope row); `case_run`'s `isolate` param stays unscoped like every other executor. The chat prompt names `case_compare` and `isolate:true` plus the promote `mergeFacets` and `meshBoundaryLayer` options. `meshBody()` needs no edit (no `webviewChrome.ts` change); isolated workspaces (`runs/<stem>-<id>/`) are directories, not sidecars, so no cloud/sidecar change.

**The cad 3.20.0 → 3.22.0 + mesh 5.14.0 → 5.15.0 jump (new tutorial physics: RANS, eigenmodes, wind tunnel, two fluids) needed one heal-port, one remesh guard, a Manifold staging trio, one shim hook, two policy rows, a mesh skin-dedup fix and four tutorial cases.**

- **cad: heal auto-decimate ported onto mmgs.** 3.22.0 replaced meshio++ quadric `decimate` with `coarsenStlBoundary` (Hausdorff-bisected mmgs, target ~1000 triangles) and the report block with `decimatedInfo` (`method/hausd/hausdFraction/volumeDeltaPct`). `cadHost.ts` ports the `meshHealRequest` path message-for-message (ratio math deleted), importing `decimatedInfo` from `meshioService` as before; `cadComputeClient.ts` binds `coarsenStlBoundary` (new `mmgCoarsen` type import) and the worker spreads `mmgCoarsen` beside `meshioService`. Pinned by `test/cadMeshBakeRuntime.test.ts`'s 100k-sphere coarsen run (866 triangles, volume preserved) and the new `test/cadManifoldRuntime.test.ts`: a drilled-cube `save_model` through the bundled server bakes the hole through manifold (no `manifold`-fallback warning) into a closed solid at the analytic volume.
- **cad: remesh `adapt` rides through.** 3.21.0's `adaptField` validation lives in `validateMmgOptions` (imported, not reimplemented); the host adds only the generated-mode guard and the `adapt` passthrough on `remeshResult`, with the submodule's wording.
- **cad: Manifold staged three times.** `dist/manifold/` (`manifold.wasm` + Apache-2.0 LICENSE) lands in `out/manifold/` (compute worker `__dirname`), `out/cad-runtime/dist/manifold/` (kernel worker `manifoldNode.ts` + headless `media/viewer.js`) and `out/renderer/dist/manifold/` (interactive `manifoldBrowser.ts`) — same `../dist/` contract as Draco. `esbuild.mjs` preflights the wasm; `doc/guide/development.md`'s checklist names all three.
- **mesh: one shim hook, no panel work.** `kratos.materials.previewTables` routes through a new `previewMaterialTables` hook (form `{read,label}` request or a picked file) implemented in `index.ts` over `createMeshExtensionContext(__dirname)`, the plots-menu pattern. The wind-tunnel wizard needs nothing host-side (in-page `uiAction` flow). **Policy grew two rows** (81 CAD + 54 mesh = 292): `mesh__wind_tunnel_plan` (read — pure measurement) and `mesh__wind_tunnel_generate` (write, scoped to `bodyPath`/`bodies.path`/`outputFolder` in `toolPaths.ts` + tests); the chat prompt names RANS, two fluids, the wind-tunnel tools and table preview.
- **mesh: skin dedup fixed upstream-side.** A volume mesh carrying its boundary as Conditions (every CAD export) skinned every triangle twice with opposite winding — `extractSkinModel` and `surfaceTriangles` now cross-dedup volume faces against surface cells (volumeOnly callers unchanged). Regenerated `exportFidelityTable.ts` (STEP hex/simplicial now measurable instead of non-manifold-unmeasured) plus a Conditions-doubling regression test; full mesh suite green.
- **Tutorial runtime:** `KratosRANSApplication==10.4.3` + `KratosLinearSolversApplication==10.4.3` join `requirements.in`/lock, the Dockerfile import check and `check-licenses.py` (BSD-4-Clause), and the tier4 venv. Four cases in `tools/tutorials/cases.mjs`: `rans` (obstacle channel, k-epsilon/Bossak, 16-sided obstacle so the first row lands at y+ ~33 — Gmsh sizes the wall row from the boundary edges, verified live), `eigen` (cantilever, `eigen_value`, Euler–Bernoulli-checked), `two-fluids` (tank + Water part, DISTANCE via `sdfDistance`, generation-verified with the solver blocked upstream — `navier_stokes_two_fluid_solver` doesn't ship), `wind-tunnel` (wizard sphere tunnel, steady k-omega SST). `generate.mjs`/`verify.py`/`publish.mjs`/`writeDocs.mjs`/plots/manual all extended; the blocked case stays out of `tutorial-cases.zip`.
- **Verified:** `typecheck`; full unit suite (938 passed); `check:packaging`; smoke; live manifold + coarsen runtime probes; the mesh suite with `--test-concurrency=2`.

**The cad 3.18.0 → 3.20.0 + mesh 5.12.0 → 5.14.0 jump (KKSS 2.15.0, the
meshio++ 17.2.0 **mesh → CAD** release and its 17.3.0 binary-writer follow-up)
needed one host port, one worker alias pair, five policy rows, two packaging
rows and a new worked-example page; both submodules now pin `^17.3.0`, closing
the 17.2-era skew.**

- **cad: the Mesh Health panel's "Fit to CAD…" button, ported
  message-for-message.** cad 3.19.0's `fitMeshToCadButtonClicked` →
  `handleFitMeshToCad` (always a STEP, no format/unit picks — `fitCad` writes
  AP214 in the mesh's own coordinates): the host gate, the one
  `showSaveDialog`, then `cadCompute.fitMeshToCad` → write → status post
  carrying the fit's report (`N faces (…), volume ratio, max deviation`) or the
  invalid-solid error (the file is still written; `valid:false` must be said),
  exactly as `provider.ts` does. `handlePromoteToBrep`/`handleRepairMesh` were
  the templates; the app adds no `assertMeshingJobActive` equivalent because
  its compute RPC path already serialises per call. Plumbing:
  `cadCompute.worker.ts` spreads the new `meshFitCad` module beside
  `printabilityHost` (`assertNoCollisions` guards the new `fitMeshToCad` name),
  and `cadComputeClient.ts` binds it (first non-`extensionPath` meshio-layer
  call — it takes `(bytes, format, options, external)` and resolves the staged
  tree itself through `runtimePackage.ts`, app-side too).
- **cad: no other host port.** libMesh `.xda`/`.xdr` (+gz/bz2) and `.cad.json`
  open, the FE Mesh panel gains the 17.3.0 solver-result export targets, and
  the `iga_*` tools are MCP-only — all webview/kernel-side, so apart from the
  Fit-to-CAD button (whose `#mesh-health-fit` markup flows through
  `viewerBodyHtml()` wholesale and is anchored in `webviewPages.test.ts`) the
  3.19/3.20 changes need no further `cadHost.ts` code. meshio++ 17.3.0 grew
  +558 KB with a byte-identical loader surface, so no staged-tree logic
  changed.
- **mesh: reclassification, not a port.** mesh 5.13.0's STEP/IGES/glTF reads,
  auto-fitting `.step` writer, igaRefine/igaSample derive kinds and lazy
  full-artifact loads run entirely inside the submodule's own
  providers/workers behind the shim; 5.14.0's `case_optimization_cad` and its
  Runs command/panel button ride `showQuickPick`/`showInputBox`/
  `showSaveDialog`/`showInformationMessage`, all pre-existing shim surface, and
  the CAD export-group glyph arrives with `FILE_MENU_HTML`. **Policy grew five
  rows** (81 CAD + 52 mesh = 290 total): `cad__fit_mesh_to_cad` (write: STEP +
  optional `cadJsonPath`), `cad__iga_refine` (write: a new `.cad.json` always),
  `cad__iga_sample`/`cad__iga_evaluate` (read), `mesh__case_optimization_cad`
  (write); `toolPaths.ts` scopes the write trio (`cadJsonPath` included;
  `meshPath`+`outputPath` for the optimization tool) and the write-tool list in
  `chatToolPolicy.test.ts` grew with them, plus the new
  `mesh__case_optimization_cad` prompt sentence. **Routing reclassified**:
  STEP/IGES/glTF are no longer CAD-only — `SUPPORTED_MESH_EXTENSIONS` claims
  them, so per the overlap rule (cad's own occt/three pipelines → the active
  mode wins; cad's meshio bridge → mesh wins) a `.step` double-click from OS
  launch still lands in CAD (`launch.ts` pins `activeMode: "cad"`) while an
  open from a mesh tab reads its skin; `.plt` stays CAD-only (no mesh reader
  key) and the six 17.3.0 result formats route to mesh through both sides'
  meshio bridges. The two `test/router.test.ts` blocks pin exactly that.
- **Packaging grew by two rows**: `plt` and `meshb` joined the
  `fileAssociations` (108 total); everything else of the new suffix set
  (step/stp/igs/iges/glb/gltf/xda/xdr/…, cad.json, d3plot, t19, xplt, rst) was
  already there from earlier bumps. The staged `out/meshio/` tree now lists
  **eight** wasm files (lean, `_mt`, `_full`, `_full_mt`) plus
  `THIRD_PARTY_NOTICES.md` — `doc/guide/development.md`'s checklist says so.
- **Examples and docs carry the feature**: `guide/tutorial-mesh-to-cad.md`
  (built, linked in the VitePress nav) plus `doc/public/examples/fit-cad/` — a
  100k-triangle sphere fitted live to one exact spherical face
  (`volume ratio 1.0002, deviation 0.2964 mm`) and refined
  ([7,5]/35 → [10,7]/70 control points) through the bundled servers; the
  format tables, `cad-mode.md`/`mesh-mode.md`/`file-formats.md`/`README.md`
  and the counts (64/53 readable/writable, 88/62 suffixes) all re-derive from
  `tools/format-registry.mjs`.
- **Verified:** `typecheck`; full unit suite (922 passed + both MCP runtime
  gates); `check:packaging` (64/53, 108 associations); live `tools/list` of
  both bundled servers (81 CAD + 52 mesh, the five new names, policy equal);
  live `fit_mesh_to_cad` → STEP+`.cad.json` → `iga_refine` on the STL cube and
  sphere fixtures, and mesh-side `.step` export auto-fit re-read through
  `mesh_info`'s NURBS counts followed by `mesh_derive igaRefine` (6 patches →
  1548 cells); theme guard and `docs:build`.

**The cad 3.17.0 → 3.18.0 + mesh 5.11.0 → 5.12.0 jump needed one host port,
one new picker mode, three policy rows and one packaging row; meshio++ moved to
17.2.0 and the pin skew reopened.**

- **cad: the Printability panel, ported message-for-message.** `provider.ts`
  answers `printabilityRequest` with `printabilityResult` / `printabilityError`
  over `docPipeline.checkPrintability`, reducing either source to welded
  triangles (B-rep via `readOcctSource` + `replayTail`; mesh via the webview's
  serialized, already-edited STL) and refusing display-only formats by name;
  `cadHost.ts` ports the handler with the usual epoch guard,
  `cadComputeClient.ts` binds `checkPrintability` and the worker spreads
  `printabilityHost` (`kernelActivity.ts` already keys it to OCCT, so
  `test/cadKernelStatus.test.ts` passes unchanged). The bundled starter limits
  (`dist/process-limits/starter-limits.json`) are read tolerantly through
  `bundledProcessLimitsPath` and staged by `esbuild.mjs` (preflight +
  copyArtifacts) as `out/cad-runtime/dist/process-limits/…`. The panel itself
  is webview-created; the generated CAD page gains `printability-panel` markup
  via `viewerDom`, and `test/webviewPages.test.ts` anchors it.
- **cad: `.amf` is a display-only import.** `fileRouter` gained it beside
  3MF/Collada (`strategy: "three"`, `DISPLAY_ONLY_MESH_FORMATS`), three's
  `AMFLoader` builds the scene in the viewer (plain or zipped, material/mesh
  colours, declared unit seeds the Units dropdown), so the parent adds the
  `electron-builder.yml` association (the check now covers 106 routed
  suffixes), a router test case and
  the docs rows. The host's triangle-dependent operations refuse it by name
  through the same guard, and `check_printability` reports it as
  unsupported like every other display-only format.
- **mesh: result conversion and plot ownership resolution, no host port.**
  `case_export_results` and `plot_run_resolve` are served by the bundled MCP
  server. The interactive route is the new File ▸ **Convert Results to Other
  Formats…** item → `activeMeshHost().dispatchCase("exportResults")` (the
  packSeries precedent); mesh's `showQuickPick({canPickMany: true})` needed a
  real multi-select mode in `services/quickPick.ts` + the picker page
  (checkbox column, Space/click toggles, Enter confirms, Esc cancels) and the
  shim's `canPickMany` passthrough — single-pick callers are unchanged.
  `RunManager.autoConvertResults` needed nothing: the existing OutputChannel
  shim covers it. `dist/sheet-templates/starter-templates.json` (emitted since
  cad 3.16.0 but never staged) joined `copyArtifacts` so the chat's
  `cad__list_sheet_templates` sees the bundled starters.
- **chore: meshio++ 17.2.0** (mesh `^16.42.0` → `^17.2.0`; cad still declares
  `^16.42.0` and resolves the same staged tree, so the skew is back across a
  major — the two runtime parity tests are the gate). `meshioFormats.ts` is
  unchanged, so the documented counts stay 61 readable / 49 writable; policy
  grows three rows (285 total: 77 CAD + 51 mesh) with a
  `mesh__case_export_results` scope row, and the chat prompt gains the three
  tools' sentences.
- **Verified:** `typecheck`; `npm run build:app` copied 56 artifacts with both
  `out/cad-runtime/dist/process-limits/starter-limits.json` and
  `out/cad-runtime/dist/sheet-templates/starter-templates.json` landing, the
  generated CAD page carrying `printability-panel` and the picker bundle
  emitting `pickedMany`; `check:packaging` (61 readable / 49 writable — it had
  been failing on the missing `amf` association — and 106 routed suffixes);
  the theme guard and `docs:build`. The unit suite, the bundled-runtime MCP
  tests and the screenshot pipeline (the viewer visibly changed) are left to
  CI per this session's instruction.

**The cad 3.16.0 → 3.17.0 + mesh 5.10.0 → 5.11.0 jump needed one host port,
no new workers, no new settings and four policy rows plus one packaging row.**

- **cad: the FE Mesh quality gate, ported message-for-message.** `provider.ts`
  keeps the last generated MSH text per document (`lastMshText`, reset at each
  generate start) and answers `qualityGateRequest` with `qualityGateResult` /
  `qualityGateError` over `docPipeline.checkMeshQuality`. `cadHost.ts` ports
  all three (field, reset + store in `meshingGenerate`, handler before
  `passagesRequest`) plus the one-line `checkMeshQuality` binding in
  `cadComputeClient.ts` — the worker already spreads `meshioService`, and
  `kernelActivity.ts` already keys it to meshio++, so
  `test/cadKernelStatus.test.ts` passes unchanged. `Part.density` (per-Part
  material density driving BOM/solid mass) flows through the imported protocol
  and sidecar types with no host change; the density input, the quality-gate
  row, the coincident-point prompt and the Geometry display mode are all
  webview-created, so the generated CAD page needs no markup change.
  `cad__check_mesh_quality` and `cad__segment_mesh_surface` join the table as
  `read` (facts-only; the deviation map's optional PLY is what keeps its
  sibling `write`). meshio++ 16.42.0 on both sides — the skew is closed.
- **mesh: ROM + optimization problemtypes, strong CoSimulation, no host code.**
  Four ROM trainers (`romStructural`/`romThermal`/`romFluid`/`romPotentialFlow`,
  family `reduced`) plus `Structural Optimization` (family `optimization`) join
  the built-ins; CoSimulation gains strong coupling, N interface pairs and ALE
  mesh motion; FSI/CoSimulation are ported to Python (`coupled.py` parity);
  `collections`/`caseAddress`/`applications`/`interfaceCheck`/`kratosAppProbe`
  are the new pure infrastructure. The providers run verbatim: no new
  `vscode.*` API, no new `globalState` key, no new setting (a `package.nls.json`
  i18n refactor only), no `meshBody()` edit (`pt-collections` rides the
  imported `SIDEBAR_HTML`; the optimization panel is dynamically created).
  Two REAL shim changes. First, the fake webview's `onDidReceiveMessage` now
  keeps **multiple listeners and replays the retained inbox to each as it
  attaches** — mesh 5.11.0's `PreviewSession` registers its own `ready`
  listener beside the provider's main handler, and the old single-slot +
  drain-once behavior swallowed `ready`, leaving the open handshake
  (documentInfo, engineStatus, the model post) permanently unstarted. Second, 
  `openLatestResults` learned mesh 5.11.0's `outputFolder` option: the
  optimization problemtype's Design-fields button opens
  `kratos.vtk.openLatestResults` with the folder the case's
  optimization_parameters.json names, and the hook (typed options passthrough
  + `{folder}` in the no-results toast, new i18n keys, default stays
  `vtk_output`) is what makes design fields open at all instead of a silent
  no-results toast.
  Policy grows two rows (`mesh__case_optimization` `write` — optional CSV like
  convergence — plus its `toolPaths.ts` scope row; `mesh__case_rom` `read`,
  no row) and `case_validate`'s `checkInstall` probe needs none. Routing gains
  `.cad.json` (new `fileAssociations` row) and `.fil`/`.op2` writers: 61
  readable / 49 writable in `doc/index.md`, `file-formats.md`,
  `getting-started.md` and the chat prompt.
- **Verified:** `typecheck`, full unit suite (919 passed, 1 pre-existing skip),
  `check:packaging`, theme guard, generated pages carrying `pt-collections`
  and the CAD legend/mode button, and copied-server tool lists matching the
  policy table in both directions (282 total: 76 CAD + 49 mesh).

**The cad 3.14.0 → 3.16.0 + mesh 5.5.0 → 5.10.0 jump needed five host ports,
one new worker, two settings and three policy/packaging rows.**

- **cad: the OpenSCAD Customizer, ported message-for-message.** `provider.ts`
  grew `scadParams`/`scadOverrides` (posted on `ready` for a `.scad` document
  only) plus a `scadApplyOverrides` handler, an eighth sidecar
  (`<model>.scad-params.json`, `scadOverridesStore.ts` — the node:fs twin of
  the other seven, with `ScadValue` parsed through cad's pure
  `parseScadOverridesJson`), and `resolveEffectiveSource`'s new `defines`.
  `cadHost.ts` ports all four: the two posts, the handler, the store, and the
  `defines` injection inside `readOcctSource` — **the choke point every `.scad`
  call site already goes through**, which is why one edit there covers open,
  every edit's re-tessellation, BOM/hole-table/clash/health/measure, meshing and
  export at once. The preprocess archive carries the sidecar both ways. NOT
  ported: the source/sidecar watchers that re-post on an external change, for
  the same reason `edits.externalFrom` is not (KKSS has no source watcher), so
  the field stays optional exactly as `protocol.ts` documents.
- **cad: clash clearance.** Both `clashCheck*Request` handlers take
  `minClearance`, with the provider's own guard (finite, `>= 0`) so an unusable
  value never reaches OCCT, and the all-pairs variant folds it into the same
  options object the budget already used.
- **cad: `color()` → Parts.** `handleBRep` now returns the base shape's colour
  groups (the worker carries them on `BRepResult`; nothing to bind) and
  `loadModel` chains them into `autoCreateCsgColorParts`, which keeps the
  provider's two real guards: only with an **edit-free replay tail** (with ops
  applied the colours describe a base the user has since reshaped) and only
  with **no Parts yet** (an authored grouping always wins). Neither guard is
  cosmetic — dropping either invents membership the geometry does not have.
- **cad: `documentInfo.relativePath`** for Copy reference, relative to the
  **explicit** project root only and only while the document really sits inside
  it (the `workspaceFolders` safety invariant means there is no other root to
  use, and an invented relative path would be quoted into a copied reference).
- **cad: `.3mf`/`.dae` refusals** via `requireComparableMesh` — see the routing
  bullet above for why "by name" is the requirement.
- **mesh: a new worker, not a new feature.** `meshioReadWorker.js` needs a
  preflight entry and a `copyArtifacts()` line, plus
  `configureMeshioReadRunner(runMeshioReadInWorker)` in `meshHost.ts`. Nothing
  else in the parent changes: the providers run verbatim, and the whole
  cancellation surface (mesh 5.10.0 extended it to parsing and derived
  exports) is built on Node's `AbortController`, so the **shim needed no
  change at all** — every new `vscode.*` call (`showOpenDialog` for
  Compare-in-split, `withProgress` + `onCancellationRequested`, a modal
  `showWarningMessage`, one `getConfiguration` read) is already covered.
- **The generated mesh page gained one fragment.** mesh 5.10.0's command line
  is a new `COMMANDLINE_HTML` in `buildPreviewHtml`, between `#main` and the
  status bar; `webviewMarkup.ts` imports and inserts it, and the new View/Advanced
  menu buttons arrive with the imported fragments. Nothing else changed the
  markup, no new `--vscode-*` or `--ds-*` variable, and the theme guard passes
  untouched. The command line is **purely webview-side** (its own menu button
  and `/` shortcut), so it needs no native menu entry — the same rule as every
  other action reachable from a menu KKSS leaves visible.
- **Settings and policy.** `kratos.plots.persistentCache` is a registry row
  (boolean, default off) with the `kratos.plots` section mapping; the plot
  cache lives under the app's mesh storage, not beside a document, so no
  sidecar/cloud change. `mesh__plot_preset` joins the table as `write` (its
  twin's rule: read-shaped until `evaluate`/`threshold`/`differences`, and
  `outputPath` writes a CSV) with **no** `toolPaths.ts` row — its `params` is
  opaque and can carry a table path, so a project-folder grant could not
  account for every path. cad's 74 tool **names are byte-identical** across the
  bump: no new rows, and no read→write flip (the 11 revision-guarded write
  tools were already `write`).
- **Verified:** `typecheck`, the full unit suite (919 passed, 1 pre-existing
  skip), `check:packaging` (which had been **failing** on the two missing
  associations until this change), the generated pages carrying
  `#commandline`/`#scad-panel` in upstream's order, all four meshio++ WASM
  variants staged at 16.41 with `out/meshioReadWorker.js` beside `main.js`,
  and **both** bundled-runtime MCP tests green against the one shared tree —
  the last being the gate on meshio++ 16.41 vs cad's `^16.31.0`.

**The cad 1.13.0 → 2.3.0 jump (five upstream releases at once) needed a real
port, not just a gitlink bump.** Two classes of change, both in
`app/main/cadHost.ts` (the 1:1 port of `cad/src/provider.ts`):

- **Save-in-place's `bakedThrough` watermark had to be threaded through every
  replay path, not just read.** cad 2.1.0 added baking the unbaked op tail
  into the CAD source file itself (`cad__save_model`); the sidecar's
  `bakedThrough` field says "ops[0..bakedThrough) are already IN the file —
  only replay the tail." `cadHost.ts` had zero awareness of this (it predates
  2.1.0), so every kernel-replay call site (mass properties, measure, entity
  facts, op preview, export, mesh-input re-export, selector healing,
  silhouette/sheet export — about a dozen sites) now wraps `this.currentEdits`
  in `replayTail(this.currentEdits, this.currentBakedThrough)` before it
  reaches the kernel, while the Edits-panel-facing full list (macro recording,
  the `"edits"` message, the sidecar write itself) stays untouched. Getting
  this wrong would silently double-apply already-baked ops on reopen — a
  correctness bug, not a missing feature — so it was ported before anything
  else. `rebindPartsOnChange` needed the same tail-diffing (both op lists
  replay against the *current, possibly-baked* bytes) and, while already
  there, picked up cad 1.9.0's annotation-rebinding parameter it had also
  been missing (`rebindPartsAcrossOps`'s optional 7th arg). `writeEdits`'s
  local wrapper defaulted `bakedThrough` to 0 on every write until fixed —
  a second, independent way the watermark could have been silently dropped.
  KKSS still has no *interactive* bake action of its own (no Ctrl+S-bakes,
  no `rebindPartsAcrossSave` call) — it only has to correctly *respect* a
  watermark another process (the MCP tool, or a future KKSS feature) wrote.
- **Six new interactive panels/flows needed their own host handlers**, each
  ported message-for-message against `provider.ts` (its protocol types are
  imported directly from `cad/src/protocol.ts`, so a submodule bump changes
  what `WebviewToHost`/`HostToWebview` narrow to without any KKSS-side type
  duplication — only the *handlers* needed writing): the **Clash panel**
  (`clashCheckRequest`/`clashCheckAllRequest`, over the already-bound
  `checkInterference`/`checkInterferenceAll`), the Parts panel's **Copy BOM**
  (`bomRequest`, over `computeBom`), the **Primitives panel**
  (`primitiveRecognizeRequest` plus two button-clicked messages —
  `decomposeExportClicked`/`decomposeSaveMacroClicked` — mirroring
  `handlePromoteToBrep`/`macroSaveCurrent`'s existing structure), the
  **Mesh-operations panel** for meshio sources (`meshioOpsRequest`, mirroring
  `handleRepairMesh`'s save-flow shape), and **File ▸ Export Drawing
  Sheet…** (`exportSheetRequest` — a webview-toolbar action like the existing
  silhouette/technical-drawing exports, not a native menu item; cad's own
  VS Code command counterpart has no KKSS analogue, same as every other
  `cad-preview.*` command). Three kernel functions these needed
  (`exportDrawingSheet`, `readMeshioProvenance`, `decimateStlBoundary` — the
  last for Mesh Health's new **Auto-decimate** opt-in on an over-ceiling
  mesh) were already exported by the already-imported worker modules (the
  worker auto-spreads every export, per the `cadCompute.worker.ts` invariant
  above) and needed only a one-line typed binding each in
  `cadComputeClient.ts`. The **bundled starter macro library** (cad 2.2.0)
  needed `sendMacros`/`macroRun`/`macroDelete` to shadow-merge
  `dist/macros/starter-library.json` under the folder's own library
  (`mergeScriptLibraries`, stamping `readOnly` on the bundled rows) — plus a
  new `copyArtifacts()` entry, since that file is not part of any existing
  copy pair. Verified live (Playwright-Electron driving the real app via
  `window.__kkss.post`): Clash (single + all-pairs), Copy BOM, Primitives
  Recognize, Primitives Save-as-macro (end to end — the saved macro reappears
  correctly as non-read-only, with the right emitted variables), Auto-decimate
  (with and without the flag), and the bundled-macro merge (three starters
  list as read-only, a user save does not). Primitives Export and Export
  Drawing Sheet were verified up to `showSaveDialog` — a **native** OS dialog
  Playwright cannot drive, same limitation every pre-existing export flow
  using `promptSaveAndWrite` already has. The Mesh-operations panel could not
  be driven live: it needs a document opened through CAD mode's *own* Open
  dialog specifically (any meshio-overlap format opened via the normal
  file-open path routes to mesh mode instead, per `router.ts`'s
  `modeForFile`), which is itself a native dialog — verified by typecheck and
  line-by-line comparison against `provider.ts` instead.

CAD-Preview 3.4 adds two interactive protocol branches KKSS carries in its
host port: `meshSweepRequest` uses the shared `runMeshSweep` calculation with
document-owned cancellation checks before each run and output write;
`holeTableRequest` calls `computeHoleTable` through the existing
`massProperties` worker module. Free-text annotation notes share the existing
`.annotations.json` sidecar. Mesh 4.4's displacement multiplier stays in the
viewer and arrives through the normal mesh 4.4.1 bundle build.

**The cad 3.5.0 → 3.7.1 and mesh 4.6.0 → 4.9.0 jump needed one host port, one
deleted pair of shims, one new setting wired end to end plus a menu quick radio,
and no webview-markup change.** (cad 3.7.1 and mesh 4.9.0 are both the same
meshio++ 16.21.0 → 16.22.0 bump, which is a no-op release on both sides: no
reader, writer or API change, no new contributed setting, no new association, no
new MCP tool and no new `vscode.*` use — only the capability reason text for the
two readers meshio++ 16.17.0 gave a writer to, both of which stay deliberately
unrouted, so the writable count stays 38. The one user-visible gain is upstream's
corrected node ordering for 20-/27-node hexahedra, so `.exo`/`.e`/`.ex2` files
with higher-order cells now load correctly.)

- **cad 3.6.0 deleted the reason KKSS's two runtime loader shims existed.**
  `runtimePackage.ts` resolves an installed package and then a staged tree
  beside the bundle or two levels up — KKSS's own layout — so
  `cadMeshioLoader.ts` and `cadFtetwildLoader.ts` and both esbuild aliases are
  gone, `out/ftetwild` is copied from cad's own `dist/ftetwild` staging instead
  of `cad/node_modules`, and **one** meshio++ version has to serve both
  consumers. It does: mesh's lock is now cad's 16.22.0 (mesh 4.7.0 audited
  15.4.0 → 16.14.0 as an additive-only binding surface, and 16.22.0 ships the
  same four WASM files, threaded variant included). `test/cadMcpRuntime.test.ts`
  and `test/meshMcpRuntime.test.ts` are the prescribed verification, and both
  pass against the one tree.
- **cad 3.7.0's save journal is ported as the CONSUMER half only.**
  `meshSaveRecovery.ts` is pure with injected deps, so `cadHost.ts` runs
  `recoverInterruptedMeshSave()` in the `ready` hydration, before `readEdits`,
  gated on `MESH_SAVE_IN_PLACE_FORMATS`. KKSS opens no transaction of its own —
  File ▸ Save still only flushes sidecars and never bakes — so
  `beginMeshSave`/`endMeshSave` have no call site and `performSaveInPlace` has no
  counterpart to guard. What KKSS needed is the other direction: a transaction
  `cad__save_model` left in flight must be settled on open, or the viewer
  replays the same edit over geometry that already contains it. The provider's
  `vscode.workspace.fs` becomes node:fs, `askUnrecognised` becomes the modal
  picker (a dismissed picker is the `null` that means "keep"), and
  `withSourceWrite` is a no-op because this host has no source watcher to
  suppress. The `ask` branch posts as an **error**, every other branch as a
  status line — the provider's own rule, since that is the one case where the
  document may be showing geometry that does not match its edit history.
- **mesh 4.8.0's VTK-wasm renderer is a new setting that actually works, and it
  has a menu quick radio as well as a Settings row.**
  `kratos.preview.renderer` is a registry row (`nextOpen`), and because KKSS's
  page is a build artifact the host injects the two attributes and the one CSP
  token per load — see **Custom schemes** above. The runtime is copied as a tree
  and is deliberately optional, so an offline build or `KRATOS_VTK_WASM=skip`
  still builds and the setting falls back with a status line.
  **View ▸ 3D Renderer** carries the same entry as an `enumRadio`, beside the
  other mesh-viewer toggles and gated `enabled: !inCad()` like them — it is read
  when a Post-Processing preview's page loads, so it is meaningless in CAD. The
  Settings page stays canonical and the radio reads the same row, so they cannot
  drift. `enumRadio` grew two generic options for it: an `enabled` gate ANDed
  with the managed lock, and a per-value `disabledValue` + `unavailableNote` for
  an option this build cannot honour — VTK-wasm is marked *unavailable in this
  build* and refused when `rendererAssetsPresent(__dirname)` is false, which
  index.ts passes in as `meshRendererRuntime()` so the menu and the served page
  cannot disagree. The "applies to previews opened from now on" note is a
  `stateStore.onDidChange` toast in index.ts, not a menu click handler, so the
  Settings page produces it too. `tools/renderer-probe.mjs` drives all three
  cases plus the menu states against the real app; `npm run smoke` guards the
  radio's presence, options, default and mode gate on the real menu.
  Two deliberate non-additions: it is **not** in the Settings menu (View is
  where the viewer toggles live, and offering it in both menus would be noise),
  and switching it does **not** reload an open preview — reloading drops
  unsaved mesh operations, so the toast says the change applies to previews
  opened from now on, which is upstream's own semantics.
- **Nothing else needed a port.** No new `vscode.*` API, no new command, no new
  `globalState` key, and no new MCP tool name in either submodule (the
  `registerTool` lists are byte-identical across the bump, so `toolPolicy.ts`
  keeps its 58 + 26 + 4 + 30 split). `buildPreviewHtml` gained only the three
  renderer attributes, which is why `tools/webviewMarkup.ts`'s `meshBody()`
  replica is still element-for-element valid — and every id
  `app/renderer/theme/mesh-overrides.css` keys on (`#menubar`, `#file-menu`,
  `#file-menu-btn`, `#doc-chip`, `#theme-select`, `#properties-panel`) still
  exists after mesh's renderer refactor.
- **Eleven new solver-result readers, all filename-series.** mesh 4.7.0 routed
  `.fil`/`.rst`/`.rth`/`.d3plot`/`.t19`/`.op2`/`.xplt`/`.h5`; none reports its
  step count from a header, so none drives an in-file timeline. They route for
  free through `SUPPORTED_MESH_EXTENSIONS`, so the only parent-side work was the
  eight new `fileAssociations` and the readable count in the docs (42 → 49).
- **Verified live** (Playwright-Electron on the real app): vtk.js served with
  no renderer attribute and an unwidened CSP; VTK-wasm served with the
  attributes, `'wasm-unsafe-eval'` as the only added token, and
  `#vtk-wasm-canvas` present — i.e. genuinely drawn by VTK; VTK-wasm with the
  runtime moved aside falling back to vtk.js with `assets-missing` and still
  drawing; and, with that runtime moved aside, the View menu offering
  `VTK-wasm (experimental) — unavailable in this build` as a disabled item while
  vtk.js stayed selectable. `npm run typecheck`, `npm test` (632),
  `npm run check:packaging`, `npm run smoke` and `npm run e2e` all pass, on
  meshio++ 16.22.0 with all four WASM variants in `out/meshio/dist`.

**The cad 2.3.0 → 2.7.0 jump (four releases) needed one correctness fix and
four small ports; mesh 3.27.0 → 4.0.7 needed no code at all.**

- **Plane refs must be resolved before the first tessellation, and again in
  `loadModel`.** cad 2.5.0 lets a circle/rectangle/polygon profile be authored
  on a named plane (`planeId` + offsets) and carry *no* `center`/`normal`/`up`
  of its own; `occtOperations.addProfile` then skips it if it was never
  resolved. `provider.ts`'s `ready` does `Promise.all([readEdits, readPlanes])`
  → `resolvePlaneRefs` *before* `loadModel()`, and `loadModel` resolves the
  replay tail once more. `cadHost.ts` had read planes in a separate
  fire-and-forget after `loadModel()`, so a plane-authored profile **silently
  vanished on reopen** (a negative control against the pre-fix host: 6 faces
  vs 7, and the host posted unresolved ops). Both spots are now ported; keep them
  in step with the provider.
- **The four ports** (all in `cadHost.ts`, message-for-message against
  `provider.ts`): `meshPresetApply`/`SaveCurrent`/`Delete` + `sendMeshPresets`
  (the FE Mesh panel's saved presets), `standardPartsThumbsRequest`,
  `clashCheckAllRequest`'s `maxPairs`/`maxBooleans` budget (the result now also
  carries `totalPairs`/`checkedPairs`/`screenedPairs`/`partial`; the pair-count
  assertion **stays** — a bounded run still returns one row per pair, the
  over-budget ones flagged `unchecked` and never reported clash-free), and
  `opBuckets` on `opPreviewResult`.
- **The preset library is the second per-*folder* sidecar**
  (`cad-preview-mesh-presets.json`, `MESH_PRESET_LIBRARY_NAME` beside
  `MACRO_LIBRARY_NAME`), so it is written through `writeFileAtomic` (two tabs in
  one directory share it) and is **excluded from cloud write-back** for the same
  reason the macro library is. Its bundled starters ship at
  `out/cad-runtime/dist/mesh-presets/starter-presets.json` — another
  `<extensionPath>/dist/…` pair in `copyArtifacts()`, and what the chat's cad MCP
  server reads for `list_mesh_presets`.
- **The thumbnail cache is module-level, not per host.** The provider keeps one
  `ThumbCache` for every open document (the catalog is document-independent), and
  a `CadHost` is per tab — so it sits beside `liveHosts`. `lastPartsSearch` is
  per-session, nulled in `disposeSession()` and re-checked before the post, so a
  slow image fetch can never paint into a closed tab or a replaced document.
- **Deliberately not ported: `cad-preview.zoomToSelection`** (the command and its
  `zoomToSelection` relay) — like every `cad-preview.*` command it has no KKSS
  analogue, and the Select menu's own button is purely webview-side. Recorded in
  `cadHost.ts`'s header beside SpaceMouse and the Models view.
- **mesh 4.0.7 is not a breaking release.** The `4.0.0` number was a hand edit in
  an ordinary feature commit (no tag, no changelog entry; 4.0.1/4.0.2 were burned
  by the submodule's own `reinstall-local.sh`). Audited: zero new `vscode.*`
  APIs, `extension.ts` byte-identical, both provider constructors unchanged,
  `buildPreviewHtml` unchanged (the new Variables section arrives through the
  imported `SIDEBAR_HTML`), no new `globalState` key, no new external import.
  What did move: one new MCP tool (`mesh_capabilities`), meshio++ 12.0.0
  (same four files, and MED/CGNS/Tecplot now open with a real timeline scrubber),
  vtk.js 37, and `toWireModel`, which copies every field array on every model post
  to dodge a VS Code transport bug Electron does not have — pure overhead here,
  and not fixable without editing the submodule.
- **`handleBRep`'s `geometry` post is the provider's full message.** It carries
  `autoFit`, `opOutcomes`, `guideIds` and `opBuckets` beside meshes/edges/points,
  so the Edits panel flags an op the kernel skipped and `guide: true` geometry is
  dimmed. The kernel replays only the unbaked tail, so its op indices are
  tail-relative; `cadOpOutcomes.ts`'s `rebaseOpOutcomes` pads the baked prefix as
  applied and shifts outcomes and buckets by `bakedThrough` (identity at 0) — the
  provider's inline rebase, extracted to be testable. `autoFit: false` forces a
  re-frame: `ready`'s `loadModel(false)` is a genuine open, the edits handler's
  default `loadModel()` is an edit-driven rebuild.
- **Verified live** (Playwright-Electron, message capture on the cad view's
  `webContents.send`): plane-authored profile survives reopen; the four bundled
  starters list read-only, Apply writes `<model>.mesh.json` + `.geo`, and Delete
  of a starter is refused; a bounded clash run over `as1_pe.stp` reports
  `checked=1 of total=6, partial`; the copied CAD and mesh MCP servers list
  exactly 56 + 23 tools, matching `toolPolicy.ts` in both directions. Not driven:
  the preset **Save** flow (its name prompt is a native modal) and thumbnail
  fetching (needs the network catalog).

**The cad 2.7.0 → 3.0.0 jump (a chrome redesign) needed two host messages, one
readiness tracker and eight theme variables — no CAD behaviour changed — and
mesh was then redesigned to match it.**

- **`kernelStatus` and `documentInfo` are the only new protocol.** Without them
  the page is inert: the status bar reads "Kernels idle" forever and `#doc-chip`
  never unhides (and the build fails first, on eight `--vscode-*` variables cad
  3.0.0 uses — `badge-*`, `charts-yellow`, `disabledForeground`,
  `gitDecoration-modifiedResourceForeground`, `list-inactiveSelectionBackground`,
  `sideBarSectionHeader-background`, `testing-iconPassed` — now in
  `vscode-vars.css`). `CadHost` ports the provider message for message.
- **Kernel readiness is inferred from calls, and the tracker lives outside
  Electron.** `app/main/cadKernelStatus.ts` feeds cad's own pure reducer
  (`kernelActivity.ts`); `cadComputeClient.ts` emits `start`/`success`/`failure`
  around every RPC and `reset` when the worker dies, and `cadHost.ts` fans one
  module-level subscription out to every `liveHosts` entry (one worker serves
  every tab). **`KKSS_FN_ALIAS` is load-bearing:** cad keys `kernelsFor()` on its
  `DocumentPipeline` names, and KKSS spells two differently —
  `loadBRepCachedInWorker` (the main B-rep load) must map to
  `loadBRepCachedForDocument` or OCCT never reads ready after a plain open.
  `test/cadKernelStatus.test.ts` fails on any `cadCompute` method that is neither
  known to cad's table, aliased, nor explicitly kernel-free. The chat's separate
  `kernel-worker.js` child is a different process and does not feed this.
- **The document chip is a faithful port, and that has a visible consequence.**
  `isDocumentDirty()` is cad's predicate: unbaked tail on a source that can bake
  (STEP/IGES/BREP, STL/OBJ/PLY). **File ▸ Save in CAD mode bakes** (see "Interactive
  bake" below), which advances `bakedThrough` and clears the chip; until then an
  edited such file honestly reads "N unsaved edits" — the source file does not
  contain what is on screen (`doc/guide/cad-mode.md`).
  `syncDocumentInfo()` is deduplicated and reset in `disposeSession()`.
- **The shell learns panel state from main, never from its own clicks.** A
  `panels {terminal, chat}` message (`pushPanels()` in `index.ts`, called from all
  three toggle functions and replayed on `shellReady`) drives `aria-pressed` on the
  Terminal and Chat buttons; Jobs keeps its own `jobs` message because it carries a
  count. `toggleJobs` must push too — opening Jobs closes Chat.
- **mesh was redesigned onto cad's language on its own `redesign` branch** (six
  commits over `kkss.dev`, fast-forwarded into it; the plan is to port them to mesh
  master). Same rules as cad: `--ui-*` metrics only, colour via `--ds-*`/`--vscode-*`,
  `uiGlyphs.ts` for chrome and the generated TikZ set for menus/ops, no
  transitions. mesh's `src/test/styleTokens.test.ts` fails on a literal
  font-size/radius. Structural additions the parent depends on: `#statusbar`
  (`STATUSBAR_HTML`, last child of `#app`), `#doc-chip`, `#advanced-group`, the
  one-row dock (`#nav-controls`), and `--side-width`/`--nav-height` custom
  properties. `meshBody()` mirrors all of it via the shared exports.

**The CAD MCP kernel must be bundled by KKSS.** The copied upstream worker
requires external Gmsh/meshio/fTetWild packages from the extension's
`node_modules`, so merely starting the MCP server and listing its tools can
succeed while every kernel operation fails. `cadMcpWorkerConfig` builds the
unchanged upstream entry with the same aliases as the interactive compute
worker into `out/cad-runtime/dist/kernel-worker.js`. OCCT's imported WASM
path is beside that bundle; meshio and fTetWild resolve the shared trees two
levels up. `copyArtifacts()` must never replace this bundle with upstream's
artifact. The bundled-runtime regression test exercises OCCT and meshio.

`setScreen()` refreshes the native menu after `main.setScreen()` so mesh-only
actions, including packing, reflect the active mode. Recent-file notifications
fire before that switch and cannot keep enabled states current on their own.
The smoke harness checks file-open and explicit CAD/mesh switches.

**The cad 3.10.1 → 3.12.0 + mesh 5.1.0 → 5.2.1 jump needed one host port
(remesh), two settings, one staging fix and three policy rows; mesh needed no
code at all.** (cad 3.11.0 = MMG remeshing for FE meshes; cad 3.12.0 =
conformal multi-body meshing default-on, optimize enum, per-Part structured
meshing, OpenSCAD backend/library-paths/Customizer. mesh 5.2.0/5.2.1 = VTK-wasm
re-pin, late-binding empty preview, plots default to the displayed field.)

- **`remeshRequest`/`remeshResult`/`remeshError` are ported message-for-message
  against `provider.ts`.** `app/main/cadHost.ts` validates via cad's own
  `validateMmgOptions`, asks for an unused `.med` path (source path, non-`.med`
  suffix and pre-existing output/sidecar all refused, rechecked after the worker
  runs since a remesh takes minutes), then runs file mode (original FE bytes +
  node:fs sibling companions, with the display-edits-not-baked warning when the
  tail is non-empty) or generated mode (fresh `generateMesh` from the current
  edited geometry, carrying its warnings) through `cadCompute.remeshMesh`,
  rebinds regions via `convertToStlBoundaryWithRegions` +
  `buildPartsFromMeshioRegions` + cad's own `remeshedParts`, and writes the new
  `.med` + Parts sidecar. Cancellation rides the existing `runOwnedJob` +
  `jobStatus` shape with a `meshingJobSettled` finally, like every other
  meshing flow; the VS Code dirty-buffer guard has no KKSS counterpart (no
  caller checks it) and is skipped. `cadComputeClient.ts` gains the one-line
  `remeshMesh` binding (it keys `meshio`+`mmg` in `kernelActivity.ts`, so
  `test/cadKernelStatus.test.ts` passes with no alias change).
- **The MMG JS wrapper must be staged, not just its WASM.** `getMmg` resolves
  the wrapper at runtime via `runtimePackage.ts` (installed package, then
  `<bundle dir>/mmg`, then two levels up) and reads only the binary via
  `extensionPath/dist/mmg-core.wasm`. KKSS ships no `node_modules`, so
  `copyArtifacts()` mirrors `cad/node_modules/@loumalouomega/mmg-wasm/dist/`
  to `out/mmg/dist/` (both workers converge there) alongside the existing
  `out/cad-runtime/dist/mmg-core.wasm` copy; `esbuild.mjs` preflights both.
  Without the wrapper every `remeshMesh` call died with `was not found` while
  listing tools still succeeded — the same shape as the kernel-worker invariant
  above.
- **Two settings, both `nextOpen` CAD Viewer rows.** `cadPreview.openscadBackend`
  (`auto|cgal|manifold`, default `auto`) and `cadPreview.openscadLibraryPaths`
  (`stringList`, default `[]`) are registry entries with `vscode` mappings and
  `CAD_DEFAULT_KEYS`, so `readOcctSource` spreads all three into
  `resolveEffectiveSource` at every call site (the provider spreads
  `readScadSettings()` the same way). The MCP child keeps its env-twin contract
  (`OPENSCAD_BACKEND`/`OPENSCADPATH`, like the existing `OPENSCAD_BINARY`
  escape hatch) — stateStore settings never reach it. New `en.json`/`es.json`
  keys cover the labels/descriptions.
- **Six policy rows: 68 → 74 CAD tools (153 total).** `cad__remesh_mesh`
  (write — always writes a new `.med` + sidecar), `cad__convert_scad` (write —
  writes a new `.csg`), `cad__list_scad_parameters` (read — text only),
  `cad__list_layers` (read) and `cad__set_layer` / `cad__assign_layer` (write —
  the `<model>.layers.json` panel tools).
  `test/chatToolPolicy.test.ts` pins the 153 total, the 74 CAD split and the
  writes list, plus the exact-name match against both submodules'
  `registerTool` lists. `optimize`'s boolean→enum coercion, the `conformal`
  default and `Part.meshStructured` flow through the already-imported cad
  source modules with no host change; no new extension, `vscode.*` API,
  `globalState` key or theme variable on either side.
- **Verified live:** worker `remeshMesh` over `cad/examples/MED/two-material-tets.med`
  (5→7 nodes, 2→8 cells, regions kept, field-drop warning) and MCP
  `remesh_mesh` (new `.med` + `.parts.json` on disk), `list_scad_parameters`
  over `cad/examples/OpenSCAD/parametric.scad`, copied-server tool lists (71 +
  44, matching the policy table both directions), `typecheck`, full unit suite,
  `check:packaging` and `docs:build`. Plots-default-to-displayed-field only
  affects the Quick-plot new-curve default; explicit recipes are unchanged.

The verification uses the existing block STEP fixture for wrap (shell volume
120) and guided loft (4139.06 versus 4105.01 without a rail), and the VTK
series for XDMF packing at times 2/4/6. Packing creates a required `.h5`
companion beside the `.xdmf` index; the native menu and `mesh_pack_series`
both use the upstream packer. Mesh's existing tests cover selective refinement,
material-preserving level sets, and packed timeline round trips. The generated
mesh body matches `buildPreviewHtml` with `startEmpty` omitted; all four
meshio runtime files ship. Format routing tables, not approximate prose
counts, define the supported read/write formats.

**The cad 3.12.0 → 3.13.0 + mesh 5.2.1 → 5.3.0 jump added layers on both
sides, synced bidirectionally.** (cad f53c7ed = persistent layers +
layer-filtered drawing exports; mesh 5.3.0 = user view layers, former roadmap
item 4.) `cadHost.ts` ports the layers session (`currentLayers` +
never-recycled `layer-N` counter, `layersChanged` autosave, `ready`
hydration, rebind as the 8th `rebindPartsAcrossOps` arg, preprocess ZIP
round-trip, `pickLayersFilter` for drawings); the mesh providers run verbatim,
so post side needs no host code — only `MESH_VIEW_SIDECAR` staging in
`cachePathCore.ts` (view layers otherwise vanish on cloud round-trips).
`app/main/services/layerSync.ts` (pure, `test/layerSync.test.ts`) exchanges
names/colours/visibility/lock — never membership — union-only,
last-writer-wins, converging; triggers are `onMeshExported` (now carrying the
source path) and shared-format open/focus, never a watcher. Policy grows three
more rows (`list_layers` read, `set_layer`/`assign_layer` write: 74 CAD, 153
total). mesh 5.3.0 also refuses non-positive material densities at generation,
which forced the structural tutorial's `DENSITY: 0` to physical 7850 kg/m³
(`tools/tutorials/cases.mjs`).

**The cad 3.13.0 → 3.14.0 + mesh 5.3.0 → 5.5.0 jump added compressed-glTF
fidelity on the CAD side and cancellable workers, batch recipes, preflight,
convergence/monitors and linked previews on the mesh side.** (cad 3.14.0 =
point-N curve refs, typed command bar, OBJ `.mtl` + PLY vertex colours,
Draco/meshopt glTF, XCAF tree (read synchronously, see below); mesh 5.4.0 = batch op queues + named
recipes + companion-aware manifests, ~65 material presets, grouped
problemtypes + generic CoSimulation; mesh 5.5.0 = cooperative solver stop,
flat SubModelPart list, reopenable view state, case preflight, convergence
history + saved monitors, cancellable analysis/series-scan/oracle/meshio-write
workers, linked previews. meshio++ 16.31.0 → 16.32.0 is audit-clean: same
four WASM files, no routing/timeline change.)
`cadHost.ts` threads a worker-side `decodeGltfGeometry` decode into
`gltfBuffers` (WASM decoders never run host-side), passes
`deferAssemblyTree: true` to `loadBRepCachedInWorker`, so the geometry is shown first and the STEP assembly follows (`resolveAssemblyTreeForDocument` → a second `tree{upgrade:true}` post, epoch-guarded; a flat tree stays on any failure). New worker surface in
`cadCompute.worker.ts`/`cadComputeClient.ts` (`gltfDecode`,
`resolveAssemblyTreeForDocument`; both match their pipeline keys, so
`cadKernelStatus.test.ts` needs no alias change) and in
`cadBRepCache.ts` (options passthrough + worker-side resolve). `esbuild.mjs`
preflights and stages `cad/dist/draco/` twice (`out/cad-runtime/dist/draco/`
for the kernel workers + headless render webview, `out/renderer/dist/draco/`
web pair for the interactive viewer, whose `../dist/draco/` lookup resolves
under `out/renderer/`) and mesh's four new workers beside `out/main.js`;
the CAD page CSP gains `'wasm-unsafe-eval'` + `worker-src blob:` for the
decoders. `meshHost.ts` mirrors `activate()`'s `configureOracleRunner` /
`configureMeshioWriteRunner` and the linked-preview `pickPeer` (modal
quick pick). New setting `kratos.recipes.extraPaths` (registry row +
`vscode` mapping, en/es strings). Policy grows two `write` rows
(`mesh__case_convergence`, `mesh__case_monitors`: 46 mesh, 219 total) with
`toolPaths.ts` scope rows; the chat system prompt gains the cooperative-stop
rung, preflight/convergence/monitors, batch presets and coupled problemtypes.
`<stem>.kratosmonitors.json` joins the cloud sidecar set (`sidecarSuffixes.ts`
+ `cachePathCore.ts` + `cloudCachePath.test.ts`); the transient
`<stem>.kratosstop` sentinel deliberately does not. Point-N writeback stays
MCP-only (matching the provider, which never writes back interactively), and
`meshBody()` needs no edit (it imports the SIDEBAR/VIEW/ADVANCED fragments,
so the new buttons arrive with the bump).

## Guards, checks and transfers added for trust and safety

- **Repeated tool calls and looping replies** (`chat/repetition.ts`): the same call with the same result three times ends the turn with **Continue anyway**; waiting and status tools are exempt. A reply whose last 600 words are 70% repeats is cut and asked once more (`askUnlessLooping`); the subscription runtimes only stop.
- **Safe mode** (`services/safeModeCore.ts`, `safeModePrompts.ts`): `--safe-mode`, offered after two failed starts, runs on a temporary `userData`. The failed-start record lives in the real one and is reset once the shell is up.
- **Runnable content** (`workflows/runnableContent.ts`): listed before a project import and by `app__project_runnable_content`. It reads names only and runs nothing.
- **Undo a turn** (`chat/turnUndo.ts`): files named by a write tool are kept in memory before it runs; undo refuses as a whole if any changed since, and names tools it cannot cover. Only the user can undo.
- **Undo of queued runs** (`workflows/turnRuns.ts`): runs and studies that appeared during a turn are removed through `ProjectStore.update`, never by restoring `project.json` (the queue keeps writing it). All checks happen before anything changes (busy or uncertain task, dependent or derived run, changed artifact, study in use); run folders go to the trash; there is no redo. Solves started outside the queue (`mesh__case_run`) stay not covered.
- **Written predictions** (`workflows/prediction.ts`): a prediction made after a result is marked as hindsight. The assistant may not replace or clear the user's own.
- **Plan advice** (`workflows/planAdvice.ts`): a plan preview carries the pre-solve check (Home asks **Run anyway** when it blocks) and a run-time estimate (`runTime.ts`) from comparable local runs on this computer (`machineKey.ts`). Neither may stop planning by failing.
- **Settings transfer** (`services/settingsTransferCore.ts`): only registry settings travel. Keep secrets, cloud accounts, the MCP server, `llm.toolApproval` and `llm.hooks` excluded, so an imported file cannot loosen what the assistant may do.

## Packs

`workflows/packs.ts` carries data libraries and, since File ▸ Packs, problemtypes and a macro library. Script files (`packScript`) are written to `.kkss/packs/<name>/` on install, where nothing reads them; only `enablePackScripts`, called from the user’s menu (`services/packsUi.ts`), moves them into place. Never give the assistant or the meta server a way to call it. Updating a pack is remove then install, so its scripts start off again.

## Localization, focus and performance checks

The KKSS-owned interface locale uses `app/shared/i18n/en.json` as stable typed
English keys and `es.json` for Spanish translations. `general.language` persists
as `uiLanguage` and takes effect on the next launch; `configureLocale()` resets
the settings registry after resolving the preference. Keep setting IDs, saved
values, protocol fields, filenames, provider content and logs language-neutral.
Static renderer copy is marked `data-i18n`; runtime-created app copy uses `t()`.
Do not translate CAD/mesh upstream messages or user-authored content.

`app/main/windows.ts` owns F6/Shift+F6 traversal of visible views, remembers a
panel's invoking view, and sends `kkss:focus` after focus transfer and reload.
The order is Shell, active content, Terminal, then Chat or Jobs; Home is the sole
region while it covers the app. Keep hidden views out of this cycle. Shell mode
and document tab controls have keyboard tab semantics and roving focus.

`npm run perf` measures five fresh launches and five opens per fixture with new
Electron processes and profiles; it does not flush the OS filesystem cache. The
opt-in `KKSS_PERF_TRACE` instrumentation is ignored in packaged apps and records
Home's interactive acknowledgement plus file-open completion correlated by
absolute path. `UUea.inp` arrives through the mesh `vtkFrame` protocol; it is the
model completion point for the meshio++ scenario. Since the perf budgets shipped, the
fixtures also cover the `as1_pe.stp` assembly and a generated 10-frame
100×100×10-hex series (`test-results/perf-fixture/`, regenerated each run), and
every marker also samples `app.getAppMetrics()` working sets (main / largest
tab / utility summed, `tools/perf/core.mjs` `aggregateMemory`) with medians and
the same 3× regression gate. `.github/workflows/perf.yml` runs it weekly and
on demand on a fixed runner size — never in ordinary CI — uploading the report
and summarising deltas against the baseline. The report and baseline keep
raw samples, medians, fixture SHA-256, gitlink revisions, runtime, host and
rendering metadata. Warn above 3×; `PERF_STRICT=1` turns that warning into a
failure. `--update-baseline` is explicit and must follow review of a deliberate
change. Performance never gates ordinary CI.

`test/verificationQuality.test.ts` pins translation keys/interpolations,
stable setting IDs/values, focus-cycle math and timing correlation. The Electron
scenario `tools/e2e/accessibility.mjs` exercises visible-view navigation and
runs axe-core's WCAG 2.1 A/AA rules on representative app-owned pages in English
and Spanish under all four application themes. This is automated coverage, not
formal certification or manual screen-reader sign-off.

## Geometry-to-results tutorials (Tier 1, verified)

`doc/guide/tutorial-geometry-to-results.md` is the landing page for eleven manual
CAD → MDPA → Problemtype → Kratos → VTK walkthroughs, all eleven solver-verified (structural statics and eigenmodes, laminar and RANS flow, thermal, potential flow, shallow water, the partitioned FSI Mok benchmark, weak CoSimulation channel-slab coupling, the two-fluid dam break and a virtual wind tunnel). Each has a downloadable case and verification record. Solver output is not shipped (`b9f83b1` removed it), so rerun a case to reproduce its VTK. The tutorial figures are captured by `tools/tutorials/gallery.mjs` from the recovered output that `tools/tutorials/results.mjs` locates, and by `tools/tutorials/manual.mjs`, which reruns each case in the app; the catalog `tools/tutorials/shots.mjs` is the source of truth. `tools/tutorials/writeDocs.mjs` renders the page islands (the same staleness check runs in `test/tutorialDocs.test.ts`), and the rest of each page is hand-written. `runtimeAlias.mjs` writes the two-fluid solver's one-file alias into the tier-4 runtime before its solve, and `publish.mjs` scrubs machine paths from the text it ships. The eigenmode figures come from `eigenModes.py`, which rewrites the solver's raw eigenvector records as VTK: this build's GiD binary reader misreads their vector values (most nodes come back as zero or another node's value), so do not capture modes from `EigenResults/*.post.bin`. `KKSS_TUTORIAL_SOLVE=1` lets `results.mjs` solve a missing case into a scratch generation. Shared definitions live in
`tools/tutorials/cases.mjs`; `generate.mjs` creates clean cases through the
real CAD and mesh MCP servers, runs Kratos, and invokes `verify.py` for
physical checks. `publish.mjs` freezes measured results, input hashes and
CAD/mesh revisions into the archives. Verified on Python 3.12.14 / Kratos
10.4.3 with two threads: structural 1048 nodes / 3896 elements and 1.786%
beam-reference displacement error (25% limit); fluid 945 / 1766, zero flux
imbalance; thermal 263 / 814, 0.000019 K maximum linear-profile error
(0.001 K limit); potential flow 150 / 248, 0.0000328 m/s maximum gradient
error (0.001 m/s limit); shallow water 150 / 248, 4.0 m³ volume with zero
measured depth error; coupled channel-slab (CoSimulation) 561 nodes (392 fluid + 169 structure)
/ 1436 elements over three 0.05 s steps, swinging −1.904 / −0.417 / +1.543 mm
at interface node 89 with one exchange per step and 19.6 % mass-balance error;
Mok FSI benchmark 5632 nodes (5116 fluid + 516 structure) / 10569 elements over
five hundred 0.05 s steps — wall-tip peak 7.793 cm at 9.0 s (5.1 mm under the
published 8.3 cm at ~9.5 s), 5.805 cm at 25 s (3.9 mm under 6.2 cm), steady
inlet profile error 2.6e-9 m/s, 0.15 % ALE area-balance error, MVQN converged
every step (mean 4.1 interface iterations, at most 10). Limits are separate
from the recorded baselines.

**Coupled cases (Tier 6, closed 2026-10-15).** The two coupled pages run different
exchanges on different cases: FSI reproduces the Mok benchmark through our own
pipeline (planar channel with a flexible wall, MVQN to 1e-8 within 25 iterations;
Δt = 0.05 s because the structure Newton stops converging at t ≈ 4 s with the
published Δt = 0.1 s on this Kratos build — the upstream Kratos-7.0 files diverge
here too, at t ≈ 6.7 s), CoSimulation runs weak coupling on the 3D channel-slab
case — one data exchange per step, average-value predictor, nearest-element
mapper. Three upstream
mesh fixes came out of the work: a one-node point load in a sibling `<part>`
submodel part no longer lands in the wrong model part (`68f1ebc`), the CoSimulation
fluid participant applies `apply_noslip_process` on its interface so the wall load
reaches the fluid reactions (`3f7564c`), and the webview keeps the chosen material
law across a Materials card re-render (`8f65e28`, webview-only — generated case
bytes are unchanged, so the published archives keep pinning `3f7564c`, the revision
that produced them). The coupled verifier checks the inlet profile and outlet
pressure exactly, the ALE mass balance (outlet flux against inlet flux plus the
sweeping slab; error ≤ 0.35 of the delivered volume) and at least one coupling
iteration per step; the outlet's mean axial speed is informational — an
incompressible solve pushes the inflow straight through, so the older quiescence
premise was wrong. `writeDocs.mjs` rewrites only the islands between
`<!-- tutorial:NAME:begin -->` and `<!-- tutorial:NAME:end -->` markers (`glance` and `verified`, from `docIslands.mjs`) and never touches the hand-written prose.

**Kratos MCP background-run acceptance (item 10's last bullet).** Driving the pinned
`kratos-mcp-server@0.9.0` over stdio (the app's launch line, `KRATOS_PYTHONPATH` at
the tutorial venv) proved a background partitioned coupled run end to end:
`run_simulation` copy-ran each published case in ~2 s (returncode 0, tracked with
`job_status`/`job_logs`) and `results_probe` read the interface values back — CoSim
node 121 pressure −1580.5538 Pa and node 89 Y +1.543471 mm, FSI (then the
channel-slab case, since replaced by the Mok benchmark) 1274.5168 Pa and
−0.0016700613 m — reproducing the fixtures to machine precision (max |Δ| 3e-22 in
the fluid fields, 5e-11 m in the structure). Two differences from the app's own run
path: the server drives the analysis class directly, so the case's `MainKratos*.py`
`__main__` block and its `kkss-convergence-v2.jsonl` monitoring do not run; and FSI
needs an explicit
`analysis_class="KratosMultiphysics.FSIApplication.fsi_analysis:FsiAnalysis"` — the
server's `analysis_stage` discovery takes the longest MRO and finds Kratos'
deprecated `FSIAnalysis` stub (a no-op `__init__` that crashes on 10.4.3).
CoSimulation is unaffected: the runner detects `coupled_solvers.*` and uses
`CoSimulationAnalysis`. The pin has since moved to 0.10.0: live `tools/list` diffed (113 tools, +3 opt-in DeepWiki lookups, classified `read`), Docker lock regenerated, and `tools/kratosStartup.e2e.mjs` retested green. The driver/FSI fixes above are implemented upstream (`Kratos-MCP-Server` PR #18, `use_case_driver`); the coupled-case acceptance retest is owed when that releases and the pin moves again.

`manual.mjs` is also an Electron acceptance test: it opens each case in the
real app, exports a fresh CAD mesh, configures and generates the Problemtype
case in the sidebar, clicks **Run**, checks the terminal receipt and solver
fields, then opens results and captures the selected field/timeline. The
cantilever additionally verifies the display-only displacement warp at 1000×
and captures both its deformed shape and von Mises stress. The full
`npm run docs:screenshots` pipeline runs those eleven case sessions and
`assistant.mjs`; its local scripted OpenAI-compatible provider performs real
tool calls and a solver run, tests dry-run/denial/approval and snapshot output,
then reopens the persisted conversation without repeating tool calls. The
transcript is labeled scripted and needs no provider credentials.

Tutorial integration commits are CAD `ad236ece` on `kkss.dev` (including
planar-domain export and CAD snapshot rendering in the KKSS worker) and mesh
`9f33b560` on `kkss.dev` (solver-compatible built-in cases and Problemtype
fixes). Mesh `0819bdc` extends the Field panel's display-only displacement
warp to 1000× so small solver deformations remain inspectable; the cantilever
tutorial captures it at 1000× without changing field values. The published
`verification.json` files pin the full CAD and mesh generation revisions used
for their solver baselines; the coupled archives pin mesh `3f7564c`. `esbuild.mjs` copies CAD viewer assets to the
runtime snapshot server. Keep submodule changes committed on the designated
branch before moving these pointers.

## Screenshots are generated, not hand-captured

`npm run docs:screenshots` (`tools/screenshots.mjs`) launches the **real app**
via Playwright-Electron on real submodule example files (bull.stp,
double_arch.mdpa, Main_0_6.vtk) and captures the live windows at 2x. PNGs are
committed under `doc/public/screenshots/` (kebab-case). After refreshing the fluid
tutorial captures, run `bash tools/readme-gif.sh` (ImageMagick 7 and DejaVu Sans)
to rebuild `images/workflow.gif`. Check the panel crops and final velocity animation.
**Any change to the shell toolbar, the
generated webview pages, or visible viewer behavior means re-running it** —
don't hand-edit the PNGs. Prereq: one full `npm run build`; run headless with
`env -u ELECTRON_RUN_AS_NODE xvfb-run -a npm run docs:screenshots`. Shared
launch helpers live in `tools/e2eShared.mjs` (used by the smoke test too).
**All screenshot harnesses launch with an isolated `--user-data-dir`** (`launchApp`'s
`userDataDir`): the home screen renders the recent-files list, so the real
profile would put whoever regenerated the PNGs into a committed image, and a
fresh profile also pins theme/zoom/viewer defaults so the shots are
reproducible. screenshots.mjs shares **one** temp profile across its four base
sessions *in order* — that is what makes the home shot deterministic, since the
first three sessions are what populate its recents list.

**Timeline GIFs follow the same rule.** `tools/tutorials/animations.mjs`
(`npm run docs:screenshots -- --animations-only`, also part of the full run)
captures the fluid, FSI and CoSimulation `vtk_output` series from the examples tree — no solver run; the published archives no longer ship them, so a missing series is skipped with a warning and its committed GIF stands —
with the Field panel's Range pinned, via a dependency-free GIF89a encoder
(`tools/lib/gif.mjs`; node-pty stays the only native module). Budget 1.5 MB per
GIF, asserted; first/last frames must differ. Shallow water is deliberately not
animated (a still basin: every frame identical) and fluid pressure starts at
step 5 because the impulsive start would flatten a fixed colour scale. The GIF lines of
`doc/guide/tutorial-fluid.md` are hand-written: `writeDocs.mjs` does not regenerate them, so update them by hand when the figures change.

## Icons — TikZ pipeline (never hand-edit generated files)

`icons/` mirrors the submodules' icon pipeline (see `icons/README.md`):
`tikz-ui/*.tex` → pdflatex + pdftocairo → `svg-ui/*.svg` →
`build-toolbar-icons.mjs` (copied verbatim from mesh) → **generated, committed**
`app/renderer/shell/shellIcons.ts` (currentColor, theme-adaptive; `open.tex`
and `edit.tex` are copied verbatim from mesh so the family stays visually
consistent). The shell toolbar and Home buttons no longer consume it — they
use the line glyphs (`glyphs.ts` `SHELL_GLYPHS`); the generated file remains
as the icon sheet's reference output.
No pdflatex? tectonic + poppler via micromamba is a verified drop-in for the
`.tex → .svg` steps (see icons/README.md). The
**app icon** is `icons/tikz-app/kkss.tex` (teal lips over a tessellated KKSS wordmark
with a wireframe second K) → `icons/app/icon{,-256,-1024}.png`, consumed by
`electron-builder.yml` and copied to `out/icon.png` for the Linux window icon.
Home shows `icons/app/lips.svg` (`tikz-app/lips.tex`): the same lips alone, with no
tile or lettering, because the page has its own KKSS title and theme background. Both
read `tikz-app/lips-mesh.inc`. Regenerate with `npm run build:icons`; commit sources +
regenerated artifacts together. `node icons/icon-sheet.mjs` (`test/iconSheet.test.ts`) validates every SVG/PNG icon against `shellIcons.ts` and writes a labelled contact sheet.

## License

KKSS is **AGPL-3.0-or-later** because it distributes the GPL-2.0-or-later
CAD-Preview engine (whose WASM statically links Gmsh + OpenCASCADE) together
with the AGPL-3.0-or-later mesh engine — its Flowgraph problemtype embeds the
AGPL-3.0-or-later `@kratos-flowgraph/flowgraph` node editor. Every bundled
GPL/AGPL component has an "or later" grant, which is what makes
AGPL-3.0-or-later the correct (and least restrictive available) license for
the combined distribution — not AGPL-3.0-only, which this project carried
until 2026-09-24 as a stale holdover from a time when a dependency was more
restrictive. Before adding any dependency that ships in the packaged app,
check GPL/AGPL compatibility first (same rule as cad's CLAUDE.md).
**Help ▸ License** includes a **Third-party notices** tab (`services/license.ts`), and `node tools/check-licenses.mjs` (`test/licenseGate.test.ts`, wired into CI and release workflows) validates all lockfile packages across `kkss`, `cad/`, and `mesh/` against an AGPL-compatible SPDX allow-list, checks staged notice files, and generates `out/sbom.cdx.json`.


`app__queue_plan_preview` takes `staleOnly`: reuse of the mesh is derived from `readiness()` (geometry/mesh not `ready` ⇒ rebuild the mesh) and an already-current study answers `nothingToDo`; it is still an ordinary preview the user enqueues.

`workflows/goalSeek.ts` is the pure goal-seek core behind the read-only, stateless `app__goal_seek_next`: secant steps only on a finite positive slope, clipped, bounded, solve-capped; any non-succeeded or valueless iterate ends the loop (`stopped`), and no answer is ever interpolated between runs. `SeekSpec.start` seeds the first iterate (clamped to the bounds); the read-only `app__goal_seek_iterates` walks the parent study plus its variants in creation order, reads the number at the dotted `caseSettings` path and the saved quantity whose definition matches exactly and whose result revision is current on the latest run (a missing quantity is `y: null`, never 0, and makes `goal_seek_next` stop; studies with no value or no run are listed as `skipped`), and returns the parameter's current value as `start`. Home's **Goal seek** chains the two; a `next` result opens the usual one-value `queue_parameter_sweep_preview` confirmation, so the user still approves enqueue and start — it never auto-starts.

`workflows/checklist.ts` (pure) turns `readiness()` into the study checklist behind the read-only `app__study_next_step`: ordered steps, everything after an unmet step is `blocked`, an uncertain run reads `redo` with an inspect-first message, and nothing is computed or started. Home's **New simulation** wizard (`app/renderer/home/wizard.ts`, pure, mirrors `EXAMPLES` ids/labels with a family table pinned by `test/wizard.test.ts`) picks a physics family, then an example or the user's own geometry; main (`wizardStart`) extracts the example through `services/examples.ts`'s `extractExample()` (returns the entry path, opens nothing, records no recents) and creates the study with `app__study_create`. `pushWorkflows()` also pushes `WorkflowService.activeNextStep()` to Home (the **Next steps** list, blocked steps disabled with their `why`) and caches `nextStepContext()` for the chat's synchronous `currentFiles().nextStep`; the suffix line stays out of `SYSTEM_PROMPT`.

**Named study parameters.** `workflows/studyParameters.ts` (pure, mesh `sizeExpr` grammar — eval-free, case-insensitive identifiers) owns the table behind `app__study_parameters` (read) and `app__study_parameters_set` (write, previewed): named numbers or expressions over earlier parameters (forward references fail to parse, so cycles are unrepresentable), each bound to dotted `caseSettings`/`meshing` paths or CAD document variables. Preview resolves every target to old → new and reports a missing target, a non-number or a conflict as a finding; apply needs the preview's `parametersFingerprint` and refuses on any finding, landing case/meshing edits plus the table as one revision-bound store write (the existing staleness rules mark the mesh/case stale). CAD variables are never written to the model: a plan whose table binds them becomes a geometry row (private copy with the values, then mesh → generate → solve), so mesh reuse is refused, `staleOnly` never reports `nothingToDo` for such a study, and geometry sweeps, variant rows with explicit bound paths, and continues are refused with the reason (a sweep or goal-seek takes the parameter *name* instead, applied per row through the same machinery, with double-sets refused). The study revision fingerprints the table, so a parameter edit between preview and enqueue refuses like any other input change. Home's **Parameters** button uses the existing workflow-form preview → confirm pattern; the journal records the table and replay restores it (bindings plus an attached mesh replay from the source, since reusing the mesh would silently skip them).

**Continuing a run from its restart files.** `app__queue_plan_preview` takes `continueFrom: {runId, label?}` (`previewContinueQueue`): the continue is an ordinary previewed plan over a **new study** — a `duplicateStudy` of the source whose case settings gain `restart.from` (`{runDirectory: '../../<sourceRunId>/solve', label}`; the mesh generator resolves it against the new case directory and refuses with its own reasons at generation time: mesh hash, run receipt, restart files). The preview refuses with the reason when mesh reuse is impossible, the problemtype has no restart support, the source run is not terminal, it wrote no restart files (`listRestartLabels` over `.kkss/runs/<runId>/solve`), the label was not written, or the run's recorded mesh revision differs from the study's current one; the label defaults to the source's latest and is **frozen into the plan** (`buildQueueTasks`'s `restart` parameter injects it into the case state before every fingerprint that touches it, and mutates the study's case settings like the geometry precedent, so the generate task's `caseSettingsRevision` and the enqueued study agree). The preview record anchors on the SOURCE study (`studyId: source.id`) so the enqueue-time revision check validates it; the new study rides `studies` and is persisted only when the preview is enqueued (the sweep precedent). The solve task's args carry the frozen `restartedFrom` and the reconciliation records it on the run (`Run.restartedFrom`), the review surfaces it as a finding (target `results`: the value covers only the steps after the restart) plus a provenance row, and `app__run_quantity_evaluate` returns it with a note. Home's **Continue row** renders from the snapshot's `continueable` map (terminal runs with restart files, a restart-capable problemtype, the study mesh still the run's); the plan re-checks everything with reasons. **Verified live** (`tools/workflows/restartVerify.mjs`, Kratos 10.4.3, the tier-4 runtime — also the solver run mesh roadmap item 29 was waiting for): the published structural cantilever at 20 steps with a save-every-step `save_restart_process` was stopped through the cooperative stop at label 3, a continued case loaded it and reached the uninterrupted reference's final max DISPLACEMENT **exactly** (difference 0.0), and `case_status` reported `restartedFrom {requestId, label}`; the finer ramp also improved the beam-reference error from 1.79 % (8 steps) to 0.28 %. A continued study keeps `restart.from` in its settings, so every later plan of it (re-run, duplicate, sweep row) starts from that restart too; `restartOrigin()` derives `restartedFrom` from the case state so those runs record it. `test/workflows.test.ts` covers the refusals, the frozen identity, the relative path and the enqueue-persists-new-study rule; the opt-in `test/tier4Continue.test.ts` (same switches as `tier4Acceptance.test.ts`) drives the whole guided path against real Kratos. **Warm-start sweep rows** reuse the same mechanism without a frozen label: `warmStart` on the parameter/variant previews requires mesh reuse and a restart-capable problemtype, every row's case state gains `restart.save` (every step, keep latest), rows after the first gain `restart.from` with only the predecessor's run directory — the mesh generator resolves that row's latest restart file at generation time — and each row's generate task depends on the previous row's solve, so a failed predecessor holds the chain and a mesh mismatch refuses at generation with its reason rather than feeding forward. The recorded `restartedFrom.label` reads `"latest"` for such rows (contracts type `number | "latest"`; review/summary wording follows).

**Adaptive-refinement cycles** (first slice of the roadmap's adaptive-refinement study): `app__queue_adaptive_preview` (write-class) previews 1–10 cycles as ordinary queue tasks over fresh studies — cycle 1 is the source study's normal plan, and each later cycle is a new study whose mesh comes from an `adapt` preparation task that depends on the predecessor solve, calls `mesh__mesh_adapt` on that solve receipt's `result` artifact (revision-checked; the recipe's `sourceResultHash` must match it), and writes `.kkss/runs/<cycle-run>/input/<stem>.mdpa`; the cycle's generate task depends on the adapt task (`meshProducedBy: "adapt"` in its args). `buildQueueTasks`'s trailing `adaptedMesh` input is the only way to build such a cycle (no geometry copy, no mesh reuse, no restart). Dispatch refuses — failed, before the next solve — an adaptation over the frozen `maxElements` budget or one whose adapted mesh lost a case-referenced region (name-only, from the MDPA listing or the recipe's per-part counts, and re-checked at generate validation); an interrupted adaptation stays `uncertain` (there is no owner-scoped status endpoint, and a written file alone proves neither source nor parameters). A succeeded adapt attaches its verified mesh to the cycle study in `persistTerminalQueueRuns`, records element counts/source hash in the receipt `detail`, and the cycle run carries `Run.adaptedFrom`, surfaced in review provenance, findings and the plain-language summary; a stopped cycle's reason appears as a finding on the predecessor run's review. With a frozen `stopQuantity` (+ exactly one of `tolerance`/`relativeTolerance`), each adapt dispatch first evaluates that scalar on the predecessor result (`mesh__case_evaluate_quantity`, revision-checked) and compares it with the previous adapt task's recorded `detail.stopQuantity.value`: within tolerance the adapt task fails with the reason recorded — no mesh is adapted and no further cycle starts; a null value stops the same way. The first adapt has no predecessor value and only records its own, so the first comparison is at cycle 3. Home's **Plan adaptive refinement** form drives the same preview through the shared queue-preview → persist → start flow. The `adaptive-l` tutorial generation (`generate.mjs`'s `adaptiveBracket` branch) is the worked example: three cycles on the pinned runtime, adapting the *case mesh enriched with the result field* — adapting the bare result file drops every SubModelPart, which is also why the queue dispatch's lost-region refusal matters. Verified there: tip deflection 0.728 → 0.809 → 0.821 mm vs the 1.164 mm two-arm frame reference, corner element 3.39 → 0.42 mm, peak von Mises ×2.43 (the singularity signature).

**Cross-extension, watcher, and assistant additions.** `services/documentWatcher.ts` watches each open CAD/Mesh tab's file and mode sidecars (`sidecarSuffixes.ts`), ignoring the app's own writes via SHA-256 hashes recorded in `atomicWrite.ts`; clean tabs offer **Reload** (or auto-reload via `files.autoReloadClean`), dirty tabs prompt with **Reload and discard** / **Keep mine**, and `currentFiles().externallyChanged` informs the assistant. `workflows/templates.ts` (`app__study_templates`, `app__study_template_save`, `app__study_template_apply`), `workflows/snapshots.ts` (`app__study_snapshots`, `app__study_snapshot`, `app__study_snapshot_restore`), `workflows/sanityEstimate.ts` (labelled `estimate` references in `Review`), `workflows/modelForm.ts` (declared model-form choices per built-in problemtype — path + legitimate values pinned by test against each default case state; Home's **Compare a modelling choice** queues the two-row sweep over one, nothing picks a winner), `workflows/assumptions.ts` (model assumptions in `Review`: derived from the run's recorded case settings — solver/analysis type, material law, turbulence model, compressibility, conservatively worded — plus the study's user-typed `assumptions` via `app__study_assumptions_set`; not fingerprinted, so recording one stales nothing), `workflows/verdicts.ts` (engineering verdicts in `Review`: the study's user-entered `limits` via `app__study_limits_set` — max/min over the extreme matching saved quantity, band over any matching quantity inside [low, high], balance between the latest matches of two selectors — assessed pass/marginal (within the margin fraction, default 0.1)/fail/not-assessed with the reason; null quantities excluded, units must match when declared, no default allowable, and a pass is never worded as safe; the fact quantity's region rides the verdict so Home's **Show** opens results; not fingerprinted), and `workflows/quantityBindings.ts` (`app__study_bind_parameter`) follow the same revision-bound preview/staleness invariants. `services/projectTreeCore.ts` (pure) shapes the capped project walk behind `app__project_tree` (read): routable documents by `modeForFile`, sidecars folded with the cloud layer's own `isSidecarOf` (imported, not duplicated), orphan sidecars kept visible, unrelated files unlisted, and studies with their runs synthesized from the store (`.kkss/` contents are never listed as documents, so `sources/` copies cannot duplicate geometry); the service walk descends at most 8 levels / 2000 files past `node_modules`/`.git`, exists only for an explicit root, and reports `truncated` instead of dropping silently. The Project panel (the fourth lazy right-hand view, `services/projectPanel.ts` over pure `projectPanelCore.ts` — validated relative paths only, coalesced refresh on ready/Refresh/folder-change, never on the queue tick) shows the same tree with Open (through the normal open path), Reveal and — while a study is selected (`activeStudy` in the panel state, read from the store at load) — Attach actions: a mesh-classified document goes through `app__study_attach_mesh`, a CAD-classified one through `app__study_relink_source`, decided by `modeForFile(abs, "cad")` to match the tree's own classification; rename/delete shipped the same way (pure plan in `projectPanelPlan.ts` — deliberately main-only because it imports the cloud layer's `sidecarNamesFor`/`node:crypto`, which the renderer-imported `projectPanelCore` must never pull into the browser bundle; the extension scenario caught exactly that stale-bundle failure. Inline rename (Enter confirm, study source/mesh references repointed, open-in-tab refused) and inline-confirmed delete (dependency warning from the tree's `referencedBy`, trash with verified permanent-delete fallback) — the tree refreshes itself on external changes (`services/projectWatch.ts` over `watcher.ts`: depth 6, `.kkss/`/vendored paths filtered by `isProjectWatchEvent` in the pure core, trailing 800 ms debounce via the injected-scheduler `createTrailingDebouncer`; follows the explicit root, unwatches on clear/dispose). `services/selectionSummary.ts` (pure) normalizes both viewers' `selectionChanged` embedder reports (cad counts/parts/sample, mesh kinds/subModelParts/sampleIds) into one bounded summary the hosts store per tab (`selectionSummary()`, cleared on document change) and `currentFiles()` carries into the context suffix — counts, names, a capped id sample, never the system prompt. `app__view_snapshot` (read-class) captures the focused mode view through the injected `WorkflowDeps.captureView` (1024 px cap, `llmViewSnapshot` Settings row may refuse it; headless has no dep and the tool says so): app tools may return MCP content blocks verbatim through `appTools.callAppTool`, and the chat path extracts their images exactly like a server's, while the model keeps the `[image content]` placeholder. `app__view_commands`/`app__view_command` (read-class) drive the focused view through the embedder contracts, filtered by `services/viewCommands.ts` before any id is sent: mesh builds its catalogue from the submodule's pure `embedderContract` (`buildCommandCatalogue`/`resolveEmbedderCommandInvocation`, imported by `meshHost.ts`) and invokes only `view`/`ui` actions via the webview's `embedderInvoke` message (screenshot/viewTemplate/theme denylisted; the webview reports no result, so the tool returns `sent`); cad round-trips `requestCommandCatalogue`/`runCommand` through `CadHost` (pending requests settled in `onMessage`, rejected on `disposeSession`, 5 s timeouts) with a group allowlist (Panels/Toolbar/View controls/Selection/View/Select/Measure/Help — File/Edit/Advanced/Markup/Ribbon/overflow refused), plus the host-direct `zoomToSelection` pseudo-command when a selection exists. `app__view_field` (read-class, `services/viewFieldTool.ts`) sets a mesh view's field, component and colour range through mesh's `setFieldDisplay`/`fieldDisplayResult` round-trip (`MeshHost.showField`, `tools/e2e/view-field.mjs`); it rewrites the viewer's `NAME (Nodal, …)` labels to the `Nodal:NAME` keys the viewer accepts. CAD's colour-by-field has no embedder command yet. `workflows/checklist.ts` and `review.ts` attach validated `FixTarget`s for Home's **Fix** buttons. Assistant parity & meta-server guards: `summarizeRunReview` (`app__run_summary` + `/explain-run`), `chat/toolProfile.ts` (per-provider tool profiles in Settings), `chat/providerDisclosure.ts` (per-turn disclosure + `llm.maxToolResultChars`), `test/assistantWorkflows.test.ts` (`SYSTEM_PROMPT` tool/param check + table-driven flows), `services/sessionJournal.ts` (`app__session_journal` + busy guards on non-read meta-server calls), and `metaServer/callTickets.ts` (`app__call_status` / `app__call_cancel` for calls exceeding 15 s).

**Calibration** (`app__study_calibrate`, `workflows/calibrate.ts` pure, `calibrateRun.ts`, `copyRuns.ts` shared with shrink) is a bounded Levenberg-Marquardt over up to six numeric `caseSettings` paths, positive ranges searched by logarithm, each guess a real solve on a copy. At least one measurement is held out of the fit. The slopes are checked for identifiability (a silent parameter or nearly collinear columns ⇒ `not-identifiable`), a failed run ends the search, and only status `fitted` may be presented as an answer. It never edits the study. Live acceptance in `tier4Shrink.test.ts`.

**Sensor marks** (`app__sensor_mark`, `workflows/sensorMarks.ts`) write the placement as a copy of the result mesh under `.kkss/sensors/` with marker cells and a `SENSOR` field, plus a view sidecar that opens it coloured. A solid mesh needs solid markers: the viewer hides the volume beside surface cells.

**Common color scale** (`app__run_compare_scale`, `workflows/compareScale.ts`) writes a converted, single-field copy of each run's result at one step under `.kkss/compare/`, with a view sidecar pinning the same `rangeOverride`, and opens both in a split view (`openSidePair`). Steps are result-file labels, matched explicitly when they differ; units are declared by the caller, never guessed; a missing node value refuses.

**Correction with measurements** (`app__study_assimilate`, `workflows/assimilate.ts` pure, `assimilateRun.ts`) is a stochastic ensemble Kalman filter over copies of a transient heat case: each window starts from a `fieldSource` initial temperature, the result is written under `.kkss/estimates/` and is always labelled an estimate. The same uncorrected members are run for comparison.

**Buckling and loaded frequencies** (`workflows/stability.ts`): Problemtypes writes `kkss-buckling-v1.json` and `kkss-frequencies-v1.json` and owns their parsers. The run receipt carries them as `stability` artifacts, and the review shows them only while their revision matches. A buckling run without a factor is a finding with the recorded reason, never a number. `test/tier4Stability.test.ts` solves both published benchmarks through the queue.

**Electrostatic results** (`workflows/electrostatics.ts`): Problemtypes writes `kkss-electrostatics-v1.json`, which the receipt carries as an `electrostatics` artifact and `readRecordedResults` in `stability.ts` reads. Values go through its `siValue`; 2D results are per metre. The solver field is TEMPERATURE inside Kratos only: never show that name for this problemtype. `test/tier4Electrostatics.test.ts` solves the published spheres.

**Resistive heating results** (`workflows/jouleHeating.ts`): the same path with `kkss-joule-v1.json` and the `jouleHeating` role. A refused case ends as a failed run that still records its reason, so the finding also covers failed runs. `test/tier4JouleHeating.test.ts` solves the published wire. A new results file needs its name and role in `ROLES` (`stability.ts`), rows and findings in its own module, and one line each in `review.ts`.

**Particle contact results** (`workflows/particleContact.ts`): the same path with `kkss-particle-contact-v1.json` and the `particleContact` role, written by a coupling operation of the `demStructure` problemtype. A run whose particle goes through the structure fails and records the reason. `test/tier4BallOnPlate.test.ts` solves the published impact and needs DEMApplication.

**What the queue hands to a study** (`persistTerminalQueueRuns`): a finished mesh or adapt task attaches its mesh once (`Task.attached`), and a run is recorded once. Passes overlap, so both are checked inside the project update, not only when the tasks are read. Re-attaching on every pass undid newer and hand-attached meshes.

**Load steps after a failure** (`workflows/loadRamp.ts`, pure): a diverged static non-linear structural run proposes `value*t` loads over `[0, 1 - 0.5/n]` (half a step short, or rounding adds a step past the full load), line search and ≥ 60 iterations. `loadShare` gives the converged share; review, diagnosis and the color-scale comparison say or refuse it. Run evidence is **not** stored on the run until something saves it: anything that needs monitor samples must take them from `buildRunReview`. A succeeded run whose monitor diverged diagnoses as `diverged`.

**Load highlight** (`app__study_highlight_load`, `workflows/loadHighlight.ts`) writes the model's outer faces to `.kkss/highlight/` with a `LOAD_FACES` cell field on the region's conditions, with a camera turned to them. A region without conditions opens nothing and says why.

**Vibration from a static result** (`workflows/transientMesh.ts`): the new study's mesh gets `DISPLACEMENT_X/Y/Z` NodalData appended (node-for-node, refused unless the result's nodes match the mesh), and the case switches to dynamic Newmark. Solids only.

**Formulas with units** (`app__result_formula` read, `app__study_formula_save` write, `workflows/formulaQuantity.ts`) use mesh's eval-free `parseSizeExpr` and walk its AST for dimensions. Only stated units take part in the check (never assumed from a field name); anything else is reported unchecked. Saved formulas live on `Study.formulas` and are not part of the input fingerprint.

**Layouts carry the viewers' arrangement** (`services/layouts.ts`): only `VIEWER_KEY` entries of the shared `kkss://app` localStorage (pinned section, ribbon tools) are read and written, through the shell page; a viewer reads them when it loads. Re-check the key names on a submodule bump.

**Benchmark models with published answers live only in `KKSS-Examples/benchmarks/`**, never in this repository; the guide pages link to their ZIPs and the opt-in live tests read them through `test/helpers/benchmarks.ts` (`KKSS_EXAMPLES_DIR`, or a sibling checkout).

## Project archive

`workflows/projectArchive.ts` (pure) + `WorkflowService.projectPack/projectUnpack` (`app__project_pack` / `app__project_unpack`, both `write`, unscoped like every `app__` tool). Layout `manifest.json` + `files/<relative path>`; store-only zip (reuses `diagnosticsCore.zipStore`; the reader refuses compressed members). Without `includeRuns` the packaged `project.json` has empty runs and a paused, empty queue. External references are listed in the manifest, never packed. Unpack verifies every SHA-256, lists `missing`/`damaged`/`unsafe` members instead of failing whole, and refuses (returning the conflicts) when any destination file already exists. **File ▸ Export/Import Project Archive…** (`projectArchiveUi.ts`) call the same two service methods. Import accepts stored or deflate zips (`readZip`, fflate `inflateSync`): declared sizes are capped (20,000 members, 2 GiB) before any inflate, each inflate is bounded to its declared size, and CRC plus manifest SHA-256 are verified; members with traversal, absolute or drive-letter names are never extracted (`unsafeMembers`). `app__project_unpack` also returns `unresolvedExternal` (`path`, `studyId`, `role`, `relink`): for the `source` role the relink is the existing `app__study_relink_source` once the unpacked folder is the selected project (a replacement is allowed and stales the study); every other role (`mesh`, `baseSource`, `handoff`, `<runId>:<artifactRole>`) is a *relocation* through `app__study_relink_reference` (`WorkflowService.relinkReference`, `write`, unscoped), which accepts **only a file whose SHA-256 equals the recorded revision** — a different file is refused with both revisions and nothing changes, since accepting it would let results built from the old bytes read as current. `referencesForRole` (pure) finds the live reference objects; a role holding several (handoff, repeated artifact roles) needs `from` = the recorded path. The import prompt asks per reference, capped at 25.

`workflows/rights.ts` lists the source, author and licence each geometry file, Part and material states (`<file>.origin.json`, STEP header, Parts `origins`, material reference), for the run review and `app__project_pack` (`dryRun` returns it without writing, and backs the chat’s validate button and the export dialog). It reports only what files state: missing reads `unknown`, never a default.

`services/helpMap.ts` (pure) maps a screen to a manual page/anchor for **Shift+F1** (Help ▸ Help for This Screen, `showManual(path)`); `test/helpMap.test.ts` fails when a target heading is renamed. It also owns `SETTINGS_CATEGORY_HELP` (each Settings category's **Help** button → a `configuration.md` anchor) and `MODE_PANEL_HELP` (mode panel → `cad-mode.md`/`mesh-mode.md` anchor, not yet wired to Shift+F1: the focused panel lives inside the webview). View-crash toasts carry a **Show** `ToastAction` that refocuses the affected tab or screen.

`services/menuAvailability.ts` owns the reason for a disabled menu item (`postProcessingOnly`, `needsMeshDocument`); `menu.ts` derives both `enabled` and the label suffix from the same call, so they cannot drift. Add new gated items through it. `homeAvailability()` (`app/renderer/home/availability.ts`, pure) is the single source for Home button `disabled` + `title`/`aria-description`; `home.ts`'s `refreshAvailability()` is its only writer. `unexplainedDisabledItems()` is the pure menu audit mirrored by a static sweep in `tools/smoke.e2e.mjs`; a deliberately disabled status row needs an `info:` id.

`doc/guide/verification.md` is generated from `doc/public/examples/tutorials/*/verification.json` by `tools/tutorials/verificationPage.mjs`; `test/verificationPage.test.ts` fails on drift (`UPDATE_VERIFICATION_PAGE=1` rewrites). Re-run it after republishing a tutorial.

## Child environments and diagnostics

`services/childEnv.ts` (`externalProcessEnv`, configured once from `app.isPackaged`) strips packager loader/home variables and Electron switches from every user-program environment: the terminal, uv/uvx and Kratos MCP children, Kratos runtime commands and solver runs. The Node MCP children keep `ELECTRON_RUN_AS_NODE` and the raw environment on purpose. The local solve shell (`runLocalSh`), the ssh client (`spawnSsh`), the uv installer and the vendor-CLI launcher (`subscriptionEnv`) go through it too (`test/childEnv.test.ts` pins them); hooks and project MCP files start from the SDK's minimal environment instead. `services/diagnosticsCore.ts` (pure) + `diagnostics.ts` back **Help ▸ Export Diagnostics…**: a store-only zip with a manifest, settings with secrets reduced to `isSet`, MCP statuses, the selected run's receipt/environment/log tails (`WorkflowService.runDiagnostics`, 100 kB per log, ≤ 12 files) and home/temp path placeholders. `services/eventLogCore.ts` (pure) + `eventLog.ts` keep bounded in-memory rings (100 view crash/unresponsive events, 200 capped `console.warn/error` lines, credential-shaped tokens scrubbed on entry), fed from `index.ts`'s crash and unresponsive hooks and a console tap that always calls the original; the bundle gains `events.json` and `main-log-tail.txt`. Logging never throws and never alters recovery or the unresponsive guard; the buffers are per-session and not persisted. Nothing is transmitted. `services/crashDumps.ts` starts Electron's `crashReporter` with `uploadToServer: false` and an empty `submitURL` (after the headless profile path is final); `crashDumpsCore.ts` (pure) selects the newest ≤ 5 `.dmp` files within 20 MB, and Export Diagnostics lists them in `crash-dumps.json` but adds the files only when the user answers **Include** in a consent dialog whose default is **Don't include** (a dump can hold paths and document fragments). `doc/guide/configuration.md`'s two reference islands are generated (`test/docsReference.test.ts`; `UPDATE_DOCS_REFERENCE=1` rewrites them).

## Kratos MCP jobs panel

`JobsService` (`app/main/services/jobs.ts`) is one app-wide observer sharing
`McpHub` with chat and the HTTP server. It discovers the pinned 0.10.0 server's
persistent jobs via `job_list`, polls active `job_status`, retrieves 100-line
`job_logs`, and exposes explicit user cancellation through `job_cancel`.
It never owns or signals a solver process and has no duplicate persistent
store. Mesh RunManager/sidecar runs remain separate.

Jobs and Chat are mutually exclusive lazy right-hand views, with preserved
service state when hidden. `jobs:toHost` is sender-guarded and only known IDs
can be selected/cancelled. `jobs:toWebview` snapshots replay after reload;
`ShellToWebview.jobs` replays the active count/visibility/staleness. Polling
runs serially at 5s while visible or active, otherwise 30s after MCP startup.
Disconnect generations and cancellation revisions prevent stale responses
from replacing newer state. Only observed active-to-succeeded/failed changes
notify, never historical terminal jobs on initial discovery. Closing KKSS
stops observation, not these jobs. Server cancellation and recovered status
semantics are authoritative; the app does not infer success itself. For terminal jobs the service also settles `KratosJob.convergenceRecord` once (injected `readDir`, default `fs.readdir`): whether `case_dir` holds a `kkss-convergence-v1/v2.jsonl` monitor file — server-driven runs never write one (roadmap item *Convergence monitoring for Kratos MCP background runs*), so the panel labels those runs **No convergence record** in the row and the detail note instead of showing nothing; an unreadable dir leaves the flag unset (unknown), never a false absent, and a fresh poll parse preserves a settled flag.

`toolCallTimeout` is shared by chat/raw calls: max(10 minutes, positive
run_simulation.wait_seconds + 60 seconds); refuse Node timer overflow before
calling the server. Chat's prompt recommends immediate background handoff.
The existing approval policy is unchanged; the UI's automatic reads are an
explicit allowlist independent of model-initiated calls.

**One Runs surface.** The panel's **All runs** section merges
the other two owners' rows (`services/jobsMergeCore.ts`, pure): guided-queue
runs from the workflow snapshot (recorded runs plus active solve tasks not yet
reconciled; Cancel through `app__queue_cancel`, Review selects the study/run on
Home) and mesh RunManager runs (Stop through `RunManager.stop`). Rows dedupe
by execution-receipt request id — a guided solve the mesh runner also knows
appears once, as its queue row. Ownership and stores stay put: the panel only
observes and dispatches each owner's own action (`runAction` in
`jobs:toHost`), `pushWorkflows` and the poll cycle both refresh the merge, and
the shell badge counts active rows from all three sources. `app__runs_list`
(read) returns the same merged rows to the assistant and the meta server.

Tests: `test/jobs.test.ts`, `test/kratosStartup.test.ts`; real Electron/MCP
fixture scenario `tools/jobs.e2e.mjs` also supplies `kratos-jobs.png` to
`tools/screenshots.mjs`. No real solver or LLM key is required for that scenario.


## Electron acceptance coverage

`npm run e2e` runs smoke plus `tools/e2e/` workspace, viewer/export, chat/MCP,
lifecycle and cloud scenarios sequentially. Linux CI runs under Xvfb and retains
failure artifacts in `test-results/`. Cases use temporary profiles/copied files,
condition-based waits and bounded deadlines, with no assertion retries. The
short `npm run smoke` command stays available.

Chat uses loopback SSE and a local stdio Kratos fixture, not credentials or a
solver installation. Cloud injects only the provider transport, gated by
`!app.isPackaged`, exact `KKSS_E2E=1`, and an absolute `KKSS_E2E_CLOUD_DIR`.
The real staging watcher/manifest/sync/quit path must run; there is no fixture
IPC. Successful uploads must finish before exit; failed/stalled uploads retain
recoverable dirty state. `openFile` calls `trackIfStaged` for local launch and
file-dialog paths as well as the existing session-restore path.

`launchApp` supports explicit `env`, `restore` and `singleInstance` options.
Restore opt-in never overrides the user's restore setting or `KKSS_NO_RESTORE`.
Graceful-quit acceptance observes a natural zero exit; forced cleanup is only
cleanup. Session tests cover tab ordering/focus, screens/panels, missing-file
pruning and launch precedence. The lock test launches a real second process.

`tools/e2e/packaged.mjs` is the release gate for a built package, deliberately outside `npm run e2e` (it needs `release/`): `launchApp({ executablePath })` runs a packaged binary (no `.` argument, cwd = its folder), it asserts `app.isPackaged` first, and `release.yml` runs it per runner before `publish`. Its environment check injects the packager variables of a real AppImage (`APPDIR`, `LD_LIBRARY_PATH`, …), proves the main process still sees them, and requires that a terminal shell does not — names only are recorded, never values; Windows skips the child-env half. The AppImage run is `continue-on-error` until it has passed on a tag. `layoutAudit.mjs` (clipped/unnamed controls at 720/1280/1920 px) carries its own negative control. `tools/e2e/scaling.mjs` (in `npm run e2e`) re-runs the audit at device scale factors 1/1.25/1.5/2 × app zoom 1 and the largest preset (roadmap, *Display-scaling and task-state acceptance*), asserting no clipped/unnamed controls, no overlapping shell-toolbar buttons, and that a real click on the terminal toggle lands at every combination.

`tools/tutorials/verify.py` attaches a `reason` to every bounded check (`LIMIT_REASONS`; a missing one fails the run) and `--controls` runs `NEGATIVE_CONTROLS` — for the five single-physics cases, a post-processing perturbation that must trip exactly the named check. `.github/workflows/verification.yml` (manual/weekly, hash-locked runtime, `KKSS_VERIFY_CONTROLS=1`) re-solves them and keeps the artifacts on failure; `verify_selftest.py` covers the verifier without Kratos. Solver-side controls (four re-solved wrong variants) and mesh-convergence evidence (the eigen trio) have since shipped, and the workflow has run green on a runner: scheduled on master 2026-12-14 and dispatched on the then-current branch 2026-12-16 (run 49823397342) — all five cases generated, solved and verified within their limits, all solver-side controls tripped.

Quick-pick selections close their own BrowserWindow before Playwright may
acknowledge the click. Use `tools/e2e/picker.mjs`'s `clickPickerOption`, then
assert the selection's effect in the surviving app or on disk. Only an actual
picker close plus the target-closed acknowledgement error is accepted; other
click errors, crashes and close timeouts must still fail.

Chat's `entry` event records assistant text, but the renderer paints its
`assistantDone` event only, replacing the streaming bubble; rendering both
would duplicate every reply. Live chat acceptance checks a single reply,
approval/denial side effects, cancellation and transcript persistence.

### Mesh 4.6.0 integration

Selection, Properties authoring and line probes are inherited from mesh `66a71fc` through the existing provider/shim bridge. Do not duplicate their panels or protocols in KKSS. `mesh__mesh_select` and `mesh__mesh_probe` are write-class tools: optional `outputPath` writes JSON or probe CSV. Keep that policy and chat capabilities synchronized with the bundled server.

## Home workflow forms and format-count verification

Home uses `app/renderer/home/workflowForm.ts` for one inline action panel at a
time, with labelled shared `.field` controls, explicit submit/cancel, Escape,
focus restoration and local validation. `.field` belongs on the input/select,
never its wrapping label (it has a fixed control height). The action list is
hidden while editing; a two-column quantity form keeps controls readable.
Backend errors retain the entered values and unlock retry. Request serialization
prevents repeated clicks from submitting twice. Queue preview, paused enqueue
and starting remain separate confirmations, retaining exact plan identities.
The Home IPC and `app__*` tool contracts are unchanged.

`tools/e2e/home-workflows.mjs` exercises actual study creation, invalid values,
backend errors, cancellation, sweep preview/enqueue, explicit start cancellation,
and quantity persistence through the real mesh MCP server with local VTK data.
The Electron baseline confirmed `prompt() is not supported.` Raw MCP dispatch
now awaits only the target server's pending connection before checking readiness;
first use from Home does not require opening chat. Leave the optional time-step
input blank for single-file VTK results; mesh MCP accepts an index only for its
extended-format time-series readers.

`tools/format-registry.mjs` shares the packaging source parse and derives separate
counts from unique values in `MESHIO_READ_CANDIDATES` and `MESHIO_WRITE_FORMAT`.
At the current gitlinks: 64 readable and 53 writable extended formats, with 88
read and 62 write suffixes (108 packaged associations — the electron-builder
`fileAssociations` rows track the routers, `tools/check-package-associations.mjs`
is the gate). Native formats remain separate; field-only formats
are included, and writable figures SVG/TikZ count only on write. Packaging CI
rejects mismatched or ambiguous counts in the landing page and format/start guides.
Regenerate the Home form capture with
`npm run docs:screenshots -- --home-workflow-only` (or the complete pipeline).

`tools/e2e/mesh-replacement.mjs` verifies menu/toolbar/drop/recent replacement,
Save / Don’t Save / Cancel, a real save failure, overlapping opens, clean opens
and independent new tabs. A new MeshHost waits for its initial page's `ready`
instead of reloading an empty URL. OS drops are resolved in the shared preload
using `webUtils.getPathForFile`, and `app:dropFile` is sender-checked in main.

Tier 0 closure validation: 622 unit tests passed (one pre-existing skipped test),
typecheck, app build/theme guard, packaging/count checks, documentation build,
and all Electron acceptance scenarios passed. The initial full acceptance run
caught the old smoke test's prompt mock; after replacing it with actual form
interaction, smoke and the final Home acceptance case passed separately. The
Home case also checks normal/narrow layout and detects overlapping labels and
controls. The generated `home-workflow-form.png` was visually inspected.
