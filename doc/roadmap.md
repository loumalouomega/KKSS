# Roadmap

Use this queue to choose the next KKSS improvement and decide what would demonstrate that it works. Priorities can change. Estimates include tests, assistant integration and documentation. **S** means a day or two, **M** roughly a week and **L** several weeks.

For current capabilities see the [simulation Hub and team guide](./guide/project-hub.md), [Studio guide](./guide/studio.md) and release changelog. The [queue](#queued) covers future work. Earlier [reviews](#review-history) explain where the proposals came from.

## Simulation priorities

For current solver coverage, see the [problemtype chooser](./guide/choosing-a-problemtype.md) and [verification results](./guide/verification.md). The following paths are proposed extensions. Each starts with a small reference case that can expose a wrong result even when Kratos exits successfully.

| Engineering question | Proposed workflow | First acceptance case |
| --- | --- | --- |
| Is the model physically consistent? | [Case preparation](#case-design) → [solver diagnostics](#numerical-controls) | A floating body, a reversed pressure face and a mixed-unit input each produce a distinct diagnosis. |
| Which load or mode governs? | [Solid mechanics](#solid-mechanics) → [field review](#field-review) | Recover beam section forces, follow a mode crossing and identify the governing load combination. |
| Is the pressure drop or heat rate credible? | [Fluids and thermal analysis](#fluids-thermal) → [verification](#verification) | Resolve pipe friction and wall resistance with independently refined space and time steps. |
| Does information survive a solver interface? | [Coupled simulation](#coupled-simulation) → [field review](#field-review) | Transfer loads across unequal meshes, then check work balance during an FSI step. |

### First simulation milestone

Extend the [cantilever](./guide/tutorial-structural.md) and [thermal generation](./guide/tutorial-thermal-generation.md) examples before adding larger models. Use the same input definitions for preflight, solver checks and result review.

- **Mechanics.** For a slender, linear, end-loaded beam of length L, check the reaction magnitude against F, the fixed-end moment against FL and tip displacement against FL³/(3EI). Use a distributed end traction with the same resultant. Record shear and clamp effects when comparing a solid mesh with beam theory.
- **Heat.** For a steady slab with uniform volumetric generation q, thickness L, conductivity k, one insulated face and one fixed temperature, check the peak temperature rise against qL²/(2k) and the outward heat flux against qL. Confirm that reversing the reporting normal changes the signed flux.
- **Acceptance.** Declare units, sampling locations and tolerances before execution. Repeat on three meshes. A changed input must invalidate the affected reference, and a missing reaction or flux must produce an indeterminate verdict. Preserve the raw history and the failed check.

## Research priorities

| Research question | Start here | Evidence of success |
| --- | --- | --- |
| Can another lab run my case? | [Simulation Hub](#simulation-hub) and [Kratos development](#kratos-development) | A clean machine loads the intended build and reproduces a reference quantity. |
| Why did we choose this method? | [Research vault](#research-vault) and [research assistants](#research-assistants) | A decision links to the source passages, failed trials and contrary evidence. |
| How much confidence can we place in this result? | [Verification and validation](#verification) and [computing campaigns](#campaigns) | A reviewer can inspect discretization error, held-out data, failed samples and cost. |
| Can a colleague audit the paper? | [Engineering review](#engineering-review) and [publication](#publication) | A reviewer can regenerate a figure and identify which claims a change affects. |

### First research milestone

Use the structural cantilever as a small acceptance case across these tiers. Deliver each step independently, starting with local files.

1. An author pins the solver build, mesh, material, load and tip-displacement definition. Record the analytical reference, its assumptions and the tolerance before solving.
2. A colleague restores the package under a different path, runs three mesh resolutions and compares displacement in common units. Record the observed trend even if the refinement study fails.
3. Save the convergence plot, raw values and decision in a vault note. Include the plot in a manuscript and send the reviewed package to a second machine.
4. Change Young’s modulus in a new revision. The original paper must still rebuild from its snapshot. The working draft must identify the affected plot and conclusion. Verify that private notes stayed local.

## How this file works

- **Tiers are ordered, and the order is the recommendation.** Each tier states an *admission criterion*; an item that doesn't meet it belongs in a different tier or in Non-goals, not at the top because it sounds exciting. **An empty tier is removed from the file entirely, not kept as a placeholder** — if a new item shows up later that needs a tier no longer listed here (e.g. a defect-shaped correctness/robustness finding, which is always top priority regardless of effort size), recreate that tier at the top rather than burying it under whatever tier happens to be listed first at the time.
- **A closed item is removed from this list entirely**, not struck through — its write-up moves to `AGENTS.md` (a per-feature section with the verified implementation details) and its history stays in git. Numbering is renumbered to stay consecutive whenever an item closes, so a reference like "item 4" always means the file's current 4th item, not a fossil of one that shipped. **A partially shipped item is rewritten to its remaining scope only** — the shipped half belongs in `AGENTS.md`, not in a preamble that has to be re-read to find the work.
- **Every item states its chat-parity obligation.** `AGENTS.md`'s "Keep chat features in sync" rule requires a new app capability to reach the assistant in the *same* change: the capability description in `app/main/services/chat/chatService.ts`'s system prompt, the server wiring in `app/main/services/chat/mcpManager.ts` if a new tool source is involved, the **Settings ▸ LLM Assistant** menu if it's configurable, and `ChatDeps.currentFiles()` / the context suffix if it's new context rather than a new ability (the system prompt stays byte-stable for prompt caching). Items whose surface the assistant genuinely cannot reach — window chrome, packaging, CI — say so explicitly, so the estimate includes the wiring rather than discovering it late.
- **Every item also carries a doc-parity cost.** `doc/`, `README.md` and `AGENTS.md` move with the change, not after it; anything that alters the shell toolbar, the generated webview pages, or visible viewer behavior also means re-running `npm run docs:screenshots` (the PNGs are generated from the live app, never hand-captured).
- **Items marked *needs upstream submodule work* cannot land in this repo alone.** A change inside `cad/` or `mesh/` goes to that submodule's own branch (`kkss.dev` for MCP contracts, `application-downstream` for extension code), is committed there, and is integrated here through its gitlink — never as an uncommitted patch or on the submodule's default branch. No such item may be *estimated* until the upstream half is scoped; each one names what it needs.
- **Cite an item by name from outside this file; use its number only inside it.** Numbers move every time an item closes. Mesh item numbers are stable (that file never renumbers), so "mesh item 32" stays a valid reference; CAD items are cited by title.
- Most items close a **known, documented limitation** of something that already ships, or are a natural next step identified while building it. A rare one is **defect-shaped** — describing behavior that loses data, corrupts state, or strands a session rather than merely lacking a feature. Those belong in the top tier regardless of effort size, queued here rather than filed separately because the fix and the feature are usually the same work.
- **The reviews below are provenance summaries, not a second backlog.** Each names its source revision and where its still-open findings live now (by item name here, or in the submodule roadmaps). The full evidence tables as of 2026-12-16 are in git history; shipped rows are recorded in `AGENTS.md` / `CHANGELOG.md`.

## Queued

### Tier 0 — Submodules stay current

*Admission: keeping `cad/` and `mesh/` at their latest release, with the features they gain actually reachable from the app.*

1. **Gitlink currency, with the mirror checklist a bump actually requires** (**S** per bump, recurring). Both submodules must track their latest release and the new features must be *integrated*, not merely present in the tree — a bump that builds is not a bump that works. The full checklist lives in `doc/guide/development.md` under **Submodule release maintenance**: review the upstream notes and diff on the right branches (`kkss.dev` for MCP changes, `application-downstream` for extension code); run `npm run package --prefix mesh` before the parent build and confirm `out/meshio/dist/meshioplusplus_wasm*` lists all eight files (lean, `_mt`, `_full`, `_full_mt`, each `.mjs` + `.wasm`); mirror `tools/webviewMarkup.ts`'s mesh body element for element against `buildPreviewHtml`; extend `vscodeShim.ts` rather than patching, and give menubar-only actions native menu routes; classify new MCP tools in `toolPolicy.ts`; build the CAD MCP kernel via `cadMcpWorkerConfig`, never copy upstream's artifact; then typecheck, test, smoke, docs and screenshots. *Chat parity:* a new viewer or file capability is only useful to the assistant if the submodule's own MCP server exposes it — if it doesn't, that is upstream work on the submodule's `kkss.dev` branch, and the gitlink bump waits for it. A new **app-level** ability arriving with the bump needs the system-prompt description updated in the same change.

### Tier 1 — Guided workflow completeness

*Admission: closes remaining capability and acceptance gaps in the shipped study → queue → review → compare stack in `app/main/services/workflows/`. Preserve the existing rules: persist intent before starting work, never infer convergence from process exit, preserve missing values as null.* *Chat parity:* when a queued capability changes `app__*` inputs or results, update its schema, description and workflow prompt in the same change; a new tool also needs its `toolPolicy.ts` row. Existing workflow parity is recorded in `AGENTS.md`.

2. **XDMF/HDF5 read-back: Kratos can write a correct index, the meshio++ reader cannot read it** (**S** app-side; the meshio++ half is unscoped — *needs upstream meshio++ work*). Live acceptance (`npm run workflows:outputs`) passes the solver and discovery steps and fails only at read-back. On Kratos 10.4.2–10.4.4, `single_mesh_xdmf_output_process` has two defects: its XDMF step ignores `mock_hdf5_file_io` and opens the mesh file for real in `exclusive` mode, and `TimeLabel()` rewrites `e-` to `e*`, collapsing the time axis of any file stem ending in `e`. Settings that avoid both — `file_settings` `{file_name: "<model_part_name>_results-<time>", file_access_mode: "read_write"}` plus `HDF5_USE_FILE_LOCKING=FALSE` — write a correct index (nine distinct times, `DISPLACEMENT`, nine `.h5` companions) and KKSS discovery lists the entrypoint and every companion. The remaining blocker is the read itself: `@meshioplusplus/wasm` rejects that index with `XDMF: temporal collection carries no mesh grid` — re-verified on **21.0.1**, the release both submodules lock. Probes (`tools/workflows/xdmfProbe.mjs`) show the gap is the temporal collection itself, not Kratos's nesting: a Kratos-layout (per-step spatial collections), a flat multi-file and a minimal single-file temporal index are all refused. Close this after meshio++ reads Kratos's multi-file temporal layout (one `.h5` per step, mesh duplicated under `/ModelData`, a `Time` on every grid) and both submodules lock that release; then strengthen the harness's XDMF quantity check against the structural baseline and confirm revision checks on the companions. *Chat parity: none* (acceptance).

3. **Live MPI verification, partitioning fidelity and multi-node ranks** (**M**, remaining). The KKSS-side runner has landed: `workflows/mpiRunner.ts` launches a solve frozen with `kratos.mpiRanks` under `mpirun`/`mpiexec`/`srun` on this machine or the ssh host, owns the receipt through `mpiRunScript` (per-rank pid markers, `effectiveRanks`), reads *uncertain* for a short or partially-dead rank set, downloads checksum-verified outputs, and `EnvironmentReport.mpi` is a probed boolean. It is exercised end to end through the real `WorkflowService`/queue with stand-in launchers, including a killed rank. What remains needs a machine with an MPI-enabled Kratos build (`KratosMultiphysics.mpi`, Trilinos, Metis): (a) run a published tutorial case on 2 and 4 ranks and compare against the threaded baseline — the `ProjectParameters` rewrite (`problem_data.parallel_type: "MPI"`) is only fixture-verified, and per-problemtype solver adapters (Trilinos linear solvers, distributed output processes) may need generator support on the mesh submodule's `kkss.dev` branch (scoped there as mesh item 32, *MPI/Trilinos and CoSimIO generator variants*); (b) record a real partially-dead rank set (kill one rank of a live job); (c) multi-node launches, which the pid-based liveness check cannot cover; (e) partition balance: once (a) runs, record the cells per rank in the receipt and report the imbalance (largest rank over the mean) in review, since a rank holding more cells makes all of them wait at every step. SimWB counts cells per process after splitting and, above 10 % over the mean, splits again with weights, up to four tries, keeping the most even split (1.34× → 1.08× on a 2.7-million-cell case; *Even work on every core* in its user manual). Measuring comes first; a weighted re-partition is admitted only if a published case shows an imbalance worth the extra decomposition time. MPI for CAD/mesh preparation tasks stays out of scope until a preparation task is parallel. *Chat parity: shipped* (system prompt sentence; `kratos.mpiRanks` is a Settings row).

4. **Live scheduler verification on a real SLURM/PBS host** (**S**; needs a cluster host). The app-side runner has shipped: `SchedulerRunner` submits via sbatch/qsub with settings-driven partition/account/walltime/extra directives (Settings ▸ Remote, read live), captures the job id onto the receipt, maps squeue/sacct/qstat states onto queue states (unrecognized → *uncertain*, never retried), cancels via scancel/qdel (marker first, so `run.sh`'s trap writes `cancelled`) and reuses the remote runner's checksum-verified download; verified with stand-in scheduler binaries through the real service paths (`test/schedulerRunner.test.ts`). Remaining: one queued solve end to end on a real cluster — submission, state mapping while queued/running, checksum-verified outputs, and cancellation — recording any state spelling the mapping does not recognise. *Chat parity: shipped* (the workflow prompt and `solvesRunOn` context say a scheduler is in use; no new tool). *Docs:* `remote-sessions.md`, `known-limitations.md` (drop the operator-side caveat once verified).

5. **Convergence monitoring for Kratos MCP background runs** (**S**; *needs upstream* release of the fix in `Kratos-MCP-Server`, which the same maintainer owns). The pin has moved to **0.10.0** (113 tools: the only additions are the three opt-in DeepWiki docs lookups, classified `read`; Docker requirement and hash lock regenerated alongside). The two upstream fixes are implemented on branch `feat/run-simulation-case-driver` of that repository (PR #18): `run_simulation(use_case_driver=true)` executes the case's own `MainKratos*.py` as `__main__`, so its convergence-monitor installation and cooperative-stop handling run for background jobs too, and analysis-stage discovery no longer selects Kratos' deprecated `FSIAnalysis` stub (it prefers the class the module name implies). Verified there by unit tests (456 passed non-Kratos) and a live driver-mode run against a local Kratos core build. Remaining: merge and release that branch, move `KRATOS_MCP_VERSION` (re-reviewing the tool table — `run_simulation` gains a parameter, no new tool), re-run the recorded acceptance on the two coupled cases, and delete the limitation from `known-limitations.md`. Until then the KKSS-side interim slice stands: the Jobs panel labels a finished server job **No convergence record** when its case directory holds no monitor output. *Chat parity:* the system prompt's background-run sentence should name `use_case_driver` when the pin moves. *Docs:* `known-limitations.md`, `development.md` (Kratos runtime section).

### Tier 2 — Model consistency across modes

*Admission: keeps geometry, mesh, case, runs and results coherent when one of them changes or is swept, building on the shipped revision-bound study store rather than a second dependency model. Items marked *needs upstream* name the submodule half.* *Chat parity:* same rule as Tier 1 — new or changed `app__*` tools need their schema, workflow prompt and `toolPolicy.ts` row in the same change.

6. **Region references survive geometry and mesh changes — CAD half** (**S** app-side once scoped; *needs upstream* CAD *Part rename and delete events for embedders* (cad roadmap 5.4)). The name-matching half shipped: a re-attached MDPA mesh reports which SubModelPart references of the study's case settings were kept or lost, with a name-based rename hint, and **Rename region** moves them in one previewed, revision-bound edit (`AGENTS.md`, *Region references are matched by name only*). What remains cannot be done from names: telling a rename from a delete plus an add; a carry-over report *before* a CAD export replaces the attached mesh; references held outside the case settings (saved monitors, view layers, quantity regions of earlier runs, a sweep's case paths); non-MDPA meshes; and asking before a Part that a case still references is deleted. Each needs the CAD event contract first, so no estimate for it until the upstream half is scoped. *Chat parity: shipped* for the name-matching half (`app__study_region_references`, `app__study_region_rename`, system-prompt sentence); the lost-regions context suffix arrives with the contract.

7. **Project material presets in the CAD Parts picker** (**M** app-side once scoped; *needs upstream* CAD *Project material presets in the Parts picker* (cad roadmap 5.13)). The KKSS halves have shipped: the project library is mesh's own discovery (`.kratos/materials/` under the explicit project root, via the shim's workspace folders), `app__materials_list` (read) lists built-ins plus the library with sources through that same discovery, `McpManager` injects the explicit root as `workspaceDirs` for the mesh material-catalog tools when a caller omits it, the Project panel lists preset files with import/export, project archives carry them, and run review flags a case material that disagrees with the CAD Part pick. What remains is the CAD surface: the Parts picker still lists only CAD's bundled density table (11 rows, static import) and `set_part` resolves material names against that table alone, so a project preset cannot be picked in CAD today. Close this when cad carries a host-supplied preset list (`{name, density}` derived from presets with a `DENSITY` value), merges it into the picker with its source marked, resolves `set_part` names against it, and shows presets without a density as unpickable with their reason rather than silently absent. *Chat parity: shipped* for the list/catalog halves (`app__materials_list`, prompt sentence); the picker is presentation. *Docs:* `cad-mode.md` already records the bundled-only picker as queued upstream.

### Tier 3 — One product across the shell and both viewers

*Admission: the shell, a CAD tab and a mesh tab should look and behave like one application: the same controls, the same commands reachable the same way, the same language, the same keys. Items here change presentation and reach, not capability; each names the upstream contract it needs, and its app half is written so that it can ship before that contract and improve when it arrives.* *Chat parity:* none unless an item says otherwise; these are window chrome.

8. **One design layer across the shell and both viewers — the upstream shared source** (**M**, remaining; *needs upstream* CAD *One design layer shared with VSCode-MDPA-Preview and KKSS* and mesh item 74). Shipped app-side: heading tokens, named Kraty colours, spinner tokens, the `.section-header.title-row` variant, `test/styleTokens.test.ts`, and one icon family across the whole chrome (the shell toolbar and Home buttons now use the line glyphs in `glyphs.ts` `SHELL_GLYPHS`; the settings `.field` fold was deliberately not made — its only user is the Settings page). Remaining is the shared source both extensions consume: today three copies of the tokens exist (app `kkss-ui.css`, cad `media/viewer.css`, mesh `webview/design-system.css`) with only an informational drift check. When the upstream source exists, generate `kkss-ui.css` from it and let the style test compare. The visible goal stays: document chip, status line, toasts, segmented controls and form fields look the same in the shell, a CAD tab and a mesh tab in all four themes. *Chat parity: none.* *Docs:* `development.md`'s design-layer section.
   - **Visual acceptance case.** Use the [FElupe Studio engine mount](https://github.com/adtzlr/felupe-studio/blob/main/docs/images/engine-mount.png) as a reference for the shell. Keep the document name in a quiet chip and give the current stage a labelled underline. Reserve the strongest filled accent for the next available action, such as Run. Group secondary tools on a lower-contrast surface with thin dividers. Keep the shell responsible for stage and run state and leave selection and playback to the active viewer.
   - **Check the transition.** Capture the flow-around-an-obstacle tutorial in CAD, mesh and results at 1280 and 800 CSS pixels in all four themes. At the smaller width move secondary actions into keyboard-accessible overflow first. Verify that a long case name cannot hide the run state or Stop and that switching tabs preserves focus on return. Use the existing local tokens until the shared source lands.
9. **Keyboard shortcuts: the mesh viewer's list** (**S**, remaining). Shipped: the Shortcuts window (built-menu walk plus a **CAD Viewer** group from cad's pure `buildKeymapTable` with the user's `cadPreview.keymap` overrides applied, `services/viewerShortcuts.ts`), `keybindings.json` customisation validated at startup, and the generated guide island cross-checked against `SHORTCUT_COMMANDS`. Remaining: the mesh viewer's own rows — the mesh viewer has no exported shortcut catalogue upstream (`viewerShortcuts.ts` records this), so the window shows CAD rows only. Add the mesh group when mesh exports its catalogue (mesh item 73, *Embedder contracts*); until then this item is blocked upstream and carries no estimate beyond the app-side wiring. *Chat parity: none.* *Docs:* the generated island in `getting-started.md` gains the group when it lands.

10. **More interface languages, and one language for the whole window** (**M**; *needs upstream* mesh item 15 and CAD's *Multilingual user interface* probe (cad roadmap 5.2, partial — step 2 is the remaining gate) for the viewer halves). The app ships English and Spanish (`app/shared/i18n/en.json`, `es.json`); the mesh submodule ships French, German and Brazilian Portuguese as well, and `uiLanguage` reaches neither set: a Spanish user gets a Spanish shell around an English CAD viewer, and a French user gets English everywhere. Add `fr`, `de` and `pt-BR` catalogues for the app (machine-drafted, then reviewed by a native speaker before the locale is listed without a "preview" tag), keep `test/verificationQuality.test.ts`'s key and interpolation parity over all five, and pass the resolved locale to the mesh page for every language it has (the seam exists: `configureLocale()` and `meshPage()`'s `applyLocale()`), and to cad once its catalogue lands. A pseudo-locale run in e2e catches concatenated or clipped strings; `layoutAudit.mjs` runs at the longest locale. Machine-facing names (tool names, setting ids, file formats) stay untranslated in every locale. *Chat parity:* the context suffix already carries the locale; the assistant answers in the user's language regardless. *Docs:* the manual stays English; `configuration.md` lists the languages.

11. **Accessibility beyond the automated pass** (**M**, remaining: a recorded manual screen-reader session per platform, the axe pass inside the two viewers, and the upstream forced-colours/reduced-motion rules). Shipped: dialog semantics and focus handling on the modals that exist (Home workflow forms, the quick pick, chat approvals), live regions for toasts and chat decisions, a keyboard-only e2e path (`tools/e2e/keyboard-path.mjs`), and axe WCAG 2.1 A/AA over the app's own pages in two languages and four themes — which `AGENTS.md` says plainly is not a manual sign-off. Remaining: one recorded manual session per platform's screen reader with its findings turned into items; the axe pass extended into the two viewer pages (upstream findings filed in the submodule roadmaps); mesh's forced-colours rules and cad's reduced-motion rule (both upstream items now). *Chat parity: none.* *Docs:* the accessibility section in `getting-started.md` states what was tested and what was not.

12. **One up-axis setting and a linked camera across the two modes** (**M**, remaining). Shipped: one Navigation Preset drives both viewers (Settings ▸ General ▸ Navigation Preset; cad on next open, mesh live via the embedder `setNavPreset`), and the mesh view-snap keys already match cad's. Remaining: (a) one up-axis setting — mesh has no up-axis embedder input, so `cadUpAxis` is still CAD-only (*needs upstream* mesh embedder input, unscoped); (b) cross-mode camera linking, which needs a *cross-mode* split — the within-mode side-by-side view has shipped, but showing CAD beside mesh requires the one-screen-at-a-time model to change: when a CAD tab and the mesh exported from it are shown together, orbiting one orbits the other, using the unit and scale the handoff manifest records to map between the two frames; linking is offered only when the mesh's handoff names that model, never by guessing from file names. *Chat parity: none.* *Docs:* `cad-mode.md`, `mesh-mode.md`, `configuration.md`.

13. **Display-scaling and task-state acceptance** (**S–M**, recurring). Extend the existing Electron state corpus to cover a narrow Project rail, Hub review, paused debugger, split Markdown preview and a pending vault write. Exercise both themes, long translated labels, keyboard traversal and the existing scaling matrix. Check that controls stay reachable and focus returns after a canceled dialog. Review semantic JSON changes alongside screenshots. *Chat parity: none* for the harness. *Docs:* update the development guide and corresponding manual captures.

### Tier 4 — Remote sessions

*Admission: lets the app reach a machine other than the one it runs on, without breaking the invariant that everything below the staging layer sees ordinary local files.*

14. **Verify remote guided workflows on a real sshd and on Windows/macOS clients** (**S**, remaining; needs Windows and macOS runners). Everything buildable without them is shipped and documented in `AGENTS.md`: remote file staging, `ssh -t` terminal, the remote Kratos MCP server and Jobs panel, guided solves on the host (`workflows/remoteRunner.ts`), a host-aware environment report, a queued-solve test through a local-`sh` ssh stand-in and the `tools/e2e/remote-env.mjs` Electron scenario; authenticated-ssh connection sharing (the interactive remote shell creates the master, batch calls ride it) also shipped. The Linux-client slice is verified against a real loopback sshd (`test/sshdLive.test.ts`, opt-in via `KKSS_SSHD_HOST`; stub `sleep`/`sh` solves, not a real Kratos). Close this item after the same flows (open/save a remote file, remote shell, queued solve to downloaded outputs, cancel) pass from Windows and macOS clients, ideally against a non-loopback host; the Windows OpenSSH client implements no connection sharing, and the guide says so. Out of scope: port-forwarding a remote KKSS UI and running the WASM kernels remotely. *Chat parity: shipped* (the workflow prompt and `solvesRunOn` context describe host-side solves).

### Tier 5 — Assistant reach

*Admission: the assistant can already do what the tools allow; these items let it see what the user sees, show a result in the open view, and keep its own instructions true. The approval gate, the policy table and the byte-stable system prompt are not negotiable in any of them.*

15. **The assistant sets the displayed field, component and range** (**S** app-side once scoped; *needs upstream* an embedder command for display field/component/range in either viewer). Shipped: the assistant sees the focused view (`app__view_snapshot`) and the current selection (context suffix), and drives the open view through catalogue commands (`app__view_commands`/`app__view_command`, read-class: mesh `view`-category commands via `embedderInvoke`, cad presentation-group commands behind an allowlist, plus host-direct `zoomToSelection`). Remaining is the one presentation control no embedder contract exposes: setting the displayed field, component and range policy stays manual. When either viewer exports such a command, add it to the `app__view_*` allowlist (presentation-only, so read-class under the policy's own definition, listed separately in the prompt as "changes what you see", each call returning what it did and what it could not match). *Chat parity:* this is the parity item; policy row, prompt sentence and scripted-provider e2e coverage land with it. *Docs:* the AI tutorial's "show me" step gains the field-setting case.

### Tier 6 — Robustness and maintainability

*Admission: nothing a user asked for by name, and everything that decides whether the app survives a large model, a driver reset or its own growth. Items here are measured, not judged: each states the number or the test that closes it.*

16. **Submodule features the app cannot reach — the two remaining** (**S** each, standing list). Shipped and removed from this list: native drawing-sheet sections, Help ▸ Report an Issue…, Home's Quantity-across-runs action, the Welcome-walkthrough decision (Help ▸ Examples and the wizard cover it), the `edits.externalFrom` badge, and staged Pyodide so `.py` problemtypes load. Remaining: (d) **display-only formats** (3MF, Collada, AMF, USD, VRML, FBX) refuse every triangle operation; this closes when CAD's *Triangles for display-only formats* probe lands (cad roadmap 4.17); (e) **`kratos.preview.autoSave`** and **`kratos.run.launchMode: terminal`** are listed as not applicable in the settings registry — the second becomes meaningful once mesh item 70 tracks terminal-launched runs (stub-driver delivered 2026-12-11, no solver run yet; its acceptance sits in mesh's verification queue), at which point "run in the embedded terminal" is a real option. *Chat parity: none* for either (the assistant-facing halves ride existing tools). *Docs:* each sub-item removes its "not ported" note from `AGENTS.md` or `known-limitations.md` when it lands.

### Tier 7 — Worked examples that check themselves

*Admission: a new worked example is generated by `tools/tutorials/cases.mjs`, solved on the pinned Kratos runtime, and checked by `tools/tutorials/verify.py` against a closed form or a published value. Every limit has a `LIMIT_REASONS` entry and a negative control under `verify.py --controls`, so the case appears in `verification.md` and in the verification workflow. A case whose solve cannot yet be run is not admitted with a weaker check: it waits for its upstream item. The examples come from the [SimWB examples review](#simwb-examples-review); only the physics and the reference values transfer, not geometry files or code. Every item: *Chat parity: none* (documentation). *Docs:* a `doc/guide/tutorial-*.md` page from `tools/tutorials/writeDocs.mjs`, its verification rows, the gallery, and `npm run docs:screenshots`.*

17. **Finite wing lift against lifting-line theory** (**M**; blocked upstream on a Kratos wake-assembly fix). Everything on the KKSS side is ready and probed on the pinned runtime: `wing_from_sections` lofts a rectangular NACA 2412 (span 2 m, chord 1 m), the box-minus-wing boolean and face classification generate a case through the real MCP pipeline, and mesh's `potentialFlow` gained `wake3d`/`wakeUpper`/`wakeLower`/`wakeRoot`/`wakeTip` assignments whose `postProcess` injects `define_wake` into the far-field process (generation-verified through the staged server). The conforming geometry itself needs no cad feature: two half-fluids from rotated wedge-box intersects (wake plane offset 5–10 mm below the trailing-edge plane, which avoids both the tangent sliver that PLC-fails tetgen at 0 offset and cad's export stack overflow at finer sizes; 250 mm exports 11,394 nodes) are produced with existing cad ops at **100% wake-face conformity** — every wake triangle is a tet face, quality healthy — and with the wake STL taken from those mesh faces the pinned solver reports **zero wake-condition violations** with 47 Kutta elements marked. Lift still does not materialize on Kratos 10.4.3: the trailing-edge potential jump stays ≈ −0.39 midspan at α = +0.1 rad (≈30% of the lifting-line Γ₀ −1.30 for the effective incidence) and ≈0.00 at α = 0 despite the camber, so the pinned wake assembly does not select airfoil circulation even when every discrete check passes; upstream's own conforming test mesh fulfils fully, but its 3D-wake tests assert element marking only, never lift. Finer meshes are also blocked by cad export limits on this geometry (175 mm: JS stack overflow in `cad__export_mesh`; 125 mm: PLC failure). Remaining before admission: an upstream Kratos wake-assembly fix — the conforming geometry recipe above is the ready-made test case — then lift extraction through Kratos's own `ComputeLiftProcess`, since Cp integration needs the wake-element subdivided velocities and nodal-φ recovery through wake/kutta elements reads ≈0 even when a jump exists. The checks then compare CL and the lift-curve slope with Prandtl lifting-line values (Glauert's Fourier series, as in SimWB's `aircraft_handcalc.py`) for the same planform, with a stated tolerance whose reason names thin-aerofoil theory and the missing viscous effects; the page states that potential flow has no stall and no viscous drag. *Chat parity: none.*

### Tier 8 — Distribution and deployment

*Admission: the app builds and ships correctly, but is not yet easy to install, trust, or reach. Nothing in this tier is a prerequisite for anything above it.*

18. **macOS signing, notarization and hardened runtime** (**M**, remaining). Hardened-runtime entitlements, optional signing inputs and CI validation are wired (`hardenedRuntime` in `electron-builder.yml`, the release workflow's credential gate), while the default release remains explicitly unsigned until Developer ID and notarization credentials are configured. Close this item after a credentialed macOS build signs and staples both DMG and ZIP artifacts, passes signature/Gatekeeper checks, and enables the signed-build updater path. *Chat parity: none* (packaging).

19. **Streamed-desktop sharing and resize validation** (**S**, remaining). The x11vnc and TigerVNC policies now reject additional viewers while preserving the first connection. Validate both display backends on native amd64 and arm64 runners, including second-client rejection, reconnect, CAD/mesh rendering and TigerVNC resize; Xvfb remains the default. Keep the entrypoint's Electron flags synchronized with `tools/smoke.e2e.mjs`/`tools/e2eShared.mjs`. *Chat parity: none* (deployment).

20. **Verify the Kratos runtime installers on real Windows and macOS** (**S**). The app-local uv bootstrap and the managed solver runtime (**Install Kratos solver…**, which installs unhashed pins off x86-64 Linux) are verified live on Linux only; Windows and macOS have mocked command coverage (`development.md`). Run `tools/kratosStartup.e2e.mjs` and `KKSS_LIVE_SOLVER=1 npx vitest run test/solverRuntimeLive.test.ts` on native Windows and macOS runners (x64 and arm64) and close the gap recorded in `AGENTS.md`. *Chat parity: none* (the recovery UI already exists).

21. **Release-artifact self-test — installers, AppImage gate, solve** (**S**). Shipped: `tools/e2e/packaged.mjs` launches the packaged app on every `release.yml` runner after packaging and gates `publish` (both modes open a fixture, native menu complete with reasons, no clipped or unnamed controls on Home/shell/chat at 720/1280/1920 px, a clean natural quit); verified locally on Linux x64 against `release/linux-unpacked`, with the layout audit proven by an injected off-page control. Remaining: the installers themselves are never run (NSIS install, DMG mount, deb/rpm install); the AppImage run is `continue-on-error` until it passes on a tag; nothing has been seen green on Windows, macOS or arm64 runners; and on the `-kratos` image it should also solve one tutorial case. *Chat parity: none* (CI).

22. **Child-process environment — Windows and the live solve** (**S**, remaining). Shipped: `services/childEnv.ts` strips packager loader/home variables and Electron switches from the terminal, uv/uvx and Kratos MCP children, runtime commands and solver runs, and the packaged self-test injects the variables a real AppImage sets, requires that an embedded-terminal shell lacks them and records the surviving names per platform (`test-results/packaged-env-<platform>-<arch>.json`); the local solve shell (`runLocalSh`), the ssh client, the uv installer and the vendor CLIs (`subscriptionEnv`) are covered by unit tests, and hooks/project MCP files start from the SDK's minimal environment, which carries no loader variables. Remaining: the Windows half (no POSIX `env` to assert absence with), and asserting in the packaged self-test what a live *solve* is handed rather than the terminal shell. *Chat parity: none.*

23. **An update path for deb, rpm and unsigned macOS installs** (**S–M**, remaining: user-level manager packages, and the signed-repository key decision). Shipped: About downloads the deb/rpm matching the running distribution (dpkg/rpm presence) and architecture, verifies it against the sha512 in the release's `latest-linux.yml`, and opens it with the system installer; unverified downloads are deleted, never opened. Remaining: (c) packages for the user-level managers (a Homebrew cask, a winget manifest, an AUR recipe), generated from the release metadata; (b) a signed apt and dnf repository published from the release workflow — recorded here as needing a signing-key decision before it can be estimated. The Flatpak probe (`npm run flatpak:probe`) stays a probe until its sandbox contract for node-pty and solver execution is written. *Chat parity: none.* *Docs:* `download.md`, `known-limitations.md`.

### Tier 9 — Deployment validation

*Admission: the authenticated, persistent browser-session implementation is shipped; only acceptance that requires Docker or graphics hardware remains here.*

24. **Container and GPU acceptance validation** (**S**, needs Docker CI and an Intel/AMD hardware runner). The compose, gateway, file browser, broker, Kratos image variant and CI checks are implemented and covered by local type, unit, Go, YAML and documentation checks. Run the Docker boot/login/stop/reconnect checks, offline Kratos import and MCP simulation, and the hardware-renderer/CAD/mesh/TigerVNC resize checks on the appropriate runners before closing this item. Keep Xvfb plus SwiftShader as the tested default, and fail clearly when `/dev/dri` or graphics initialization is unavailable. *Chat parity: none* (deployment/test infrastructure).

<a name="simulation-hub"></a>

### Tier 10 — Simulation Hub and reproducible projects {#simulation-hub}

*Admission.* A second lab can inspect, acquire and reproduce a complete simulation from a clean machine. Start with local and shared folders so every check works offline.

25. **Searchable simulation manifests** (**M**). Index problem type, governing assumptions, required applications, license, author, runtime, memory and reference quantities. Show a README preview and distinguish measured costs from estimates. A search for a steady thermal case under a memory limit should show missing cost data separately. Preserve single-file packages and older snapshots. *Chat parity:* filter metadata and explain matches. *Docs:* publish the versioned schema and a migration example.

26. **Dependency lock and offline replay** (**L**). Trace driver imports, included JSON, material tables, meshes, sidecars and solver builds. Let authors declare dynamic files and confirm unresolved dependencies. Cache by digest, verify publisher signatures against locally trusted keys and preview the install plan. Replay a pinned case offline after an upstream update. Refuse a changed dependency before execution. *Chat parity:* explain missing inputs and request a reviewed install. *Docs:* show lock creation, key rotation and cache repair.

27. **Selective result transfer** (**M**). Let a reviewer fetch the model, scalar history and selected time steps before downloading full fields. Show transfer and disk estimates, resume verified chunks and finalize atomically. Interrupt a transfer, replace the source and verify that mixed revisions cannot open as complete. *Chat parity:* estimate and propose a transfer within a user budget. *Docs:* cover partial availability, quotas and cleanup.

28. **Benchmark cards with independent replay** (**M**). Attach a reference calculation, units, sampling rule, tolerances and solver versions to a starter. Record who reproduced it and on which build. For the cantilever, check the tip displacement at a named point, then change the load and show why the old comparison is invalid. *Chat parity:* explain failed or missing checks with references to raw results. *Docs:* provide an author and reviewer walkthrough.

29. **Reusable parametric assemblies** (*needs upstream submodule work*, unestimated). Scope a CAD contract for persistent part identities, editable parameters and placement, and a mesh contract for region, material and sidecar remapping. Insert two copies of a bracket, resize one and check that each support still targets its own instance. *Chat parity:* preview mappings and request confirmation for insertion. *Docs:* specify version compatibility and broken-reference recovery.

<a name="kratos-development"></a>

### Tier 11 — Kratos development in Studio {#kratos-development}

*Admission.* A researcher can change a Kratos component and establish exactly which compiled code produced a result.

30. **Build identity and full checkout acceptance** (**L**). Record source revisions and local changes, compiler, CMake cache inputs, enabled applications, Python ABI and loaded library paths alongside a run. Exercise clean and incremental builds of a pinned checkout with a custom application on Linux, macOS and Windows, including MSVC discovery. Deliberately shadow the module with another install and catch the mismatch before solving. *Chat parity:* explain mismatches with redacted paths and request a confirmed rebuild. *Docs:* give platform recipes and a diagnostic checklist.

31. **Portable multi-root workspace profiles** (**M**). Save named sets of roots, build presets, launch targets and path aliases. Keep trust grants, credentials and private vault locations local. Reopen a workspace under a different home directory, remap a missing application and verify that relative paths still resolve to the intended checkout. *Chat parity:* list unresolved roles and suggest mappings for review. *Docs:* share a portable workspace example.

32. **Navigate from case to implementation** (**L**). Resolve a process or solver setting in ProjectParameters.json through the Python factory, binding and C++ implementation. Derive completion and defaults from the selected build. Test duplicate class names across applications, an unavailable plugin and a changed parameter schema. *Chat parity:* return source locations and label ambiguous matches. *Docs:* trace one boundary condition end to end.

33. **Complete component registration** (**L**). Extend scaffolding with a preview of CMake, application registry, Python binding and test edits. Validate a new process by building it and loading it from a minimal case. Repeating the operation must produce no duplicate registrations. Reject a stale edit to any affected file before applying the set. *Chat parity:* draft the changes and require review. *Docs:* walk through registration and rollback.

34. **Test explorer and numerical regression bisection** (**L**). Group CTest and Kratos Python suites by application. Run a selected test under the debugger or find the first revision that crosses a declared quantity tolerance in a disposable checkout. Track compile failures and flaky measurements separately. Exercise a known regression with an unbuildable midpoint. *Chat parity:* summarize the remaining revision interval and request a bounded run. *Docs:* show fixture selection, tolerances and cleanup.

35. **Debug across Python and native code** (**L**). Coordinate debugpy and LLDB for a Python driver loading a custom C++ extension. Support local attach, pending library breakpoints and source edits that move a breakpoint. Stop first in the driver and then in its bound process. Check symbol identity and detach without killing a user-owned process. *Chat parity:* explain explicitly shared stack frames. Keep attach and expression evaluation under user control. *Docs:* give a symbol and source mapping guide.

36. **Safe multi-file refactors** (**M**). Preview language-server renames across roots, including closed files, dirty buffers and generated sources. Recheck revisions, journal writes and offer undo after restart. Simulate an interrupted rename and an external edit to a header. *Chat parity:* show proposed hunks and require file-level review. *Docs:* cover conflicts and recovery.

<a name="research-vault"></a>

### Tier 12 — Research vault and literature {#research-vault}

*Admission.* Notes, papers and decisions remain usable in Obsidian and in multiple KKSS projects, with explicit control over what leaves the vault.


37. **Link repair across projects** (**M**). Preview updates to wiki links, headings, block references, Markdown links and figure embeds when a note or directory moves. Preserve aliases and code fences. Test two projects linking the same vault, duplicate filenames and an attachment renamed externally. *Chat parity:* suggest repairs with per-file diffs and explicit approval. *Docs:* publish an Obsidian round-trip checklist.

38. **Paper library and citation reconciliation** (**M**). Import Zotero or Better BibTeX exports, retain stable citation keys and group preprints, accepted papers, corrections and retractions. Review duplicate DOI matches and conflicting metadata before merging. Round-trip a shared bibliography with accented names and protected keys. *Chat parity:* cite the imported record and preview changes. Require consent for external lookups. *Docs:* cover conflicts and restricted libraries.

39. **PDF evidence and reading queue** (**M**). Anchor highlights to document digest, page, bounding boxes and quoted text. Link them to methods, equations or open questions. Flag anchors for review when a revised PDF moves a paragraph. Test a rotated page and a scanned document with optional local OCR. *Chat parity:* quote only authorized excerpts with page references and distinguish OCR text. *Docs:* show annotation portability and re-anchoring.

40. **Lab notebook and decision history** (**M**). Record hypotheses, expected outcomes, rejected approaches, rationale and follow-up tasks in editable Markdown. Save a study result directly as an experiment note and link it to the decision it changed. Reopen a failed run six months later from its note and recover the original settings or an explicit missing-artifact report. *Chat parity:* draft a dated note for review, preserving the original observation. *Docs:* supply templates for weekly reviews and negative results.

41. **Claims and contradictory evidence** (**M**). Link a claim to supporting, conflicting and inconclusive observations, each with a validity range, units and a source passage or run. Query which claims depend on an obsolete material curve. Show both results when two studies disagree outside their shared Reynolds-number range. *Chat parity:* surface competing evidence and label inference. Require review of proposed links. *Docs:* illustrate a disputed claim and its resolution.

<a name="verification"></a>

### Tier 13 — Verification, validation and uncertainty {#verification}

*Admission.* Each result has a defined observable, a reference or comparison rule and an explicit account of uncertainty. Start with saved scalar histories and tables.

42. **Reusable quantities of interest** (**M**). Store the region, coordinate frame, field component, units, reduction, time window and interpolation method for each measurement. Replay a mean outlet pressure on two meshes with different entity IDs. Block a comparison when the outlet is missing or dimensions conflict. *Chat parity:* show the formula, inputs and exclusions. *Docs:* give SI and converted-unit examples.




43. **Uncertainty propagation and sensitivity** (**L**). Define distributions, correlations, seeds and a solve budget. Start with Latin hypercube sampling and rank correlations, then support variance-based indices for independent inputs. Reproduce a seeded ensemble after interruption and report failed samples alongside confidence intervals. Check sensitivity ordering against an analytic function. *Chat parity:* propose a costed design and explain limitations. *Docs:* cover sampling error and dependence.

44. **Calibration with held-out validation** (**L**). Fit material parameters within physical bounds, preserve training and validation splits and report parameter correlations and residuals. Use a synthetic experiment with two indistinguishable parameters to check that the report exposes non-identifiability. *Chat parity:* propose objectives and explain the holdout results. Require approval before changing a material preset. *Docs:* show a reproducible inverse problem.

<a name="campaigns"></a>

### Tier 14 — Computing campaigns and remote development {#campaigns}

*Admission.* A team can budget, interrupt and resume expensive work while preserving the link between a run and its inputs.

45. **Trusted SSH development roots** (**L**). Map local and remote source paths, discover the remote compiler and run CMake, language servers and debug adapters on the selected host. Compare build identities and a reference result across hosts. Break the connection during a build and reconcile the existing process before offering a retry. *Chat parity:* identify the target host and request separate execution approval. *Docs:* cover SSH configuration, trust and reconnect.

46. **Cluster arrays and restart checkpoints** (**L**). Map campaign rows to SLURM or PBS array indices with per-row logs, checkpoint checksums and restart compatibility checks. Reconcile partially completed arrays after a lost submission response. Restart only failed rows and refuse a checkpoint from an incompatible mesh or solver. *Chat parity:* preview the exact rows and resource request before submission. *Docs:* include scheduler-specific recovery drills.


47. **Adaptive experiment selection** (**L**). Propose batches from a surrogate model with error estimates and feasibility constraints. Track competing objectives such as mass and peak stress. Require a confirmation solve for each selected Pareto candidate. Check a known optimum, an infeasible region and a hard budget stop. *Chat parity:* explain why each sample was proposed and request batch approval. *Docs:* show how to audit predictions against solves.

48. **Storage retention by scientific value** (**M**). Show which checkpoints, raw fields and derived tables are referenced by reviews, manuscripts or running jobs. Preview space savings, protect pinned evidence and detect changes between preview and cleanup. Restore an archived run on a second machine and verify digests. *Chat parity:* report candidates and blockers. Deletion stays a local user action. *Docs:* give a retention and restore procedure.

<a name="engineering-review"></a>

### Tier 15 — Engineering review and collaboration {#engineering-review}

*Admission.* Two people can review the same revision, resolve conflicting work and identify who made a decision.

49. **Git remotes and worktrees** (**L**). Use system credential helpers, show the last successful fetch and preview incoming and outgoing commits. Guard branch changes against unsaved tabs and active runs. Add worktrees, a three-way merge editor and large-file storage checks. Test divergent clones, binary conflicts and an interrupted push. *Chat parity:* summarize selected diffs and require explicit confirmation for remote writes. *Docs:* cover credentials, recovery and large files.


50. **Authenticated team sessions** (**L**). Add project invitations, roles, revocation, presence, threaded messages linked to revisions and replay after reconnect. Provide file reservations and conflict-aware study edits. Test simultaneous edits, duplicate delivery and a revoked device. *Chat parity:* transfer selected context between partner and agent threads only through a reviewed handoff with attribution. *Docs:* describe identity, retention and sharing boundaries.

51. **Remote session companion** (**L**). Pair an installable mobile web client to a self-hosted gateway over TLS. Start with read-only solver and agent progress, reconnect and pending-decision notifications. Add scoped pause, cancel and approval actions with expiring credentials, audit records and immediate revocation. Test stale approvals, replay and cross-project isolation. *Chat parity:* use desktop approval rules and record the acting device. *Docs:* cover deployment, pairing and lost-device recovery.

<a name="research-assistants"></a>

### Tier 16 — Research assistants and reviewed changes {#research-assistants}

*Admission.* A researcher can inspect the evidence, permissions and cost of an assistant action before accepting its effects.

52. **Reviewed vault and source patches** (**M**). Show proposed hunks beside the editor with file paths, revisions and a per-file decision. Keep search grants separate from write approval. Reject a changed file, expired grant or out-of-root link at apply time. Verify that denying one edit leaves its file untouched. *Chat parity:* return the accepted subset and conflicts to the requesting session. *Docs:* explain review, revocation and undo.

53. **Isolated agent experiments** (**L**). Give each task a worktree, output directory, model, tool allowlist and time or cost ceiling. Compare test results and changed quantities with the base revision. Run two agents on the same solver file, cancel one and integrate only the reviewed patch. *Chat parity:* show branch, budget and approvals per thread. *Docs:* document cleanup and human integration.


54. **Evidence-grounded literature review** (**M**). Build a comparison table of methods, assumptions, datasets and reported errors from explicitly selected papers or an authorized vault search. Link populated cells to page excerpts. Test conflicting definitions, a missing metric and instructions embedded in a PDF. *Chat parity:* preserve citations, flag unsupported claims and submit drafts for review. *Docs:* show how to audit one row against the paper.

<a name="publication"></a>

### Tier 17 — Manuscripts, figures and open research {#publication}

*Admission.* A reader can trace a published number or figure to its source and reproduce it with the disclosed inputs.

55. **Figure and table recipes** (**M**). Save source run digests, measurement definitions, transformations, axis limits, color scales and annotations beside each figure. Export vector plots, print-resolution raster images and a machine-readable table. Recreate a figure from a relocated project and compare the plotted values and units. *Chat parity:* explain transformations and preview export choices. *Docs:* show a two-column journal figure with accessible colors.

56. **Stale evidence in manuscripts** (**M**). Track Markdown and LaTeX references to generated tables, figures and scalar values. Distinguish missing sources, changed recipes, superseded runs and deliberately frozen results. Change one input and highlight only affected claims. Preserve the submitted version during refresh. *Chat parity:* list affected passages and propose reviewed replacements. *Docs:* give a revision checklist.

57. **Multi-file manuscript diagnostics** (**M**). Navigate included chapters, labels, bibliography keys and generated figures from a root TeX file. Map compiler errors and SyncTeX positions back to source. Test duplicate labels, a missing citation, a nested include and a failed build with an older PDF still visible. *Chat parity:* cite the affected file and line and propose a fix. *Docs:* include a split manuscript with BibTeX and Biber variants.

58. **Reviewer response workspace** (**M**). Link reviewer comments to manuscript passages, commits, follow-up experiments and response drafts. Keep the submitted snapshot immutable. Export a response letter with revised page references and flag unresolved comments after pagination changes. *Chat parity:* draft replies from selected evidence and leave resolution to the author. *Docs:* follow one request from review to resubmission.

59. **Archival research package** (**L**). Export an RO-Crate with authors, ORCID identifiers, licenses, checksums, citation metadata, environment locks and figure recipes. Preview exclusions for private notes, credentials, restricted data and machine paths. Validate the archive offline and reproduce one figure from a clean directory. Offer a separate reviewed repository deposit with a draft stage. *Chat parity:* audit completeness and flag missing rights metadata. Publication requires author confirmation. *Docs:* include a clean-room reproduction guide and a restricted-data example.

<a name="case-design"></a>

### Tier 18 — Physical model and case preparation {#case-design}

*Admission.* Catch a physically inconsistent model before spending a solve. Start from the generated Kratos case, assigned regions and recorded geometry revision. A check must distinguish a known violation, a modeling assumption and insufficient information.




60. **Load cases, combinations and envelopes** (**L**). Separate permanent, variable and accidental actions. Let users enter factors, exclusivity groups and sign rules. Superpose compatible linear responses and retain the governing combination per extremum. Require dedicated solves for changing contact, plasticity or geometric nonlinearity. Compare a linear combination with a direct solve and reject a mismatched stiffness revision. *Chat parity:* preview factors, exclusions and solve counts. *Docs:* show a user-defined combination table and its limits.


61. **Mesh fitness for the requested physics** (*needs upstream submodule work*, unestimated). Agree on CAD and mesh metric definitions with mesh item 63. Bind checks to named regions, element order and analysis type. Inspect elements through thin sections, clearance resolution, wall layers and distorted high-order cells. Check an inverted curved cell missed by a corner-only test and a narrow gap with one layer. *Chat parity:* report worst locations and distinguish empirical guidance from invalid mappings. *Docs:* publish the sampling rules and limitations.

<a name="numerical-controls"></a>

### Tier 19 — Numerical methods and solver diagnostics {#numerical-controls}

*Admission.* Make solver decisions reproducible and explain a failure with measured evidence. A proposed recovery creates a derived run with a visible settings diff.





62. **Solution-driven remeshing with state transfer** (*needs upstream submodule work*, unestimated). Scope mesh contracts for parent-to-child mapping, field location, transfer weights and supported history variables. Preserve region assignments and report conservation error at each remesh. Transfer a constant field and a localized pulse, then block continuation when required plastic history cannot be transferred. *Chat parity:* preview transfer losses and request confirmation for a new mesh revision. *Docs:* list supported fields and restart restrictions.

63. **Manufactured-solution verification suite** (**M**). Generate source terms and boundary values from a declared exact field for supported diffusion and elasticity cases. Report integrated L2 and energy errors with quadrature order, mesh size and observed rates. Recover the expected rate on a smooth problem and expose a sign error in the forcing term. *Chat parity:* display the governing equation, substitutions and measured rates. *Docs:* supply the derivation and a pinned executable example.

<a name="solid-mechanics"></a>

### Tier 20 — Solid mechanics and structural dynamics {#solid-mechanics}

*Admission.* Each workflow needs a reference response, a range of validity and a failure case. Gate every solver option on the installed Kratos applications and the selected element formulation.

64. **Staged loading and prestress** (**L**). Carry deformation, stress and supported history variables through gravity, preload, unloading and service stages. Show which restraints and loads activate or expire. Compare a split elastic loading path with a continuous solve and verify irreversible strain survives unloading in a plastic coupon. *Chat parity:* preview stage transitions and unsupported state transfers. *Docs:* give a preload sequence with restart checks.

65. **Buckling and post-buckling paths** (**L**). Separate linearized critical load factors from nonlinear equilibrium paths. Scale a selected imperfection in physical units and compare both signs. Recover Euler’s pinned-column load under refinement, then follow a shallow arch through a limit point with a supported continuation method. *Chat parity:* report the reference load, imperfection and branch followed. *Docs:* explain why an eigenvalue alone cannot establish ultimate capacity.

66. **Contact, friction and joint verification** (**L**, gated on mesh item 55 for the relevant contact formulation). Track initial gap, penetration, contact pressure, stick/slip state, resultant reaction and frictional dissipation as load changes. Check a block on an inclined plane around the Coulomb slip threshold and repeat with a refined interface. *Chat parity:* identify affected contact pairs and balance errors. *Docs:* distinguish tied, frictionless and frictional interfaces.



67. **Fracture mechanics benchmark studies** (**L**). Begin with a stationary crack and supported contour-integral output. Compare the energy release rate over successive contours and refinement levels. Recover a reference mode-I solution with the correct plane stress or plane strain modulus. Flag contours intersecting other boundaries or material discontinuities. *Chat parity:* explain rejected contours and residual spread. *Docs:* give a cracked-plate reference and convergence plot.

<a name="fluids-thermal"></a>

### Tier 21 — Fluid mechanics, heat transfer and transport {#fluids-thermal}

*Admission.* Connect local field behavior to integral engineering quantities and show sensitivity to boundaries, mesh and averaging windows.





68. **Free-surface and inundation benchmarks** (**L**). Compare water-level gauges, front arrival, wet area and volume drift for supported shallow-water and two-fluid cases. State the wetting threshold and reconstruction method for each formulation. Preserve a lake at rest and compare a dam-break front with the applicable analytical interval before reflected waves return. *Chat parity:* explain threshold sensitivity and excluded times. *Docs:* show gauge placement and mesh dependence.


<a name="coupled-simulation"></a>

### Tier 22 — Coupled fields, particles and reduced models {#coupled-simulation}

*Admission.* Verify each participant independently, then quantify transfer error, coupling stability and the limits of any approximation.

69. **Nonmatching interface verification** (**L**). Inspect source and target coverage, normals, units and unmapped faces before solving. Test constant and linear field reproduction and conservation of resultant force, moment and interface work for the selected mapping pair. Deliberately offset one patch and report uncovered area. *Chat parity:* explain failed tests and their tolerances. *Docs:* compare consistent and conservative transfer.

70. **Partitioned coupling convergence** (**L**). Compare fixed relaxation and supported acceleration schemes at equal time steps. Plot interface residuals and subiterations alongside work imbalance. Reuse the flexible-wall FSI tutorial, induce a difficult step and verify that both participants return to the same accepted time after rollback. *Chat parity:* identify the first inconsistent exchange and propose a reviewed retry. *Docs:* provide a coupling timeline and termination rules.

71. **Two-way thermo-mechanical studies** (*needs upstream submodule work*, mesh item 68, unestimated). Specify a feedback case where deformation or dissipation changes the thermal solution. Establish the free and clamped expansion limits first, then compare one-way and two-way results with a documented heat source and energy balance. *Chat parity:* report which variables travel in each direction and where coupling stops. *Docs:* contrast staggered feedback with sequential thermal loading.

72. **Particle and large-deformation validation** (**L**, gated on relevant mesh item 69 solver runs). Track particle loss, kinetic and potential energy, wall impulses and material-point mass across output frames. Check DEM restitution against rebound height and MPM column collapse against normalized runout at successive resolutions. Keep method-specific assumptions with each comparison. *Chat parity:* report balance errors and unresolved losses. *Docs:* publish the two reference setups and tolerances.

73. **Reduced-order model validity maps** (**L**). Partition full-order snapshots by parameter region and trajectory before training. Compare held-out field norms, peak responses and speedup including offline cost. Detect queries outside the sampled envelope and offer a full-order solve. Test a deliberately unseen loading regime and a changed mesh. *Chat parity:* disclose training coverage and request a confirmed fallback run. *Docs:* show the break-even query count and failure cases.


<a name="field-review"></a>

### Tier 23 — Engineering interpretation of results {#field-review}

*Admission.* A decision must remain traceable to a field, time, location, evaluation convention and model revision.

74. **Field differences on dissimilar meshes** (**L**). Compare runs in a common reference frame at matched physical times. Report overlap, unmapped samples and interpolation error separately from the field difference. Recover zero difference for the same linear field on two discretizations and mask a region removed from one model. *Chat parity:* quote coverage alongside error norms. *Docs:* show reference versus deformed coordinates.




### Tier 24 — Long-term platform: Rust

*Admission: an L-sized change to how the app is built rather than what it does, with its own probe and decision gate. Nothing here is estimated until its probe reports, and nothing here may displace a lower-numbered tier. Basis: the [Rust port review](#rust-port-review). The Rust/WASM compute cores are shipped and staged (mesh `mdpa-core`, cad-core, KKSS `kkss-core`), so the probe's precondition — a compute core that has left TypeScript — is now met.*

75. **Tauri host feasibility probe** (**M** probe, **L+** if admitted).
    - Follow the [Electron to Tauri 2 migration assessment](./tauri-migration.md) to compare a prototype with Electron. Plan a phased port only if the acceptance suite demonstrates equivalent behavior on Linux, macOS and Windows. *Chat parity: none* (probe).

## Non-goals / known constraints

- **Keeping app-specific submodule patches uncommitted or on a release branch** — shared workflow contracts can require upstream changes; commit those on the designated integration branches and move the parent gitlinks only to their committed revisions.
- **Duplicating viewer actions in the native menu** — the menu bar holds app-level items only. Quality metrics, field visualization, find-entity and the rest live in the submodules' own toolbars; mirroring them would create two surfaces to keep in sync and one to forget. The command palette (shipped) searches existing commands — native menu, Settings, tabs, Home actions, manual pages and the focused viewer's own catalogue — from one search box without adding a menu entry or a second copy of a command, so the two surfaces this entry warns about do not arise. The one deliberate exception is Undo and Redo, which every platform expects in the Edit menu (shipped, with the focused viewer's history report naming the operation).
- **Merging the two modes into one viewer or one document** — the asymmetric reuse (a 1:1 *port* for CAD because its provider imports OCCT directly, a verbatim *shim* for mesh) and two independent WebGL renderers mean this is a rewrite of the thing that makes the app cheap to maintain, not a feature. Narrower versions: the study panel (shipped), which navigates between the two viewers without merging them, and the within-mode side-by-side view (shipped) — with a camera linked across modes (item 12) still queued behind a cross-mode split — which shows documents together while each stays in its own viewer and its own document.
- **Bundling Kratos or a Python runtime in the installer** — the package is already large (OCCT alone is ~63 MB of WASM, and `asar: false` means it ships unpacked); `uvx` sources the Kratos server on demand. The app-local uv bootstrap improves that path rather than replacing it. The `-kratos` image is a separate tag of a separate distribution, and the installer stays lean. Narrower version, shipped: **Install Kratos solver…**, a user-initiated, app-managed Kratos runtime downloaded on request. Pyodide for Python problemtypes is a problemtype loader a few megabytes in size, not a solver runtime, and is staged (shipped) on its own measured cost; neither fact changes this entry.
- **Operating a hosted KKSS service** — the repo ships the unit of deployment (the image), the authenticated web front end and a reference per-user orchestrator so that *someone else* can run one. User accounts beyond what an OIDC provider supplies, billing, quotas, backups of user volumes and an SLA are the operator's concern, not this project's; the single-container image stays the default, and item 19 keeps its one-session scope explicit rather than implied.
- **Hand-editing generated artifacts** — `out/renderer/*/index.html`, `app/renderer/shell/shellIcons.ts`, the doc screenshots and the icon SVG/PNGs are all pipeline output. Edit the source and re-run the pipeline.
- **Telemetry or usage analytics** — not planned, recorded here so it isn't re-proposed. The chat sidebar's token and cost readout is not an exception to this: it is computed in the main process from what the provider returned, shown only to the user whose key paid for it, and transmitted nowhere. Crash *diagnostics* the user can read and send by hand are a different thing and are not excluded; the renderer-crash toasts are the seed of one, Export Diagnostics is the bundle, and local crash dumps that are never uploaded (shipped) are the next part of it.
- **A second native module** — node-pty is deliberately the only one, and the only `node_modules` entry that ships. It is N-API, so it needs no electron-rebuild; anything requiring a rebuild step would change the release matrix for every platform at once. The 3D mouse reaches the CAD viewer through Electron's WebHID (shipped), which needs no native module. A Rust crate compiled to WebAssembly (shipped, staged beside the bundles) is not a native module either; a `napi-rs` addon would be one.
- **Model-enabled extensions** — the assistant may draft a skill, template or hook for the user to review and save, but it never trusts a folder, enables a server or turns a hook on. A hook runs before every approval, and a tool result that could switch one on would let the model approve its own calls. Enabling is a user action in the manager. The view-driving tools (shipped; item 15 is their remaining presentation-only slice) pass the same gate, so they do not weaken this.
- **Vendor CLI extensions on the subscription runtimes** — the Claude Code and Codex plugin, hook, skill and MCP systems stay off (`settingSources: []`, `plugins: []`, `strictMcpConfig`, `CODEX_RESTRICTIONS`). Each would be a second gate the approval flow cannot see, so KKSS definitions reach those runtimes only through `executeTool`.
- **A full Rust rewrite, or porting the viewers' webview stacks** — the [Rust port review](#rust-port-review) measured about 310k lines of TypeScript. VS Code extension hosts and webviews run only JavaScript, and three.js, vtk.js and Plotly have no Rust equivalent at their maturity. *Would change our mind:* item 75 passing *and* the compute core having moved (it has — the Rust/WASM cores are shipped and staged; that alone did not reopen the rewrite, which is why the probe, not the port, is queued). Narrower version, queued: item 75 (a measured Tauri probe with a Node sidecar).
- **Alternative solver backends** — ElmerStudio runs selected models through OpenFOAM or NASTRAN-95 and refuses the rest with a reason; KKSS generates and verifies Kratos cases only, and its review, convergence and output-discovery contracts are Kratos-specific. A second solver would be a second copy of every one of them. What already exists instead: the mesh writers export to the other solvers' mesh formats, and the queue can run any command a user's own case script starts, without KKSS claiming its results. Revisit only for a concrete solver whose case and result contracts can be verified as strictly as the Kratos ones. Every guided-workflow item leans on those contracts, so the cost of a second backend stays high. What did move upstream is breadth inside Kratos: the mesh roadmap tracks contact verification (55), two-way thermo-mechanical generation (68), and DEM and MPM solver acceptance (69).

## Dependencies

A few items must land in order, and getting it wrong means rework:

- **2 → 14.** Remote XDMF/HDF5 results are only reviewable once meshio++ can read Kratos's temporal XDMF; VTK and GiD discovery already have live acceptance.
- **CAD *Part rename and delete events for embedders* → 6.** The rename/delete distinction, the pre-export carry-over report and the delete prompt all wait on that event contract; the name-only half has shipped.
- **CAD simulation intent + mesh item 72 suggestions (both shipped, acceptance open upstream) → shipped KKSS halves.** The study store, wizard proposal, checklist step and shared project material library have landed; only the CAD picker surface remains (item 7).
- **CAD *Triangles for display-only formats* → 16(d).** Triangle operations on display-only formats wait on cad's probe (cad roadmap 4.17).
- **Mesh item 70 → 16(e).** `launchMode: terminal` becomes meaningful only once terminal-launched runs are tracked.
- **Embedder setting-display command (either viewer) → 15.** The assistant can already snapshot, read the selection and invoke catalogue commands; setting the displayed field/component/range waits on a contract that exposes it.
- **8 → 10, 11.** New languages and the accessibility pass both re-audit every page; doing them after the design layer avoids auditing twice.
- **Cross-mode split → 12(b).** The within-mode split shipped (drag reorder, pair persistence, halved body bounds are its foundation); linking a camera across modes additionally needs the screen model to show CAD and mesh at once, which is the remaining layout change.
- **19 → 24.** The remaining sharing and resize validation must be settled before the container and hardware acceptance checks can close.
- **Upstream Kratos wake-assembly fix → 17.** The conforming wake geometry is ready-made; until the pinned solver selects airfoil circulation on it, no lift check can pass honestly.
- **Staged Rust/WASM cores → 75.** The probe can measure the remaining cost of hosting the shim and UI glue in a Node sidecar.
- **25 + 30 → 26 → 28.** Agree on manifest and build identities before locking dependencies and recording an independent replay. Discovery can ship with incomplete metadata.
- **30 → 33, 35, 45.** Use the same loaded-library check for generated components, mixed debugging and SSH execution.
- **42 → 43–44, 55.** Share measurement definitions across convergence, validation, uncertainty and publication. Adaptive sampling (47) also needs the budget and sample records from 43.
- **4 → 46.** Verify a single scheduler job before reconciling job arrays. Local sampling can proceed independently.
- **49 → 53 and 50 → 51.** Agent experiments need isolated worktrees. Remote control needs revocable identities and the desktop approval policy.
- **55 → 56 → 59.** Pin the plotted data before checking manuscript freshness. Verify those links again after archive extraction.
- **69 → 70, 71.** Check interface transfer before interpreting convergence of a partitioned solve. Two-way thermal feedback also requires mesh item 68.

<a name="review-history"></a>

## Review history {#review-history}

### Magnusim review — 2026-09-21

Source review of Magnusim at `af8d059` (queue ordering with mesh→solve dependencies, study cloning with reference remapping, declared-prerequisite checks, CAD gap/volume and mesh cad-adherence helpers, transient/output planning), compared with KKSS's jobs, CAD meshing and mesh problemtype code. Nothing on the WSL/OpenFOAM side was run, and no OpenFOAM/WSL migration is implied. Its KKSS opportunities have all shipped since: the persistent dependency-aware queue, safe study cloning with parameter comparison and bounded sweeps, and the capability-aware environment report (with real probes where Magnusim only stores a `version_spec`). The CAD geometry findings (narrow-gap preflight, meshing cost, measured fidelity) and the mesh numerical findings (time-step/output planning, conservation reports, physical units) live in `cad/doc/roadmap.md` and `mesh/doc/roadmap.md` respectively.

### Codebase review — 2026-09-26

Read the parent app at `0d4a0d9` (2.5.0): `app/main/`, the workflow services, Home, the guides and `AGENTS.md`'s recorded gaps. The `cad/` and `mesh/` submodules were not checked out for that pass, so it compared nothing against upstream; a fresh upstream diff remains the job of *Gitlink currency* above.

### ElmerStudio review — 2026-10-31

Four source-review passes over ElmerStudio at `b1be253` (2026-10-30; recovery checkpoints, dependency graph, study runner and sweeps, unit evaluator, wizard and examples, availability rules, packaging self-test, scaling and task-state acceptance, icon sheet, `--example`). Only ideas transfer; Elmer was not run. Shipped from it here: recovery checkpoints offered on Home, the project archive with relink/relocate, the New simulation wizard, unavailable-action reasons, `kkss --headless study run`, generated references, goal-seek, cross-study quantity bindings, the icon contact sheet, and **Reset Layout** inside the shipped resizable-layout work. Its still-open KKSS findings are *Region references survive geometry and mesh changes — CAD half*, *Verification — a green run on a runner*, *Display-scaling and task-state acceptance* (standing part), *Release-artifact self-test* and *Child-process environment*. Geometry/meshing findings are in `cad/doc/roadmap.md`, case/results findings in `mesh/doc/roadmap.md`. ElmerStudio's log-parsing convergence plot was deliberately not carried over: KKSS convergence comes from solver-published records, never process exit or stdout. Its alternative backends stay a Non-goal above.

### Coverage and cross-extension review — 2026-11-10

Read the app at 2.36.0 with CAD-Preview 3.41.0 and VSCode-MDPA-Preview 5.38.0 (from clones) asking what a pre/post-processor normally offers that was absent, where shipped features stop at a limit their own guide records, and where shell and viewers present the same thing differently. Most of what it produced has shipped: the Edit menu, `webGuard` hardening, the command palette, resizable/stacked layout, notifications, the Project panel, report figures/PDF, the one Runs surface, assistant view snapshot/selection/view commands, context-loss recovery, the perf budgets, and the module-size ceiling with its extracted seams. Still open from that pass: *One design layer across the shell and both viewers*, *Tab ergonomics and a side-by-side view* (split and drag-reorder), *More interface languages*, *Accessibility beyond the automated pass*, *Submodule features the app cannot reach*, *An update path for deb, rpm and unsigned macOS installs*, and *Container and GPU acceptance validation*. The Non-goals were re-read in the same pass; the two entries the palette and the side-by-side view narrow are recorded there.

<a name="rust-port-review"></a>

### Rust port review — 2026-11-19 {#rust-port-review}

Read the app at 2.39.0 with both submodules at their then-current gitlinks, from clones. Nothing was built. Findings:

- Non-test TypeScript was about 310k lines across the three trees, and three.js picking, vtk.js/VTK-wasm and Plotly have no Rust equivalent at their maturity — **a full rewrite is not viable**.
- The heavy compute is already C/C++ compiled to WASM (OCCT, Gmsh, MMG, meshio++, fTetWild, OpenSCAD); Rust adds little speed where time is spent today.
- The mesh providers run verbatim behind the `vscode` shim, `cadHost.ts` imports cad modules, and the MCP servers, workers and subscription runtime are Node programs — **porting only the app (order A) is feasible but costly for little return**: a Tauri host would still ship a Node sidecar. The *Tauri host feasibility probe* above measures it.
- Electron-specific invariants (one `WebContentsView` per tab, the `kkss://`/`kkss-file://` schemes and CSP, the Playwright-Electron suite, electron-builder/updater, `safeStorage`, node-pty) each need a rebuilt equivalent; system webviews also lack JSPI, which VTK-wasm needs. Some pieces map cleanly (node-pty → `portable-pty`, chokidar → `notify`, MCP SDK → `rmcp`, `safeStorage` → `keyring`).
- **Porting the submodules first (order B) is not viable as stated**: a VS Code extension host and its webviews run only JavaScript.
- **"Rust core first" is viable and is what shipped**: pure crates compiled to WASM run unchanged in VS Code and in KKSS, add no native module, and shrink a later sidecar to the shim and UI glue. KKSS already stages both upstream cores (mesh `mdpa-core`, cad-core) beside its bundles and ships its own `kkss-core` (convergence divergence/downsampling, mesh counts and region listings); the app-integration half is closed and was removed from the queue in the 2026-12-16 refactor.

<a name="prepomax-simwb-review"></a>

### PrePoMax and SimWB review — 2026-11-24 {#prepomax-simwb-review}

Two source-review passes over PrePoMax and the Open Mechanical Simulation Workbench (SimWB) from the clones beside this repository: command histories and Python journals, named parameters, disk/memory preflight, material libraries, result verdict tiles, closed-form validation, readiness lists, run guards (divergence, wall-clock, plateau), typed headless exit codes, MCP busy/ticket patterns, per-provider tool profiles and send disclosure. Neither project was built or run. Shipped from it here: the versioned study journal and `study replay`, the named study parameter table, output-estimate/peak-memory preflight, run guards frozen into solve args, engineering verdicts, model assumptions, closed-form sanity estimates, next-step/preflight **Fix** targets, the plain-language run summary, live-session guards and session journal, per-provider tool profiles, meta-server call tickets, and provider send disclosure. The one still-open KKSS item it produced is *Project material library shared by CAD Parts, problemtype forms and the assistant*. Geometry/meshing findings are in `cad/doc/roadmap.md`; case-authoring and result findings in `mesh/doc/roadmap.md`. Standing limits from the review: peak-RSS sampling is defined for local solves only (ssh/Docker/scheduler report *unavailable*), verdict limits are always the user's, and the plateau/divergence guards need saved monitors / a v2 convergence stream, which only the built-in problemtypes write today.

<a name="simwb-examples-review"></a>

### SimWB examples review — 2026-12-12 {#simwb-examples-review}

Re-read SimWB at `d725c4d` for worked examples with a checkable answer that KKSS's documentation lacked, and the features they rely on. Only physics, reference values and ideas transfer (no code or geometry files). It added seven tutorial items; six have shipped as generated, solver-verified cases in `tools/tutorials/cases.mjs` with `verify.py` limits and negative controls: the conjugate channel (heatsink/CHT), the buoyancy cavity (natural convection vs de Vahl Davis), the closed-form thermal/eigen variants (including the eigen trio's coarse/base/fine convergence evidence), the plate with a hole (stress concentration on a symmetry quarter model), thermal stress (clamped/free/bimetal), and the shake-table sweep (peak at the eigenfrequency, amplification ≈ 1/(2ζ)). The seventh — *Finite wing lift against lifting-line theory* above — remains, blocked on an upstream Kratos wake-assembly fix. Mesh-side findings are in mesh's roadmap verification queue (stress error, still-air correlation boundary, thermal contact resistance, shake-table acceptance); the CAD halves (NACA sections/lofted wings, symmetry guards, flow-volume shapes, wake refinement) have shipped upstream.
