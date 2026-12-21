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

These are starting points for the next round of work. Check the
[release notes](https://github.com/loumalouomega/KKSS/releases) for the version in your installation.

| Task | Where to try it |
| --- | --- |
| Set up the workspace | Choose an [interface color scheme](./guide/configuration.md#ui-theme) for the shell and both viewers. Use the navigation cube to align or roll the view. |
| Prepare geometry | In [CAD](./guide/cad-mode.md), sketch over a reference image, add dimensions, load frame profiles or generate a cut list. |
| Check a simulation | Run a [worked Kratos case](./guide/tutorial-kratos-examples.md) and inspect [mesh convergence and analytical checks](./guide/verification.md). |
| Share a study | Use the [Simulation Hub](./guide/project-hub.md) to hand off a project. Use [Studio](./guide/studio.md) to inspect the solver build and keep research notes. |
| Find help | Press **F1** for the manual or **Shift+F1** for context help. See [known limitations](./guide/known-limitations.md) for current restrictions. |

## Changes under review {#in-review}

The following changes have separate pull requests. Follow the links for their current status.

- **[CAD and Mesh navigation](https://github.com/loumalouomega/KKSS/pull/242).**
  Open several sidebar sections at once. If they no longer fit, older sections close first.
  The newest stays visible. Search ribbon commands, mark favorites and reorder groups.
  The ribbon starts open in KKSS and remains optional in VS Code.
- **[Mesh layer inspection](https://github.com/loumalouomega/VSCode-MDPA-Preview/pull/278).**
  The viewer change has merged upstream and is part of the KKSS navigation update.
  A cube marks elements, a triangle marks conditions and a combined icon marks both.
  Filter by type, isolate a layer and restore the previous visibility without changing the model.
- **[Kratos example downloads](https://github.com/loumalouomega/KKSS/pull/243).**
  [Browse 12 upstream cases](./guide/kratos-upstream.md) and download their original inputs. These are starting models.
  Use the [worked cases](./guide/tutorial-kratos-examples.md) when you need saved results for comparison.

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
Verify the embedded markup, compatibility layer, native menu routes, all eight meshio++
artifacts and the CAD worker build. Exercise the new feature inside KKSS and check the
assistant tool policy, tests, screenshots and manual before advancing the pinned commits.

### Run and review a simulation {#run-review}

#### XDMF/HDF5 read-back

**Waiting for meshio++ · S in KKSS.** Kratos can write a valid time series and KKSS
can find its files. The reader rejects the temporal collection. A discovered file alone
cannot count as a readable result.

- **Next test.** Run `tools/workflows/xdmfProbe.mjs` against a release with temporal support, then run `npm run workflows:outputs` against the staged package.
- **Done when** all nine times and their HDF5 companions open, displacement matches the structural baseline, and modifying a companion invalidates the affected result. Repeat with a remote result set. No new assistant action is needed.

<details>
<summary>Reproduction notes for the reader</summary>

Kratos 10.4.2–10.4.4 can reopen the mesh in exclusive mode and misread a time label
when the file stem ends in `e`. The working test uses `<model_part_name>_results-<time>`
with `file_access_mode` set to `read_write` and `HDF5_USE_FILE_LOCKING=FALSE` in the test environment.

The recorded reader error on meshio++ 21.0.1 was
`XDMF: temporal collection carries no mesh grid`. The probe covers a nested Kratos
collection, a flat multi-file series and a minimal single-file series. KKSS 3.18 stages
21.3.0. Record the version actually tested when repeating the probe.

</details>

#### Convergence monitoring for Kratos MCP background runs

**Waiting for a Kratos MCP Server release · S in KKSS.** The current server can bypass
the case driver that installs the convergence monitor. Keep **No convergence record**
visible when a job finishes without monitor output.

- **Next test.** After the server releases `run_simulation(use_case_driver=true)`, update the pin, dependency locks and tool review. Run both coupled cases through their own `MainKratos*.py`.
- **Done when** background runs produce the expected monitoring history, cooperative stop works and stage discovery avoids the deprecated FSI stub. Update the assistant instructions and [known limitations](./guide/known-limitations.md) together.

#### Project material presets in the CAD Parts picker

**Waiting for CAD · M in KKSS.** Project presets already appear in the project library
and `app__materials_list`. The CAD picker and `set_part` still use the bundled density table.

- **Next test.** Supply the picker with project names, sources and densities. Include a preset with no `DENSITY` value.
- **Done when** the picker and `set_part` resolve the same material, its source is visible, and the missing-density preset is disabled with an explanation. Confirm the choice survives project export and reopening.

### Work across CAD and Mesh {#viewer-work}

| Open item and dependency | Acceptance check |
| --- | --- |
| **Mesh keyboard shortcuts**<br>Mesh shortcut catalog · S | The Shortcuts window and generated guide list the same Mesh commands. Compare them with the effective viewer bindings. |
| **One language across the window**<br>CAD and Mesh translations · M | Add French, German and Brazilian Portuguese to the shell. Pass the selected locale to both viewers. Check interpolation, clipping and keyboard access with a pseudo-locale and the longest translation. Require native review before dropping the preview label. |
| **Shared up-axis and linked cameras**<br>Mesh up-axis input and a cross-mode split · M in KKSS | Open CAD beside its exported mesh. Orbit either view and verify orientation and scale using the handoff manifest. Refuse an unrelated mesh with a similar filename. |
| **Assistant control of the displayed field, component and range**<br>Viewer display command · S | Ask for a specific component and range. The assistant reports the actual display or explains which field is missing. Check the allowlist and scripted-provider test. Solver data stays unchanged. |
| **Host-side 3MF triangle operations**<br>CAD or meshio++ parser · S | Compare the same 3MF model in both modes and exercise every host triangle operation. Remove the [display-only warning](./guide/file-formats.md) only after those checks pass. |

The shortcut and camera changes affect the interface only. Keep tool identifiers and file
formats untranslated. Existing assistant tools should use the same 3MF parser as the host.

### Extend the engineering workflows {#engineering-work}

**Finite wing lift against lifting-line theory · waiting for Kratos · M.**
The conforming NACA 2412 test mesh passes wake checks, yet the solver does not recover
the expected circulation. Wake marking alone cannot validate lift.

1. Reproduce the discrepancy on the 2 m span, 1 m chord wing at zero incidence and at +0.1 rad.
2. After the wake assembly fix, extract lift with Kratos `ComputeLiftProcess`. Compare the lift coefficient and lift-curve slope with Prandtl lifting-line theory for the same planform.
3. Publish the tolerance, refinement limits and potential-flow assumptions. This example cannot predict stall or viscous drag. No new assistant tool is required.

**The next three items need upstream design work.** Estimate them once the viewers agree on the data they must exchange.

| Capability | Contract to agree on | First acceptance case |
| --- | --- | --- |
| Reusable parametric assemblies | Persistent part IDs, placements, parameters and region or material remapping | Insert two copies of a bracket and resize one. Each support must remain attached to its own instance. Preview the mapping before confirming insertion. |
| Mesh fitness for the requested physics | Region, element order, sampling method and analysis-specific metrics | Detect an inverted curved cell that passes a corner-only test. Flag a one-layer gap separately as a resolution concern. Report the worst locations. |
| Solution-driven remeshing with state transfer | Parent cells, field locations, transfer weights and supported history variables | Transfer a constant field and a local pulse. Report conservation error. Block continuation if required plastic history would be lost. |

For these workflows, the assistant must show mappings, affected regions and transfer losses
before a change. Document compatibility, sampling rules and restart restrictions.

### Platform experiments

The [Tauri host feasibility probe](./tauri-migration.md) needs graphics and packaging
measurements before it can be estimated. See the [Rust port review](#rust-port-review)
for the decision criteria. Keep this experiment behind the engineering work above.

## New proposals {#proposals}

These ideas are open for discussion. Each has a small first test before a larger investment.

### Keep critical commands reachable on small screens

Run the [obstacle-flow tutorial](./guide/tutorial-fluid.md) through CAD, meshing and results at 1280 and 800 CSS
pixels. Use a long case name and test light, dark and both high-contrast themes.
The run state and **Stop** must stay visible. Secondary tools can move into a
keyboard-accessible menu. Switch tabs and check that focus returns to the same control.

### Save workspace layouts

Save the open panels, pinned section, sidebar width and ribbon groups as a named layout.
Start with **Prepare geometry** and **Review results**. Restore a wide-screen layout on
a laptop and keep the last active section accessible. Returning to the wide screen should
recover the saved arrangement. Never save model edits or solver settings in a layout.

### Explain a SubModelPart before applying a load

Show direct and inherited counts separately. Let the user highlight the conditions a
proposed load would affect. Test a parent with elements in one child and conditions in
another. The parent should show a mixed icon, count shared IDs once and preview only
eligible entities. A node-only selection should explain why a face load cannot be applied.

### Compare runs with a common color scale

Choose a field, component, time and units once for two runs. Show both legends and the
conversion used. Test equivalent stresses stored in Pa and MPa, then remove a time step
from one run. Require an explicit match before computing a difference. A missing value
must never appear as zero.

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
attribution. In a test copy, remove one mesh and require the build to name the missing
file. Keep the existing raw READMEs unchanged. This check covers publication integrity.
Solver verification remains a separate test.

## Simulation priorities

### First simulation milestone

Use the [cantilever](./guide/tutorial-structural.md) and
[thermal generation](./guide/tutorial-thermal-generation.md) cases to test the full
path from inputs to a decision. Declare the units, sampling locations, signs and
tolerances **before** solving. Repeat each case on three meshes.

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
local files. Each step should produce something a second person can inspect.

1. <span id="simulation-hub"></span>**Hand off the case.** Package the solver build identity, mesh, material, load, displacement definition, analytical reference and tolerance in the [Simulation Hub](./guide/project-hub.md).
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
