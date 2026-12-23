# Roadmap

The next engineering goal is to make it easier to answer **“Can I trust this result?”** Start with a small case, predict the answer, run it on three meshes and show exactly why the result passed, failed or could not be checked.

| If you want to… | Start here |
| --- | --- |
| Try a recent feature | [What’s available](#available) |
| Pick a development task | [Open work and dependencies](#queued) and [ordering dependencies](#dependencies) |
| Choose or propose a feature | [Proposals at a glance](#proposals-at-a-glance) and [how to contribute](#how-this-file-works) |
| Design a benchmark or reproduce a study | [Simulation priorities](#simulation-priorities) and [research priorities](#research-priorities) |
| Understand design boundaries or provenance | [Non-goals and constraints](#non-goals-known-constraints) and [review history](#review-history) |

The order below is a recommendation. Estimates cover KKSS work only (including tests, assistant integration and documentation) and exclude upstream dependency delivery. **S** means one or two days, **M** roughly a week, **L** several weeks and **Unestimated** means a design decision or upstream contract is still open. No proposal has a committed release date.

## What’s available {#available}

These are starting points for the next round of work (as of KKSS 4.1.0). Check the [release notes](https://github.com/loumalouomega/KKSS/releases) and [changelog](https://github.com/loumalouomega/KKSS/blob/master/CHANGELOG.md) for the version in your installation.

| Task | Where to try it |
| --- | --- |
| Set up and navigate the workspace | Choose an [interface color scheme](./guide/configuration.md#ui-theme) for the shell and both viewers. Open several sidebar sections at once (older sections collapse when space runs out), search/favorite/reorder ribbon commands, and use the navigation cube to align or roll the view. |
| Start from an example | Use **Help ▸ Examples** to [download one of 37 cases as a live tutorial](./guide/getting-started.md#download-a-tutorial), or browse [12 upstream Kratos cases](./guide/kratos-upstream.md) and take their original inputs. The upstream cases are starting models; use the [worked cases](./guide/tutorial-kratos-examples.md) when you need saved results to compare with. |
| Prepare geometry | In [CAD](./guide/cad-mode.md), sketch over a reference image, add dimensions, load frame profiles or generate a cut list. |
| Inspect meshes and layers | In [Mesh](./guide/mesh-mode.md), distinguish elements (cube), conditions (triangle) and mixed layers, filter by type, and isolate a layer while restoring previous visibility without modifying the model. |
| Check a simulation | Run a [worked Kratos case](./guide/tutorial-kratos-examples.md) and inspect [mesh convergence and analytical checks](./guide/verification.md). |
| Share a study | Use the [Simulation Hub](./guide/project-hub.md) to hand off a project. Use [Studio](./guide/studio.md) to inspect the solver build and keep research notes. |
| Find help | Press **F1** for the manual or **Shift+F1** for context help. See [known limitations](./guide/known-limitations.md) for current restrictions. |

## Open work and dependencies {#queued}

**Start with integration and correctness.** Fix data loss, corrupted state or a stranded session before feature work. When an upstream change is pending, use the acceptance case to reproduce the gap and test the next dependency release.

### Keep the viewers current {#viewer-updates}

**Recurring · S per update.** Both submodules (`cad/` and `mesh/`) must track their latest release with new features actually *integrated*, not merely present in the tree. Follow the [submodule release checklist](./guide/development.md#submodule-release-maintenance): review upstream notes and diffs on the designated branches (`kkss.dev` for MCP changes, `application-downstream` for extension code); run `npm run package --prefix mesh` before the parent build and confirm `out/meshio/dist/meshioplusplus_wasm*` lists all eight files (lean, `_mt`, `_full`, `_full_mt`, each `.mjs` + `.wasm`); mirror `tools/webviewMarkup.ts`’s mesh body element for element against `buildPreviewHtml`; extend `vscodeShim.ts` rather than patching, and give menubar-only actions native menu routes; verify native file associations (`npm run check:packaging`) and the three pinned WASM cores (`node tools/check-wasm.mjs` and `bash tools/verify-wasm.sh`); build the CAD MCP kernel via `cadMcpWorkerConfig` (never copy upstream’s artifact); classify new MCP tools in `toolPolicy.ts` (`test/chatToolPolicy.test.ts`); then run typecheck, tests, smoke, screenshots and manual updates before advancing the pinned commits.

*Chat parity:* a new viewer or file capability is only reachable by the assistant if the submodule’s own MCP server exposes it — otherwise that is upstream work on the submodule’s `kkss.dev` branch and the gitlink bump waits for it. Any new app-level ability arriving with a bump updates the system prompt in the same change.

### Run and review a simulation {#run-review}

*Scope:* closes remaining capability and acceptance gaps in the shipped study → queue → review → compare stack in `app/main/services/workflows/`. Preserve the existing invariants: persist intent before starting work, never infer convergence from process exit, and preserve missing values as `null`.

#### XDMF/HDF5 read-back

**Waiting for meshio++ · S in KKSS (meshio++ half unscoped).** Live acceptance (`npm run workflows:outputs`) passes the solver and discovery steps and fails only at read-back. Kratos can write a valid time series and KKSS lists the entrypoint and every companion, but `@meshioplusplus/wasm` rejects Kratos’s multi-file temporal collection. A discovered file alone cannot count as a readable result.

- **Next test.** Run `tools/workflows/xdmfProbe.mjs` against a meshio++ release claiming temporal-collection support, then run `npm run workflows:outputs` against the staged package.
- **Done when** all nine times and their `.h5` companions open, displacement matches the structural baseline, and modifying or removing a companion invalidates the affected result instead of opening stale data. Repeat with a remote result set. *Chat parity: none* (acceptance).

<details>
<summary>Reproduction notes for the reader</summary>

On Kratos 10.4.2–10.4.4, `single_mesh_xdmf_output_process` has two defects: its XDMF step ignores `mock_hdf5_file_io` and opens the mesh file for real in `exclusive` mode, and `TimeLabel()` rewrites `e-` to `e*`, collapsing the time axis of any file stem ending in `e`. Settings that avoid both — `file_settings` `{file_name: "<model_part_name>_results-<time>", file_access_mode: "read_write"}` plus `HDF5_USE_FILE_LOCKING=FALSE` — write a correct index (nine distinct times, `DISPLACEMENT`, nine `.h5` companions, mesh duplicated under `/ModelData`, a `Time` on every grid).

The recorded reader error on meshio++ 21.0.1 was `XDMF: temporal collection carries no mesh grid`. Probes (`tools/workflows/xdmfProbe.mjs`) show the gap is the temporal collection itself, not Kratos’s nesting: a Kratos-layout (per-step spatial collections), a flat multi-file series and a minimal single-file temporal index are all refused. KKSS 3.18+ stages 21.3.0 with the same reader surface; record the exact version tested when repeating the probe.

</details>

#### Convergence monitoring for Kratos MCP background runs

**Waiting for a Kratos MCP Server release · S in KKSS.** The pin is at **0.10.0** (113 tools). The current server drives the analysis class directly and bypasses the case driver (`MainKratos*.py`) that installs the convergence monitor. The two upstream fixes are implemented on branch `feat/run-simulation-case-driver` (PR #18) of `Kratos-MCP-Server`: `run_simulation(use_case_driver=true)` runs the case’s own `MainKratos*.py` as `__main__` (installing the convergence monitor and cooperative-stop handling), and analysis-stage discovery avoids Kratos’s deprecated `FSIAnalysis` stub (verified upstream by 456 non-Kratos tests and a live driver-mode run). Until that release lands, keep **No convergence record** visible in the Jobs panel whenever a finished server job has no monitor output — never promote an unmonitored exit 0 to *converged*.

- **Next test.** After `Kratos-MCP-Server` releases `run_simulation(use_case_driver=true)`, move `KRATOS_MCP_VERSION`, regenerate dependency locks, review the tool table (`run_simulation` gains a parameter, no new tool) and run both coupled tutorials (FSI and CoSimulation) through their own `MainKratos*.py`.
- **Done when** background runs produce the expected monitoring history, cooperative stop works, stage discovery avoids the deprecated FSI stub, and a run with a missing monitor still renders **No convergence record**. *Chat parity:* name `use_case_driver` in the system prompt’s background-run sentence; update [known limitations](./guide/known-limitations.md) and [development.md](./guide/development.md) together.

#### Project material presets in the CAD Parts picker

**Waiting for CAD (cad roadmap 5.13) · M in KKSS once scoped.** The KKSS halves have shipped: the project library uses mesh’s own discovery (`.kratos/materials/` under the explicit project root), `app__materials_list` (read) lists built-ins plus the library with sources, `McpManager` injects the explicit root as `workspaceDirs` for mesh material-catalog tools when omitted, the Project panel lists preset files with import/export, project archives carry them, and run review flags a case material that disagrees with the CAD Part pick. What remains is the CAD surface: the Parts picker still lists only CAD’s bundled density table (11 rows, static import) and `set_part` resolves material names against that table alone.

- **Next test.** Supply CAD with a host-derived preset list (`{name, density}` from presets with a `DENSITY` value, converting consistently between CAD g/cm³ and Kratos kg/m³ within run review’s 1% check) plus a preset with no `DENSITY` value.
- **Done when** the picker merges project presets with their source marked (built-in vs project), `set_part` resolves the same material, presets without a density appear disabled with an explanation rather than silently absent or defaulting to zero, and the choice survives project archive export and reopening. *Chat parity: shipped* for list/catalog (`app__materials_list`, prompt sentence); the picker is presentation.

#### Live MPI verification, partitioning fidelity and multi-node ranks

**Waiting for an MPI-enabled Kratos build · S–M in KKSS.** The single-node MPI runner (`workflows/mpiRunner.ts`), receipt contract and `ProjectParameters.json` rewrite (`parallel_type: "MPI"`) are verified against fixtures and stand-in launchers, including killed-rank reconciliation, but no live MPI-enabled Kratos solve has been recorded yet. Multi-node launches remain out of scope until a cross-node rank-liveness contract exists.

- **Next test.** On a host with `KratosMultiphysics.mpi`, `TrilinosApplication`, `MetisApplication` and `mpirun`/`mpiexec`/`srun`, run a worked tutorial at 2 and 4 ranks (`kratos.mpiRanks`) and compare against its threaded baseline in matching units.
- **Done when** live 2- and 4-rank receipts record `effectiveRanks`, quantities agree with the threaded baseline within tolerance, a serial-only linear solver is refused before launch, a killed rank produces an `uncertain` receipt (never *succeeded*), and partition imbalance above 1.10 is surfaced clearly. Update [known limitations](./guide/known-limitations.md) and [development.md](./guide/development.md) together.

#### Automated tutorial re-verification on submodule updates

**Ready in KKSS · S.** [Verification](./guide/verification.md) is generated from each tutorial’s `verification.json`, but re-running the solves after a CAD, Mesh or Kratos bump is still manual.

- **Next test.** Run a single opt-in script or scheduled CI job that executes the worked tutorials against the pinned Kratos build, regenerates `verification.json` and the verification table, and fails if any asserted check exceeds its limit or drops silently.
- **Done when** a deliberate tolerance violation or missing `verification.json` fails the run with the case and check name, while unchanged passing runs produce a clean diff. *Chat parity: none* (maintainer/CI check).

### Work across CAD and Mesh {#viewer-work}

*Scope:* the shell, a CAD tab and a mesh tab should look and behave like one application: the same controls, commands reachable the same way, one language and consistent keys.

| Open item and dependency | Shipped baseline, acceptance check and failure case |
| --- | --- |
| **Mesh keyboard shortcuts**<br>Mesh shortcut catalog (mesh item 73, *Embedder contracts*) · S | Shipped: Shortcuts window (built-menu walk + **CAD Viewer** group from `buildKeymapTable` with `cadPreview.keymap` overrides), validated `keybindings.json` and generated guide island. Remaining: add the Mesh group when Mesh exports its catalogue. Conflicts with shell accelerators are flagged, and unavailable commands stay visibly disabled instead of failing silently. |
| **One language across the window**<br>CAD and Mesh translations (mesh item 15 + CAD *Multilingual user interface*) · M | Shipped: shell `en`/`es`, CAD 4.7+ `en`/`es` webview catalogue (`viewerDefaults.uiLocale`) and Mesh `fr`/`de`/`pt-BR`. Remaining: add `fr`, `de` and `pt-BR` shell catalogues (`test/verificationQuality.test.ts` key and interpolation parity over all five), pass the resolved locale to `meshPage()`/`applyLocale()`, and extend CAD host strings as upstream grows. Run e2e with a pseudo-locale and `layoutAudit.mjs` at the longest locale; missing keys must fall back cleanly to English without raw key strings. Require native review before dropping the preview tag. |
| **Shared up-axis and linked cameras**<br>Mesh up-axis embedder input + cross-mode split · M in KKSS | Shipped: shared Navigation Preset across both viewers, matching view-snap keys and within-mode side-by-side split. Remaining: (a) pass `cadUpAxis` to Mesh once it exposes an up-axis input; (b) cross-mode split showing CAD beside its exported mesh with linked camera orbiting via the handoff manifest’s unit and scale (including mm-to-m). Refuse an unrelated mesh with a similar filename instead of guessing. |
| **Assistant control of the displayed field, component and range**<br>Viewer display embedder command · S | Shipped: `app__view_snapshot`, selection context suffix, `app__view_commands`/`app__view_command` (read-class) and host-direct `zoomToSelection`. Remaining: add field/component/range setting to the `app__view_*` allowlist (read-class presentation control, prompt sentence, scripted-provider e2e and AI tutorial "show me" step). Each call reports what it applied or lists available fields when missing; solver data stays unchanged. |
| **Host-side 3MF triangle operations**<br>CAD or meshio++ 3MF triangle parser · S | Shipped: Post-Processing reads/writes `.3mf` natively; Collada, AMF, USD, VRML and FBX are host-comparable since CAD 4.2; `kratos.run.launchMode: terminal` ships via node-pty (`kratos.preview.autoSave` stays N/A). Remaining: `.3mf` in Pre-Processing is display-only (Three.js) and refuses host triangle ops. Close when a host parser covers `.3mf`, non-manifold/unitless inputs fail with named diagnostics, and the [display-only warning](./guide/file-formats.md) is removed. |

The shortcut and camera changes affect presentation only (no new assistant write tools; the context suffix already carries the user’s locale). Keep tool identifiers, setting IDs and file formats untranslated. Existing assistant tools should use the same 3MF parser as the host.

### Extend the engineering workflows {#engineering-work}

**Finite wing lift against lifting-line theory · waiting for Kratos wake-assembly fix · M.** Everything on the KKSS side is ready and probed on Kratos 10.4.3: `wing_from_sections` lofts a rectangular NACA 2412 (span 2 m, chord 1 m), mesh’s `potentialFlow` injects `define_wake` via `wake3d`/`wakeUpper`/`wakeLower`/`wakeRoot`/`wakeTip`, and two half-fluid wedge-box intersects (wake plane offset 5–10 mm below the trailing-edge plane, 250 mm mesh = 11,394 nodes) achieve **100% wake-face conformity** with **zero wake-condition violations** and 47 Kutta elements marked. Yet lift still does not materialize on Kratos 10.4.3: the trailing-edge potential jump stays ≈ −0.39 midspan at α = +0.1 rad (≈30% of lifting-line Γ₀ = −1.30) and ≈ 0.00 at α = 0 despite camber, and finer meshes hit CAD export limits (175 mm JS stack overflow in `cad__export_mesh`; 125 mm PLC failure).

1. Reproduce the discrepancy on the 2 m span, 1 m chord NACA 2412 wing at zero incidence and at +0.1 rad using the conforming wake geometry recipe above.
2. After the upstream Kratos wake-assembly fix, extract lift with Kratos `ComputeLiftProcess` (since nodal-φ recovery through wake/Kutta elements reads ≈ 0 even when a jump exists) and compare lift coefficient and lift-curve slope with Prandtl lifting-line theory (Glauert’s Fourier series) for the same planform.
3. Publish the tolerance (naming thin-aerofoil theory and missing viscous effects), refinement limits and potential-flow assumptions in `tools/tutorials/cases.mjs` / `verify.py` / `verification.md`. Refuse to report lift if wake-edge marking or the Kutta condition is missing. This example cannot predict stall or viscous drag. *Chat parity: none.*

**The next three items need upstream design work.** Estimate them once the viewers agree on the data they must exchange.

| Capability | Contract to agree on | First acceptance case and refusal boundary |
| --- | --- | --- |
| **Reusable parametric assemblies** | Persistent part IDs, editable parameters, placements and mesh region/material/sidecar remapping | Insert two copies of a bracket and resize one. Each support must remain attached to its own instance. Preview the mapping and request confirmation before insertion, and refuse ambiguous or colliding region IDs. Document version compatibility and broken-reference recovery. |
| **Mesh fitness for the requested physics** | CAD and mesh metric definitions aligned with mesh item 63, bound to named regions, element order, sampling method and analysis type | Inspect elements through thin sections, clearance resolution, wall layers and distorted high-order cells. Detect an inverted curved cell missed by a corner-only test and flag a one-layer gap separately as a resolution concern. Report worst locations, distinguish empirical guidance from invalid mappings, and never claim pass when higher-order Jacobian data is unavailable. |
| **Solution-driven remeshing with state transfer** | Mesh parent-to-child cell mapping, field locations, transfer weights and supported history variables | Preserve region assignments, transfer a constant field and a localized pulse, and report conservation error at each remesh. Preview transfer losses, request confirmation for a new mesh revision, and block continuation if required plastic or internal history variables would be lost. |

### Platform verification and experiments {#platform-work}

The [known limitations](./guide/known-limitations.md#remote-sessions-and-platforms) record platform checks that still need native hardware or runners (not mocks):

- **Native Windows and macOS remote SSH and Kratos runtime installer.** Verify non-loopback SSH open/save/solve/cancel (without relying on OpenSSH connection sharing on Windows) and verify the managed Kratos installer and hash-locking behavior on native Windows and macOS runners.
- **macOS signing, notarization and hardened runtime.** Validate Developer ID signing, notarization, stapling, Gatekeeper checks and the signed updater path while keeping the unsigned `releases-page` fallback explicit.
- **Streamed-desktop GPU rendering and TigerVNC resize.** Verify `/dev/dri` hardware acceleration (`iris`/`radeonsi`/`crocus`) and live resize on native amd64/arm64 runners, keeping Xvfb + SwiftShader as the verified fallback.
- **Tauri host feasibility probe.** The Rust/WASM compute cores (`mdpa-core`, `cad-core`, `kkss-core`) are shipped and staged, so the probe’s precondition is met. The [Tauri host feasibility probe](./tauri-migration.md) still needs graphics and packaging measurements on Linux, macOS and Windows before it can be estimated; see the [Rust port review](#rust-port-review) for the decision criteria. Keep this experiment behind the engineering work above.

## New proposals {#proposals}

These ideas are open for discussion. Each states the user outcome, a small first test, a failure case and whether the assistant needs a new tool before committing to a larger build.

### Proposals at a glance

**Start here.** These six give the most for the least work, and each can start now:

1. [Write down your prediction first](#write-down-your-prediction-first): one saved value and one comparison.
2. [Pre-solve sanity checklist](#pre-solve-sanity-checklist-against-live-case-files): the checks exist, and only Home is missing.
3. [Check a result without knowing the answer](#check-a-result-without-knowing-the-answer): begins with two tests for linear cases.
4. [Run the analysis checks on a finished run](#run-the-analysis-checks-on-a-finished-run): the first three checks only.
5. [Benchmarks with published answers](#benchmarks-with-published-answers): each one stands alone, and only the buckling and prestressed cases wait for Mesh.
6. [Stop the assistant when it repeats itself](#stop-the-assistant-when-it-repeats-itself): small, and it saves the user’s time and tokens.

| Theme | Proposal | Effort | Waits for |
| --- | --- | --- | --- |
| **Trust a result** | [Write down your prediction first](#write-down-your-prediction-first) | S | — |
|  | [Pre-solve sanity checklist against live case files](#pre-solve-sanity-checklist-against-live-case-files) | S–M | — |
|  | [Check a result without knowing the answer](#check-a-result-without-knowing-the-answer) | M | — |
|  | [Run the analysis checks on a finished run](#run-the-analysis-checks-on-a-finished-run) | L, first step M | — |
|  | [Benchmarks with published answers](#benchmarks-with-published-answers) | S each | Buckling: Mesh “Linear buckling analysis”; prestressed beam: Mesh “Frequencies of a part under load” |
|  | [Plant a mistake and see if the checks catch it](#plant-a-mistake-and-see-if-the-checks-catch-it) | M | Pre-solve checklist |
|  | [Compare a run with an independent solver’s result](#compare-a-run-with-an-independent-solver-s-result) | M | — |
|  | [How likely is a limit to be exceeded](#how-likely-is-a-limit-to-be-exceeded) | S–M | — |
|  | [One-click offline verification bundle export](#one-click-offline-verification-bundle-export) | M | — |
|  | [Compare runs with a common color scale](#compare-runs-with-a-common-color-scale) | M | — |
|  | [See what has been verified, and how far](#see-what-has-been-verified-and-how-far) | M | — |
|  | [Check an optimised shape before using it](#check-an-optimised-shape-before-using-it) | M | Mesh “Compare an optimised shape at several thresholds” |
|  | [Unit-aware derived field calculator in Mesh mode](#unit-aware-derived-field-calculator-in-mesh-mode) | S–M | — |
| **Set up a case** | [Explain a SubModelPart before applying a load](#explain-a-submodelpart-before-applying-a-load) | S–M | — |
|  | [Unit converter](#unit-converter) | S | — |
|  | [Quick stepped-shaft check](#quick-stepped-shaft-check) | M | — |
|  | [Pipe-tee study with hexahedra](#pipe-tee-study-with-hexahedra) | S–M | CAD “Pipe tee with chamfer or fillet” |
|  | [Cracked-component study](#cracked-component-study) | M | Mesh crack items, both probes |
|  | [Building frame from IFC to a solved case](#building-frame-from-ifc-to-a-solved-case) | L | CAD IFC and steel sections |
| **Run and compare** | [How long will this run take](#how-long-will-this-run-take) | S–M | — |
|  | [Explain why two results differ](#explain-why-two-results-differ) | M | — |
|  | [Interactive parametric study matrix (sweeps and design tables)](#interactive-parametric-study-matrix-sweeps-and-design-tables) | M | — |
|  | [Live residual and probe-history chart during a solve](#live-residual-and-probe-history-chart-during-a-solve) | M | — |
|  | [Shrink a failing case](#shrink-a-failing-case) | M–L | — |
|  | [Study map: what depends on what](#study-map-what-depends-on-what) | M | — |
|  | [Check that a case is ready for a long study](#check-that-a-case-is-ready-for-a-long-study) | S–M | — |
|  | [Track how meshes change when an engine is updated](#track-how-meshes-change-when-an-engine-is-updated) | S–M | — |
|  | [Start a transient run from a steady result](#start-a-transient-run-from-a-steady-result) | S–M | — |
|  | [Raise the load in steps when a solve fails](#raise-the-load-in-steps-when-a-solve-fails) | S–M | Mesh “Apply a load in steps” |
| **Learn from measurements** | [Where to put sensors](#where-to-put-sensors) | M | — |
|  | [Rebuild a full field from a few sensors](#rebuild-a-full-field-from-a-few-sensors) | M | Where to put sensors |
|  | [Calibrate case parameters against measurements](#calibrate-case-parameters-against-measurements) | L | Better after the readiness check |
|  | [Correct a transient run with measurements](#correct-a-transient-run-with-measurements) | L | Rebuild a full field |
| **Assistant** | [Stop the assistant when it repeats itself](#stop-the-assistant-when-it-repeats-itself) | S | — |
|  | [Undo an assistant turn](#undo-an-assistant-turn) | M | — |
|  | [Turn a drawing into a checked specification first](#turn-a-drawing-into-a-checked-specification-first) | M | — |
|  | [Score the assistant’s CAD models](#score-the-assistant-s-cad-models) | M | — |
| **Exchange and share** | [Find an example by physics, element, load or material](#find-an-example-by-physics-element-load-or-material) | S | — |
|  | [Shareable packs of problemtypes, materials, sections and macros](#shareable-packs-of-problemtypes-materials-sections-and-macros) | M | — |
|  | [Licence and author summary in reports and exported projects](#licence-and-author-summary-in-reports-and-exported-projects) | S | CAD “Author and licence per Part” |
|  | [Bring a FreeCAD project into a study](#bring-a-freecad-project-into-a-study) | M | CAD FreeCAD items |
|  | [Bring a SALOME study into KKSS](#bring-a-salome-study-into-kkss) | M | CAD “Open and export XAO” |
|  | [See what a received project can run](#see-what-a-received-project-can-run) | S | — |
| **Workspace and docs** | [Start in safe mode](#start-in-safe-mode) | S | — |
|  | [Back up, restore and move settings](#back-up-restore-and-move-settings) | S–M | — |
|  | [Save workspace layouts](#save-workspace-layouts) | S–M | — |
|  | [Keep critical commands reachable on small screens](#keep-critical-commands-reachable-on-small-screens) | M | — |
|  | [Tutorials that check each step](#tutorials-that-check-each-step) | M | — |
|  | [Check downloadable examples on every documentation build](#check-downloadable-examples-on-every-documentation-build) | S | — |

### Pre-solve sanity checklist against live case files

Before launching Kratos, run a fast, deterministic pre-flight check directly against the study’s live `ProjectParameters.json`, `ProjectMaterials.json`, MDPA SubModelParts and handoff manifest. Separate blocking errors (missing material, empty or missing BC region, unrestrained floating body) from advisory warnings (suspected mm-vs-m unit mismatch, missing convergence monitor, coarse mesh) and link each finding to the offending region or setting. Effort: **S–M** for what remains.

- **First test.** Open the [structural cantilever](./guide/tutorial-structural.md), remove the fixed-support SubModelPart or set Young’s modulus to `0`, and verify the checklist blocks launch with the exact region or key named. Restore the support, trigger an advisory warning only, and confirm an explicit **Run anyway** override works.
- **Failure case.** If a case references an external or unreadable mesh, report the check as **incomplete** with the missing file named rather than marking the case ready.
- **Assistant parity.** Shipped: the read-only `app__study_preflight` tool runs the missing-region, missing-material, floating-body, reversed-pressure-face and mixed-unit checks and reports unrunnable checks as incomplete. Remaining: show the findings in the Home checklist, block launch on blocking findings with an explicit **Run anyway** override, and add checks for missing convergence monitor, coarse mesh, non-MDPA meshes and a handoff-manifest comparison.

### Live residual and probe-history chart during a solve

Stream bounded, downsampled residual norms and saved monitor-probe points from an active solve’s monitor files into a lightweight live chart in the Jobs/Study view, so engineers can spot stagnation, oscillation or divergence early and click **Stop** without waiting for the run to finish. Effort: **M**.

- **First test.** Run a transient or nonlinear tutorial (such as [fluid channel](./guide/tutorial-fluid.md) or [FSI coupling](./guide/tutorial-fsi.md)), verify live points arrive while solving, trigger cooperative **Stop**, and confirm the chart freezes with a stop marker and clears cleanly on the next run.
- **Failure case.** A linear solve or a run without a convergence monitor must display **No live convergence stream** with the reason rather than a flat line at zero.
- **Assistant parity.** Interface-only visualization over existing monitor files and run-status tools (no new assistant write tool required).

### Interactive parametric study matrix (sweeps and design tables)

**Plan sweep** and **Plan geometry sweep** already combine several parameters as a grid or paired lists. Setting sweeps can also use Latin Hypercube or Sobol samples with a seed. The 50-row limit, a disk estimate and comparison tables also ship. What is left is the interface: users still type the parameters as a JSON object.

Replace the JSON box with a table. Users pick each parameter by name, see every row before any study is created, and switch single rows off. Add a run-time estimate once [How long will this run take](#how-long-will-this-run-take) exists. Effort: **M**.

- **First test.** Configure a 2×3 thickness × load sweep on the cantilever case, disable one row, enqueue the remaining five, and confirm only five variant directories are created and comparison tables keep any failed row’s output as `null`.
- **Failure case.** A row that is switched off is recorded as skipped by the user, not as failed or missing. The existing refusal above 50 rows also counts the rows before any are switched off.
- **Assistant parity.** Back the UI with the existing `app__*` sweep-preview and enqueue tools so assistant-authored sweeps open in the same reviewable table.

### Unit-aware derived field calculator in Mesh mode

Mesh already has a field calculator with a safe formula evaluator, and derives von Mises and principal stresses from a tensor. Some fields also know their physical units. What is left is to join these: check the units of a formula, and save the result as a quantity that a study can evaluate again on its next run, such as a safety margin against yield. Effort: **S–M**.

- **First test.** On the [plate with a hole](./guide/tutorial-plate-hole.md), save a safety margin as yield stress divided by von Mises stress. Its smallest value must sit where the von Mises stress is largest. Solve again on another mesh, and the study evaluates the saved quantity without retyping it.
- **Failure case.** Adding incompatible units (for example `Pa + m`) or naming a missing component must be refused with a clear reason. A field whose units are unknown is reported as unchecked, not as correct.
- **Assistant parity.** Add a read-only preview of a formula and its units to the Mesh MCP server, so the assistant can check one without writing a result file.

### One-click offline verification bundle export

Review reports already export as HTML and JSON, and project archives already carry the inputs with a SHA-256 checksum for each file. What is left is one package that joins the two, so that a colleague can open the report offline and check that it belongs to those exact inputs. Leave out private Studio notes, credentials and paths of this computer. Effort: **M**.

- **First test.** Export a solved 3-mesh refinement study, unpack it under a different path on a clean profile, and confirm the report opens offline, every checksum matches and zero private notes or local absolute paths appear.
- **Failure case.** If a referenced result file or companion is missing or modified since the review, refuse the export with the drifted file named rather than bundling inconsistent evidence.
- **Assistant parity.** Expose preview and approval-gated export through the workflow export tools (`toolPolicy.ts` write classification with an explicit destination path).

### Keep critical commands reachable on small screens

Use the [FElupe Studio engine mount](https://github.com/adtzlr/felupe-studio/blob/main/docs/images/engine-mount.png) as a visual reference for the shell: keep the document name in a quiet chip, give the current stage a labelled underline, reserve the strongest filled accent for the next available action (such as **Run**), group secondary tools on a lower-contrast surface with thin dividers, and keep the shell responsible for stage and run state while leaving selection and playback to the active viewer. Effort: **M**.

- **First test.** Capture the [obstacle-flow tutorial](./guide/tutorial-fluid.md) in CAD, mesh and results at 1280 and 800 CSS pixels across light, dark and both high-contrast themes with a long case name. Keep the run state and **Stop** always visible while secondary actions move into a keyboard-accessible overflow menu; switch tabs and verify focus returns to the same control.
- **Failure case.** Any clipped label, overlapping control or unreachable **Stop** button at 800 CSS px fails the check.
- **Assistant parity.** Interface-only layout work (no new assistant tool needed).

### Save workspace layouts

Save the open panels, pinned section, sidebar width and ribbon groups as a named layout, starting with **Prepare geometry** and **Review results**. Effort: **S–M**.

- **First test.** Restore a wide-screen layout on a laptop viewport while keeping the last active section accessible; returning to the wide screen recovers the saved arrangement.
- **Failure case.** Never save model edits, file paths or solver settings inside a layout; a corrupted or unknown layout file must fall back to the default layout with a notice.
- **Assistant parity.** Interface-only shell preference (no new assistant tool needed).

### Explain a SubModelPart before applying a load

Show direct and inherited entity counts separately and let the user highlight the exact conditions or elements a proposed load or boundary condition would affect. Effort: **S–M**.

- **First test.** Test a parent SubModelPart with elements in one child and conditions in another: the parent shows a mixed icon, counts shared IDs once and previews only eligible entities.
- **Failure case.** Selecting a node-only SubModelPart for a face traction or pressure load must refuse with an explanation of why a face load cannot be applied.
- **Assistant parity.** Expose the same direct/inherited entity summary through the read-only Mesh inspection tool so the assistant explains eligibility before proposing a load.

### Compare runs with a common color scale

Choose a field, component, time and units once for two runs, displaying both legends and the exact unit conversion applied. Effort: **M**.

- **First test.** Compare equivalent stresses stored in `Pa` and `MPa`, then remove a time step from one run and verify an explicit time match is required before computing a field difference.
- **Failure case.** A missing time step, incompatible unit or unmapped region must never be filled with zero; report it as unavailable instead.
- **Assistant parity.** Share the display comparison state with the read-only viewer display command once available.

### Check downloadable examples on every documentation build

Use the example manifest to verify each case, its downloadable inputs and its upstream attribution on every docs build. Effort: **S**.

- **First test.** In a test copy, remove one mesh file and require the build to fail naming the missing file and case, while keeping raw upstream READMEs unchanged.
- **Failure case.** A missing attribution, broken download link or modified static README fails the docs check. This check covers publication integrity; solver verification remains a separate test.
- **Assistant parity.** Build/CI integrity check only (no new assistant tool needed).

### Ideas for trusting a result {#trust-proposals}

The seven proposals below are KKSS’s own. They come from [reading the three code bases](#own-ideas-review) with the roadmap’s main question in mind, not from another program. Start with the prediction record, the checks without a known answer, and the first step of the analysis checks.

### Run the analysis checks on a finished run

KKSS registers 82 analysis tools for the assistant, from reaction balances to error budgets. They work on numbers supplied in the call, and Home has no control for any of them. Fill them from a finished run instead, and give Home one **Check this run** button that lists what passed, what failed and what could not be checked. Effort: **L**; the first step is **M**.

Start with three: applied load against reactions (`app__run_load_resultants`), heat in against heat out (`app__run_thermal_budget`) and the change between meshes (`app__run_refinement_study`). Conservation limits on saved quantities already work and stay as they are.

- **First test.** Run **Check this run** on the [structural cantilever](./guide/tutorial-structural.md). The reactions balance the applied load, and the numbers equal those from the same tool called with typed inputs. Delete the reaction output and the check reads **could not be checked**, naming the missing field.
- **Failure case.** An input that the run does not contain is never guessed or replaced by zero. Each value shown links to the run, field, region and time it came from.
- **Assistant parity.** The tools accept a run ID as an alternative to typed numbers, so the assistant and the button use the same path.

### Check a result without knowing the answer

Most real parts have no textbook answer. Some changes still have a known effect: in a linear case, doubling every load doubles the displacement. Let the user pick such a test, solve the changed copy and compare the two results. Effort: **M**.

Start with two tests: double all loads and prescribed movements, and turn the whole model by 90 degrees. Changing the unit system and mirroring the model can follow.

- **First test.** On the [end-loaded cantilever](./guide/verification.md#three-mesh-end-loaded-cantilever) set to linear analysis, doubling the loads doubles displacement and reactions, and turning the model leaves the displacement size unchanged, both within the solver tolerance. Then leave one load pointing in its old direction after the turn: the test must fail and show the difference.
- **Failure case.** A test that does not apply is refused with the reason. Doubling is refused for a non-linear case, and turning by other angles is refused when a support acts along a global axis. A pass is reported as **consistent**, never as **correct**: a wrong Young’s modulus passes every one of these tests.
- **Assistant parity.** One preview tool returns the changed settings and the expected effect. The run itself goes through the existing queue approval.

### Plant a mistake and see if the checks catch it

A clean review means little if the checks would also have passed a broken case. Copy a good case, add one known mistake at a time and record which check, if any, noticed. Effort: **M**. The tutorial verifier already does this for its own limits by altering finished results; this does it for the pre-solve check and the review that users see.

- **First test.** On copies of the [end-loaded cantilever](./guide/verification.md#three-mesh-end-loaded-cantilever), remove the support, delete the material, make Young’s modulus 1,000 times too small, and make it 1.5 times too large. The pre-solve check must report the first two as blocking. The report lists what happened to the other two, including any that nothing caught.
- **Failure case.** The user’s study is never edited. A mistake that leaves the case unchanged is reported as **not planted**, not as caught.
- **Assistant parity.** Read-only report through the workflow tools. The same planted cases can test whether the assistant finds the mistake.

### Write down your prediction first

Ask “what do you expect?” before the first run. Save the value or range, its unit and a short reason with the study, then show it beside the result. Effort: **S**. Limits say what is allowed, and the lab notebook keeps an expected outcome as free text; neither compares a number written before the solve with the number that came out.

- **First test.** For the [end-loaded cantilever](./guide/verification.md#three-mesh-end-loaded-cantilever), predict a tip deflection of 0.015 to 0.020 mm, solve, and see the prediction, the result and the ratio in the review and its export. Then enter the same numbers in metres by mistake, and the review points out the factor of 1,000.
- **Failure case.** A prediction entered or changed after the first result is marked **written after the result**. A prediction with no matching saved quantity reads **not assessed**.
- **Assistant parity.** The assistant can record a prediction with approval, marked as the assistant’s own. It must not fill in the user’s.

### Explain why two results differ

**Compare variants** lists the settings that changed between two studies. It does not say which one moved the answer. Apply each change alone, solve, and show how much each contributes to the difference. Effort: **M**, on the existing queue.

- **First test.** Compare the [end-loaded cantilever](./guide/verification.md#three-mesh-end-loaded-cantilever), set to linear analysis, with a copy that has twice the load and twice the Young’s modulus. The deflection is the same in both. The breakdown must show +100% from the load alone, −50% from the stiffness alone, and −50% from the two acting together.
- **Failure case.** The combined effect is always shown on its own line and never spread over the others. A step that cannot run alone stays empty with the reason. The number of solves is stated before anything starts and stays under the 50-row limit.
- **Assistant parity.** Extend the sweep preview, so the assistant proposes the same runs that the user approves.

### Shrink a failing case

When a case fails, remove loads, parts, outputs and time steps one by one, keeping each removal only if the same failure remains. The result is a small case that shows the problem, ready for a bug report. Effort: **M–L**.

- **First test.** Take a tutorial with several loads and outputs, and add one process that names a missing SubModelPart. The smallest case keeps that process and drops the unrelated loads and outputs, and still fails with the same message.
- **Failure case.** A smaller case that fails differently does not count. A failure that does not repeat on a second run is reported as **unstable** and not reduced. The search has a run and time limit, works on copies, and shows every file before it is exported.
- **Assistant parity.** The assistant can start the search with approval and read each step. `app__run_diagnose` already gives the recorded cause to compare, and the solver log gives the message.

### How long will this run take

A plan preview estimates disk use but not time. Estimate the run time from finished runs of the same kind on this computer, and show a range rather than a single figure. Effort: **S–M**. Runs already record their start, finish, threads and mesh size; the computer they ran on must be added.

- **First test.** Solve the [end-loaded cantilever](./guide/verification.md#three-mesh-end-loaded-cantilever) on four mesh sizes and predict the finest from the other three. Show the estimate, the range and the real time together.
- **Failure case.** With fewer than three comparable runs, say **not enough runs** instead of guessing. Runs from an imported project, a remote computer or another solver never count as comparable without a warning.
- **Assistant parity.** Add the estimate to the existing plan preview, so both the user and the assistant see it before approval.

### Ideas from the FreeCAD review {#freecad-proposals}

The thirteen proposals below come from the [FreeCAD review](#freecad-review). Their viewer-side halves are in the [CAD-Preview roadmap](https://github.com/loumalouomega/CAD-Preview/blob/master/doc/roadmap.md) and the [Mesh roadmap](https://github.com/loumalouomega/VSCode-MDPA-Preview/blob/master/doc/roadmap.md). Start with the published benchmarks, the example search and safe mode: they need no upstream work.

### Bring a FreeCAD project into a study

Open a `.FCStd` file in the New simulation wizard and start from the work already in it: geometry, supports, loads and material. A FreeCAD analysis stores each support as a plain face reference and its material as named values with units, so KKSS can propose a case from it. Nothing is applied until the engineer confirms it. Effort: **M**, after CAD’s “Open FreeCAD documents” and “FreeCAD FEM set-ups as Parts, roles and materials”.

- **First test.** Open FreeCAD’s `FEMExample.FCStd`, a box with one fixed face and a force. Confirm the proposed support, load and steel card one at a time, solve, and compare the peak displacement with the result stored in the same file.
- **Failure case.** List every constraint KKSS cannot translate, by name, and keep the case incomplete until each is replaced or dismissed. A file holding several analyses asks which one to use. FreeCAD’s feature history is never re-run, and the wizard says so.
- **Assistant parity.** A read-only proposal tool returns the same list the wizard shows; applying it uses the existing confirmed wizard and problemtype tools.

### Compare a run with an independent solver’s result

Show how a Kratos run differs from a result another program produced for the same problem. Mesh mode already reads CalculiX `.frd` files and can sample one mesh’s field on another; this adds a guided comparison that records both sources and feeds the report. Effort: **M**.

- **First test.** Compare a Kratos cantilever with a CalculiX `.frd` of the same beam on a different mesh: matching peak displacement, a difference field, and both file fingerprints in the report.
- **Failure case.** Different units, load cases, field definitions or non-overlapping geometry are named before any number is shown. Agreement is reported as a difference, never as proof that either result is right.
- **Assistant parity.** Reuse `mesh_compare`; the report step gains an optional reference result. KKSS reads the other program’s output only and never runs that solver.

### Benchmarks with published answers

Add tutorials whose expected answer comes from outside KKSS, using the existing case runner (`tools/tutorials/cases.mjs`) and its checks. FreeCAD’s worked examples point to three good ones: NAFEMS T2 radiation (927 K), a rotating disc with cyclic symmetry (109.78 MPa peak von Mises stress) and buckling of a slender column. Effort: **S each**.

- **First test.** Build the radiation case first: one-dimensional conduction with radiation to ambient at one end, solved on three meshes that approach 927 K.
- **Failure case.** A case that misses its tolerance stays marked as failing; the tolerance is not widened to make it pass. FreeCAD labels the disc value an analytical solution without showing the working, so derive it independently before using it.
- **Assistant parity.** No new tool: the cases use existing study and verification tools. The column waits for Mesh’s “Linear buckling analysis”.
- **More candidates.** A pressurised pipe in 2D (2.764 MPa), an axisymmetric shaft (0.965 MPa) and a twisted elliptical bar (2.547 MPa, which matches the textbook torsion formula), each quoted as analytical in FreeCAD’s examples. The bar waits for Mesh’s “Remote force and moment on a face”.
- **From ElmerStudio’s documentation.**
  - A pinned steel beam, 1 m long and 20 mm deep: first frequency 45.8 Hz, 55.2 Hz under 30 MPa of tension and 33.8 Hz under 30 MPa of compression. It waits for Mesh’s “Frequencies of a part under load”.
  - A cantilever bent far by a tip load of PL²/EI = 2: the tip moves 0.4935 L sideways and 0.1606 L back. First compare it with the upstream `beam_nonlinear_cantilever` case that KKSS already offers.
  - A clamped square plate under uniform pressure: 0.001265 qa⁴/D at the centre.
- **From SimWB’s benchmarks.** The MBB beam for topology optimisation. Take its value from the original paper, because SimWB records that such values change with the filter and the mesh.
- **What each case shows.** Its source, where the value is read, and the expected difference with the reason. SimWB prints the published value beside the computed one and says when the two differ.

### Find an example by physics, element, load or material

The tutorial picker searches by title and physics family. Let engineers ask for “transient, shell, pressure load” instead. FreeCAD attaches this kind of description to every one of its analysis examples. Effort: **S**.

- **First test.** Generate the tags from each tutorial’s case files, filter for shell elements with a pressure load, and get only cases that contain both.
- **Failure case.** If nothing matches, say so and name the filter that removed the last match. A tag that disagrees with the case files fails the documentation tests.
- **Assistant parity.** The existing tutorial-listing tool gains the same filters.

### Shareable packs of problemtypes, materials, sections and macros

Hub shares whole projects, but a team’s reusable pieces travel as loose files. Define a pack: one archive with a manifest giving its name, version, licence, minimum KKSS version, contents and dependencies. FreeCAD’s `package.xml` addon format is a good model for the fields. Effort: **M**.

- **First test.** Export a material library and a problemtype as a pack, install it in a clean profile, use both, then remove the pack and confirm that studies which used it still open with their recorded values.
- **Failure case.** A pack that needs a newer KKSS, lacks a dependency or would overwrite a file is refused before anything is written. Problemtype scripts and macros stay off until the user reviews and enables them, and an update that changes a script asks again.
- **Assistant parity.** Listing and inspecting packs is read-only. Installing and enabling need confirmation, and the assistant cannot enable scripts.

### Quick stepped-shaft check

Before meshing a shaft, sketch its segments, supports, forces and torques, and see shear, moment and torque diagrams with the stress at each step. FreeCAD’s shaft wizard does this with beam theory. Extend `sanityEstimate.ts`, which already covers cantilevers, slabs and pipe flow. Effort: **M**.

- **First test.** A simply supported shaft with one central force gives a maximum moment of FL/4 and matching bending stress; adding torque gives the hand-calculated combined stress.
- **Failure case.** Unstable supports, a zero-length segment or a load beyond the shaft’s end are refused. Steps show the nominal stress and warn that no stress-concentration factor is included.
- **Assistant parity.** Today’s estimates appear only in a finished run’s review, so a check before meshing needs one new read-only tool; the review then shows the same numbers beside the solved ones. The result is advice, never a pass.

### Licence and author summary in reports and exported projects

List who made each downloaded part and material, and under what licence, in the study report and before a project is exported or shared. This matters in practice: FreeCAD’s parts library is offered under CC-BY 3.0, yet 1,778 of its 3,237 documents say “All rights reserved” in their own metadata. Effort: **S**, after CAD’s “Author and licence per Part”.

- **First test.** Export a study with one step.parts component, one library material and one part of unknown origin, and see all three listed with their source.
- **Failure case.** Unclear or conflicting rights are named before export and shown as “unknown”. KKSS reports what the files say and does not judge whether sharing is allowed.
- **Assistant parity.** Add the summary to the study report and to the confirmation shown by `app__project_pack`; no new tool is needed.

### Building frame from IFC to a solved case

Take a building model to a solved beam frame: read columns and beams, keep their sections, connect their ends, propose supports at ground level, and review everything before solving. Effort: **L**, after CAD’s “Open IFC and turn members into frame parts”.

- **First test.** A two-bay steel frame under its own weight and a floor load: total reaction equals total load, and the mid-span moment matches a hand calculation.
- **Failure case.** Curved or tapered members, unknown sections and beam ends that do not meet are listed and shown in the view, never dropped or joined silently. Walls, slabs and connection design are out of scope and named as such.
- **Assistant parity.** Reuse the CAD import, frame and handoff tools; the join review needs one read-only tool that lists unconnected ends and the suggested distance.

### Start in safe mode

When a setting, a saved layout or a tool server stops KKSS from starting properly, offer one clean start: default settings, no restored tabs, no extra tool servers. FreeCAD does this by running in a temporary profile (`App/SafeMode.cpp`). KKSS already limits repeated crashes of a single view, but not of the whole app. Effort: **S**.

- **First test.** Save a setting that breaks startup, launch with `--safe-mode`, open a mesh, and confirm the normal settings file is byte-identical afterwards. Then do the same from the offer shown after two failed starts.
- **Failure case.** Safe mode is shown clearly in the window for as long as it lasts. Administrator-managed settings still apply. Changes made there are not kept, and KKSS says so before the user makes them.
- **Assistant parity.** None: the assistant’s own servers are among the things switched off.

### Back up, restore and move settings

Keep dated copies of the settings, restore one, or carry them to another computer. FreeCAD keeps a week of backups and lets the user go back to one (`Gui/PreferencePackManager.cpp`). KKSS stores everything in one `state.json`, including encrypted credentials, and has no export. Effort: **S–M**.

- **First test.** Export settings, reset to defaults, import, and get the same theme, shortcuts and Kratos paths. Restore yesterday’s copy and see a list of what will change first.
- **Failure case.** API keys, tokens and cloud accounts are never exported, and the file lists what was left out. Paths that do not exist on the new computer are flagged rather than applied. A file from a newer KKSS is refused.
- **Assistant parity.** None: settings stay under the user’s control. The existing `app__run_workspace_profile_check` covers project workspaces, not personal settings.

### Unit converter

A small tool that converts between engineering units and copies the result in the unit the case expects. FreeCAD has one in its Tools menu. Reuse the unit table in `workflows/quantityInterest.ts` instead of adding a second one; it deliberately leaves out temperature, which needs its own rule. Effort: **S**.

- **First test.** 1 MPa shows as 1 N/mm², 10⁶ Pa and 145.04 psi; 7.85 g/cm³ shows as 7,850 kg/m³.
- **Failure case.** Units of different kinds are refused. Temperature separates a reading from a difference, because 20 °C is 293.15 K but a 20 °C rise is 20 K.
- **Assistant parity.** A read-only conversion tool, so the assistant uses the same table instead of calculating in its head.

### Tutorials that check each step

Follow a tutorial beside your own work, with each step ticked when it is really done. FreeCAD’s building tutorial was designed this way, but its automatic checks are switched off in the revision reviewed, so only the idea transfers. KKSS already knows whether a study has geometry, a mesh, a case, a run and a review (`workflows/checklist.ts`). Effort: **M**.

- **First test.** The structural cantilever: a step ticks when the named Part, mesh or completed run exists, however the user got there. Closing and reopening KKSS keeps the place.
- **Failure case.** A step that cannot be checked says **Check this yourself** and never ticks on its own. A wrong value, such as a load on the wrong face, is named instead of just staying unticked. The tutorial never edits the project.
- **Assistant parity.** The assistant can read the current step and what is missing through one read-only tool.

### Study map: what depends on what

Show geometry, mesh, case, runs, reports and derived studies as a graph, and mark what is out of date after a change. FreeCAD draws its document as a dependency graph (`App/Graphviz.cpp`). KKSS already tracks these states but shows them as separate lists. Effort: **M**.

- **First test.** Edit the geometry of a finished study: mesh, case, run and report are marked out of date, each with its reason, while a copied study is not. Selecting a mark opens the existing action that fixes it.
- **Failure case.** A link KKSS cannot verify, such as a moved file, shows as unknown and not as up to date. Large projects open on the selected study, not on everything.
- **Assistant parity.** A read-only tool returns the same graph as data; the study tools keep owning every change.

### Ideas from the SALOME review {#salome-proposals}

The first nine proposals below come from the [SALOME review](#salome-review), and the last five from its second pass. Their viewer-side halves are in the [CAD-Preview roadmap](https://github.com/loumalouomega/CAD-Preview/blob/master/doc/roadmap.md) and the [Mesh roadmap](https://github.com/loumalouomega/VSCode-MDPA-Preview/blob/master/doc/roadmap.md). Start with sensor placement and scoring the assistant’s models: they need no upstream work. From the second pass, start with the chance of exceeding a limit and stopping a repeating assistant.

### Where to put sensors

Suggest the few measurement points that say the most about a structure or a flow, from runs that already exist. Test engineers choose these by experience today. SALOME’s ADAO picks them one at a time, each where the fields it has seen are still worst described (`MeasurementsOptimalPositioningTask`), and lets the user rule out places a sensor cannot go. Effort: **M**.

- **First test.** Take a finished sweep of a plate whose results combine two known shapes. Two sensors are enough, and the reported remaining error is zero to rounding.
- **Failure case.** Too few runs, or runs on different meshes, are refused with the reason. The answer covers only the conditions in those runs, and the report lists them.
- **Assistant parity.** A read-only tool takes the runs, the field, the number of sensors and the excluded regions, and returns node IDs, positions and the error after each sensor.

### Rebuild a full field from a few sensors

Estimate the whole temperature or displacement field from the readings of a few sensors, using earlier runs as the pattern. This follows ADAO’s `InterpolationByReducedModelTask`. The ROM case types already build a similar basis from sampled runs, so reuse it where one exists. Effort: **M**, after [Where to put sensors](#where-to-put-sensors).

- **First test.** Leave one run out of a sweep, read its values at the chosen sensors only, rebuild the field and compare it with the real one.
- **Failure case.** A reading outside the range of the earlier runs is flagged, and the field is labelled an estimate wherever it is shown. Fewer sensors than patterns is refused.
- **Assistant parity.** One tool that previews the error at the sensors, then writes a new field file. It never replaces a solver result.

### Calibrate case parameters against measurements

Find the material or boundary values that make the simulation match a test. `app__run_calibration_validation` fits a straight-line model to numbers the user supplies, and **Goal seek** moves one value towards one target. This adds the missing loop: several bounded values, a measured curve, and a real Kratos run for each guess. ADAO’s `ParameterCalibrationTask` shows the range of methods. Effort: **L**, on the existing queue, goal seek and sensor alignment.

- **First test.** Generate a cantilever deflection with a known stiffness, start from a value 30% off, and recover it within 1% in at most ten runs.
- **Failure case.** Values that cannot be told apart, such as stiffness and thickness from a single deflection, are reported as such and not given as one confident answer. A failed run stops the loop, and the best result so far is kept.
- **Assistant parity.** The assistant proposes values, bounds and a run limit. The user approves the plan once, as for a sweep, and part of the measurements is always held back to check the result.

### Score the assistant’s CAD models

Measure how well the assistant builds geometry, so that a change of prompt, tool or model can be judged. salome-agent scores itself on [CADSmith](https://github.com/jabarkle/CADSmith), a public set of 95 written part descriptions with reference shapes, using exact volume and the largest distance between surfaces (a match is 0.2 mm or less). Effort: **M**.

- **First test.** Run ten descriptions through the headless assistant and score them with CAD’s existing volume and deviation tools. A reference shape scored against itself is a perfect match, and one scaled by 1% is not.
- **Failure case.** salome-agent’s notes list references that are wrong or ambiguous; keep those apart from real misses. An unfinished model counts as a miss. Check the dataset’s licence before copying any of it into this repository.
- **Assistant parity.** None: this is a maintainer script. Results record the provider, model and tool versions, and running it costs the user’s own tokens, so it stays opt-in.

### Turn a drawing into a checked specification first

When a message includes a drawing or photo, have the assistant write down what it read before it builds anything: shapes, dimensions, units and open questions. salome-agent works this way, marks every estimated number with `~`, and lets numbers in the text win over numbers read from the picture. Chat already accepts images and PDFs, so this adds the step between reading and building. Effort: **M**.

- **First test.** A dimensioned bracket drawing with one missing dimension: the specification lists every given value, marks the missing one as an estimate, and nothing is built until the user accepts or corrects it.
- **Failure case.** If the image and the text disagree, show both values. If the drawing cannot be read, ask, and do not invent a part. A provider without image support says so before the step starts.
- **Assistant parity.** This is an assistant feature. The accepted specification is saved with the study, so later edits and reviews can refer to it.

### Bring a SALOME study into KKSS

Open a mesh and geometry exported from SALOME as one study, with its groups ready for supports, loads and materials. KratosSalomePlugin turned SALOME groups into Kratos input files, but the revision read dates from 2021. MED meshes already open here; XAO geometry does not yet. Effort: **M**, after CAD’s “Open and export XAO”.

- **First test.** Export a cantilever from SALOME as MED and XAO. The wizard lists the groups from both, matches them by name, and solves the case with the same peak displacement as the shipped cantilever.
- **Failure case.** A group present in only one of the files, or with a different area in each, is listed for review. SALOME’s own `.hdf` study is refused, with instructions for exporting the two files.
- **Assistant parity.** The existing wizard and problemtype tools apply the choices; a read-only tool returns the matched groups. Extend [Coming from Salome](./guide/from-salome.md) in the same change.

### Cracked-component study

Guide the user from a defect size to a yes-or-no answer: insert the crack, solve, read the stress intensity along its front and compare it with the material’s toughness. SALOME offers this for plates, pipes and bends through `blocFissure`. Effort: **M**, after Mesh’s “Insert a crack into an existing mesh” and “Stress intensity along a crack front”.

- **First test.** A small circular crack in a large block under tension, compared with K = 2σ√(a/π) on three meshes.
- **Failure case.** With no toughness value the study reports the stress intensity and gives no verdict. Results with visible plasticity are marked outside the method’s range.
- **Assistant parity.** The existing `app__run_fracture_benchmark` keeps checking supplied values. The new steps go through the study and queue tools with the usual approval.

### Pipe-tee study with hexahedra

Provide a worked example that goes from a pipe tee to a flow or pressure result on a hexahedral mesh. It is the case SALOME’s own T-shape plugin was built for. Effort: **S–M**, after CAD’s “Pipe tee with chamfer or fillet” and its later split into blocks, checked by “Hex-readiness check”.

- **First test.** Steady flow through a tee with two inlets: mass in equals mass out within 0.5%, and hexahedral and tetrahedral meshes agree on the pressure drop within a stated tolerance.
- **Failure case.** If part of the tee cannot be split, the study names it and offers the tetrahedral route. It never mixes the two without saying so.
- **Assistant parity.** No new tool: it uses the CAD, mesh and queue tools in place.

### Track how meshes change when an engine is updated

Record element counts, worst quality and meshing time for a fixed set of models, and show what moved after a Gmsh, MMG or meshio++ update. SMESH’s `Verima` keeps such a database across versions. The [tutorial re-verification](#automated-tutorial-re-verification-on-submodule-updates) item covers solved results; this catches a change in the mesh before any solve. Effort: **S–M**.

- **First test.** Two runs with the same engines give an empty report. Changing one size setting on purpose names the model and the numbers that moved.
- **Failure case.** Timings from different machines are never compared. A model that no longer meshes is a failure, not a missing row.
- **Assistant parity.** None: this is a maintainer and CI check.

### How likely is a limit to be exceeded

Answer “how often would this part go over its limit?” when loads, sizes or materials vary. The uncertainty tool already draws the samples and reports the mean, spread and sensitivities, and the design-limit tool checks single histories. Neither gives percentiles or the chance of crossing a limit. SALOME links to OpenTURNS for this kind of question, and ADAO estimates quantiles directly. Effort: **S–M**, as an addition to `app__run_uncertainty_sensitivity`.

- **First test.** For an output that follows a normal distribution, a limit two standard deviations above the mean is exceeded in 2.3% of cases, and the reported interval contains that value.
- **Failure case.** Fifty runs with no exceedance do not mean zero risk: the report says “below about 6%, at 95% confidence”. When the limit is too rare for the number of runs, it says how many more are needed. Failed runs are listed separately, because they may be the critical ones.
- **Assistant parity.** The existing tool gains optional limits and percentiles per output. The study report shows the same numbers.

### Check that a case is ready for a long study

Spend three or four runs to find out whether fifty are worth starting. ADAO tests a model before using it: repeat it to see if the answer is stable, then change an input a little and see if the answer follows smoothly. A sweep, goal seek or calibration gives poor advice when small changes drown in solver tolerance or a changed mesh. Effort: **S–M**, on the existing queue.

- **First test.** An elastic cantilever repeats its deflection exactly, and doubling a small load change doubles the response. The same case with a very loose solver tolerance is flagged.
- **Failure case.** A real jump, such as contact closing or buckling, is reported as a jump at that value and not as noise. If the mesh changes with the input, the report separates that effect or says it cannot.
- **Assistant parity.** The assistant can propose the check before a sweep and read the result. The extra runs follow the usual queue approval, with their cost shown first.

### Correct a transient run with measurements

Keep a simulation close to a real structure or process while it runs: stop at each measurement, correct the temperature or displacement field, and continue from there. ADAO’s ensemble Kalman filter does this with a group of runs and needs no changes inside the solver. Restart files, warm starts and sensor alignment already exist here. Effort: **L**, and a research question first. It comes after [Rebuild a full field from a few sensors](#rebuild-a-full-field-from-a-few-sensors).

- **First test.** A heated bar starts from a wrong temperature. Ten runs, corrected with synthetic readings from two sensors, end closer to the true field than ten uncorrected runs, including at places with no sensor.
- **Failure case.** The correction must not hide a wrong model: if every step needs a push in the same direction, the report says the model is biased. A corrected field that breaks a physical limit, such as a negative concentration, stops the run.
- **Assistant parity.** The assistant prepares the plan and reads the correction at each step. The corrected fields are labelled as estimates and never replace the plain simulation.

### Undo an assistant turn

Take back everything the assistant changed in its last message with one action, even when it touched the geometry, the mesh settings and the case. Each viewer has its own undo and study snapshots exist, but neither follows a chat turn. salome-agent keeps a record of what each turn built, so `/undo` removes that work and rebuilds what depended on it. Effort: **M**.

- **First test.** One turn adds a hole, renames a Part and changes a load. **Undo this turn** restores all three files exactly, and **Redo** brings the changes back.
- **Failure case.** If a file was edited afterwards, by the user or by another program, it is not overwritten: the difference is shown and the user decides file by file. Solver runs, published files and sent messages cannot be taken back, so they are listed as still done.
- **Assistant parity.** The user presses the button. The assistant can list what a turn changed, but it cannot undo without approval.

### Stop the assistant when it repeats itself

End a stuck turn early and say why, so that it does not use up time and paid tokens. Today a turn with an API provider or Claude Code stops after 25 rounds, whatever happened in them. salome-agent watches the text as it arrives: when 70% of the last 600 words were already said, it stops the call and asks again with one short note about the repeated point. Effort: **S**.

- **First test.** A scripted provider that sends the same tool call and gets the same result three times is stopped at the third. One that reads three different files with the same tool is not.
- **Failure case.** Waiting for a running job repeats a call on purpose, so status checks do not count. Long tables and code repeat words naturally; tune the limit on real transcripts before switching it on.
- **Assistant parity.** This changes how the assistant runs, not its tools. The chat shows what was repeated and offers **Continue anyway**.

### Ideas from the second ElmerStudio, PrePoMax and SimWB review {#solver-apps-proposals}

These ideas come from what changed in the three programs since they were [first reviewed](#solver-apps-review). As before, only ideas and reference values are used; no code is copied. Related CAD and mesh ideas are in the CAD-Preview and Mesh roadmaps.

### See what has been verified, and how far

Show, for each type of simulation, whether its results have been checked against a known answer, checked in part, or not checked. The evidence exists in the [verification table](./guide/verification.md), but that table is ordered by case, so nobody can see which problemtypes have no check at all. ElmerStudio keeps such a list, and its build fails when a cited test is missing, skipped or checks nothing. Effort: **M**.

- **First test.** Generate the table from the tutorials’ `verification.json` files. Delete the record for the heated slab: the documentation build fails and names the claim that lost its evidence.
- **Failure case.** A case that only ran to the end counts as **not checked**. Each “verified” entry names the range it covers, such as linear, static and 3D, so that nobody applies it to a non-linear case.
- **Assistant parity.** A read-only tool returns the status, so the assistant can say “this type has not been checked” before it proposes a case.
- **Second step.** For each verified entry, also run a changed case and a deliberately wrong one, as ElmerStudio does. The second half shares its cases with [Plant a mistake](#plant-a-mistake-and-see-if-the-checks-catch-it).

### Check an optimised shape before using it

Topology optimisation ends in a cloud of densities, not a part. The shape depends on where the density is cut, and a stiff shape can still break at a sharp corner. After the user picks a cut, build a new static study from that shape with the same supports and loads, then compare its stress, movement and stiffness with the original part. SimWB offers this as **Check this shape**. Effort: **M**. It waits for Mesh’s “Compare an optimised shape at several thresholds”.

- **First test.** Optimise a cantilever to half its volume, cut at 50% and solve the result. The study reports the volume kept, the change in tip movement and the peak stress, side by side with the solid part.
- **Failure case.** If the cut removes part of a support or a loaded face, or leaves loose pieces, the study is not created and the reason is shown. Loads are never moved to the nearest remaining surface without asking.
- **Assistant parity.** The assistant can prepare the study and read the comparison. Creating it goes through the usual approval.

### Raise the load in steps when a solve fails

A static case with large movement often fails because the whole load arrives at once. Today a proposed retry halves the time step, allows more iterations and switches on line search. With a constant load, a smaller time step still applies everything in the first step. Offer a retry that raises the load from zero, and say how far the previous run got. Effort: **S–M**. It waits for Mesh’s “Apply a load in steps”.

- **First test.** Bend a thin cantilever far enough that one step fails. The proposed retry adds load steps, converges, and matches the 0.4935 L tip movement from [Benchmarks with published answers](#benchmarks-with-published-answers).
- **Failure case.** If the run stops at 60% of the load, the result is labelled “60% of the load” everywhere and is never compared with a full-load run. That can be a real collapse or buckling, so the message says so instead of only suggesting smaller steps.
- **Assistant parity.** The existing derived-retry preview gains the new change. No new tool.

### Start a transient run from a steady result

Solve the steady state first, then continue in time from it, so that no computing time goes into the start-up phase. Mesh can already take starting values from another result, but the user has to connect the files by hand. SimWB does the hand-over in one step for rotating flow. Effort: **S–M**.

- **First test.** Take the heated slab at steady state and start a transient run with nothing changed: the temperature must stay the same. Then switch the heat off and compare the cooling with the known solution.
- **Failure case.** If a field that the transient run needs is missing from the steady result, or the steady run did not converge, the study says which and does not start. Different meshes are allowed, but the study shows that the values were interpolated.
- **Assistant parity.** An option on the existing study tools creates the linked study. The run record names the steady result it started from, and becomes stale when that result changes.

### See what a received project can run

Before opening a project from someone else, list everything in it that can run code. Today the guide asks the user to [review the extracted scripts](./guide/project-hub.md) by hand. The queue writes its own `MainKratos.py`, so a queued study does not run the one that came with the project. A script started from the Terminal or Studio does run, and project problemtypes load, in a sandbox, when the folder is opened. Effort: **S**.

- **First test.** A shared folder with a changed `MainKratos.py`, one project problemtype and one assistant hook lists all three, each with what starts it. An archive with only meshes and settings says that nothing in it runs.
- **Failure case.** The list says what was found, not that the project is safe. A script that loads another file indirectly is marked as such, because the list cannot follow it.
- **Assistant parity.** The assistant can read the list. It still cannot trust a folder; that stays with the user.

## Simulation priorities

For current solver coverage, see the [problemtype chooser](./guide/choosing-a-problemtype.md) and [verification results](./guide/verification.md). Each path below starts with a small reference case that can expose a wrong result even when Kratos exits successfully.

### First simulation milestone

The [verification table](./guide/verification.md) now records three-mesh studies for cantilever eigenmodes, an end-loaded cantilever and an insulated heated slab. All six static and thermal runs passed the declared checks on Kratos 10.4.3. The pressure-loaded structural tutorial remains a separate problem. The heated slab’s low observed order warrants caution when interpreting extrapolated values.

The next step is independent reproduction on a second machine using the downloadable cases, with comparison of the recorded reactions, moments, signed fluxes and analytical errors.

### What to test next

| Engineering question | Proposed workflow | Evidence to collect and first acceptance case |
| --- | --- | --- |
| <span id="case-design"></span>Is the model physically consistent? | Case preparation → [solver diagnostics](#numerical-controls) | Flag a floating body, a reversed pressure face, a missing material and a mixed-unit input with distinct pre-solve diagnoses. |
| <span id="numerical-controls"></span>Why did the solve stop? | Solver diagnostics → derived retry | Relate residuals and step cuts to the last accepted increment; distinguish cancellation from divergence and create a derived run with a visible settings diff. Shipped: read-only `app__run_diagnose` (cause, last accepted/first failed step, restart labels, proposed settings diff). Home's **Diagnose** and **Derived retry** buttons and `app__queue_derived_retry_preview` create the reviewed derived run, and `tools/e2e/solver-diagnosis.mjs` drives them on a seeded diverged run. Remaining: a live solver run that actually diverges (the acceptance uses recorded monitor evidence), and per-iteration residual correlation, which needs the monitor to record Newton iterations. |
| <span id="solid-mechanics"></span>Which load or mode governs? | Solid mechanics → [field review](#field-review) | Recover beam section forces, follow a mode crossing and identify the governing load combination. |
| <span id="fluids-thermal"></span>Is the pressure drop or heat rate credible? | Fluids and thermal analysis → [verification](#verification) | Resolve pipe friction and wall resistance with independently refined space and time steps; report mass and energy imbalance. |
| <span id="coupled-simulation"></span>What crosses a solver interface? | Coupled simulation → [field review](#field-review) | Transfer loads across unequal meshes; check force, moment and work balance during an FSI step before measuring coupling error. |
| <span id="field-review"></span>Where does a reported value come from? | Result provenance | Trace every reported value to a run, field, time, location, units, averaging convention and model revision. |

## Research priorities

| Research question | Start here | Evidence of success |
| --- | --- | --- |
| Can another lab run my case? | [Simulation Hub](#simulation-hub) and [Kratos development](#kratos-development) | A clean machine loads the intended build and reproduces a reference quantity. |
| Why did we choose this method? | [Studio research guide](./guide/studio.md) and [assistant workflows](./guide/getting-started.md) | A decision links to source passages, failed trials and contrary evidence. |
| How much confidence can we place in this result? | [Verification and validation](#verification) and [computing campaigns](#campaigns) | A reviewer can inspect discretization error, held-out data, failed samples and cost. |
| Can a colleague audit the paper? | [Engineering review](#engineering-review) and [publication](#publication) | A reviewer can regenerate a figure and identify which claims a change affects. |

### First research milestone

**Can a colleague reproduce the cantilever result on another machine?** Deliver each step independently, starting with local files, so every step produces something a second person can inspect without relying on private notes or machine-local paths.

1. <span id="simulation-hub"></span>**Hand off the case.** Package the solver build identity, mesh, material, load, displacement definition, analytical reference, assumptions and tolerance in the [Simulation Hub](./guide/project-hub.md), confirming private vault notes stay excluded.
2. <span id="kratos-development"></span>**Identify the solver.** Use [Studio](./guide/studio.md) to connect the run to the source revision, build options and executable, then restore the package under a different path.
3. <span id="campaigns"></span>**Repeat the study.** Run three mesh resolutions and record cost, failures and interruptions alongside successful samples. For [remote runs](./guide/remote-sessions.md), retain the job identity across reconnects.
4. <span id="verification"></span>**Check the evidence.** Compare displacement in common units. Record the observed trend even if refinement fails, and separate discretization error from agreement with independent data.
5. <span id="engineering-review"></span>**Review the decision.** Save the values, convergence plot, assumptions and contrary evidence in a vault note. Record the revision reviewed and who resolved each objection.
6. <span id="publication"></span>**Rebuild the figure.** Change Young’s modulus in a new revision. Confirm the working draft flags the affected figure and conclusion, while the original paper still rebuilds from its snapshot and private notes stay local.

## Ordering dependencies {#dependencies}

A few items must land in order, and getting the order wrong causes rework:

- **XDMF/HDF5 read-back → remote XDMF field review.** Remote XDMF/HDF5 results are only reviewable once meshio++ reads Kratos’s temporal XDMF; VTK and GiD discovery already have live acceptance.
- **CAD simulation intent + mesh item 72 suggestions → CAD Parts picker presets.** The study store, wizard proposal, checklist step and shared project material library have shipped; only the CAD picker surface remains.
- **3MF host triangle parser → 3MF Pre-Processing parity.** Only `.3mf` stays display-only in Pre-Processing; Collada, AMF, USD, VRML and FBX already have host-side Three.js loaders and work for every triangle operation.
- **Embedder display command (either viewer) → assistant display-field control.** The assistant can already snapshot, read the selection and invoke catalogue commands; setting the displayed field, component and range waits on an embedder contract.
- **More interface languages → layout and accessibility audits.** New locales and any later layout change re-audit every page across the canonical design layer shared by all three repositories.
- **Cross-mode split → linked camera across modes.** The within-mode split has shipped (drag reorder, pair persistence, halved body bounds); linking a camera across modes additionally needs the screen model to show CAD and Mesh at once.
- **CAD “Open FreeCAD documents” → CAD “FreeCAD FEM set-ups as Parts, roles and materials” → [Bring a FreeCAD project into a study](#bring-a-freecad-project-into-a-study).** The viewer must read the file and its face references reliably before KKSS can propose a case from them.
- **CAD “Standard steel sections for frames” → CAD “Open IFC and turn members into frame parts” → [Building frame from IFC to a solved case](#building-frame-from-ifc-to-a-solved-case).** Building models use I and U sections that the frame tools cannot describe yet.
- **CAD “Frames and trusses with three or more members at a joint” + Mesh “Hinged member ends” → [Building frame from IFC to a solved case](#building-frame-from-ifc-to-a-solved-case).** A braced frame needs the first and pinned connections need the second. A rigid-jointed frame whose joints have at most two members can start without either.
- **Mesh “Linear buckling analysis” → Euler buckling benchmark.** `app__run_buckling_path` only reviews buckling data it is given; nothing here can compute a load factor until Mesh offers the solver type.
- **CAD “Open and export XAO” → [Bring a SALOME study into KKSS](#bring-a-salome-study-into-kkss).** MED meshes open today; the geometry and its groups wait for the viewer to read XAO.
- **Mesh “Insert a crack into an existing mesh” → Mesh “Stress intensity along a crack front” → [Cracked-component study](#cracked-component-study).** Each starts with a probe, so the study cannot be scheduled until both pass.
- **CAD “Hex-readiness check” → CAD “Pipe tee with chamfer or fillet” split into blocks → [Pipe-tee study with hexahedra](#pipe-tee-study-with-hexahedra).** The check proves the split before a study relies on it.
- **[Where to put sensors](#where-to-put-sensors) → [Rebuild a full field from a few sensors](#rebuild-a-full-field-from-a-few-sensors).** Both use the same patterns taken from earlier runs.
- **[Rebuild a full field from a few sensors](#rebuild-a-full-field-from-a-few-sensors) → [Correct a transient run with measurements](#correct-a-transient-run-with-measurements).** One field must be estimated well before a run is corrected with it at every step.
- **[Check that a case is ready for a long study](#check-that-a-case-is-ready-for-a-long-study) → [Calibrate case parameters against measurements](#calibrate-case-parameters-against-measurements).** Calibration can start without it, but its answer is only as good as the case’s response to small changes.
- **[Pre-solve checklist](#pre-solve-sanity-checklist-against-live-case-files) + [checks on a finished run](#run-the-analysis-checks-on-a-finished-run) → [Plant a mistake and see if the checks catch it](#plant-a-mistake-and-see-if-the-checks-catch-it).** The first version can score the pre-solve check alone; scoring the checks on results needs both.
- **[How long will this run take](#how-long-will-this-run-take) → [study matrix](#interactive-parametric-study-matrix-sweeps-and-design-tables) run-time estimate.** The table itself can ship first.
- **Mesh “Supports in rotated or cylindrical axes” → turning a model by any angle in [Check a result without knowing the answer](#check-a-result-without-knowing-the-answer).** Turns of 90 degrees need nothing new.
- **CAD “Author and licence per Part” → [Licence and author summary](#licence-and-author-summary-in-reports-and-exported-projects).** The report can only repeat what each Part records.
- **Mesh “Apply a load in steps” → [Raise the load in steps when a solve fails](#raise-the-load-in-steps-when-a-solve-fails).** The retry can only propose a setting that the case can hold.
- **Mesh “Frequencies of a part under load” → prestressed-beam benchmark.** The other new benchmarks need nothing new.
- **CAD “Mark keep and keep-empty regions for optimisation” + Mesh “Keep or empty regions in topology optimisation” → Mesh “Compare an optimised shape at several thresholds” → [Check an optimised shape before using it](#check-an-optimised-shape-before-using-it).** The last two can start without the first two, but a shape that lost its bolt holes is rarely useful.
- **Upstream Kratos wake-assembly fix → finite wing lift.** The conforming wake geometry is ready-made; until the pinned solver selects airfoil circulation on it, no lift check can pass honestly.

## How this file works

- **Choose work by outcome.** State the user’s question, the dependency, the smallest useful test and a failure case. Cite items by name from outside this file (never by number, since closed items are removed rather than struck through). Keep verified implementation details in `AGENTS.md` and release history in [CHANGELOG.md](https://github.com/loumalouomega/KKSS/blob/master/CHANGELOG.md).
- **Keep the assistant in step.** `AGENTS.md`’s "Keep chat features in sync" rule requires any new app capability to reach the assistant in the same change: system prompt (`chatService.ts`), server wiring (`mcpManager.ts`), `toolPolicy.ts`, settings (**Settings ▸ LLM Assistant**) and context suffix (`ChatDeps.currentFiles()` — keep the system prompt byte-stable). Test the assistant against the same case as the UI. For interface-only or CI work, state why no new tool is needed.
- **Update the manual with the change.** Move `doc/`, `README.md` and `AGENTS.md` with the code, not after it. Regenerate screenshots from the live app with `npm run docs:screenshots` whenever visible UI or workflows change.
- **Scope upstream work first.** Commit submodule changes on their designated branches (`kkss.dev` for MCP contracts, `application-downstream` for extension code), then pin the reviewed commits in KKSS. Do not estimate an upstream-blocked item until the upstream contract is scoped. Follow the [submodule release checklist](./guide/development.md#submodule-release-maintenance).
- **Review history is provenance, not a second backlog.** Each review records its source revision and where still-open findings live now (here or in `cad/doc/roadmap.md` / `mesh/doc/roadmap.md`).

## Non-goals and constraints {#non-goals-known-constraints}

- **Keeping app-specific submodule patches uncommitted or on a release branch.** Shared workflow contracts can require upstream changes; commit them on the designated integration branches and move parent gitlinks only to committed revisions.
- **Duplicating viewer actions in the native menu.** The menu bar holds app-level items only; quality metrics, field visualization, find-entity and similar actions live in the viewers’ own toolbars and are searchable through the command palette without creating two surfaces to sync. The one deliberate exception is Undo/Redo in the Edit menu (reporting the focused viewer’s operation).
- **Merging the two modes into one viewer or one document.** Asymmetric reuse (a 1:1 port for CAD importing OCCT directly, a verbatim VS Code shim for Mesh) and two independent WebGL renderers keep maintenance low. The Study panel and within-mode split navigate across documents without merging them; cross-mode camera linking will keep each document in its own viewer.
- **Bundling Kratos or a Python runtime in the installer.** The package is already large (OCCT alone is ~63 MB of WASM unpacked with `asar: false`). `uvx` and the user-initiated **Install Kratos solver…** runtime keep the installer lean; the `-kratos` Docker image is a separate distribution, and staged Pyodide is only a small problemtype loader.
- **Operating a hosted KKSS service.** The repo ships the self-hosted deployment unit (Docker image, authenticated web front end and reference per-user orchestrator). User accounts beyond OIDC, billing, quotas, backups and SLAs belong to the operator; the single-container, one-authenticated-viewer image stays the default.
- **Hand-editing generated artifacts.** `out/renderer/*/index.html`, `app/renderer/shell/shellIcons.ts`, doc screenshots and icon SVG/PNGs are pipeline output; edit the source and re-run the pipeline.
- **Telemetry or usage analytics.** Not planned. The chat sidebar’s token and cost readout is computed locally from provider responses and transmitted nowhere. User-inspected local crash diagnostics (`Export Diagnostics`, local crash dumps) are never uploaded automatically.
- **A second native Node module.** `node-pty` is deliberately the only native module and uses N-API (no `electron-rebuild` across the release matrix). 3D mice use Electron’s WebHID, and Rust crates compiled to WebAssembly add no native module (a `napi-rs` addon would).
- **Model-enabled extensions.** The assistant may draft a skill, template or hook for user review, but never trusts a folder, enables an MCP server or turns on a hook (which runs before approval). Enabling is always a local user action.
- **Vendor CLI extensions on subscription runtimes.** Claude Code and Codex plugin, hook, skill and MCP systems stay disabled (`settingSources: []`, `plugins: []`, `strictMcpConfig`, `CODEX_RESTRICTIONS`) so KKSS definitions pass only through `executeTool` and the approval gate.
- **A full Rust rewrite or porting the viewers’ webview stacks.** See the [Rust port review](#rust-port-review): ~310k lines of TypeScript plus three.js, vtk.js and Plotly have no equivalent Rust webview stack, and VS Code extensions run only JavaScript. Only a measured Tauri feasibility probe with a Node sidecar is considered.
- **Alternative solver backends.** KKSS’s review, convergence and output-discovery contracts are Kratos-specific. Mesh writers already export to other solvers’ mesh formats and the queue can run any user script without claiming its results; breadth moves inside Kratos (contact, two-way thermo-mechanical, DEM/MPM).

## Review history {#review-history}

These are source reviews explaining design decisions and provenance; they do not establish numerical accuracy or runtime performance. The [earlier roadmap](https://github.com/loumalouomega/KKSS/blob/858edc792a7826aeb3a86d413c3ef2487417e5bc/doc/roadmap.md) preserves the full tiered investigation notes.

### Magnusim review — 2026-09-21

Source review of Magnusim at `af8d059` (queue ordering with mesh→solve dependencies, study cloning with reference remapping, declared-prerequisite checks, CAD gap/volume and mesh CAD-adherence helpers, transient/output planning). Nothing on the WSL/OpenFOAM side was run. Its KKSS opportunities have shipped: the persistent dependency-aware queue, safe study cloning with parameter comparison and bounded sweeps, and capability-aware environment probes. Geometry and numerical findings live in `cad/doc/roadmap.md` and `mesh/doc/roadmap.md`.

### Codebase review — 2026-09-26

Read the parent app at `0d4a0d9` (2.5.0): `app/main/`, workflow services, Home, guides and `AGENTS.md`’s recorded gaps (without submodule checkouts). Fresh upstream diffs remain the job of [Keep the viewers current](#viewer-updates).

### ElmerStudio review — 2026-10-31

Four source-review passes over ElmerStudio at `b1be253` (recovery checkpoints, dependency graph, study runner and sweeps, unit evaluator, wizard and examples, availability rules, packaging self-test, scaling/task-state acceptance, icon sheet, `--example`). Only ideas transferred; Elmer was not run. Shipped here: Home recovery checkpoints, project archives with relink/relocate, the New simulation wizard, unavailable-action reasons, `kkss --headless study run`, generated references, goal-seek, cross-study quantity bindings, the icon contact sheet and **Reset Layout**. ElmerStudio’s log-parsing convergence plot was deliberately not adopted (KKSS reads solver-published convergence records only), and alternative backends stay in [Non-goals](#non-goals-known-constraints).

### Coverage and cross-extension review — 2026-11-10

Read KKSS 2.36.0 alongside CAD-Preview 3.41.0 and VSCode-MDPA-Preview 5.38.0 to find missing pre/post-processor basics and shell/viewer inconsistencies. Most findings shipped: Edit menu, `webGuard` hardening, command palette, resizable/stacked layout, notifications, Project panel, report figures/PDF, unified Runs surface, assistant view snapshot/selection/commands, context-loss recovery, perf budgets, module-size ceiling, canonical design layer and tab split/drag-reorder. Remaining: **One language across the window**, **Host-side 3MF triangle operations** and standing platform acceptance checks.

### Rust port review — 2026-11-19 {#rust-port-review}

Read KKSS 2.39.0 with both submodules. **Decision: keep Electron as the release target.**

- Non-test TypeScript was about 310k lines across the three trees, and three.js picking, vtk.js/VTK-wasm and Plotly have no Rust equivalent at their maturity — **a full rewrite is not viable**.
- Heavy compute is already C/C++ compiled to WASM (OCCT, Gmsh, MMG, meshio++, fTetWild, OpenSCAD); Rust adds little speed where time is spent today.
- Mesh providers run verbatim behind the `vscode` shim, `cadHost.ts` imports CAD modules, and the MCP servers, workers and subscription runtime are Node programs — **porting only the app shell (order A) would still ship a Node sidecar**. The [Tauri host feasibility probe](./tauri-migration.md) measures whether that is worthwhile.
- Electron-specific invariants (one `WebContentsView` per tab, `kkss://`/`kkss-file://` schemes and CSP, Playwright-Electron suite, electron-builder/updater, `safeStorage`, `node-pty`) each need a rebuilt equivalent, and system webviews lack JSPI needed by VTK-wasm; some pieces map cleanly (`node-pty` → `portable-pty`, `chokidar` → `notify`, MCP SDK → `rmcp`, `safeStorage` → `keyring`).
- **Porting the submodules first (order B) is not viable**: VS Code extension hosts and webviews run only JavaScript.
- **"Rust core first" is viable and is what shipped**: pure crates compiled to WASM run unchanged in VS Code and KKSS with no native module (`mdpa-core`, `cad-core` and KKSS’s own `kkss-core`).

### PrePoMax and SimWB review — 2026-11-24 {#prepomax-simwb-review}

Two source-review passes over PrePoMax and Open Mechanical Simulation Workbench (SimWB). Shipped from it here: versioned study journal and `study replay`, named study parameter table, output-estimate/peak-memory preflight, run guards frozen into solve args (divergence, wall-clock, plateau), engineering verdicts, model assumptions, closed-form sanity estimates, next-step/preflight **Fix** targets, plain-language run summary, live-session guards and session journal, per-provider tool profiles, meta-server call tickets and provider send disclosure. Remaining KKSS item: **Project material presets in the CAD Parts picker**. Standing limits: peak-RSS sampling is local-only (ssh/Docker/scheduler report *unavailable*), verdict limits are always the user’s, and plateau/divergence guards need saved monitors or a v2 convergence stream.

### SimWB examples review — 2026-12-12 {#simwb-examples-review}

Re-read SimWB at `d725c4d` for worked examples with checkable answers (physics, reference values and ideas only — no code or geometry files). Six of its seven tutorial items shipped as generated, solver-verified cases in `tools/tutorials/cases.mjs` with `verify.py` limits and negative controls: conjugate channel (CHT), buoyancy cavity (de Vahl Davis), closed-form thermal/eigen variants (including the 3-mesh eigen convergence trio), plate with a hole (quarter-symmetry stress concentration), thermal stress (clamped/free/bimetal) and shake-table sweep (amplification ≈ 1/(2ζ)). The seventh — **Finite wing lift against lifting-line theory** — remains blocked on an upstream Kratos wake-assembly fix.

### FreeCAD review — 2026-12-23 {#freecad-review}

Source review of [FreeCAD](https://github.com/FreeCAD/FreeCAD) at `85822bc` and [FreeCAD-library](https://github.com/FreeCAD/FreeCAD-library) at `abe9eaf`, against KKSS 4.1.0, CAD-Preview 4.9.0 and VSCode-MDPA-Preview 6.9.0. Only ideas, file formats and reference values transfer. FreeCAD, CalculiX, Elmer and Kratos were not run. One probe was run: the OCCT build CAD-Preview ships loaded all 3,219 library shapes tried (8 documents store no shape and 10 were skipped for size), so opening FreeCAD documents is ready work there.

| Where the findings live | Items |
| --- | --- |
| Here, under [Ideas from the FreeCAD review](#freecad-proposals) | FreeCAD projects as studies, independent-solver comparison, published benchmarks, example search, shareable packs, stepped-shaft check, licence summary, IFC building frames |
| [CAD-Preview roadmap](https://github.com/loumalouomega/CAD-Preview/blob/master/doc/roadmap.md) | FreeCAD documents and FEM set-ups, ISO 286 fits, balloons and parts lists, broken views, weld and surface-finish symbols, missing-constraint check, steel sections, variable import, path patterns, FreeCAD parts library, author and licence per Part, history-derived references, IFC, blend curves |
| [Mesh roadmap](https://github.com/loumalouomega/VSCode-MDPA-Preview/blob/master/doc/roadmap.md) | Linear buckling, bearing/gear/belt loads, rotated supports, load direction from geometry, switching conditions off, FreeCAD material cards, reinforcement demand, stress triaxiality, electrostatics |

A second pass on the same day read the parts the first one skimmed: every menu command, the core application, part modelling, drawing extensions, result display and building tools. Each idea was checked against the code of the three applications first; named views, workspace profiles, crash recovery and stepping through overlapping picks already ship.

| Where the second-pass findings live | Items |
| --- | --- |
| Here, under [Ideas from the FreeCAD review](#freecad-proposals) | Safe mode, settings backup, unit converter, step-checked tutorials, study map |
| CAD-Preview roadmap | Two-sided and tapered extrusion, multi-edge sweeps, model edges in sketches, patterns at points, joints with three or more members, dimension chains, stepped sections, section hatching, exploded sheet views, PDF sheets |
| Mesh roadmap | Beam sections from dimensions, shear and moment diagrams, hinged ends, remote loads, keeping a face flat, curved result cuts, resistive heating |

The second pass also set aside cutting plans for sheet and bar stock, solar heat loads, and material cost in the parts list, as outside the current scope.

Considered and not adopted: CAM and robot simulation (manufacturing execution), running CalculiX or Elmer (Kratos stays the solver; only their results are read), magnetics, re-running FreeCAD’s feature history (needs FreeCAD itself), photorealistic rendering, and running Python macros inside the app. Full assembly authoring is not decided here: CAD-Preview’s roadmap already records it as an open scope decision, and FreeCAD’s thirteen joint types were added there as evidence.

### SALOME review — 2026-12-23 {#salome-review}

Source review of the public [SALOME](https://github.com/SalomePlatform) modules and plugins, [KratosSalomePlugin](https://github.com/KratosMultiphysics/KratosSalomePlugin) and salome-agent, against KKSS 4.1.0, CAD-Preview 4.9.0 and VSCode-MDPA-Preview 6.10.0. Only ideas, file formats and reference values transfer: SALOME is LGPL-2.1-or-later. This was source and documentation reading, plus keyword searches of the three applications. SALOME, Kratos and OCCT were not run, and no probe was run.

Main revisions: GEOM `eda1cc9`, SHAPER `a27c069`, SMESH `0caf79e`, HOMARD `2b39b5e`, MEDCoupling `96f14e8`, PARAVIS `c803a74`, ADAO `696fedd`, YACS `08359dd`, EFICAS `3fef964`, JOBMANAGER `7c53ece`, KratosSalomePlugin `dce3119` (2021) and salome-agent `2a93989`. The HYDRO, FIELDS, PERSALYS, HOMARD plugin, generic solver and CGNS plugin repositories did not answer publicly and were not read.

| Where the findings live | Items |
| --- | --- |
| Here, under [Ideas from the SALOME review](#salome-proposals) | Sensor placement, field rebuilding, parameter calibration, scoring the assistant’s models, drawing to specification, SALOME studies, cracked components, pipe-tee study, mesh changes across engine updates |
| [CAD-Preview roadmap](https://github.com/loumalouomega/CAD-Preview/blob/master/doc/roadmap.md) | Hex-readiness check, divided disks and cylinders, pipe tee, pipe network, Parts on a revised file, sketch from a face, waterline, selection by solid and opposite edge, XAO, terrain surface |
| [Mesh roadmap](https://github.com/loumalouomega/VSCode-MDPA-Preview/blob/master/doc/roadmap.md) | Crack insertion, stress intensity, interfaces between many parts, transfer that keeps the total or the range, refinement criteria, coarsening, extra mesh checks, Kratos defaults check, hexahedral refinement, particles with structures |

A second pass on the same day read the parts the first one skimmed: the full operation lists of GEOM, SHAPER and SMESH, HexaBlock (`a3e8d28`), HOMARD boundaries, the single PARAVIS add-ons (`4a6490e`), ADAO’s checking and filtering methods, the OpenTURNS module (`7dd5132`), and salome-agent’s undo and repetition handling. Each idea was checked against the code of the three applications first, and again nothing was run.

| Where the second-pass findings live | Items |
| --- | --- |
| Here, under [Ideas from the SALOME review](#salome-proposals) | Chance of exceeding a limit, readiness check before a long study, correcting a transient run, undoing an assistant turn, stopping a repeating assistant |
| CAD-Preview roadmap | Swept stacks of solids, chart of feature sizes, matching an existing mesh, fitted block models |
| Mesh roadmap | Round surfaces when refining, mid-side nodes on the real surface, line-over-time map, sewing open borders |

The second pass also found these already shipped: letting outside AI clients use KKSS through its MCP server, replaying a study without the assistant, and envelopes over load cases. It set aside user-written optimiser plugins and magnetic-field post-processing.

Already shipped, so not proposed: space-filling sweeps, goal seek, study replay, adaptive loops with a stopping rule, conservative field transfer, filling a volume with particles, complex-result animation, conforming meshes across touching solids, batch schedulers, and the Mok fluid–structure benchmark, which is a KratosSalomePlugin example and already a [tutorial](./guide/tutorial-fsi.md).

Considered and not adopted: a node-graph editor for whole studies (YACS; the queue and Mesh’s Flowgraph cover the need), a separate job manager (JOBMANAGER), exchanging trained models as PMML (there is no format-neutral trained model here to exchange), Code_Aster and other SALOME solvers (Kratos stays the solver), and recognising shapes from photographs without the user confirming the result.

### Own ideas and roadmap cleanup — 2026-12-23 {#own-ideas-review}

Read the three roadmaps together against the code of KKSS 4.1.0, CAD-Preview 4.9.0 and VSCode-MDPA-Preview 6.10.0. No other program was reviewed, and nothing was solved or measured. The aim was to find what is missing between the features that already exist.

The main finding is that KKSS has many checks but few ways to use them on a real run: the 82 analysis tools take their numbers from the caller, and Home does not offer them.

| Where the findings live | Items |
| --- | --- |
| Here, under [Ideas for trusting a result](#trust-proposals) | Checks on a finished run, checks without a known answer, planted mistakes, recorded predictions, explaining a difference, shrinking a failing case, run-time estimate |
| [CAD-Preview roadmap](https://github.com/loumalouomega/CAD-Preview/blob/master/doc/roadmap.md) | Design rules saved with the model, how far a variable can go, a fillet or chamfer size that works |
| [Mesh roadmap](https://github.com/loumalouomega/VSCode-MDPA-Preview/blob/master/doc/roadmap.md) | How a loose part can move, a ranked list of hot spots, load sliders, lines along the principal stress |

The same pass removed the list of changes under review, because both pull requests had merged, added [Proposals at a glance](#proposals-at-a-glance), and narrowed the study matrix, field calculator and verification bundle to the work that is left.

### Second ElmerStudio, PrePoMax and SimWB review — 2026-12-23 {#solver-apps-review}

Second look at the three programs, limited to what is new or was missed before: ElmerStudio at `66295c7` (237 commits after the first review), SimWB at `6667701` (100 commits) and PrePoMax at `d93bd03` (its earlier revision was not recorded). The libraries they rely on were included. Compared with KKSS 4.1.0, CAD-Preview 4.9.0 and VSCode-MDPA-Preview 6.10.0.

This was source and documentation reading, plus keyword searches of the three applications. None of the programs was run, and no probe was run. All three are GPL, so only ideas and reference values transfer. Names on the Kratos side were read from the published 10.4.3 packages. The beam, cantilever and plate values were recomputed from their formulas and agree.

| Where the findings live | Items |
| --- | --- |
| Here, under [Ideas from the second review](#solver-apps-proposals) | What has been verified, checking an optimised shape, load steps after a failure, transient from steady, what a received project can run; four more cases for the published benchmarks |
| [CAD-Preview roadmap](https://github.com/loumalouomega/CAD-Preview/blob/master/doc/roadmap.md) | Load areas on a face, structured quads on stepped and ring faces, mirror-symmetric meshes, refinement within an element limit, wall layers that fit, whether parts come apart, keep and keep-empty regions, quads that follow the shape, matching edge divisions |
| [Mesh roadmap](https://github.com/loumalouomega/VSCode-MDPA-Preview/blob/master/doc/roadmap.md) | Frequencies under load, load steps, keep or empty regions, comparing optimised shapes, supports that only push, energy balance, flow mesh scorecard |

| Library read about | What it suggests |
| --- | --- |
| HiGHS (MIT) and QuadWild-BiMDF (GPL-3.0), used by PrePoMax | Two CAD-Preview meshing probes |
| OpenCASCADE 8.0.1, used by PrePoMax | More evidence for CAD-Preview’s own OCCT build |
| beso (LGPL-3.0), used by SimWB | A second optimiser to compare with; not needed, because Kratos has its own |
| CalculiX, Elmer, OpenFOAM, NASTRAN-95 and OpenCourant | Solvers, and Kratos stays the only one |

Already shipped, so not proposed: disk and frame estimates, peak memory, study replay, warm starts, holding later work when a run did not converge, a mesh memory ceiling, contact between parts and exporting an optimised shape as STEP.

Considered and not adopted:

- **Flutter.** SimWB only plans it, and it needs wing lift, which is still blocked here.
- **Wear between sliding parts.** It needs the accumulated slip as a result, which was not confirmed in Kratos’s output.
- **Fitting rubber laws to test data.** The structural rubber laws offered here take only stiffness and Poisson’s ratio, so there is little to fit.
- **Sound radiation and electrochemistry.** No matching problemtype exists.
