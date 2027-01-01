<div align="center">
  <img src="icons/app/icon-256.png" alt="Tessellated lips above KKSS, with a wireframe K that reads as an I" width="96" height="96" />
  <h1>KKSS — Keep Kratos Simple Stupid</h1>
  <p>Prepare geometry, generate meshes, run <a href="https://github.com/KratosMultiphysics/Kratos">Kratos Multiphysics</a> simulations and explore results in one desktop app.</p>
  <p>
    <a href="https://loumalouomega.github.io/KKSS/download"><strong>Download KKSS</strong></a> ·
    <a href="https://loumalouomega.github.io/KKSS/">Documentation</a> ·
    <a href="https://loumalouomega.github.io/KKSS/guide/tutorial-geometry-to-results">Tutorials</a> ·
    <a href="https://github.com/loumalouomega/KKSS-Examples">Examples</a> ·
    <a href="CHANGELOG.md">Changelog</a>
  </p>
  <a href="https://github.com/loumalouomega/meshioplusplus">
    <img src="https://raw.githubusercontent.com/loumalouomega/meshioplusplus/master/doc/logo/powered-by-meshioplusplus.svg" alt="Powered by meshio++" width="240">
  </a>
</div>

[![CI](https://github.com/loumalouomega/KKSS/actions/workflows/ci.yml/badge.svg)](https://github.com/loumalouomega/KKSS/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/loumalouomega/KKSS)](https://github.com/loumalouomega/KKSS/releases) [![Docs](https://img.shields.io/badge/docs-online-blue)](https://loumalouomega.github.io/KKSS/) [![Electron](https://img.shields.io/badge/Electron-44-9feaf9?logo=electron)](https://www.electronjs.org/) [![Rust](https://img.shields.io/badge/Rust-WASM%20core-dea584?logo=rust&logoColor=white)](crates/kkss-core) [![TypeScript](https://img.shields.io/badge/TypeScript-7.x-blue?logo=typescript)](https://www.typescriptlang.org/) [![License](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

[![Laminar flow around a circular obstacle in KKSS. Sketch the channel, name boundaries, mesh with Gmsh, set flow conditions, run Kratos and inspect the velocity field.](images/workflow.gif)](https://loumalouomega.github.io/KKSS/guide/tutorial-fluid)

**Flow around an obstacle** · [Follow the walkthrough](https://loumalouomega.github.io/KKSS/guide/tutorial-fluid) · [Download the case and verification record](https://loumalouomega.github.io/KKSS/examples/tutorials/fluid.zip)

## Get started

CAD and Mesh share **Settings → General → Up Axis**. Use [project materials in CAD Parts](https://loumalouomega.github.io/KKSS/guide/cad-mode#use-a-project-material) to carry material choices into the mesh handoff and review them before solving.

[Install KKSS](https://loumalouomega.github.io/KKSS/download) on Windows or Linux (x64 or ARM64) or macOS (Apple Silicon). You can inspect geometry, meshes and saved results without installing Kratos.

- **Explore a solved case.** Open a VTK file from the [worked examples](https://loumalouomega.github.io/KKSS/guide/tutorial-kratos-examples) in **Post-Processing**. Choose a field and step through the [results timeline](https://loumalouomega.github.io/KKSS/guide/tutorial-reading-results).
- **Run your own case.** Set the Kratos Python interpreter in **Settings → Simulation**, then select **Check environment** on Home. Follow the [cantilever](https://loumalouomega.github.io/KKSS/guide/tutorial-structural), [heat transfer](https://loumalouomega.github.io/KKSS/guide/tutorial-thermal) or [fluid flow](https://loumalouomega.github.io/KKSS/guide/tutorial-fluid) tutorial.
- **Check a simulation.** Compare [three mesh resolutions](https://loumalouomega.github.io/KKSS/guide/verification) for an end-loaded cantilever and a heated slab. Download inputs, measured errors and equilibrium checks for each mesh.
- **Try a tutorial in KKSS.** Open **Help ▸ Examples ▸ Example gallery…** to browse screenshots offline, filter by physics family and choose a case. KKSS asks before connecting and verifies every file before offering to open the mesh. The bundled examples remain available offline. [Run and check the cantilever](doc/guide/getting-started.md#download-a-tutorial).
- **Browse every example.** The [KKSS-Examples repository](https://github.com/loumalouomega/KKSS-Examples) collects solver-verified tutorial cases with their inputs, verification records and screenshots, plus the worked Kratos reference cases, the mesh → CAD example and the OpenSCAD example.

Choose **Settings → Open Settings → Appearance** to change the interface colors across both viewers. Use the navigation cube to switch views or roll the camera.

Switch between **Pre-Processing** and **Post-Processing** without losing your files, camera positions or edit history. Press `Ctrl+0` to return Home.

Use **Find command…** in the top toolbar to locate a control. Search for a tool such as Fillet or Quality and press Enter to highlight it without running it. For a damaged surface mesh, open **Repair Mesh** in Pre-Processing to inspect defects and save a repaired STL copy.

## Explore KKSS

<details>
<summary><b>CAD and meshing</b> — geometry, named Parts and finite element meshes</summary>

Open a STEP, IGES or BREP model, [evaluate an OpenSCAD design](https://loumalouomega.github.io/KKSS/guide/tutorial-openscad) or start with a sketch. Edit dimensions, inspect surfaces and name the Parts that will become regions in your simulation.

Sketch with click-to-place tools, dimensions, reference images and trim/extend; import DXF; manage frame-profile libraries and cut lists; cut to a symmetry half; extract mid-surface thickness Parts; shrinkwrap a mesh onto a target; or generate a mesh with Gmsh, octrees or meshio++, check element quality and export to MDPA. To work in the other direction, [fit a CAD solid to a closed surface mesh](https://loumalouomega.github.io/KKSS/guide/tutorial-mesh-to-cad).

[CAD guide](https://loumalouomega.github.io/KKSS/guide/cad-mode) · [Supported file formats](https://loumalouomega.github.io/KKSS/guide/file-formats)

</details>

<details>
<summary><b>Simulation and studies</b> — case setup, solver runs and comparisons</summary>

[Choose a problemtype](https://loumalouomega.github.io/KKSS/guide/choosing-a-problemtype) to define materials, loads, boundary conditions and solver settings. Generate the input files, inspect them in the editor and run the case. Track progress and review convergence data when the solver provides it.

Use [Project Hub](https://loumalouomega.github.io/KKSS/guide/project-hub) to save study snapshots and share files. [Guided simulations](https://loumalouomega.github.io/KKSS/guide/getting-started#guided-simulation-work) let you queue runs, sweep parameters and compare mesh refinements; run reviews assess user-entered limits, including signed conservation balances with explicit term origins and near-zero handling.

</details>

<details>
<summary><b>Mesh editing and results</b> — fields, animation and scientific plots</summary>

Inspect mesh quality, edit SubModelParts, transfer fields or adapt a mesh with MMG. Compare fields side by side, overlay vectors on contours or animate a deformed shape.

Probe a line through the model or track values over time. Save plot recipes, export data to CSV or save figures as PNG or SVG.

[Mesh guide](https://loumalouomega.github.io/KKSS/guide/mesh-mode) · [Scientific plotting](https://loumalouomega.github.io/KKSS/guide/scientific-plots)

</details>

<details>
<summary><b>Workspace and automation</b> — remote files, Studio and the optional AI assistant</summary>

- Open a project folder, use the built-in terminal or connect to a [remote host over SSH](https://loumalouomega.github.io/KKSS/guide/remote-sessions). Configure Google Drive, Dropbox or OneDrive in **Settings → Cloud Accounts**.
- Use [KKSS Studio](https://loumalouomega.github.io/KKSS/guide/studio) to build and debug Kratos, take research notes (with an incremental local vault index and saved metadata queries) and compile LaTeX manuscripts.
- Open the [assistant](https://loumalouomega.github.io/KKSS/guide/getting-started#ai-assistant) with `Ctrl+Shift+L` to [work through a simulation in chat](https://loumalouomega.github.io/KKSS/guide/tutorial-ai-simulation). It reports provider-quota/turn metrics, exports a reviewed redacted session record, and runs uniaxial fatigue, unsteady wake-statistics, sensor-alignment, scaling/cost, dimensional-audit, hydraulic, thermal-budget, refinement-study, change-review, load-resultant, solver-comparison, scalar-transport, restraint-audit, error-budget, near-wall, adjoint-gradient, stress-recovery, material-point, nonlinear-iteration, time-step, mode-tracking, design-limits, section-cuts, load-combination/envelope, manufactured-solution, buckling-path, nonmatching-interface, partitioned-coupling, field-difference, staged-loading, fracture-benchmark, free-surface, particle-validation, ROM-validity, uncertainty/sensitivity, bounded calibration, adaptive experiment selection, reusable quantity, benchmark-card replay, manuscript-staleness, manifest-search, claim-evidence, dependency-lock/offline-replay, selective-transfer, build-identity/checkout, portable-workspace-profile, regression-bisection, storage-retention/restore, evidence-grounded literature-review, multi-file manuscript-diagnostics, reviewer-response, archival-package, case-implementation trace, component-registration preview, multi-file refactor planning, cross-project link repair, paper-library citation reconciliation, PDF evidence/OCR anchoring audit, lab notebook/decision history, cluster-array/restart-checkpoint planning, reviewed patch application preview, isolated agent experiment comparison, runtime-installer audit, release self-test audit, child-process environment audit, Python/native debug session planning, trusted SSH development-root planning, Git remote/worktree planning, authenticated team-session audit, remote companion planning, figure/table recipe audit, contact/friction/joint verification, live MPI/scheduler verification, accessibility and display-scaling acceptance, remote-client acceptance, macOS signing, streamed-desktop acceptance, update-channel planning, container/GPU acceptance and Tauri host feasibility analyses from explicit inputs and histories. Review tool arguments before approving file changes or solver runs. You can also [add tools](https://loumalouomega.github.io/KKSS/guide/assistant-extensions) or [connect an external MCP client](https://loumalouomega.github.io/KKSS/guide/getting-started#use-your-own-mcp-client).

</details>

## Build and deploy

Section Designer reads signed shear and bending diagrams for static two-node CrLinear beams. Re-run older spatial portal cases to correct the sample locations.

KKSS 4.6.0 bundles CAD 4.10.0, Mesh 6.12.0 and the shared Problemtypes checkout. CAD loop nesting and Mesh section analysis use the bundled KKSS-Common geometry kernel offline.

The workflow fallbacks share polygon clipping and use [kkss-common](https://www.npmjs.com/package/kkss-common) 1.0.3 (MIT) for large batches. The build stages the Node entry point, Wasm and license in `out/kkss-common/`. Run `node tools/check-wasm.mjs` after building to verify the staged binaries.

<details>
<summary><b>Build from source</b> — desktop app, tests and packaging</summary>

Use Node.js 22.12 or newer. KKSS checks out CAD, Mesh and [KKSS-Problemtypes](https://github.com/loumalouomega/KKSS-Problemtypes) as three sibling submodules. The CAD **Simulation** panel and Mesh share the same case declarations and editor.

```bash
git clone --recurse-submodules https://github.com/loumalouomega/KKSS.git
cd KKSS
npm ci
npm run submodules:install
npm start
```

After building, run `npm run smoke` for the core viewer checks or `npm run e2e` for the Electron acceptance suite (`xvfb-run -a npm run e2e` on headless Linux). Run `npm run dist` to package installers in `release/`.

KKSS embeds [CAD-Preview](https://github.com/loumalouomega/CAD-Preview) and [VSCode-MDPA-Preview](https://github.com/loumalouomega/VSCode-MDPA-Preview) in Electron. A [Rust/WebAssembly core](crates/kkss-core) handles convergence analysis.

[Architecture and development](https://loumalouomega.github.io/KKSS/guide/development) · [Contributing](CONTRIBUTING.md)

</details>

<details>
<summary><b>Run in a browser with Docker</b> — stream the desktop app over noVNC</summary>

```bash
docker run -d -p 127.0.0.1:6080:6080 --shm-size=1g ghcr.io/loumalouomega/kkss:latest
```

Open <http://localhost:6080/> and sign in. The [web deployment guide](https://loumalouomega.github.io/KKSS/guide/web-deployment) covers authentication, persistent storage, Docker Compose and security.

Images for Linux amd64 and arm64 are available on [GHCR](https://github.com/loumalouomega/KKSS/pkgs/container/kkss) and [Docker Hub](https://hub.docker.com/r/vmataix/kkss). The amd64 `<version>-kratos` variant includes a solver environment for offline use.

</details>

## License

KKSS is licensed under [AGPL-3.0-or-later](LICENSE). It bundles CAD-Preview and VSCode-MDPA-Preview (both MIT) and KKSS-Problemtypes (AGPL-3.0-or-later). The WebAssembly modules CAD-Preview ships keep their own GPL and LGPL licences, listed in its [third-party notices](https://github.com/loumalouomega/CAD-Preview/blob/master/THIRD_PARTY_NOTICES.md).
