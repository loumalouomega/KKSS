# Getting Started

KKSS (Keep Kratos Simple Stupid) is a desktop application for preparing and inspecting [Kratos Multiphysics](https://github.com/KratosMultiphysics/Kratos) simulation models. It bundles two proven viewers — the [CAD-Preview](https://github.com/loumalouomega/CAD-Preview) and [VSCode-MDPA-Preview](https://github.com/loumalouomega/VSCode-MDPA-Preview) VS Code extensions — into one window with a mode toggle.

## Installation

Grab the installer for your platform and architecture from the [download page](/download) (built for every release tag by CI):

| Platform | Architectures | Artifact |
| --- | --- | --- |
| Linux | x86-64, ARM 64 | `.AppImage` (portable), `.deb` or `.rpm` |
| Windows | x86-64, ARM 64 | NSIS `.exe` installer |
| macOS | Apple Silicon (ARM 64) | `.dmg` / `.zip` |

::: tip macOS Gatekeeper
Release builds are currently unsigned. On macOS, right-click the app and choose **Open** the first time to bypass Gatekeeper. A signed/notarized macOS release will remove that first-launch step when Apple credentials are enabled in release CI.
:::

## The home screen

KKSS opens on a main menu with one button per task — **Pre-Processing**, **Post-Processing**, and **Help**. Pick a mode to enter it; the **Home** button in the toolbar (or `Ctrl+0` / **View ▸ Home**) brings the menu back at any time without losing what's loaded in either mode.

Below the buttons, **Recent files** lists what you opened last — CAD models and meshes together, newest first. Clicking one reopens it in the mode it belongs to, so a `.stp` goes to Pre-Processing and an `.mdpa` to Post-Processing without you choosing. Files that have moved or been deleted drop off the list by themselves, and **Clear** forgets all of them. The same list is in **File ▸ Open Recent** (ten entries there, five here).

![The home screen](/screenshots/home-screen.png)

## The two modes

The underline in the top toolbar marks the active mode. Focus the mode switch and use the left and right arrow keys to change modes. On smaller screens or when a progress message needs space, some buttons show only their icons. Hover for the command name or use Tab to reach the same controls.

![The shell toolbar with Pre-Processing selected, Open highlighted and panel controls grouped together](/screenshots/shell-toolbar.png)

- **🔷 Pre-Processing** — CAD geometry and model preparation ([details](/guide/cad-mode)). Opens STEP, IGES, BREP, STL, OBJ, PLY, glTF, and OpenSCAD `.csg`/`.scad` (a `.scad` needs a local `openscad` binary), plus the meshio++ bridge formats including Kratos CAD JSON (`.cad.json`) and libMesh (`.xda`/`.xdr`). **File ▸ New Blank Model…** starts an empty one instead; a clean closed mesh skin can even be turned back into exact geometry with the Mesh Health panel's **Fit to CAD…** ([walkthrough](/guide/tutorial-mesh-to-cad)).
- **🔶 Post-Processing** — mesh inspection, modification, and result visualization ([details](/guide/mesh-mode)). Opens MDPA, VTK (legacy + XML), STL, OBJ, PLY, and 80 extended readable formats via meshio++ (Gmsh, Abaqus, Nastran, UNV, Medit (both `.mesh` and binary `.meshb`), Netgen, SU2, XDMF, Exodus, CGNS, MED, EnSight Gold, Triangle, plus STEP/IGES solid surfaces and glTF/GLB scenes, …). Result fields render as combinable contour/isosurface/quiver/deformed-shape modes, and an **Advanced** toolbar menu holds mesh-size and curvature/flow analysis, sphere glyphs for particle meshes, face normals for spotting inverted elements, and boundary-skin export.

Both mode views stay alive when you switch: the loaded file, the camera, and your undo history are all preserved. The two viewers share one layout — a document chip in the menubar, an icon-headed sidebar with a collapsed **Advanced** group, a floating toolbar and dock, and a status bar — described in [Pre-Processing](/guide/cad-mode#reading-the-window-at-a-glance) and [Post-Processing](/guide/mesh-mode#reading-the-window-at-a-glance). The app's own toolbar, home screen, chat and jobs panels use the same look, and the **Terminal**, **Chat**, **Study** and **Jobs** buttons show as pressed while their panel is open.

In Post-Processing, **File ▸ Import Mesh…** adds several files to the active model in one undoable operation without welding. **File ▸ Export Mesh As** groups the writable formats; **Export…** retains its `Ctrl+E` shortcut. Choose **Show report**, or **Advanced ▸ Export report…**, to inspect export fidelity and provenance. **Advanced ▸ Streamlines…** offers worker-backed tracing and tube styling, while **Flow balance… ▸ All steps** scans a timeline and exports CSV. See [Post-Processing](/guide/mesh-mode) for field units, pressure conversion and Fluid time-stepping validation.

For a complete first simulation, follow the [geometry-to-results tutorials](/guide/tutorial-geometry-to-results): the eleven worked cases start with CAD geometry, run through the Problemtype sidebar and check actual solver results. The two-fluid dam break needs a one-file alias for the stock Kratos solver wrapper, which its page explains.

### Scientific plotting

Click **Plots** in a mesh tab to compare point histories, analyze regional quantities and follow spatial profiles as you scrub results. Dock beside/below, resize or collapse without losing curves. **File → Scientific Plot Builder…** opens a separate workspace for CSV/TSV or saved recipes, even without a mesh. Both offer twelve chart families, numerical analysis, recipes and CSV/PNG/SVG exports with provenance. After rerunning the [obstacle-flow tutorial](tutorial-fluid) for its timeline, try a pressure history from it, or see the [plotting guide](scientific-plots). Missing units/time remain explicit; filenames are not timestamps.

### The project folder

**File ▸ Open Folder…** sets a project folder — the one place KKSS treats as "where you are working". It is remembered across launches, shown in the toolbar (hover for the full path, click to change) and on the home screen, and it seeds:

- the **terminal**'s working directory,
- the starting folder of **every file dialog** — Open, Save As, exports, the text editor,
- the **AI assistant**'s context, so it knows where to put files it creates,
- **project-local problemtypes**: a `.kratos/problemtypes/*.js` file inside the folder shows up in the Post-Processing Problemtype list alongside the built-ins. This only happens for a folder you chose explicitly — opening a mesh that merely sits next to one never runs it.

It is a **default, not a restriction**. Nothing is refused for living outside it: you can open, save and export anywhere as always, and the MCP tools are not sandboxed to it. Until you set one, KKSS infers the folder from the document you are working on — exactly what it did before — so everything works with no setup.

**File ▸ Clear Project Root** goes back to that inferred behavior. Note the terminal reads its directory once, when its shell starts, so changing the folder applies to the *next* shell rather than the one already running.

A folder kept in sync by a desktop client — `~/Google Drive`, `~/Dropbox`, a OneDrive folder — is a perfectly good project folder, and always has been: to KKSS it is an ordinary directory. Every sidecar KKSS writes beside your model now lands through a temp file that is renamed into place, so a sync daemon can never pick up a half-written one or raise a spurious "conflicted copy". The only visible trace is a `.tmp` file that exists for a few milliseconds during each save.

### Project Hub, Git and Team

Choose **File ▸ Open Folder…**, then open **Project** in the toolbar. **Files** keeps the document tree and its study actions. The right edge has shortcuts for Files, Hub, Git, Team, Session, AI assistant and Terminal. Hover over an icon to see its name.

![Project Hub with a channel flow simulation and three starter projects](/screenshots/project-hub.png)

**Hub** expands over the viewer. Choose **Create project** for a complete cantilever, heat or channel flow study. Pick a parent outside the project, then open the new folder. The [Project Hub and team setup guide](./project-hub.md) walks through connecting two people, reviewing and restoring full simulation snapshots, Git tracking and drafting a review. The assistant can also list starters with `app__hub_list` and create a child folder with `app__hub_install`.

**Packages** provides individual parts and meshes. Press **/** to search, select a package card and choose a thumbnail to change the view. **Add to project** creates a local copy. Return to **Files** with **Esc** or the folder icon. The flanged pipe reducer, pulley, splined shaft and flanged bushing are simplified STL examples. Their coordinate values assume millimetres. STL carries no unit metadata. Verify dimensions and tooth geometry before engineering use.

The mesh packages create a unit square of triangles or quadrilaterals, or a unit cube of hexahedra. Choose 1–24 divisions per axis and select **Add to project**. For example, four divisions on the triangle plate give 25 nodes and 32 triangles. Open the new MDPA in **Files**. Left and Right are node groups at x = 0 and x = 1. Set up physics, materials and boundary conditions before solving. The filename records the generator version and divisions. Choosing the same output again fails safely.

**Git** requires Git on your PATH and a configured commit identity. Save edits first. Only open Git in a trusted folder because local Git settings, filters and hooks may run programs. Open the repository root, or initialize one there. Review the staged and unstaged groups, use **Diff** on tracked changes, then **Stage** individual files and **Commit staged changes**. The commit includes the whole index, including anything staged in a terminal. Exclude credentials and bulky results with a project-specific `.gitignore`. **Create and switch** starts a branch from the current commit. Use **Refresh Git** after outside changes. For remote collaboration, use separate clones, push and fetch through the terminal and review changes before merging. Close affected documents before changing their contents outside KKSS.

**Session** shows the current assistant provider, model, activity, MCP connections and local resource use. It shows the last observed Git branch after opening Git. Context occupancy uses the last request, and the cache percentage uses cumulative cached reads divided by all input tokens. Usage and estimated cost appear only when available; the panel also lists turns, last and median turn latency, cumulative tool time, every provider/model used in the conversation, and the latest provider-reported rate-limit quota windows or *unavailable (provider did not report)* when the provider sent none. Choose the speech bubble to open the existing assistant and its conversation and model controls.

**Team** works with a dedicated folder on a network drive or a synced folder that everyone can read and write, outside the project. Each participant selects their own local path to the same folder and enters a display name. Open **Chat** as well to stack the assistant and the team conversation in a tall window. A short window shows one panel at a time. The team view checks for messages every three seconds while selected and displays the newest 60 by sender clock. Sync delays and clock differences can change the order. **Leave room** disconnects locally. Changing projects or quitting also disconnects.

Anyone with folder access can read, alter or delete messages and packages and can claim any display name. Messages remain as plain JSON files until removed from storage. Use a separate, access-controlled folder per team. KKSS does not forward these messages to the assistant. Other file tools and programs may have access under your operating system permissions.

**Share a model** by joining Team, opening **Hub**, setting a three-part version and choosing **Publish to team**. The native picker copies one saved MDPA, STEP or STL file up to 32 MiB to that folder. Sidecars, studies and dependencies stay local. Partners choose **Refresh library** and **Add to project** to copy a revision. The library lists the first 100 package names alphabetically. Compare the SHA-256 digest (hover for the full value) with the author's value over a trusted channel. It verifies bytes, not authorship. Local copies keep the version and full digest. Publishing a revision leaves existing copies untouched.

### Guided simulation work

Home's **Check environment** action probes the configured Python interpreter used for manual runs and the assistant's uv-managed tool runtime separately. It checks the selected built-in problemtype's Kratos application imports, available CPU and memory, and whether the current run directory exists and is writable. The report includes each resolved executable and version and does not install packages. A failed manual check disables the mesh Problemtype Run action and guided queue launches while geometry browsing stays available; the action checks again before starting. A thread recommendation appears only when the manual runner exposes verified thread control. MPI is reported available only when the probe finds a launcher (`mpirun`, `mpiexec` or `srun`) and an MPI-enabled Kratos build (`KratosMultiphysics.mpi`, `TrilinosApplication`, `MetisApplication` import); otherwise the report says why. When available, set **Settings ▸ Kratos ▸ MPI Ranks** above 0 and a queue preview freezes `ranks × threads per rank` (Solver Threads then means threads per rank, Auto = 1) and launches the solve on that many ranks of one node, locally or on the ssh host. The run reads *uncertain*, never succeeded, if fewer ranks started than requested or one died under a live launcher. Multi-node launches are not supported. If the assistant runtime is missing, Home offers its existing retry and uv setup actions; interpreter changes remain in Settings ▸ Kratos. While the manual runtime is unavailable on this machine, Home also offers **Install Kratos solver…**: after you confirm, KKSS uses `uv` to build a private Python 3.12 environment in `<user data>/runtimes/kratos-<version>` from the same pinned requirements the `-kratos` Docker image installs, imports every application the report checks, and only then sets **Settings ▸ Kratos ▸ Python Interpreter** (it asks first when that setting already holds another interpreter). Nothing on your PATH or in your shell profile changes, no administrator rights are used, a failed or cancelled install removes what it made and leaves the setting alone, and a verified runtime is reused, never upgraded. On x86-64 Linux every package is verified against the pinned hashes; on other platforms the same versions are installed without hash verification, and the install has been exercised on Linux only. It needs `uv` (use **Install uv for KKSS** first) and a network connection. The assistant cannot start it. While **Settings ▸ Remote ▸ Kratos host** is set, the report describes that ssh host instead (“Checked on ssh host …”): its Python, Kratos applications, thread control, CPU count and the writable `kkss-runs` directory, because guided solves run there; the assistant-runtime line then reads as unused.

With an explicit project folder, **New study** records a geometry reference and its content revision in `.kkss/project.json`. Project-contained paths follow the folder when it moves; external paths remain explicit references. Home shows geometry, mesh, case, run and result readiness, can open an available geometry, mesh/case setup, and result in their existing viewers, and can duplicate study settings. Geometry stays external by default; **Copy geometry in project** creates a project-local copy, while **Relink geometry** explicitly repairs a missing or changed source. After exporting a mesh, **Attach mesh** records its revision and imports the adjacent case setup when one exists. Home opens one inline form at a time. **Cancel** or Escape dismisses it without applying changes; validation and service errors keep your entries available to correct and retry. Mesh reuse is an explicit choice, and quantity fields use selectors for location, component and reduction.

![Inline quantity evaluation form](/screenshots/home-workflow-form.png)

![Revision-bound mesh refinement assumptions](/screenshots/home-refinement-form.png)

**Plan run** previews isolated mesh, case-generation and solve tasks under `.kkss/runs/<id>/`. **Plan sweep** expands one case-setting path and up to 50 values into fresh variant studies and run destinations. A plan preview can hold its dependents when a solve's solver-published monitor reads diverged ("hold on non-convergence", offered on the plan and sweep forms): a monitor that reads unavailable — a linear solve, an unsupported criterion, a truncated file — never holds, and a run that ended uncertain already holds its dependents. A held chain names the run, the step and the criterion; resume re-checks the verdict, so cancel the held tasks or approve a new plan. A plan preview can also carry run guards (assistant and headless plans only): a wall-clock limit, a divergence watchdog over the versioned convergence stream, and a plateau stop over saved monitors — an active solve is stopped through the cooperative-stop path when one fires, review reads *stopped by guard*, and dependents hold instead of blocking. A guard without its data source never fires, and the preview says so before anything runs. A parameter sweep can also **warm-start**: with mesh reuse on a restart-capable problemtype, every row saves restart files and each following row loads the previous row's latest restart at generation time, chained by queue dependencies so a failed predecessor holds the chain (the plan preview's *Warm-start* choice, or `warmStart: true` on `app__queue_parameter_sweep_preview`). An **adaptive-refinement loop** is previewed from Home's **Plan adaptive refinement** form or from the assistant (`app__queue_adaptive_preview`, ask-first like other writes): up to ten cycles of solve → adapt → generate → solve, each later cycle a fresh study whose mesh is adapted from the predecessor run's result on a named Nodal field between size bounds (with an optional target or maximum element count); a failed or uncertain cycle, an exceeded element budget, an adapted mesh that lost a region the case references, or a named stop quantity whose change between cycles falls within the approved tolerance stops the loop before the next solve, and the run review names the adaptation (or the stop) on each cycle. Every preview also states an output estimate (frames from the case's output interval and time span, times one frame's measured size) against the free space in the project folder: a warning above half, a refusal above nine tenths, or *unavailable* with the reason; a sweep is estimated across all its rows. Run reviews record the solver process tree's measured peak memory for local solves. Choose **Persist paused plan** after reviewing the preview, then **Start plan** to launch it. Cancelling the start step leaves the persisted queue paused. Resume is bound to the concrete plan revision, and the queue reconciles recorded CAD mesh-export and solver request identities after restart. Home can resume one waiting variant row while holding other rows, or preview a failed row retry with fresh study and run identities. Comparisons label mesh-sensitivity and solver-parameter studies separately using recorded mesh revisions and settings. Set **Refinement metadata** on each run to record revision-bound characteristic size, unit, dimension, sizing method and sizing-definition justification. Adaptive meshes require an explicit characteristic size. Richardson extrapolation and GCI are shown only for at least three compatible finite quantities in a confirmed asymptotic range; the report includes refinement ratios, assumptions, diagnostics and missing values. Four or more levels also compare consecutive observed orders against a visible 10% heuristic. A terminal run can be imported as an immutable input snapshot; large results remain revision-checked links. **Review run** and **Export review** report generated-input revisions, MDPA counts, the existing mesh-quality diagnostics and versioned structural, fluid, thermal, potential-flow and shallow-water solve-step outcomes, thread provenance, configured VTK/XDMF/HDF5/GiD outputs, mesh counts and result companions in offline JSON/HTML. The assistant's exports (`app__run_review_export`, `app__variants_compare_export`) also accept `format: "pdf"`, rendering the same HTML to a PDF page through a hidden, script-disabled window — the three files are written together and cannot disagree. A study can also carry a saved report definition (`app__study_report_definition_set`: mesh result views and CAD views with labels and intended fields); exports with `figures: true` then embed those figures, each captioned with its source file, content revision and rendered frame — a figure whose renderer is unavailable on the machine appears as a named gap with its reason instead. **Evaluate quantity** lets you select a result field, location, component, region, time step, reduction and unit; the result record keeps the exact source artifact revision. Units must be declared explicitly. Leave the optional time step blank for an ordinary single-result file; use an index for an extended-format time series. Leave the result path blank to use the recorded artifact. If that result later changes, its saved value is shown as stale and omitted. Variant comparison pairs matching definitions only when their units agree; missing values stay missing. The five built-in solver monitors record solver-published step outcomes; criteria that do not publish numerical convergence, interrupted runs and truncated monitor files remain explicitly unavailable. Process success alone never proves convergence. Run reviews include the upstream preparation report, generated input hashes and runtime identity when available. Every run review also lists its **model assumptions**: derived from the recorded case settings (static or transient analysis, material law, turbulence model, compressibility) plus any you record on the study with `app__study_assumptions_set` — what the problemtype cannot know, such as contact neglected. Recording an assumption changes no solve and stales nothing. A study can also carry **engineering limits** (`app__study_limits_set`: a maximum, minimum, band or balance over a saved quantity's field, component, region and unit, with the amber-zone margin, or a conservation balance summing signed saved-quantity and case-setting terms); every run review then shows a **Verdicts** row per limit — pass, marginal (within the margin of the limit), fail, or *not assessed* with the reason when no matching saved quantity exists or its unit differs. A verdict compares a saved number with your own limit; it is never a claim that a design is safe, and no default allowable is assumed. Conservation balances, their sign convention, normalization and near-zero handling are described under **Conservation balances in review** below. The assistant has the same environment, study, queue, review, quantity and variant tools under the normal transcript approval policy; preview never launches work. With an explicit project folder set, the **Project** panel (shell button, or **View ▸ Toggle Project Panel**, Ctrl+Shift+E) shows the same filtered tree — openable documents with their sidecars folded beneath them, nested by folder, and the project's studies with their runs grouped: **Open** shows a document in its owning mode, **Reveal** finds it in the file manager, and — while a study is selected — **Attach** puts a mesh document on that study as its mesh (`app__study_attach_mesh`) or a CAD document as its source (`app__study_relink_source`, which stales the old mesh and runs); **Rename** edits a document's name inline (its sidecars move with it, the same extension is kept, and study references follow the new path; a document open in a tab refuses), and **Delete** asks inline first — showing any study that references the document — then moves it and its sidecars to the trash where the system provides one. The list also refreshes itself when files change in the folder from outside the app (debounced; manual refresh stays available). `app__project_tree` gives the assistant the same list, so paths are discovered rather than guessed. When a study's mesh carries CAD simulation intent — Part materials and roles from the handoff manifest — the study store keeps that intent revision-bound: the **Next steps** checklist gains a **CAD intent** step counting the suggestions not yet applied in Post-Processing, a later CAD change to a Part's role or material stales the case with the Part named, and the run review flags any Part whose applied material disagrees with the CAD pick. The same tree lists the project material library (`.kratos/materials/*.json` under the explicit project root) with **Export** per preset and an **Import** button in the panel header. `app__materials_list` gives the assistant the same catalog — built-ins plus the project library, each row with its source.

**Inspect a limit over time.** Use **Evaluate quantity** at two or more distinct times in the same result, keeping the field, component, region, location, reduction and unit fixed. Open **Review run** for a study with a maximum or minimum limit. If a selector matches different units, specify the unit on the limit. A chart appears only for one unambiguous series.

![Five saved stress samples with a 250 MPa maximum and the worst margin selected](/screenshots/limit-history.png)

Squares mark violations and the ring marks the selected sample. Use the slider or its arrow keys to step through saved values. **First violation** selects the earliest recorded value outside the limit. **Worst margin** selects the least clearance, with a negative value indicating a violation. In this example the first violation is 265 MPa at t=0.1 and the worst is 290 MPa at t=0.15. Missing samples are omitted. The chart cannot establish the exact crossing time between samples.

For a supported result with an in-file timeline, select a sample and choose **Show frame**. KKSS opens the reviewed result or reuses its clean mesh tab and requests the frame at that exact time. For example, the selected 60 K sample below opens the second frame at t=1. Return to Home to choose another sample. The slider alone leaves the viewer untouched.

![Temperature limit with Show frame available at t=1](/screenshots/limit-frame.png)

If there is no exact match, KKSS reports the neighboring times. It refuses duplicate times and changed results. The Field panel opens in Contour mode with the saved variable, location and component. For example, a Y velocity sample selects Y even when the previous view showed magnitude. The contour shows values across the mesh. The chart still reports the saved reduction over the selected region.

![Field panel showing the nodal velocity contour with Y selected](/screenshots/limit-contour.png)

**Conservation balances in review.** A `conservation` limit (`app__study_limits_set`) checks a balance over 2–12 explicitly signed terms, each with a label, an optional `origin`, an optional `coefficient` multiplier, and a source: a saved quantity (`field`, `component`, optional `region` and `unit`; the latest matching time is used) or a numeric dotted `caseSettings` path from the run (`path` and the declared `unit`). Every term must carry the same unit; mixed or undeclared units, a missing term, a null saved quantity or a non-numeric setting make the verdict *not assessed* naming what is missing rather than substituting zero. The verdict returns `residual` = Σ sign × coefficient × value, each term with its resolved value, origin and contribution, and the `signConvention` you supplied. Choose the normalization: `maxAbsTerm` (default, the largest absolute term contribution), `sumAbsTerms` or `fixed` with a positive `reference`. Pass is imbalance ≤ `tolerancePercent` (default 5%), marginal is within 1.5× that tolerance and fail is above it. If the reference is at or below `nearZeroReference` (default `1e-12`), relative imbalance is undefined and the verdict is *not assessed* — it never divides by zero; supply `absoluteTolerance` to check the absolute residual instead (same pass/marginal/fail zones, `imbalancePercent` stays null).

*Worked transient control volume.* Save inlet and outlet mass flows and the fluid's storage term as quantities in `kg/s` on the same run, and check `inlet − outlet − accumulation = 0` with `signConvention: "positive inflow; accumulation is the rate of mass stored in the control volume"`:

| Term | Sign | Source | Recorded value (kg/s) | Contribution |
| --- | --- | --- | --- | --- |
| inlet | +1 | saved `FLUX/scalar` on `Inlet` | 10 | +10 |
| outlet | −1 | saved `FLUX/scalar` on `Outlet` | 7 | −7 |
| accumulation | −1 | saved `ACCUMULATION/scalar` on `Fluid` | 2.5 | −2.5 |

Residual = 0.5 kg/s. With `normalization: "sumAbsTerms"` the reference is 19.5 kg/s, so the imbalance is 2.56%: pass at a 5% tolerance, marginal up to 7.5%, fail above that. If `Outlet` has no saved value or one is null, the verdict is *not assessed* and names the missing term instead of treating it as zero. If all terms are zero, the reference is near zero: the verdict asks for `absoluteTolerance` rather than dividing by zero.

Set **Settings → Kratos → Solver threads** to a positive OpenMP allocation, or leave **Auto** (`0`) to reserve one available CPU for the rest of the desktop. The preview shows and freezes the concrete allocation. KKSS can run one solve alongside one mesh or case-preparation task only when both verified reservations fit the available CPU budget; an interrupted or legacy task with unknown usage holds the budget until reconciled.

**Home actions and their assistant tools.** Every Home action has an `app__*` tool, so you can do the same from the chat, and both share the one study store and queue. The assistant asks first for anything that writes, like any other write tool.

| Home action | Does | Assistant tool |
| --- | --- | --- |
| **Check environment** | Probes the manual Python and the assistant's uv runtime, separately | `app__check_simulation_environment` |
| **New study**, **Duplicate** | Records a geometry reference; copies a study's settings | `app__study_create`, `app__study_duplicate` |
| **Relink geometry**, **Copy geometry in project** | Repairs a missing or changed source; makes a project-local copy (mesh, handoff and run-artifact files are relocated only through Import Project Archive… or `app__study_relink_reference`, and only to identical bytes) | `app__study_relink_source`, `app__study_copy_source_into_project` |
| **Attach mesh**, **Set case snapshot** | Records an exported mesh's revision and adjacent case setup; sets the case state or meshing options (a meshing change makes the attached mesh stale) | `app__study_attach_mesh`, `app__study_set_settings` |
| **Open geometry / mesh / case / results** | Opens the stage in its existing viewer | `app__study_open` |
| **Plan run**, **Plan sweep** | Previews isolated tasks; expands one or several setting paths (all combinations, paired lists, Latin Hypercube, or Sobol space-filling sampling, up to 50 rows) into variants; a sweep can warm-start each row from the previous row's latest restart files | `app__queue_plan_preview`, `app__queue_parameter_sweep_preview` |
| **Parameters** | Names numbers or expressions over earlier parameters, each bound to dotted case-settings/meshing paths or CAD document variables; previews old → new per target and applies as one revision-bound edit. CAD variables are never written to the model — a plan with them re-meshes from a private copy. A sweep or goal-seek takes a parameter name where a setting path goes. | `app__study_parameters`, `app__study_parameters_set` |
| **Plan geometry sweep** | Sweeps CAD document variables (the model must already define them; up to four, as all combinations or paired lists, 50 rows maximum — the expansion is shown before anything is persisted). Each row copies the model into its own run directory, sets the variable on the copy, then meshes, generates and solves; your model and its sidecars are never edited. A row whose new mesh no longer has a region the case references (matched by name only) stops before its solve. Nothing is written until you persist the paused plan. | `app__queue_geometry_sweep_preview` |
| **Plan adaptive refinement** | Previews up to ten solve → adapt cycles: each later cycle is a fresh study whose mesh is adapted from the predecessor run's result on a named field between size bounds (optional target/maximum element counts, error-indicator or Hessian driver). The loop stops before the next solve on a failed or uncertain cycle, an exceeded element budget, a lost case-referenced region, or a stop quantity whose change between cycles falls within the approved tolerance. Nothing is written until you persist the paused plan. | `app__queue_adaptive_preview` |
| **Persist paused plan** → **Start plan** | Stores the previewed plan paused, then starts it | `app__queue_enqueue`, `app__queue_resume` |
| **Pause queue**, **Resume queue**, **Cancel task** | Holds the queue, restarts it, or cancels the selected task | `app__queue_pause`, `app__queue_resume`, `app__queue_cancel` |
| **Run output** | Shows a bounded 100 kB display-only tail of `stdout.log` (polled every 2 s while visible; remote solves read incrementally by byte offset over SSH), the latest versioned convergence record (`step N, residual R`), and live solver process-tree CPU time and RSS; active queue tasks also appear in the bottom panel's **Progress** tab with cancel support | `app__queue_inspect` (`tail: true`) |
| **Resume row**, **Retry row** | Starts one waiting variant row; previews a fresh-identity retry for a failed row | `app__queue_resume_row`, `app__queue_retry_variant_preview` |
| **Continue row** | Continues a run that ended and wrote restart files (structural, fluid and convection-diffusion cases): previews a plan over a **new study** whose solve starts from that run's restart label. Refused with the reason when the source wrote no restart files or its mesh differs from the study's current one; the mesh generator re-checks the source (mesh hash, run receipt, restart files) at generation time. The continued run's review and quantity evaluations name the predecessor and cover only the steps after the restart. The source must have been run with **Save restart files** on. | `app__queue_plan_preview` (`continueFrom`) |
| **Import latest run** | Imports a terminal run as an immutable input snapshot | `app__study_import_run` |
| **Review run**, **Export review** | Offline review of a run; JSON/HTML export. Findings are listed under the review, and each one that points at something to open has a **Show** action — mesh findings open the attached mesh, setup and run-output findings open the case, convergence and quantity findings open the run's results (a preflight finding in the Post-Processing sidebar is already clickable there). In chat, `/explain-run` expands the built-in **Explain this run** prompt template using `app__run_summary`. | `app__run_review`, `app__run_summary`, `app__run_review_export` |
| **Compare runs** | Facts-only report for two runs of one study | `app__run_compare` |
| **Quantity across runs** | One saved monitor evaluated once per run of the study: value, frame time and the case settings that differ between runs as columns; a run that cannot be evaluated carries its reason instead of a value | `app__run_quantity_table` |
| **Region references**, **Rename region** | Lists the SubModelPart regions the study's case settings point at and whether the attached MDPA mesh still has each (a re-attach reports this too); **Rename region** previews, then moves those references on confirmation. Matching is **by name only** — a lost region may be a rename or a deletion, and KKSS never guesses. Other mesh formats are not compared. | `app__study_region_references`, `app__study_region_rename` |
| **Compare variants**, **Export comparison** | Parent/variant comparison; offline export. For a sweep it tabulates the swept parameters against each compatible saved quantity (a parameter or value a row lacks stays *missing*, never zero), plots numeric sweeps, and includes normalized main-effect sensitivity and 1D/2D quadratic response-surface interpolations when enough valued runs exist. | `app__variants_compare`, `app__variants_compare_export`, `app__variants_sensitivity` |
| **Compare a modelling choice** | Queues a two-row sweep over one declared model-form choice (current value vs one alternative: linearity, element formulation, fluid strategy/element, turbulence model, incompressible/compressible) on the reused mesh; afterwards **Compare variants** tables the saved quantities with diverged rows marked | `app__queue_parameter_sweep_preview` (two values) |
| **Evaluate quantity**, **Refinement metadata** | Saves a revision-bound quantity; records the sizing assumptions of a run | `app__run_quantity_evaluate`, `app__run_refinement_set` |
| **Rebuild stale** | Previews only what is out of date (mesh export, case generation, solve); if only saved quantities are stale, offers to replay the previous run's definitions on the selected run | `app__queue_plan_preview` (`staleOnly`), `app__run_quantity_reevaluate` |
| **Goal seek** | Finds a case-parameter value that brings a saved quantity to a target: gathers the solved iterates of the study group, asks for the next value, and opens the usual one-value sweep confirmation (never starts a run by itself) | `app__goal_seek_iterates`, `app__goal_seek_next` |
| **New simulation** | Wizard: physics family → example case or your own geometry (roled CAD Parts propose the family first, with their basis stated) → study created, then a **Next steps** checklist whose **Open** and **Fix** buttons jump straight to the right screen or form (review findings carry **Fix** too) | `app__study_create`, `app__study_next_step` |

**Sharing a project.** **File ▸ Export Project Archive…** writes `.kkss/project.json` plus every project-contained source, mesh and case input (optionally the run files too) into one archive with a SHA-256 manifest; **Import Project Archive…** unpacks it into a folder you pick. Import verifies every hash, lists damaged or missing files instead of failing whole, refuses traversal and absolute paths, never overwrites existing files, and reports external references that need relinking. When a study's geometry file is not on this machine, Import then offers to make the unpacked folder the project root and asks for the replacement of each missing geometry file (the same relink as **Relink geometry**); it then asks for each missing mesh, sweep base-source, handoff or run-artifact file (up to 25 prompts; the rest stay listed). Those are *relocations*: the file you choose must have exactly the recorded bytes, otherwise it is refused and nothing changes, because a different file would silently stale the results built from it. The assistant has the same operations as `app__project_pack` / `app__project_unpack`, plus `app__study_relink_reference`. Archives are store-only zips KKSS wrote itself.

**Replaying a study in another project.** A study's chain — the geometry reference and revision, the CAD edit ops with the baked watermark, the sidecars beside the source, the mesh reference when the study has one, and the problemtype and case settings — can be recorded as one versioned journal (`app__study_journal_export`, which writes nothing) and validated against another project (`app__study_replay_preview`, which returns the ordered steps and the first mismatch). `kkss --headless study replay <project> <journal-file> [--name <study>]` rebuilds the study there: every step is validated before anything runs, the source and its sidecars are copied into `.kkss/sources/` (the file they were read from is only ever read), and the rebuilt plan is persisted in the paused queue — nothing solves until `study run`. Place the recorded geometry (and mesh, when the study has one) at the same project-relative path before replaying. Replay into the project the journal came from is refused; a geometry-sweep row or a continued study is recorded but not replayed (duplicate the row or plan a new sweep instead).

**Study templates.** A study setup can be saved as a reusable template (`app__study_template_save`) under `.kkss/templates/` or the user data folder: case settings with region names replaced by labelled placeholders, meshing options, quantity definitions, thresholds and resource choices, with no mesh, result or absolute path. `app__study_templates` lists saved templates, and `app__study_template_apply` previews or applies a template to an existing study (bound to `expectedSettingsRevision`) or creates a new study on new geometry after mapping placeholders to target regions.

**Study snapshots.** Named snapshots (`app__study_snapshot`) save a study's store entry, case settings, meshing options and source sidecars (`.mesh.json`, `.edits.json`) hashed under `.kkss/snapshots/` with a note, without copying meshes or results. `app__study_snapshots` lists snapshots with mesh revision status, and `app__study_snapshot_restore` previews the settings diff and takes an automatic snapshot before restoring (marking dependents stale). Where the project is already inside a git repository, committing `.kkss/project.json` and sidecars is recommended and left untouched.

**Cross-study parameter bindings.** A numeric dotted `caseSettings` path on one study can be bound to another study's saved scalar quantity (`app__study_bind_parameter`, with an optional `unitFactor`). Queue plan previews order the source solve before the dependent study's case generation, refuse cycles, non-numeric paths, incompatible units without a factor, or missing source values (never substituting `0`), and mark the dependent study stale if the source result revision changes.

### Working from cloud storage

If you would rather not run a sync client at all, **Settings ▸ Cloud Accounts** connects KKSS directly to Google Drive, Dropbox or OneDrive, and **File ▸ Open from Cloud…** browses it. You bring your own OAuth client — see [Configuration ▸ Cloud accounts](/guide/configuration#cloud-accounts) for the one-time setup.

Opening a cloud file **downloads it into a local staging cache**, along with any of its sidecars and companion files that exist beside it (XDMF's `.h5`, an OpenFOAM case's `constant/polyMesh/` mesh), and everything after that behaves exactly like a local document: the same viewers, the same tools, the same assistant. Cloud tabs are marked with a ☁ in the tab strip.

Saving pushes it back. That happens on **File ▸ Save**, and also a few seconds after any automatic save — the CAD viewer writes your parts, edits, camera and meshing options continuously, and those ride along too. A burst of edits is coalesced into a single upload.

What to expect in the awkward cases:

- **Someone else changed the file while you had it open.** KKSS never overwrites their version and never discards yours. Your copy is uploaded beside theirs as `model (conflict 2026-09-06 14-03-11).stp` and a warning tells you so. Nothing on your disk is touched.
- **You quit with an upload still running.** KKSS holds the quit open for up to ten seconds to finish. If that is not enough — or the machine loses power — the local copy is still there and is flagged; the next launch tells you which files have changes that never reached the provider.
- **Recent files.** A cloud document stays in **File ▸ Open Recent** even after the cache trims its local copy; clicking it downloads again. Restoring the previous session on launch downloads a trimmed document again too, **in the background**: the window and its tabs appear immediately, and each such tab fills in as its download finishes (with the usual cancellable progress notice). If the account is no longer signed in, one notice says so — reconnect under **Settings ▸ Cloud Accounts** and reopen the document from Recent files.
- **The macro library is not synced.** `cad-preview-macros.json` belongs to a whole folder while the cache holds one document per directory, so uploading it would let two models from the same remote folder overwrite each other's macros. It stays local.
- **Companion files and the OpenFOAM mesh tree travel with the document.** An XDMF's sibling `.h5` and a `.foam` case's `constant/polyMesh/` folder are downloaded when you open the file and uploaded when they change (the folders are created on the provider as needed). They follow the same conflict rule as the document, file by file: if someone changed one remotely, yours is uploaded beside it as `points (conflict …)`. If any of them cannot be downloaded the open fails with a message instead of showing an empty case. Other folders of a case (`system/`, time directories) are not synced, and deleting a file locally never deletes it remotely.

The cache is trimmed on an LRU budget (**Settings ▸ Cloud Accounts ▸ Cache Size Limit…**, 2 GB by default). A document that is open, or that holds an unsent change, is never trimmed.

### Working on a remote machine

**File ▸ Open Remote…** opens a file from a host you listed under **Settings ▸ Remote**, over your own `ssh` setup, with the same staging and write-back behaviour as cloud storage; **View ▸ New Remote Shell…** starts an `ssh` shell in the terminal panel; and the assistant's Kratos tools can run on a remote host. See [Remote Sessions](/guide/remote-sessions).

### Picking up where you left off

KKSS reopens your last session on launch: every document you had open in each mode, which one was focused, the screen you were on, whether the terminal, chat, Jobs, Study or Project panel was showing (two may be stacked when the window is tall), and where the window itself was — fitted back onto a connected display if yours moved, never restored off-screen. The terminal and sidebar dividers are draggable (a thin splitter on each seam; arrow keys adjust it when it has focus), their sizes persist with the session, and **View ▸ Reset Layout** puts the window back to its default size centred on the primary display — panel sizes included. The chat sidebar comes back on the conversation you were last in. Documents that have since been deleted or moved are quietly dropped, with a note saying how many — you never land on a tab pointing at a file that isn't there. A cloud document KKSS has trimmed from its local cache is the exception: its tab is kept and downloaded again in the background.

Turn it off with **Settings ▸ Restore Last Session** to start clean every time. (Setting `KKSS_NO_RESTORE=1` in the environment does the same for one launch, which is handy if a particular document is giving the viewer trouble.) Opening a file from the command line always wins: it takes the screen and gets its own tab, leaving the restored documents untouched.

### Recovering unsaved work after a crash

Unsaved mesh operations and unsaved text-editor changes are copied to a recovery folder a moment after you make them (about a second and a half for a mesh, two seconds for the editor), and removed again as soon as you save, revert or close them. If KKSS is killed, crashes or loses power, the next launch shows a **Unsaved work from an interrupted session** notice on Home (and a toast pointing at it). Each entry offers **Restore into a new tab** (or **Restore into the text editor**), **Show file** and **Discard**.

- Nothing is applied for you. An entry stays on Home until you restore or discard it, so you can decide later.
- A mesh entry replays its recorded operations over the original file in a **new** tab, which starts out unsaved; the file on disk is never touched until you save. If the file changed after the checkpoint (or is gone), Restore is disabled and you can still show or discard the entry.
- A text-editor entry is restored only when the editor has no unsaved changes of its own. It is shown as unsaved; nothing is written to your file.
- The notice also says when a Kratos run was active at the time, so you know what the interrupted session was doing. Solver runs themselves are not affected.
- CAD tabs need none of this: their edits already autosave beside the model.

The toolbar also has an **interface-scale** picker on the right (75 %–150 %) for adjusting how large the whole app appears — useful on high-DPI or low-resolution displays. It scales every part of the window (toolbar, viewers, terminal, chat) together, is remembered across launches, and can also be driven from the keyboard: `Ctrl +` / `Ctrl -` step through the sizes and `Ctrl+Shift+0` resets to 100 % (also under **View ▸ Zoom In / Zoom Out / Reset Zoom**).

| 🔷 Pre-Processing | 🔶 Post-Processing |
| --- | --- |
| ![CAD mode](/screenshots/cad-viewer.png) | ![Mesh mode](/screenshots/mesh-viewer.png) |

## About & updates

The **Help** menu holds, besides About and What's New below: **KKSS Manual…** (this documentation, built into the app and readable offline in its own window — links that leave it open in your browser), **License…** (the AGPL-3.0-or-later text KKSS ships under), **KKSS Documentation** (the same site online), and links to the two embedded engines' repositories, CAD-Preview and VSCode-MDPA-Preview.

**Help** on the home screen (or **Help ▸ About KKSS…**) shows the app version and checks GitHub for a newer release. **Include prerelease updates** in Settings controls whether stable-only or prerelease releases are selected. When an update exists, **Update now** downloads and installs it in place on Windows and on the Linux AppImage — restart when prompted. `.deb` and `.rpm` installs get a **Download package…** button instead: the package for your distribution and architecture downloads from the release, is verified against the checksum in the release metadata, and opens with your system installer for you to confirm (unsigned macOS installs still get the releases page). No network? The dialog still shows your version and offers a Retry.

Installing a supported file type (`.stp`, `.mdpa`, `.vtk`, `.post.msh` and the other formats shown in the Open dialog) opens it in KKSS when the file is double-clicked. The `kkss://open?file=…` link form accepts the same local files; links to application pages and relative paths are rejected. An existing file KKSS cannot read gets a warning naming its suffix and linking [the supported formats](/guide/file-formats#if-a-file-won-t-open) rather than being ignored.

After an update, the next launch automatically pops up a **What's New** window listing what changed since the version you last ran — no popup on a first install, and it only ever shows entries newer than what you'd already seen. Dismiss it with **Got it** (or Esc); reopen the full history any time from **Help ▸ What's New…**.

## Embedded terminal

The **Terminal** toolbar button (or ``Ctrl+` `` / **View ▸ Toggle Terminal**) opens the **bottom panel** below the viewer. It has four tabs — **Terminal**, **Messages**, **Progress** and **Log** — and a footer with the memory in use. The panel is shared by both modes and its height is fixed in this version; hide it with the **Hide** button in its corner, the toolbar button, or ``Ctrl+` ``. Everything in it keeps running while hidden.

### Terminals

![The Terminal tab with two shells](/screenshots/output-terminal.png)

The Terminal tab is handy for launching Kratos runs (`python MainKratos.py`) while watching the model. You can have **several terminals** at once, as in VS Code: **+** opens another, the trash button (or the ✕ on its row) kills the selected one, and once there are two or more a list appears on the right to switch between them (arrow keys move through the list, `Delete` kills the focused one). Each terminal is its own shell with its own history; a hidden terminal keeps running. A new terminal starts in the current file's directory, runs PowerShell on Windows and your `$SHELL` on macOS/Linux (changeable under **Settings ▸ Terminal Shell**), and offers a restart (press Enter) when its shell exits. **View ▸ New Remote Shell…** opens `ssh -t <host>` in a *new* terminal and leaves the others alone. Up to eight terminals can be open at once.

### Messages, Progress and Log

![The Messages tab](/screenshots/output-messages.png)

**Messages** is the application's own running commentary, timestamped and tagged with where it came from (`CAD`, `MESH`, `APP`, `SOLVER`, `QUEUE`, `MCP`…): files opened, meshes generated, solver and queue outcomes, server start-ups and every notification that flashed in the corner. Filter by level (information, warnings, warnings and errors, errors), **Copy** the list as plain text, or **Clear** it. The Messages tab shows a red count when errors arrived while you were looking elsewhere; **Settings ▸ Terminal ▸ Open Messages on Errors** can also bring the panel up on its own. The toolbar's **Alerts** bell counts unread warnings and errors across the whole app; activating it marks them seen and opens this tab with the warnings-and-errors filter on. Settled queue plans, finished Kratos jobs, cloud sync conflicts, downloaded updates and repeated view crashes also raise operating-system notifications while the window is unfocused (**Settings ▸ Desktop Notifications** turns them off); clicking one focuses the window and performs the matching toast's action where it has one.

![The Progress tab with two running jobs](/screenshots/output-progress.png)

**Progress** lists everything long-running: CAD meshing, remeshing and exports, viewer operations that report progress (MMG, streamlines, series scans), installs and downloads, queue tasks, Kratos jobs and the assistant's turns. Each row has a bar (indeterminate when the work cannot say how far along it is), the elapsed time and — where the work can be stopped — a **Cancel** button; the count on the tab is the number running. Finished rows stay until you press **Clear finished**.

**Log** keeps the raw output: warnings and errors from the application's own console and the captured output of solver runs started from the viewer.

The **footer** shows the application's memory (every process it runs: windows, the geometry and mesh workers, the assistant's tool servers) and the system's memory in use and in total. It updates every two seconds while the panel is showing, and can be switched off with **Settings ▸ Terminal ▸ Show Memory Usage**. These panels are in-memory only: they are empty after a restart, and nothing in them is sent anywhere.

The assistant can read the same Messages, Log and Progress tabs (`app__messages_tail`, read-only), so you can ask it what a run reported.

## AI assistant

Ask the assistant to show the contour for a saved sample, for example “Show the Y velocity at the worst margin in this run.” It can read the run review and request permission to open that frame and component.

The **Chat** toolbar button (or `Ctrl+Shift+L` / **View ▸ Toggle AI Chat**) opens a chat sidebar on the right where an LLM can drive KKSS for you: load and edit CAD models, define sub-model-parts, generate and export meshes, inspect and transform MDPA/VTK files, set up Kratos cases, and run simulations. The assistant works through the same tool servers (MCP) that power the two viewers plus the standalone [kratos-mcp-server](https://pypi.org/project/kratos-mcp-server/); the dots in the sidebar header show each server's status (green = ready, red = unavailable, yellow = waiting for your trust, grey = starting or disabled — hover for details), and the server button beside them opens the **MCP manager**, where you can restart a server, see its tools, and add servers of your own — and the same panel lists your **standing instructions, skills and `/name` prompt templates**, plain text files that guide the assistant without ever changing what a tool may do, plus your **lifecycle hooks**, commands that can refuse a tool call or make it ask first (see [Assistant extensions](./assistant-extensions)). The first two ship with KKSS; the Kratos server and a **PDF reader** ([`pdf-insight-mcp`](https://pypi.org/project/pdf-insight-mcp/), pinned) are fetched with [`uvx`](https://docs.astral.sh/uv/) and share one uv, which KKSS can install into its own data directory when it is missing.

CAD layers (`list_layers` / `set_layer` / `assign_layer`, in `<model>.layers.json`) organise what is shown, locked or drawn together — never the finite-element sub-model (that is Parts); drawing exports take an optional `layers` filter, and layer structure syncs with the post mode's view layers. `remesh_mesh` remeshes an FE mesh with MMG, and `list_scad_parameters` / `convert_scad` handle OpenSCAD Customizer models without touching the source. For mesh-format CAD models, the assistant replays pending edits when it generates a mesh, exports an FE mesh or compares models. `save_model` bakes the pending edits into the source file itself (STEP, IGES, BREP, STL, OBJ or PLY) after approval, keeping a `.bak` copy; it writes exactly what **File ▸ Save** writes in the CAD viewer, so save or close the tab first — the assistant cannot see an open, unsaved tab. Mesh health, inspection and promotion tools report the raw source.

The assistant can also pack a run's per-step results with `mesh_pack_series`, matching **File ▸ Pack Time Series Into One File…**. XDMF needs a constant mesh; keep its `.xdmf` and sibling `.h5` together. Use `target: "pvd"` for changing meshes or an already-stepped source, and keep the index and step directory together. Packing/resampling return per-step export reports, and the preview's **Advanced ▸ Export report…** inspector reviews the same fidelity categories used by the write tools. Boundary flow scans support all steps and explicit pressure-density conversion; field conversion accepts a constant or same-kind density field without guessing units or pressure reference. See the [mesh guide](/guide/mesh-mode).

Scientific plotting shares its numerical core with the assistant: `mesh__plot_dataset` evaluates recipes and can export all samples with provenance (normal write approval applies); table inspection, saved-run discovery/binding and exact time/target resolution are read-only. Ask it to compare the obstacle's upstream and downstream pressure histories from a rerun of the tutorial, with explicit times and units. It must not invent result ownership, boundary coverage or correspondence between remeshed IDs.

Each message uses the tools available when you send it. If a server becomes ready while the assistant is responding, its tools become available on your next message. You can wait for its status dot to turn green before sending a task that needs it.

If Kratos cannot start, a message below the chat header explains the failure. **Install uv for KKSS** downloads the official Astral installer and installs uv into KKSS’s data directory without administrator privileges or changes to your PATH or shell profiles. It runs only when you click the button. If uv already works, KKSS uses it instead. **Retry** reconnects after a network, package, or startup failure without restarting CAD, mesh, or the app; a first download can take up to five minutes. Normal chat remains available during setup.

![Kratos runtime setup in the chat sidebar](/screenshots/chat-kratos-setup.png)

This installs the uv launcher, not a bundled Kratos engine or Python runtime. uv keeps its usual cache and Python locations. A compatible Python MCP dependency is selected alongside the pinned Kratos tool server.

Before first use, pick a provider under **Settings ▸ LLM Assistant**. API-backed providers use a key:

- **Anthropic (Claude)** — the default; set *Anthropic API Key* (and optionally the model, default `claude-opus-4-8`).
- **OpenAI-compatible** — any `chat/completions` backend: set the *Base URL* (e.g. `https://api.openai.com/v1` or `http://localhost:11434/v1` for Ollama), the model name, and a key if the backend needs one.
- **OpenCode Zen** — pay-as-you-go curated models; set the shared *OpenCode API Key* (from `https://opencode.ai/auth`). Defaults to `glm-5.3-flash`.
- **OpenCode Go** — $10/$40 subscription over open coding models; uses the same *OpenCode API Key*. Defaults to `glm-5.3-flash`.

You can also use a subscription account through the official local agent tools:

- **ChatGPT subscription (Codex)** — install the Codex CLI, run `codex login`, then select this provider. KKSS uses Codex App Server with only KKSS's MCP tools enabled.
- **Claude subscription (Claude Code)** — install Claude Code, run `claude auth login`, then select this provider. KKSS uses the Claude Agent SDK with a private KKSS MCP bridge.

Each provider also has a **Tool Profile** in **Settings ▸ LLM Assistant** (*Full toolset*, *Read and approved writes*, *Read only*, or *Named servers* with **Tool Profile Servers**): Anthropic, Codex and Claude Code default to *Full toolset*, while OpenAI-compatible and OpenCode providers default to *Read and approved writes*. A profile filters the tools offered per turn and can only narrow the approval policy, never widen it. **Max Tool-Result Characters Sent** caps how many characters of tool output are sent per turn on the request copy without altering the saved transcript, and each assistant turn shows a small disclosure line stating what context, attachments and tool results were sent (marked *stays on this machine* for local endpoints).

Use each provider's **Check installation and sign-in…** action to verify the executable and account. Subscription mode uses the account managed by the official tool, removes inherited API-key and gateway variables, and never falls back to paid API requests. Provider subscription limits and model availability still apply. The *Executable path…* action is available when automatic detection cannot find the installed tool.

Subscription runtimes are restricted to KKSS tools; their shell, file, web, plugin, connector, and sub-agent tools are disabled. The same KKSS approval dialog still appears before tools that change files. Conversations retain a provider session when possible; if a provider session has expired or is missing, KKSS starts a new session from the saved transcript without replaying historical tool calls.

Keys are stored encrypted with your OS keychain when available. Edits made by the assistant land in the same sidecar files the viewers use — reload the file to see them. Send with `Enter` and stop a running response with the same button.

Ask the assistant to list the bundled Hub parts and meshes or create one in the current project. For example, “Add a triangular unit plate with six divisions per axis.” Installation follows the assistant's write approval policy. Publishing, Git controls and sending team messages remain manual.

### Approving what the assistant does

The assistant's tools are not suggestions — they write files, overwrite meshes and start solves. `mesh_transform`, for instance, overwrites the file it is given when you don't name an output path. So **a tool that changes anything is shown to you before it runs**: the call appears in the transcript with its full arguments and three buttons.

- **Allow** — run it this once.
- **Always allow in this chat** — stop asking about *that* tool for the rest of this conversation. It is per tool and per conversation; it is never remembered after you start a new chat or restart KKSS.
- **Always allow in project folder** — shown only when you have opened a project folder (**File ▸ Open Folder…**) and every path in this call is inside it. It stops asking about *that* tool for the rest of this conversation, but only while the paths it touches stay inside the folder; a call that points anywhere else (or uses a relative path) asks again. Tools that run scripts or solvers never get this option.
- **Deny** — don't run it. Nothing on disk is touched, and the assistant is told you refused, so it explains what it wanted rather than trying again.

Read-only tools — inspect, measure, mesh info, render — run without asking, so asking questions feels exactly as it did before. A tool KKSS has no policy for always asks — which includes every tool of a server you added yourself, until you mark it read-only in the [MCP manager](./assistant-extensions). Kratos status, listing, validation and job-status tools run without asking; starting or cancelling a solve, scaffolding a case and writing result files ask, like any other write.

**Your own rules.** If KKSS's classification isn't strict enough for you, write a [lifecycle hook](./assistant-extensions#lifecycle-hooks): a command in `hooks.json` that runs before each tool call and can refuse it or make it ask first — "no solver launch outside the study folder", "always confirm anything under `production/`" — or after it, to keep an audit log. A call a hook refused shows "Blocked by your hook …" on the tool call and the assistant is told not to retry it; a call a hook sent to you shows "Your hook … asked for confirmation" above the prompt, which offers only **Allow** and **Deny**. A hook can only make the gate *stricter*: it can never approve a call, skip a prompt, or widen what a tool may do. **Settings ▸ LLM Assistant ▸ Lifecycle Hooks** turns the feature off.

**Settings ▸ LLM Assistant ▸ Tool Approval** changes this: *Ask before tools that change files* (the default), *Ask before every tool*, or *Never ask*. The last one turns the gate off entirely and asks you to confirm once before it does.

Note this covers the built-in sidebar only. If you expose the toolset to an external MCP client (below), that path is protected by its bearer token alone — there is nobody at the keyboard to ask.

For a few CAD tools — applying edit operations, and running a parametric or saved script — a fourth button appears: **Validate (dry run)**. It runs the same call in a mode that writes nothing and executes nothing, and shows you the result right there in the prompt. The prompt stays open, so you read the report and *then* choose Allow or Deny.

What it checks is narrower than a preview: it tells you which operations parse and are legal, not what the geometry would look like afterwards. The report is for you only — the assistant is not told about it, and is not told a call happened when it did not.

### Choosing the model and thinking level

A strip above the message box carries two quick controls, each with its own mark: the **model** picker (a small glyph for the active provider — Anthropic, OpenAI-compatible, OpenCode, Codex or Claude Code — beside a dropdown) and the **thinking** picker (a brain). The model dropdown offers *Default*, the models KKSS knows for the active provider, the model you currently use if it is custom, and **Other…**, which opens a text box for any other id (a gateway or local-server model) — press Enter to apply it. The thinking picker offers **Auto** (the provider's own default), **Off**, **Low effort** and **High effort**.

Both write the same settings as **Settings ▸ LLM Assistant** (*…Model* for the active provider and *Thinking*), so the three always agree, and a change applies from your **next message** — a reply in progress is never altered. Notes:

- **Off** asks for no thinking where the model allows it; models that always think keep thinking. A model that rejects the chosen level is retried automatically without it, so a picker choice never breaks a turn.
- For **OpenAI-compatible** backends the level is sent as `reasoning_effort` only when it is not *Auto* (**Off** is sent as `none`); a gateway that does not recognise it is retried without it.
- The thinking picker is disabled for the **Codex** and **Claude Code** subscription providers, which choose their own reasoning.
- If your administrator pins the model through the environment, the model dropdown is shown but locked.
- *Max Output Tokens* (Settings only) caps one reply; leave it empty for the default.

### Tokens, context and cost

The sidebar header shows how much of the model's context window your last message filled, and roughly what the conversation has cost so far — for example `12.4k/1M · $0.03`. Hover it for the full breakdown: the model, the split between fresh and cached input, and the output total.

It turns amber as the window fills up. That is worth acting on: when a conversation no longer fits, the provider rejects it outright, and the fix is to start a new one with the header's **+** (New conversation) button (the old conversation is saved, not lost).

Cost is an estimate from published per-token prices for the Claude models KKSS knows about. Point the OpenAI-compatible provider at your own gateway — Ollama, OpenRouter, a local model — and KKSS has no way to know what it charges, so by default you get token counts and nothing else rather than a made-up figure. If you know the figures, enter them under **Settings ▸ LLM Assistant** (*Custom Context Window* and the *Custom … Price* rows, in USD per million tokens): the readout then shows the context fill and, once both the input and output price are set, a cost — and its tooltip says the numbers are yours. Cache prices are optional and default to the input price (no discount assumed). These values apply to whichever unlisted model is currently selected and never override a model KKSS has reviewed prices for. None of this leaves your machine; it is calculated from what the provider returned with your response.

The hover breakdown also reports the number of turns, median turn latency and cumulative tool time. Every finished turn records its provider, model and billing mode, wall-clock latency from sending the message to turn completion (including tool calls and approval waits), time spent inside MCP tool calls (excluding approval waits), provider-reported token usage and any rate-limit headers from the response. A turn that fails or is stopped records its outcome too. The **Session** panel shows these for the current conversation and lists every provider/model used when they changed mid-conversation; a mid-session provider switch makes pricing mixed and hides a cost estimate rather than inventing one. Cost is an estimate only when every turn can be priced from reviewed or user-supplied prices, or is zero for a subscription; otherwise only token counts remain. Provider-reported quota windows come from OpenAI-compatible `x-ratelimit-*` or Anthropic `anthropic-ratelimit-*` response headers (request and token limits, remaining counts and reset times); missing or malformed headers, or a subscription runtime that sends none, read *unavailable (provider did not report)* — never zero. The latest turn's quota replaces older windows. The last 200 turns are kept for the timing and model breakdown; token and cost totals cover the whole conversation.

**Reporting the session to the assistant.** `app__session_usage` returns the active conversation's own totals — token and cache counts, turn/latency/tool summaries, per-turn models, quota windows or an explicit unavailable reason, and cost marked as an estimate or absent — with notes explaining each metric. `app__session_record_export` produces a reviewed, redacted JSON record of the active conversation: it previews by default, returning the record, its digest and the destination path without writing, and writes only when called again with `apply: true` and the same `expectedDigest`; if the conversation changed since the preview the write is refused. The record includes the conversation id and timestamps, title length and SHA-256 (never the title), per-turn providers/models/timings/tool counts/tokens/quota, overall token/cache/latency/cost totals (cost marked estimated only when every turn is pricable), per-message character lengths and SHA-256 with attachment kind, MIME type, byte length and SHA-256 (never attachment bytes or names), tool actions with server, tool, argument SHA-256, approval/hook decision and result character count, the decisions list, counts of tool results/errors/disclosures, and the explicit redactions list. Assistant replies, user and tool text, tool arguments and results, hook reasons/error messages and API keys never enter the record. The record digest excludes the export timestamp so the same content keeps the same digest across previews. The export tool is write-class, so every call asks for approval; only the `apply: true` call writes the file.

### History analyses (fatigue and wake statistics)

Two read-only tools assess explicit numerical histories without solving or writing: `app__run_fatigue_assessment` and `app__run_wake_statistics`. They are exposed to the assistant and the optional HTTP MCP server; both return their formula, inputs, exclusions, findings and assumptions alongside the numbers so the assistant can disclose them.

**Uniaxial fatigue.** `app__run_fatigue_assessment` takes a stress history (2–200,000 numbers, or `{time, value}` objects with strictly increasing times) and a user-supplied S–N curve of 2–100 points `{stressRange, cycles}` interpreted as a **stress range** (peak minus valley) against cycles to failure; ranges must increase as cycles decrease. It collapses the history to turning points, counts full cycles (count 1) and residual boundary half cycles (count 0.5) with the four-point rainflow rule while keeping each cycle's sample indices, then interpolates `log10(N)` linearly against `log10(stress range)` between supplied points only — it never extrapolates. Optional mean-stress correction is `goodman` or `gerber` with a positive `ultimateStrength` (negative means use the same formula; a non-positive denominator is reported out of range); `unit` is only a label, never converted. Miner damage is `Σ count / N`; if any cycle falls outside the supplied S–N range or has an invalid mean-stress denominator, `outOfRange` lists it with its reason, `damage` is `null` and `partialDamage` carries only the in-range sum. `controllingCycles` lists the highest-damage cycles (default 200, `cycleLimit` 1–5,000; damage always sums every cycle), and a constant history produces zero cycles with damage 0. For example, `[10, -10, 10, -10, 10]` against a curve where a 20 MPa range gives `N = 100` yields one full and two half cycles — 2 equivalent cycles, damage 0.02 — and doubling the history doubles the damage to 0.04. The tool states its applicability limits: uniaxial scalar stress only (multiaxial states, plasticity history and environmental effects are outside), the S–N points and Miner's linear damage rule are assumptions you supply, and a complete damage value is an index, not a safety factor or crack-life prediction.

**Unsteady wake statistics.** `app__run_wake_statistics` takes a scalar history of 4–50,000 `{time, value}` samples in strictly increasing physical time, with an optional inclusive `window: {start?, end?}`. It reports the selected actual range and the discarded samples before and after it with counts and time ranges. Sampling is uniform only when every interval is within 2% of the median interval; an irregular history still gets fluctuation and stationarity statistics, but spectral and autocorrelation numbers are withheld with the reason (no resampling is performed). Equal-count block means (2–20 blocks, default 4) compare the range of block means against the RMS signal; the default stationarity tolerance is 0.2 and a non-stationary window raises a finding. Fluctuations include mean, RMS, standard deviation, min/max, peak-to-peak and `fluctuationIntensity = std / |mean|`, which is `null` with a reason when the mean is zero or negligible instead of dividing by zero. The spectrum uses a Hann-windowed, zero-padded FFT of the mean-removed signal with parabolic peak interpolation and reports the peak frequency, amplitude, sample rate, native resolution `fs/N`, zero-padded resolution, Nyquist frequency, samples per cycle and an aliasing-risk flag when the peak sits at or above 0.8 of Nyquist. Normalized autocorrelation returns lag values, the first zero crossing, first negative minimum and integral time. Strouhal number `St = f·L/U` is computed only when both `characteristicLength` and `velocity` are supplied positive; otherwise it is `null` with the reason. A constant signal or a window with fewer than eight samples also withholds spectral and autocorrelation numbers with a reason.

*Cadence and window length.* Suppose a 2 Hz lift signal is sampled every 0.01 s (`fs = 100` Hz) and the first second is a startup transient: requesting `window: {start: 1, end: 5}` discards those 100 samples and analyses 401 samples (4 s), giving native resolution `100/401 ≈ 0.249 Hz`, Nyquist 50 Hz, peak amplitude ≈ 1, first zero crossing ≈ 0.125 s and first minimum ≈ 0.25 s; with `characteristicLength: 1` and `velocity: 10` the Strouhal number is 0.2. Output cadence sets Nyquist `fs/2` and determines the resolution for a fixed duration; window length sets the native resolution (`~1/T`, refined by zero-padding only in peak location) and the trade-off between discarding a startup transient and retaining a long stationary record. Sampling the same 4 Hz signal every 0.1 s gives Nyquist 5 Hz and only 2.5 samples per cycle, so the tool flags aliasing risk. Time units are used as given — seconds give Hz; no hidden filtering, overlapping-window averaging or transient removal is applied.

### When a conversation gets long

Every message you send includes the whole conversation so far, so a long one eventually stops fitting in the model's context window. Rather than failing, KKSS starts leaving the **oldest tool results** out of what it sends — usually the bulk of a long conversation — and a line under the header tells you how many.

Your transcript is not changed: every result is still there in full, and it is still saved. Only what the assistant is re-sent shrinks, and it can always re-run a tool if it needs an older result again.

If even that is not enough, you will get the "start a new conversation" message. The old one is saved and one click away in the header's **history** button.

### Seeing what the assistant sees

Some tools return pictures — a rendered snapshot of a model, or a side-by-side comparison of two. Those appear in the tool's entry in the transcript, so when the assistant says a part looks wrong you can look at the same image it did. A result that has just arrived opens by itself; older ones in a long conversation stay folded away until you click them.

The assistant can also look at your screen itself: `app__view_snapshot` captures the focused CAD or mesh view (downscaled, presentation only — nothing is written) when you refer to what is on screen, and it appears in the transcript the same way. Only a mode view is ever captured, never this chat, the terminal or Settings, and **Settings ▸ LLM Assistant ▸ View Snapshot** turns it off. Your current selection reaches it too: each turn's context carries the focused viewer's selection — kinds and counts, Part or SubModelPart names and a bounded sample of ids — so "this face" or "these nodes" resolves without you describing the screen. It can also drive the view, presentation only: `app__view_commands` lists the focused viewer's presentation commands (frame the model, standard views, display toggles, panel reveals) and `app__view_command` runs one by id with named arguments — so "show me the whole model" or "frame this selection" needs no manual orbiting. Commands that would edit a document, save a file or run a case are deliberately not offered there.

These tool-result images live for as long as the app is running. They are not written into the saved conversation, so reopening it later shows the tool call and its text, without the pictures. (Files *you* attach are different — see below.)

### Kraty

Turn on **Settings ▸ LLM Assistant ▸ Kraty** to show a small animated face above the message box: drawn after the Kratos Multiphysics mark: a flat teal block of three extruded cells with thin white edges, the bottom cell split into triangles. The eyes sit in the top two cells and the mouth in the triangulated one (original artwork in the mark's palette, not a copy of the logo). It is off by default and never opens, focuses, sounds or pops up by itself. Its expression only mirrors what the sidebar already shows: *thinking* while the model has not started writing, *writing* while text streams in, *running a tool* while a tool call has no result yet, *waiting for your OK* while an approval prompt is open, *done* briefly when a turn ends, and a worried face after an error. The speech bubble uses fixed interface strings, never text from the model or a tool. Small pixel icons appear in the open corner of the mark. A pencil moves while Kraty writes, a gear turns during tool calls, and Kraty hops when a turn finishes. System reduced motion keeps the expressions and icons still. Animation pauses while the sidebar is hidden.

![Kraty waiting for approval of a tool call](/screenshots/chat-kraty.png)

### Attaching images and PDFs

Paste a screenshot into the message box, drop files onto the sidebar, or use the paperclip button to attach up to four images and three PDFs to a message. A thumbnail (or a file chip for a PDF) appears above the box; the **×** removes it before you send. You can send files with no text at all.

- **Images** (PNG, JPEG, WebP; a GIF becomes its first frame) are resized to at most 1568 px on the long edge before they are sent, so a full-screen capture stays small. SVG is not accepted.
- **PDFs** are sent as they are, up to 5 MB each. A larger PDF is refused rather than altered — ask the assistant to read it by path instead (below).
- Attachments are **saved with the conversation**, so reopening it shows them again and the assistant still sees them on later messages. Each conversation keeps about 16 MB of attachments; past that the oldest messages' files are dropped (their bubbles say so) and the assistant is no longer sent them.

Which providers accept what:

| Provider | Images | PDFs |
| --- | --- | --- |
| Anthropic | yes | yes, natively |
| OpenAI-compatible, OpenCode Zen / Go | only after you turn on **Settings ▸ LLM Assistant ▸ Allow Image Attachments** (KKSS cannot tell whether a gateway's model reads images) | no — see below |
| Codex / Claude Code subscription | no | no |

When the current provider cannot take a file, the paperclip is disabled or the file is refused with the reason, and your text is put back in the box. If you switch to a provider that cannot take files mid-conversation, earlier files are left out of the requests (a short note stands in for them) and stay in the saved conversation.

**Reading a PDF by path.** Every provider can read PDFs through the preconfigured `pdf__*` tools (text by page range, search, tables, outline, page info): give the assistant the file's path — for example a spec sheet in your project folder. They are read-only, so they run without asking. The PDF reader starts like the Kratos server, so the first use downloads it (a few seconds to minutes), and if uv is missing the **Install uv for KKSS** button above recovers both. There is no PDF reader in the offline Docker image unless the container can reach PyPI.

### Conversations

Conversations are saved as you go and survive quitting the app — including the tool calls that record what the assistant actually did to your files, which is often the only account of it. The header's **+** button starts a fresh one and keeps the current one; nothing is discarded, so there is nothing to confirm.

The **history** button in the sidebar header lists your saved conversations, newest first, each named after its first message and showing when you last used it:

- click a row to switch to it — the full transcript comes back;
- the **pencil** renames it (`Enter` to confirm, `Esc` to cancel);
- the **trash can** deletes it, and asks once (the button turns into *Delete?*) because that is the one thing here you cannot undo.

The 50 most recently used conversations are kept; older ones are dropped, except the one you currently have open. Switching away from a conversation while the assistant is still working stops that response first and records how far it got, so the transcript you come back to reads honestly.

### Use your own MCP client

If you'd rather drive KKSS from an **external** LLM client (Claude Code, GitHub Copilot, Claude Desktop, another agent) than the built-in sidebar, enable **Settings ▸ MCP Server**. KKSS then serves the same unified cad + mesh + Kratos toolset — plus the Kratos worked-example resources and guided prompts — over a localhost **Streamable HTTP** MCP endpoint. Use **Copy Address & Token…** to grab the `http://127.0.0.1:<port>/mcp` URL and its bearer token (default port `7391`). It is off by default and bound to localhost only; the token gates access because these tools read and write files on disk — **Regenerate Token…** rotates it (update your clients afterwards). **Allowed Tools** limits what a client may call: *Read-only tools* (the default for a newly enabled server — inspect, measure, validate, job status), *Read-only tools and the listed write tools* (name the extra tools under **Allowed Write Tools**) or *All tools* (what the server allowed before this setting existed, and what an install that already used it keeps). A refused call returns an error that says so. Change the port under the same menu (toggle the server off and on to rebind). Tools arrive namespaced `cad__*` / `mesh__*` / `kratos__*`; the Kratos worked examples show up as MCP resources and prompts.

Your [lifecycle hooks](./assistant-extensions#lifecycle-hooks) apply to this endpoint too (with `source: "meta"`). The endpoint has nobody to ask, so a hook that would make a call ask for confirmation refuses it instead.

Leave KKSS running with the server enabled, then point a client at it:

**Claude Code** — register it as an HTTP server (repeat `--header` for the token):

```bash
claude mcp add --transport http kkss http://127.0.0.1:7391/mcp \
  --header "Authorization: Bearer <token>"
```

Run `/mcp` inside Claude Code to confirm `kkss` is connected and list its tools. Remove it later with `claude mcp remove kkss`.

**GitHub Copilot (VS Code)** — add an HTTP server entry to `.vscode/mcp.json` in your workspace (or run *MCP: Add Server…* from the Command Palette). Using an `input` keeps the token out of the file — VS Code prompts for it once and stores it securely:

```jsonc
{
  "inputs": [
    { "id": "kkss-token", "type": "promptString", "description": "KKSS MCP token", "password": true }
  ],
  "servers": {
    "kkss": {
      "type": "http",
      "url": "http://127.0.0.1:7391/mcp",
      "headers": { "Authorization": "Bearer ${input:kkss-token}" }
    }
  }
}
```

Click **Start** on the server in `mcp.json`, then open Copilot Chat in **Agent** mode and enable the `kkss` tools from the tools (🛠) picker.

Any MCP client that speaks Streamable HTTP with a bearer header works the same way — give it the URL and the `Authorization: Bearer <token>` header.

## Kratos background jobs

**Study panel.** Open **Study** in the toolbar, **View ▸ Toggle Study Panel** or press `Ctrl+Shift+Y` to keep the selected project's studies beside the viewers. Each study shows its geometry → mesh → case → run → results chain with the readiness of every stage (ready, stale, missing, or the latest run's state), the next step of the active study, and its runs. **Open** shows a stage in its viewer in the right mode and tab, **Select study** makes another study (or run) the active one; nothing here is a document of its own — it is a navigation surface over `.kkss/project.json`, and the same chain is on Home. The panel shares the right-hand slot with Chat and Jobs, so opening one closes the others, and `Esc` closes it. It needs a project folder (set one on Home or with **File ▸ Open Folder…**).

![The study panel listing one study's stages](/screenshots/study-panel.png)

Open **Jobs** in the toolbar or **View ▸ Toggle Jobs** to follow simulations started through the Kratos MCP server, including jobs launched by an external MCP client. The toolbar shows the active count. Jobs and Chat share the right-hand panel; switching between them keeps the conversation and simulations running. The Jobs panel works without an LLM API key.

Select a job to see its case directory, state, elapsed time, current step/time when available, and the last 100 log lines. Active jobs refresh every five seconds; **Refresh** also reloads the selected log. **Cancel simulation** requests cancellation from the server. A failed cancellation is shown beside the button. A finished server job whose case directory holds no `kkss-convergence-*` monitor output is labelled **No convergence record** — the server drives the analysis class directly, so no convergence evidence exists for it (runs from the case's own `MainKratos.py`, such as guided-queue solves, do write one).

![Kratos background jobs and simulation log](/screenshots/kratos-jobs.png)

If the server disconnects, the panel keeps the last known state and offers **Retry**. Missing runtime setup offers **Install uv for KKSS**, using the same setup flow as Chat. Server-owned job records are rediscovered after reconnecting or reopening Jobs after an app restart. Closing the panel, stopping chat, and quitting KKSS do not cancel these background jobs.

The pinned Kratos server (0.10.0, 113 tools) covers far more than starting a run: it builds and edits MDPA meshes, converts geometry, drives a live simulation step by step (`session_*`), post-processes results (`results_*`), scaffolds CoSimulation and FSI projects (`create_cosim_project`, `create_fsi_project`) and launches MPI runs (`run_simulation` with `mpi_ranks` and `omp_threads`, with per-rank logs and whole-process-group cancel). Ask the assistant for any of these; the tools that write files ask for approval like the others. KKSS's guided queue has its own single-node MPI runner (**Settings ▸ Kratos ▸ MPI Ranks**, off by default), independent of this server's `mpi_ranks`; the manual Problemtype Run action stays threaded.

This panel covers `kratos__run_simulation` jobs. Runs started from the mesh Problemtype UI or `mesh__case_run` keep their existing run controls, including **File ▸ Stop Kratos Run**. Above the server jobs, the panel's **All runs** section lists every run the app knows about in one place: guided-queue runs (with **Cancel** while their solve task is active and **Review** to open the run on Home) and mesh-tracked runs (**Stop** through the RunManager), deduped by execution-receipt request id when both owners know the same run — the toolbar's Jobs count includes all three sources. The assistant has the same merged view as `app__runs_list` (read-only). Progress and recovered completion states come from the Kratos server; a percentage is not estimated when the server supplies only step/time.

## Text editor

Choose **File ▸ Code and research** for [KKSS Studio](./studio.md). It supports multiple project roots, tabs, split editing, CMake, language servers, interactive Python and C++ debugging, research vaults and manuscript compilation. Use the left rail to switch tools and the top toolbar to save, split or preview documents. Use **Ctrl+P** for quick open and **Ctrl+B** for build inside Studio. You can also launch Studio from the code brackets in Project or from the editor toolbar.

In Studio, **Code ▸ Share selection** provides a snapshot to `app__studio_selection`. The assistant can request an approved profile task with `app__studio_build`. In Research, **Allow AI search** enables `app__vault_search` and locally reviewed new notes through `app__vault_note`. The vault starts disconnected from the assistant.

The **Edit** toolbar button opens the file currently loaded in the active mode (`.mdpa`, `.stp`, …) as plain text — handy for touching up an input deck without leaving the app. **Text Editor** on the home screen (or **File ▸ Open in Text Editor…**) opens any file via a dialog instead. It's a lightweight editor for input files, scripts and configuration — `.json` and `.py` get syntax highlighting; binary or very large files are refused with a notice. `Ctrl+S` saves, `Ctrl+Shift+S` saves as, and the toolbar has Open/Save/Save As buttons. Unsaved changes show a dot next to the file name; switching screens never loses the buffer, and closing the window with unsaved changes prompts to save. Pair it with the terminal panel (``Ctrl+` ``) to edit and launch a Kratos case side by side.

## Settings

**Settings ▸ Open Settings…** (`Ctrl+,`) opens the Settings page. The home screen's Settings button and the chat sidebar's gear open it too. It is KKSS's equivalent of VS Code's settings editor: everything the two embedded extensions would read from VS Code's settings, and everything KKSS adds on top, on one searchable page with an icon per category in the left menu and above each section. Each row shows its id (for example `kratos.pythonPath`), when a change takes effect, and a reset icon once it differs from the default. A value locked by a `KKSS_*` environment variable (see [Web deployment](/guide/web-deployment)) shows as *Set by the environment* and cannot be edited.

![Settings page](/screenshots/settings.png)

| Category | What it holds |
|---|---|
| **Appearance** | **UI Theme**: Follow system / Dark / Light / High contrast (dark) / High contrast (light). It applies immediately to the whole app, both viewers' panels and both 3D scenes. The mesh scene follows it while its **3D Scene Theme** is *Auto*; Dark / Light / Scientific pin the scene instead. The same row also covers UI font family and size, and the interface scale. |
| **General** | Project folder, **Restore Last Session**, whether What's New is shown after an update, and the update channel (stable, or including prereleases). |
| **CAD Viewer** | The `cadPreview.*` defaults for newly opened models: background colour, up axis, grid and axes on open, default mesh size, B-rep tessellation quality, the **Kernel Job Timeout** (how long one CAD kernel job may run before its worker is restarted), and the OpenSCAD fallback binary, backend and library folders. A per-document sidecar value or a runtime toggle wins once set. |
| **Mesh Viewer** | Large-mesh summary threshold, the **Timeline Frame Cache** (memory for recently viewed time-series frames), the **3D Renderer** (VTK-wasm by default, or the legacy vtk.js backend), the **Plot Extraction Cache** (a bounded on-disk cache so plots reopen after a restart without re-extracting), **Mesh Export Provenance**, and where the Flowgraph editor opens (below or beside the 3D view). |
| **Kratos** | The Python interpreter, the compiled Kratos install and the extra environment variables used when a problemtype case is **Run**. A folder that does not look like a Kratos install is flagged. The same category holds **Solver Threads** (`0` = Auto), **Isolate Runs** and the **Runs Folder** for per-run workspaces, the problemtype, material-library and batch-recipe folders scanned under the project folder, whether solvers are stopped when KKSS quits, and a **Check simulation environment** action that reports on Home. The install path and environment also reach the assistant's Kratos tools; **Restart with current environment** applies a change without restarting KKSS. |
| **Text Editor** | Font size and family, tab size, word wrap, line numbers. All apply immediately. |
| **Terminal** | Shell (applies to the next terminal), font size and family, scrollback, cursor style and blink, the memory readout in the bottom panel's footer, and whether an error opens the Messages tab. |
| **LLM Assistant** | Provider, **Tool Approval**, **MCP Servers** (opens the sidebar's manager for your own tool servers), **Standing Instructions & Skills** and the folder holding them, **Lifecycle Hooks**, API keys, models, the OpenAI-compatible base URL, the Codex / Claude Code model and executable, and the optional context-window and price rows for models KKSS has no reviewed figures for. Keys are write-only: the page shows whether one is stored, never the key itself. |
| **MCP Server** | Enable the localhost endpoint, its port, which tools a client may call, and copying or regenerating the token (see *AI assistant ▸ Use your own MCP client* above). |
| **Cloud Accounts** | Per provider: client ID, client secret, and connect / disconnect. Also the cache size limit, and clearing the cache. |
| **Remote** | SSH hosts for **File ▸ Open Remote…** and **View ▸ New Remote Shell…**, and the host that runs the assistant's Kratos tools. |
| **Advanced** | **Flowgraph Asset Override** — development only: serve a local Flowgraph checkout instead of the bundled one. Normally empty. |

The **Settings** menu keeps quick radios for **UI Theme**, **3D Scene Theme** and **Terminal Shell**, plus the checkboxes and actions it always had. **View** carries the Post-Processing **3D Renderer** beside the other viewer toggles, enabled only in that mode. Every menu entry and its row on the page stay in sync both ways. Three VS Code-only extension settings have no row, because KKSS never reaches the code that reads them: `kratos.showWhatsNew`, `kratos.preview.autoSave` and `kratos.run.launchMode`.

Viewer actions (mesh quality, field visualization, find entity…) are *not* in the menu bar — they live in each viewer's own toolbar.

## Opening files

- **Open… button** or `Ctrl+O` — opens a file in the current mode, replacing whatever the focused tab currently shows. If that mesh has unsaved edits, **Save / Don’t Save / Cancel** appears first. Save must succeed before replacement; Cancel keeps your document. The same protection applies to the toolbar, dropped files and Home recents. A drop opens the first file in the selection.
- **File ▸ Open** in the CAD viewer's own File menu — same thing. (The mesh viewer's in-view File menu is hidden; use the app's **File** menu, which covers the same actions plus Save/Load Problem.)
- Formats supported by both modes (`.stl`, `.obj`, `.ply`) open in whichever mode is currently active.
- Mesh formats Pre-Processing can also import (`.mdpa`, `.vtk`, `.vtu`, `.med`, `.cgns`, `.exo`, `.xdmf`) always open in **Post-Processing**, which reads them natively. Use Pre-Processing's own Open dialog when you want the geometry-only CAD import instead.

### Tabs — several open documents at once

Each mode (Pre-Processing and Post-Processing) shows a row of tabs below the toolbar, one per open document. Click **+** at the end of the strip, or **File ▸ New CAD Tab** / **New Mesh Tab**, to open a second document alongside the first — each tab keeps its own camera position, edit history, and (in Post-Processing) its own Flowgraph session, completely independent of the others. Click a tab to switch to it; click its **×** to close it. Drag a tab to reorder the strip (or focus it and press **Alt+←/→**). Right-clicking a tab offers **Close Tab**, **Close Others**, **Close to the Right**, **Split Right**, **Copy Path**, **Reveal in File Manager** and **Reload from Disk**. **Split Right** shows the tab beside the next one (or a fresh tab) in two halves of the viewer — the split pair is marked in the strip, persists across relaunch, and **Close Split View** on either member ends it: dropping several files at once opens the first in the focused tab (through the usual unsaved-changes prompt) and each remaining one in its own new tab. Closing a CAD tab needs no confirmation, since the CAD viewer autosaves its sidecars; closing a mesh tab with unsaved operations prompts first (see below). A mesh exported from a Pre-Processing tab (**File ▸ Export…** to `.mdpa`/`.vtk`/…) opens in a *new* Post-Processing tab. Exporting again to the same path refreshes its existing tab if it has no unsaved mesh edits; unrelated and dirty tabs are preserved.

## If a view stops responding

Opening a very large mesh can freeze a viewer for a while — that is normal, and KKSS never reloads it behind your back. If a view (a CAD or mesh tab, the editor, or a panel) stays unresponsive for about 30 seconds, a dialog asks what to do: **Wait** gives it more time (it asks again only after twice as long, up to ten minutes), **Reload** restarts just that view. The dialog says what a reload discards — a mesh tab's unsaved changes, the editor's unsaved text; a CAD tab's edits are kept beside the file. If the view recovers on its own, the dialog closes by itself.

## Keyboard shortcuts

**Help ▸ Keyboard Shortcuts…** lists every accelerator the menu actually runs (generated from the built menu, so it cannot drift from this table), followed by the CAD viewer's single-key shortcuts at their effective bindings (your `cadPreview.keymap` overrides applied); the mesh viewer's keys are not listed there yet because upstream exports no catalogue for them. The window opens your `keybindings.json` in the user data folder. There you can rebind any listed command — `{"view.toggleChat": "CmdOrCtrl+Alt+L"}` — which takes effect at next launch; unknown commands, duplicates and OS-reserved combinations are reported in that window and ignored, never fatal. Accelerators use Electron's spelling (`CmdOrCtrl`, `Ctrl`, `Alt`, `Shift`, one key or `F1`–`F12`).

The customisable menu accelerators (rebindable in `keybindings.json`; this table is generated from the menu's own defaults and cross-checked against them):

<!-- reference:shortcuts-table:begin -->

| Shortcut | Command | Menu |
| --- | --- | --- |
| `Ctrl+O` | Open… | File |
| `Ctrl+S` | Save | File |
| `Ctrl+Shift+S` | Save As… | File |
| `Ctrl+E` | Export… | File |
| `Ctrl+W` | Close Tab | File |
| `Ctrl+Alt+S` | Save Problem… | File |
| `Ctrl+Alt+O` | Load Problem… | File |
| `Ctrl+Alt+P` | Screenshot… | File |
| `Ctrl+0` | Home | View |
| `Ctrl+1` | Pre-Processing (CAD) | View |
| `Ctrl+2` | Post-Processing (Mesh) | View |
| `Ctrl+-` | Zoom Out | View |
| `Ctrl+Shift+0` | Reset Zoom | View |
| `F11` | Full Screen | View |
| `` Ctrl+` `` | Toggle Terminal | View |
| `Ctrl+Shift+P` | Command Palette | View |
| `Ctrl+Shift+L` | Toggle AI Chat | View |
| `Ctrl+Shift+Y` | Toggle Study Panel | View |
| `Ctrl+Shift+E` | Toggle Project Panel | View |
| `Ctrl+,` | Open Settings… | Settings |
| `F1` | Help for This Screen | Help |

<!-- reference:shortcuts-table:end -->

Fixed chords that are not menu accelerators:

- `Ctrl+Tab` / `Ctrl+Shift+Tab` cycle to the next / previous tab of the current mode; `Ctrl+1` … `Ctrl+9` (`Cmd` on macOS) go to the nth tab.
- `Ctrl+Z` / `Ctrl+Shift+Z` — **Edit ▸ Undo / Redo**, routed by focus: a text field or the editor gets the native undo, a Post-Processing tab undoes its last mesh operation (the item names it — *Undo Smooth*), a Pre-Processing tab its last edit (never past a save). A Post-Processing tab with nothing to undo disables the item, labelled *nothing to undo*.
- `Ctrl+X` / `Ctrl+C` / `Ctrl+V` / `Ctrl+A` — **Edit ▸ Cut / Copy / Paste / Select All** in whichever text field has focus (`Cmd` on macOS, where they only work through this menu).
- `Ctrl+Alt+R` reloads the focused document from disk, replaying applied edits (Post-Processing).
- `Ctrl+Plus` / `Ctrl+=` zoom the interface in (the Zoom Out / Reset Zoom twins are customisable, above); `Ctrl+Shift+I` toggles the developer tools of the current view.
- `Ctrl+K` opens the **Command Palette** anywhere except a focused viewer tab (the viewers keep `Ctrl+K` for their own command search); `F6` / `Shift+F6` move focus forward / backward through the visible regions.
- `Esc` leaves **View ▸ Presentation Mode** (opening a panel also leaves; panels keep their state, and the mode is not remembered across launches).
- **File ▸ Open Folder…** (sets the project folder; **Clear Project Root** reverts to inferring it), **File ▸ Open Recent** (one of the last ten files, in the mode it was opened in) and **File ▸ New Blank Model…** (an empty `.brep` to build from scratch, Pre-Processing) have no accelerator. Each Settings category heading has a **Help** button that opens its manual section; disabled Home buttons and menu items state why in their label or tooltip.

On macOS use `Cmd` instead of `Ctrl`.

**Command Palette** (**View ▸ Command Palette…**, `Ctrl+Shift+P`, or `Ctrl+K` anywhere except a focused viewer tab — the viewers keep `Ctrl+K` for their own command search) opens one searchable list over the whole app: every native menu item (with its menu path and accelerator; unavailable items are shown disabled, with the menu's reason in their label), every Settings row (choosing one opens Settings scrolled to and focused on that row), the open tabs of both modes, recent files, the Help examples, and the manual's pages by title. Type to filter — better matches rank first — then `Enter` (arrows/Home/End move; disabled rows are skipped) or click. While a CAD or mesh document is focused, that viewer's own presentation commands join the list too (framing, standard views, display toggles, panel reveals — the same allowlist the assistant's `app__view_commands` uses; commands that would edit, save or run are never offered), labelled by mode. `F1` while the palette is open opens the manual page for the highlighted item — the item's own page for manual entries, its Settings section for settings, the mode page for viewer/tab/recent entries, the tutorial for examples — and leaves the palette open. It adds no commands of its own: everything it finds already exists in a menu, a panel or a page, so a renamed menu item can never leave the palette pointing at nothing.

![The command palette filtering menu items](/screenshots/command-palette.png)

Inside the mesh view, `1`–`6` snap the camera to ±X/±Y/±Z and `i` to an isometric view.

**File ▸ Export Data Table…**, **File ▸ Stop Kratos Run**, **File ▸ Pack Time Series Into One File…** and **File ▸ Convert Results to Other Formats…** are also in the native menu: the mesh viewer contributes the first two to its own File strip (which KKSS hides in favour of the native menu bar), and the last two are reachable upstream only from the Command Palette and the Kratos Runs tree — neither of which KKSS runs. **Convert Results** turns a finished run's VTK frames into other formats (`.xdmf`, `.pvd`, `.exo`, `.msh`, `.med`) and asks which ones in a checklist (Space or a click toggles, Enter confirms, Esc cancels); a case whose Problemtype form lists formats under **Output ▸ also export as** converts them automatically when the run finishes.

**View** also carries **Reset Camera** and **Toggle Node IDs** for the focused Post-Processing tab, **Toggle Jobs**, **Toggle Study Panel**, and the Post-Processing **3D Renderer** radio.

A mesh tab with unsaved operations shows a dot in the tab strip; closing it, or quitting with one open, prompts Save / Don't Save / Cancel.

### Language and keyboard navigation

**Help → Examples** lists the eleven tutorial cases ([Geometry to results](/guide/tutorial-geometry-to-results)). Pick one, choose a destination folder, and KKSS unpacks the case there (asking before it replaces an existing folder) and opens its CAD geometry, ready to mesh and solve. Solver results are not included.

From a terminal, `kkss --example <id> [--into <folder>]` does the same without the menu: without `--into` it extracts to a fresh `KKSS Examples` folder under your documents (a second one if that already holds the case) and says where; with `--into` an existing `<id>` folder asks before replacing files. A link, `kkss://open?example=<id>`, always asks for the folder. A second launch is forwarded to the running window like a file. An unknown id is answered with the list of ids, and only examples shipped inside the app qualify; nothing is downloaded.

Choose **Settings → Language** to select English or Spanish. Restart KKSS for the change to reach menus, panels and dialogs. The mesh viewer (chrome and monitor prompts) follows this language; CAD-Preview stays English. Press `F6` to move forward through the visible regions and `Shift+F6` to move backward; hidden panels are skipped and closing a panel returns focus to the region that opened it. In the document tab strip, use the arrow keys or Home/End to move between tabs, Enter to activate a tab, and Delete to close it.

### Accessibility

What is tested automatically: an axe-core WCAG 2.1 A/AA pass over the app's own pages in both languages and all four themes (`tools/e2e/accessibility.mjs`), a layout audit for clipped or unnamed controls at three widths and four device scale factors, the task-state corpus, and a keyboard-only path (F6 region cycling, Ctrl+Tab/Ctrl+1 tab cycling, panel toggles and Escape — `tools/e2e/keyboard-path.mjs`). Modal surfaces carry dialog semantics: Home's workflow forms lock the rest of the page inert, focus their first field and return focus on close; the quick pick is a labelled dialog; chat approval prompts are alert dialogs whose arrival and decision are announced to assistive tech; toasts and queue/readiness/review status are live regions.

What is **not** covered by that: no manual screen-reader session (NVDA/VoiceOver/JAWS) has been driven through a full task yet, so announcements and focus order in practice are unverified beyond the automated checks; the two 3D viewers' canvases are outside the axe pass (their panels ride on the same semantics, the WebGL canvas itself has no text alternative); and mesh's stylesheet has no forced-colours rules yet. Disabled actions always state why (label suffix, tooltip or `aria-description`), which is the main non-visual affordance today.

Mesh mode also provides **Selection** in the toolbar, **Properties editor…** under Advanced, and **Probe line** inside Inspect. See [selection, Properties and line probes](./mesh-mode#selection-properties-and-line-probes) for editing, export and timeline behavior. The AI assistant can select entities by predicate and apply property or selection-based edits through the mesh tools.
