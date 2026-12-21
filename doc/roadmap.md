# Roadmap

The next engineering goal is to make it easier to answer **“Can I trust this result?”**
Start with a small case, predict the answer, run it on three meshes and show exactly
why the result passed, failed or could not be checked.

| If you want to… | Start here |
| --- | --- |
| Try a recent feature | [What’s available](#available) |
| See what needs testing before release | [Changes under review](#in-review) |
| Pick a development task | [Open work and dependencies](#queued) |
| Propose a feature | [New proposals](#proposals) and [how to contribute](#how-this-file-works) |
| Design a benchmark or reproduce a study | [Simulation priorities](#simulation-priorities) and [research priorities](#research-priorities) |

The order below is a recommendation. Estimates cover KKSS work only. No proposal has a committed release date.

## What’s available {#available}

These are starting points for the next round of work (as of KKSS 4.0.0). Check the
[release notes](https://github.com/loumalouomega/KKSS/releases) for the version in your installation.

| Task | Where to try it |
| --- | --- |
| Set up and navigate the workspace | Choose an [interface color scheme](./guide/configuration.md#ui-theme) for the shell and both viewers. Open several sidebar sections at once (older sections collapse when space runs out), search/favorite/reorder ribbon commands, and use the navigation cube to align or roll the view. |
| Prepare geometry | In [CAD](./guide/cad-mode.md), sketch over a reference image, add dimensions, load frame profiles or generate a cut list. |
| Inspect meshes and layers | In [Mesh](./guide/mesh-mode.md), distinguish elements (cube), conditions (triangle) and mixed layers, filter by type, and isolate a layer while restoring previous visibility without modifying the model. |
| Check a simulation | Run a [worked Kratos case](./guide/tutorial-kratos-examples.md) and inspect [mesh convergence and analytical checks](./guide/verification.md). |
| Share a study | Use the [Simulation Hub](./guide/project-hub.md) to hand off a project. Use [Studio](./guide/studio.md) to inspect the solver build and keep research notes. |
| Find help | Press **F1** for the manual or **Shift+F1** for context help. See [known limitations](./guide/known-limitations.md) for current restrictions. |

## Changes under review {#in-review}

The following changes have separate pull requests. Follow the links for their current status.

- **[Kratos example downloads and static docs fix](https://github.com/loumalouomega/KKSS/pull/243).**
  [Browse 12 upstream cases](./guide/kratos-upstream.md) and download their original inputs with raw upstream READMEs preserved as static assets. These are starting models; use the [worked cases](./guide/tutorial-kratos-examples.md) when you need saved results for comparison.

<span id="dependencies"></span>

## Open work and dependencies {#queued}

**Start with integration and correctness.** Fix data loss, corrupted state or a stranded
session before feature work. When an upstream change is pending, use the acceptance
case to reproduce the gap and test the next dependency release.

**S** means one or two days of KKSS work. **M** means roughly a week.
**Unestimated** means a design decision or upstream contract is still open.
An app-side estimate excludes the time required to deliver that dependency.

### Keep the viewers current {#viewer-updates}

**Recurring · S per update.** For each CAD or Mesh release, follow the
[submodule release checklist](./guide/development.md#submodule-release-maintenance).
Verify the embedded markup, compatibility layer, native menu routes, native file
associations (`npm run check:packaging`), all eight meshio++ artifacts, the three
pinned WASM cores (`node tools/check-wasm.mjs` and `bash tools/verify-wasm.sh`),
and the CAD worker build. Exercise each new feature inside KKSS and check the
assistant tool policy (`test/chatToolPolicy.test.ts`), tests, screenshots and
manual before advancing the pinned commits.

### Run and review a simulation {#run-review}

#### XDMF/HDF5 read-back

**Waiting for meshio++ · S in KKSS.** Kratos can write a valid time series and KKSS
can find its files, but the bundled meshio++ reader rejects Kratos’s multi-file
temporal collection. A discovered file alone cannot count as a readable result.

- **Next test.** Run `tools/workflows/xdmfProbe.mjs` against a meshio++ release with temporal support, then run `npm run workflows:outputs` against the staged package.
- **Done when** all nine times and their HDF5 companions open, displacement matches the structural baseline, and modifying or removing a companion invalidates the affected result instead of opening stale data. Repeat with a remote result set. No new assistant action is needed.

<details>
<summary>Reproduction notes for the reader</summary>

Kratos 10.4.2–10.4.4 can reopen the mesh in exclusive mode and misread a time label
when the file stem ends in `e`. The working test uses `<model_part_name>_results-<time>`
with `file_access_mode` set to `read_write` and `HDF5_USE_FILE_LOCKING=FALSE` in the test environment.

The recorded reader error on meshio++ 21.0.1 was
`XDMF: temporal collection carries no mesh grid`. The probe covers a nested Kratos
collection, a flat multi-file series and a minimal single-file series. KKSS 3.18+ stages
21.3.0. Record the version actually tested when repeating the probe.

</details>

#### Convergence monitoring for Kratos MCP background runs

**Waiting for a Kratos MCP Server release · S in KKSS.** The current server drives
the analysis class directly and bypasses the case driver (`MainKratos*.py`) that
installs the convergence monitor. Keep **No convergence record** visible when a job
finishes without monitor output — never promote an unmonitored exit 0 to *converged*.

- **Next test.** After the server releases `run_simulation(use_case_driver=true)`, update the pin, dependency locks and tool review. Run both coupled tutorials (FSI and CoSimulation) through their own `MainKratos*.py`.
- **Done when** background runs produce the expected monitoring history, cooperative stop works, stage discovery avoids the deprecated FSI stub, and a run with a missing monitor still renders **No convergence record**. Update the assistant instructions and [known limitations](./guide/known-limitations.md) together.

#### Project material presets in the CAD Parts picker

**Waiting for CAD · M in KKSS.** Project presets under `<project>/.kratos/materials`
already appear in the project library and `app__materials_list`. The CAD Parts picker
and `set_part` still read only CAD’s bundled density table.

- **Next test.** Supply the picker with project material names, sources and densities (converting between CAD g/cm³ and Kratos kg/m³ consistently with run review’s 1% check). Include a preset with no `DENSITY` value.
- **Done when** the picker and `set_part` resolve the same material, its source (built-in vs project) is visible, and the missing-density preset is disabled with a clear explanation rather than defaulting to zero. Confirm the choice survives project archive export and reopening.

#### Live MPI verification, partitioning fidelity and multi-node ranks

**Waiting for an MPI-enabled Kratos build · S–M in KKSS.** The single-node MPI
runner (`workflows/mpiRunner.ts`), receipt contract and `ProjectParameters.json`
rewrite are verified against fixtures and stand-in launchers, including killed-rank
reconciliation, but no live MPI-enabled Kratos solve has been recorded yet.
Multi-node launches remain out of scope until a cross-node rank-liveness contract exists.

- **Next test.** On a host with `KratosMultiphysics.mpi`, `TrilinosApplication`, `MetisApplication` and `mpirun`/`mpiexec`/`srun`, run a worked tutorial at 2 and 4 ranks (`kratos.mpiRanks`) and compare against its threaded baseline in matching units.
- **Done when** live 2- and 4-rank receipts record `effectiveRanks`, quantities agree with the threaded baseline within tolerance, a serial-only linear solver is refused before launch, a killed rank produces an `uncertain` receipt (never *succeeded*), and partition imbalance above 1.10 is surfaced clearly. Update [known limitations](./guide/known-limitations.md) and `doc/guide/development.md` together.

#### Automated tutorial re-verification on submodule updates

**Ready in KKSS · S.** `doc/guide/verification.md` is generated from each tutorial’s
`verification.json`, but re-running the solves after a CAD, Mesh or Kratos bump is
still manual.

- **Next test.** Run a single opt-in script or scheduled CI job that executes the worked tutorials against the pinned Kratos build, regenerates `verification.json` and the verification table, and fails if any asserted check exceeds its limit or drops silently.
- **Done when** a deliberate tolerance violation or missing `verification.json` fails the run with the case and check name, while unchanged passing runs produce a clean diff. No new assistant tool is needed (this is a maintainer/CI check).

### Work across CAD and Mesh {#viewer-work}

| Open item and dependency | Acceptance check and failure case |
| --- | --- |
| **Mesh keyboard shortcuts**<br>Mesh shortcut catalog · S | The Shortcuts window and generated guide list the same Mesh commands and match effective viewer bindings. Conflicts with shell accelerators are flagged, and unavailable commands stay visibly disabled instead of failing silently. |
| **One language across the window**<br>CAD and Mesh translations · M | The shell supports `en`/`es` and CAD 4.8+ ships `en`/`es`; add Mesh translations and extend the shell and both viewers to French, German and Brazilian Portuguese. Check interpolation, clipping and keyboard access with a pseudo-locale and the longest translation. Missing keys must fall back cleanly to English without raw key strings. Require native review before dropping the preview label. |
| **Shared up-axis and linked cameras**<br>Mesh up-axis input and a cross-mode split · M in KKSS | Open CAD beside its exported mesh. Orbit either view and verify orientation and scale (including mm-to-m conversions) using the handoff manifest. Refuse an unrelated mesh with a similar filename instead of linking mismatched geometry. |
| **Assistant control of the displayed field, component and range**<br>Viewer display command · S | Ask for a specific field, component and color range. The assistant reports the actual display or lists available fields when the requested one is missing. Check the tool allowlist (`toolPolicy.ts`) and scripted-provider test. Solver data stays unchanged. |
| **Host-side 3MF triangle operations**<br>CAD or meshio++ parser · S | Post-Processing reads/writes `.3mf` natively; add host triangle parsing in Pre-Processing so meshing, measuring, Mesh Health and B-rep promotion work identically. Non-manifold or unitless 3MF inputs must fail with a named diagnostic. Remove the [display-only warning](./guide/file-formats.md) only after every host triangle operation passes. |

The shortcut and camera changes affect the interface only (no new assistant write tools).
Keep tool identifiers and file formats untranslated. Existing assistant tools should use
the same 3MF parser as the host.

### Extend the engineering workflows {#engineering-work}

**Finite wing lift against lifting-line theory · waiting for Kratos · M.**
The conforming NACA 2412 test mesh passes wake checks, yet the solver does not recover
the expected circulation. Wake marking alone cannot validate lift.

1. Reproduce the discrepancy on the 2 m span, 1 m chord wing at zero incidence and at +0.1 rad.
2. After the wake assembly fix, extract lift with Kratos `ComputeLiftProcess`. Compare the lift coefficient and lift-curve slope with Prandtl lifting-line theory for the same planform.
3. Publish the tolerance, refinement limits and potential-flow assumptions. Refuse to report lift if wake-edge marking or the Kutta condition is missing. This example cannot predict stall or viscous drag. No new assistant tool is required.

**The next three items need upstream design work.** Estimate them once the viewers agree on the data they must exchange.

| Capability | Contract to agree on | First acceptance case and refusal boundary |
| --- | --- | --- |
| Reusable parametric assemblies | Persistent part IDs, placements, parameters and region or material remapping | Insert two copies of a bracket and resize one. Each support must remain attached to its own instance. Preview the mapping before confirming insertion, and refuse ambiguous or colliding region IDs. |
| Mesh fitness for the requested physics | Region, element order, sampling method and analysis-specific metrics | Detect an inverted curved cell that passes a corner-only test. Flag a one-layer gap separately as a resolution concern. Report the worst locations, and never claim pass when higher-order Jacobian data is unavailable. |
| Solution-driven remeshing with state transfer | Parent cells, field locations, transfer weights and supported history variables | Transfer a constant field and a local pulse. Report conservation error. Block continuation if required plastic or internal history variables would be lost. |

For these workflows, the assistant must show mappings, affected regions and transfer losses
before a change. Document compatibility, sampling rules and restart restrictions.

### Platform verification and experiments {#platform-work}

The [known limitations](./guide/known-limitations.md#remote-sessions-and-platforms) record
platform checks that still need native hardware or runners (not mocks):

- **Native Windows and macOS remote SSH and Kratos runtime installer.** Verify non-loopback SSH open/save/solve/cancel (without relying on OpenSSH connection sharing on Windows) and verify the managed Kratos installer and hash-locking behavior on native Windows and macOS runners.
- **macOS signing, notarization and hardened runtime.** Validate Developer ID signing, notarization, stapling, Gatekeeper checks, and the signed updater path while keeping the unsigned `releases-page` fallback explicit.
- **Streamed-desktop GPU rendering and TigerVNC resize.** Verify `/dev/dri` hardware acceleration (`iris`/`radeonsi`/`crocus`) and live resize on native amd64/arm64 runners, keeping Xvfb + SwiftShader as the verified fallback.
- **Tauri host feasibility probe.** The [Tauri host feasibility probe](./tauri-migration.md) needs graphics and packaging measurements on Linux, macOS and Windows before it can be estimated. See the [Rust port review](#rust-port-review) for the decision criteria. Keep this experiment behind the engineering work above.

## New proposals {#proposals}

These ideas are open for discussion. Each states the user outcome, a small first test, a
failure case and whether the assistant needs a new tool before committing to a larger build.

### Pre-solve sanity checklist against live case files

Before launching Kratos, run a fast, deterministic pre-flight check directly against the
study’s live `ProjectParameters.json`, `ProjectMaterials.json`, MDPA SubModelParts and
handoff manifest. Separate blocking errors (missing material, empty or missing BC region,
unrestrained floating body) from advisory warnings (suspected mm-vs-m unit mismatch,
missing convergence monitor, coarse mesh) and link each finding to the offending region or
setting.

- **First test.** Open the [structural cantilever](./guide/tutorial-structural.md), remove the fixed-support SubModelPart or set Young’s modulus to `0`, and verify the checklist blocks launch with the exact region or key named. Restore the support, trigger an advisory warning only, and confirm an explicit **Run anyway** override works.
- **Failure case.** If a case references an external or unreadable mesh, report the check as **incomplete** with the missing file named rather than marking the case ready.
- **Assistant parity.** Expose the same check as a read-only `app__study_preflight` tool so the assistant can run and explain it before proposing a solve.

### Live residual and probe-history chart during a solve

Stream bounded, downsampled residual norms and saved monitor-probe points from an active
solve’s monitor files into a lightweight live chart in the Jobs/Study view, so engineers
can spot stagnation, oscillation or divergence early and click **Stop** without waiting
for the run to finish.

- **First test.** Run a transient or nonlinear tutorial (such as [fluid channel](./guide/tutorial-fluid.md) or [FSI coupling](./guide/tutorial-fsi.md)), verify live points arrive while solving, trigger cooperative **Stop**, and confirm the chart freezes with a stop marker and clears cleanly on the next run.
- **Failure case.** A linear solve or a run without a convergence monitor must display **No live convergence stream** with the reason rather than a flat line at zero.
- **Assistant parity.** Interface-only visualization over existing monitor files and run-status tools (no new assistant write tool required).

### Interactive parametric study matrix (sweeps and design tables)

Provide a guided Study Matrix view in Home backed by `workflows/sweepExpansion.ts` so
engineers can select 1–4 parameters (CAD document variables, mesh size or
`ProjectParameters.json` keys), choose Grid, Paired, Latin Hypercube or Sobol sampling
with a recorded seed, inspect the exact row count and disk/CPU estimate before creating
any variant studies, and toggle individual rows on or off.

- **First test.** Configure a 2×3 thickness × load sweep on the cantilever case, disable one row, enqueue the remaining five, and confirm only five variant directories are created and comparison tables keep any failed row’s output as `null`.
- **Failure case.** Requesting a grid above the 50-row cap must be refused with the exact arithmetic before allocating any variant studies or files.
- **Assistant parity.** Back the UI with the existing `app__*` sweep-preview and enqueue tools so assistant-authored sweeps open in the same reviewable table.

### Unit-aware derived field calculator in Mesh mode

Let engineers define derived nodal or elemental scalar fields (such as von Mises stress,
principal stresses, pressure coefficient or safety margin against yield) using a safe,
declarative expression evaluator with dimensional checking — no `eval` or arbitrary script
execution — then plot, probe and save them as reusable quantities of interest.

- **First test.** Compute von Mises stress from stress tensor components on [plate with a hole](./guide/tutorial-plate-hole.md) and confirm agreement with Kratos’s `VON_MISES_STRESS` field within floating-point tolerance.
- **Failure case.** Adding incompatible units (for example `Pa + m`) or referencing a missing component must be refused with a clear dimensional or field error without mutating solver outputs.
- **Assistant parity.** Add a read-only derived-field preview/evaluation tool to the Mesh MCP server (classified read in `toolPolicy.ts`) so the assistant can propose and check expressions without writing result files.

### One-click offline verification bundle export

Combine the static HTML/PDF review report, embedded JSON twin, `verification.json`,
geometry/mesh/case input snapshots (or explicit external-reference lock) and a SHA-256
manifest into a single self-contained folder or zip that a colleague can inspect offline,
while automatically excluding private Studio vault notes, credentials and machine-local paths.

- **First test.** Export a solved 3-mesh refinement study, unpack it under a different path on a clean profile, and confirm the report opens offline, every checksum matches and zero private notes or local absolute paths appear.
- **Failure case.** If a referenced result file or companion is missing or modified since the review, refuse the export with the drifted file named rather than bundling inconsistent evidence.
- **Assistant parity.** Expose preview and approval-gated export through the workflow export tools (`toolPolicy.ts` write classification with an explicit destination path).

### Keep critical commands reachable on small screens

Run the [obstacle-flow tutorial](./guide/tutorial-fluid.md) through CAD, meshing and results at 1280 and 800 CSS
pixels. Use a long case name and test light, dark and both high-contrast themes.

- **First test.** Keep the run state and **Stop** always visible while secondary tools collapse into a keyboard-accessible overflow menu; switch tabs and verify focus returns to the same control.
- **Failure case.** Any clipped label, overlapping control or unreachable **Stop** button at 800 CSS px fails the check.
- **Assistant parity.** Interface-only layout work (no new assistant tool needed).

### Save workspace layouts

Save the open panels, pinned section, sidebar width and ribbon groups as a named layout,
starting with **Prepare geometry** and **Review results**.

- **First test.** Restore a wide-screen layout on a laptop viewport while keeping the last active section accessible; returning to the wide screen recovers the saved arrangement.
- **Failure case.** Never save model edits, file paths or solver settings inside a layout; a corrupted or unknown layout file must fall back to the default layout with a notice.
- **Assistant parity.** Interface-only shell preference (no new assistant tool needed).

### Explain a SubModelPart before applying a load

Show direct and inherited entity counts separately and let the user highlight the exact
conditions or elements a proposed load or boundary condition would affect.

- **First test.** Test a parent SubModelPart with elements in one child and conditions in another: the parent shows a mixed icon, counts shared IDs once and previews only eligible entities.
- **Failure case.** Selecting a node-only SubModelPart for a face traction or pressure load must refuse with an explanation of why a face load cannot be applied.
- **Assistant parity.** Expose the same direct/inherited entity summary through the read-only Mesh inspection tool so the assistant explains eligibility before proposing a load.

### Compare runs with a common color scale

Choose a field, component, time and units once for two runs, displaying both legends and
the exact unit conversion applied.

- **First test.** Compare equivalent stresses stored in `Pa` and `MPa`, then remove a time step from one run and verify an explicit time match is required before computing a field difference.
- **Failure case.** A missing time step, incompatible unit or unmapped region must never be filled with zero; report it as unavailable instead.
- **Assistant parity.** Share the display comparison state with the read-only viewer display command once available.

### Download an example from KKSS-Examples as a live tutorial

Let the user pick a case from the [KKSS-Examples repository](https://github.com/loumalouomega/KKSS-Examples)
inside KKSS (for instance from **Help ▸ Examples** or the New simulation wizard) and
download it into a chosen folder. The app then opens the geometry or mesh and guides
the user through the case with its saved verification record, so the example works as
a tutorial on the user’s own machine rather than a page to read.

- **Contract to agree on.** A versioned index of cases (id, title, physics family, size, SHA-256 and `verification.json`) published by `npm run examples:export`, and a fetch path that never runs or opens a downloaded file automatically. Bundled examples must keep working offline.
- **First test.** Download the cantilever case, open it and reach a solved run. Compare the result with its recorded baseline and tolerance. Repeat with the network disabled, a truncated download and a file whose hash does not match the index. Each failure must name the case and leave the target folder unchanged.
- **Done when** an interrupted or tampered download is refused with the failing file named, an existing destination is never overwritten without confirmation, and the download asks for network access explicitly (no background fetching, no telemetry). The assistant should be able to list and fetch cases through the usual approval flow; update the tool policy, prompt and manual together.

### Check downloadable examples on every documentation build

Use the example manifest to verify each case, its downloadable inputs and its upstream
attribution on every docs build.

- **First test.** In a test copy, remove one mesh file and require the build to fail naming the missing file and case, while keeping raw upstream READMEs unchanged.
- **Failure case.** A missing attribution, broken download link or modified static README fails the docs check. This check covers publication integrity; solver verification remains a separate test.
- **Assistant parity.** Build/CI integrity check only (no new assistant tool needed).

## Simulation priorities

### First simulation milestone

The [verification table](./guide/verification.md) already demonstrates three-mesh
convergence for cantilever eigenmodes (`eigen-coarse`, `eigen`, `eigen-fine`). Next, use
the [cantilever](./guide/tutorial-structural.md) and
[thermal generation](./guide/tutorial-thermal-generation.md) cases to test the full
static-and-thermal path from inputs to a decision. Declare the units, sampling locations,
signs and tolerances **before** solving, and repeat each case on three meshes.

**Cantilever.** Apply a distributed end traction with resultant F to a slender elastic
beam of length L and bending stiffness EI. Expect a reaction of magnitude F, a fixed-end
moment of magnitude FL and a tip displacement of FL³/(3EI). Record how shear and
clamping affect the solid model. Change Young’s modulus and check that KKSS flags
the old displacement reference as stale.

**Heated slab.** Use thickness L, conductivity k and uniform volumetric heating q.
Insulate one face and hold the other at a fixed temperature. Expect a peak temperature
rise of qL²/(2k) and an outward heat flux of qL at the fixed-temperature face.
Reverse the reporting normal and check that the signed flux reverses.

Keep the full history and failed checks. If a reaction or flux is missing, report
**indeterminate**.

### What to test next

| Engineering question | Evidence to collect |
| --- | --- |
| <span id="case-design"></span>Is the case physically consistent? | Flag a floating body, a reversed pressure face and a missing material before solving. |
| <span id="numerical-controls"></span>Why did the solve stop? | Relate residuals and step cuts to the last accepted increment. Distinguish cancellation from divergence. |
| <span id="solid-mechanics"></span>Which load or mode governs? | Recover beam section forces, follow a mode crossing and identify the governing load case. |
| <span id="fluids-thermal"></span>Is the pressure drop or heat rate credible? | Compare pipe friction and wall resistance with reference values. Report mass and energy imbalance. |
| <span id="coupled-simulation"></span>What crosses a solver interface? | Transfer loads across unequal meshes. Check force and moment balance before measuring coupling error. |
| <span id="field-review"></span>Where does a reported value come from? | Trace it to a run, field, time, location, units and averaging convention. |

Use the [problemtype chooser](./guide/choosing-a-problemtype.md) to check which analyses are available today.

## Research priorities

### First research milestone

**Can a colleague reproduce the cantilever result on another machine?** Start with
local files. Each step should produce something a second person can inspect without
relying on private notes or machine-local paths.

1. <span id="simulation-hub"></span>**Hand off the case.** Package the solver build identity, mesh, material, load, displacement definition, analytical reference and tolerance in the [Simulation Hub](./guide/project-hub.md), confirming private vault notes stay excluded.
2. <span id="kratos-development"></span>**Identify the solver.** Use [Studio](./guide/studio.md) to connect the run to the source revision, build options and executable. Restore the package under a different path.
3. <span id="campaigns"></span>**Repeat the study.** Run three resolutions and record cost, failures and interruptions alongside successful samples. For [remote runs](./guide/remote-sessions.md), retain the job identity across reconnects.
4. <span id="verification"></span>**Check the evidence.** Compare displacement in common units. Record the observed trend even if convergence fails. Separate numerical error from agreement with independent data.
5. <span id="engineering-review"></span>**Review the decision.** Save the values, plot, assumptions and contrary evidence in a vault note. Record the revision reviewed and who resolved each objection.
6. <span id="publication"></span>**Rebuild the figure.** Change Young’s modulus in a new revision. Flag the affected draft figure and conclusion. Rebuild the original from its snapshot and confirm that private notes stayed local.

## How this file works

- **Choose work by outcome.** State the user’s question, the dependency, the smallest useful test and a failure case. Cite items by name. Remove finished work and empty sections. Keep implementation details in `AGENTS.md` and release history in the [changelog](https://github.com/loumalouomega/KKSS/blob/master/CHANGELOG.md).
- **Keep the assistant in step.** For a new capability, review the tool policy, prompt, context, settings and approval flow in the same change. Test the assistant against the same case as the UI. For interface-only work, state why no new tool is needed.
- **Update the manual with the change.** Include relevant guides, README and developer notes. Regenerate screenshots from the live app with `npm run docs:screenshots` when the visible workflow changes.
- **Scope upstream work first.** Commit viewer changes in their own repositories, then pin the reviewed revisions in KKSS. Follow the [development guide](./guide/development.md#submodule-release-maintenance) for branch selection and integration checks.

## Non-goals and constraints {#non-goals-known-constraints}

| Area | Boundary |
| --- | --- |
| Viewers | Keep CAD and Mesh as separate documents. The native menu owns app actions. Each viewer owns selection, rendering and playback. |
| Distribution | Keep Kratos and Python outside the installer. Keep `node-pty` as the sole native Node module. Provide self-hosted deployment tools without operating a hosted service. |
| Privacy and extensions | No usage telemetry. The user controls project trust, extensions and hooks. Vendor CLI extension systems stay disabled on subscription runtimes. |
| Solver scope | Focus on Kratos. Alternative solver backends are outside this plan. |
| Maintenance | Regenerate packaged pages, icons and screenshots from source. Keep submodule changes committed and reproducible. |

## Review history {#review-history}

These are source reviews. They explain design decisions and do not establish numerical
accuracy or runtime performance. The [earlier roadmap](https://github.com/loumalouomega/KKSS/blob/858edc792a7826aeb3a86d413c3ef2487417e5bc/doc/roadmap.md)
preserves the full investigation notes and previous estimates.

### Rust port review — 2026-11-19 {#rust-port-review}

**Keep Electron as the release target.** KKSS, CAD and Mesh already use Rust/Wasm
for selected computations. A full rewrite would still need JavaScript for VS Code,
the viewers and existing Node services. The heavy geometry kernels already run in Wasm.

The [Tauri host feasibility probe](./tauri-migration.md) is a proposed experiment.
Start with real graphics workloads on Linux. Check VTK-Wasm and JSPI support, the
Node sidecar, tab isolation, file access, terminal support and packaging on each
platform before deciding whether a migration is worthwhile.

### Earlier comparisons

| Review | What it informed |
| --- | --- |
| Magnusim · 2026-09-21 · `af8d059` | Study cloning, mesh dependencies and prerequisite checks |
| KKSS · 2026-09-26 · `0d4a0d9` | Gaps between the parent app, Home and the workflow services |
| ElmerStudio · 2026-10-31 · `b1be253` | Recovery, study sweeps, unit evaluation and unavailable-action explanations |
| Cross-extension review · 2026-11-10 · KKSS 2.36 | Differences between the shell, CAD and Mesh in commands, layout and reporting |
| <span id="prepomax-simwb-review"></span>PrePoMax and SimWB · 2026-11-24 | Command history, parameter studies and reproducible engineering checks |
| <span id="simwb-examples-review"></span>SimWB examples · 2026-12-12 · `d725c4d` | Six worked examples with reference checks. The finite-wing lift case remains open. |
