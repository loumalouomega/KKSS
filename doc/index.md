---
layout: home

hero:
  name: KKSS
  text: Keep Kratos Simple Stupid
  tagline: A cross-platform desktop app for pre- and post-processing Kratos Multiphysics simulations — CAD preparation and mesh/result inspection in one window.
  actions:
    - theme: brand
      text: Get Started
      link: /guide/getting-started
    - theme: alt
      text: Download
      link: /download
    - theme: alt
      text: Examples
      link: https://github.com/loumalouomega/KKSS-Examples
    - theme: alt
      text: View on GitHub
      link: https://github.com/loumalouomega/KKSS

features:
  - icon: 🔷
    title: Pre-Processing mode
    details: Choose project materials in Parts and share a view orientation with Mesh. Open STEP/IGES/BREP, STL/OBJ/PLY/glTF/3MF/AMF/USD/VRML/FBX, Collada .dae OpenSCAD .csg/.scad FreeCAD .FCStd and SALOME .xao models — plus VTK/MED/CGNS/Exodus/XDMF/MDPA as boundary surfaces via meshio++ — or start from a blank model, define parts, apply parametric edits with query-pinned operands (the Browser gives every unconsumed sketch its own row and splits the Origin group into per-axis and per-plane eyes), measure exactly and read mass properties, sketch with click-to-place/dimension tools and DXF import, manage frame members and mid-surface thickness Parts, cut to a symmetry half and shrinkwrap a mesh, annotate the view, and generate finite-element meshes with Gmsh, octree or the meshio++ volume chain, with quality statistics and unit-converted export; a clean closed mesh can be turned back into exact geometry with Fit to CAD (meshio++'s fitCad, checked by OpenCASCADE) — powered by the CAD-Preview engine (Three.js + OpenCascade WASM).
  - icon: 🔶
    title: Post-Processing mode
    details: Inspect MDPA models, VTK results, and 80 extended readable formats via meshio++ (Gmsh, Abaqus, Nastran, UNV, SU2, Exodus, CGNS, MED, GiD postprocess, EnSight Gold, Triangle, OpenFOAM, STEP/IGES/glTF solid surfaces, …) with combinable field modes (contour, isosurfaces, quivers, deformed shape), sphere/particle glyphs and face-normal checks, quality and mesh-size reports, click-to-inspect probing, threshold isolation, oblique clipping, time-series playback and resampling, split view with per-pane fields, a data table and time-series plots, curvature/flow analysis, durable viewport recording and export-fidelity reports, and 30+ mesh operations with undo/redo (smoothing, renumbering, partitioning, refinement, cropping, field calculator, merging, anisotropic and expression-driven MMG remeshing, graded tetrahedral adaptation); set up and run Kratos cases via built-in problemtypes, including two-way thermo-mechanical coupling on a shared mesh, material presets, per-case additional solver settings and the Flowgraph node-editor — powered by the VSCode-MDPA-Preview engine (vtk.js + MMG WASM).
  - icon: 🔀
    title: One toggle, two engines
    details: Find command highlights controls in either viewer. Switch instantly between modes; each keeps its loaded file, camera, and edit history. Both engines are the unmodified VS Code extensions, embedded as git submodules — upstream improvements arrive by bumping a submodule pointer.
  - icon: 🤖
    title: AI assistant
    details: A chat sidebar where an LLM (Anthropic Claude or any OpenAI-compatible backend) drives CAD editing, meshing, case setup, and Kratos simulations through the engines' MCP tool servers and the kratos-mcp-server. It assesses engineering limits and conservation balances, reads fatigue and wake statistics from explicit histories, aligns experimental sensor data, reports scaling/cost, dimensional, hydraulic and thermal budgets, compares refinement sequences and engineering revisions, integrates boundary load resultants, ranks solver records, diagnoses scalar transport, audits restraints, error budgets, near-wall resolution, adjoint gradients and stress recovery, benches material points, inspects nonlinear iterations, plans time-step cutbacks, tracks modes and harmonic response, evaluates design limits with governing events and checks section-cut free-body equilibrium, previews load combinations/envelopes, verifies manufactured solutions, analyzes buckling/post-buckling paths, nonmatching interfaces, partitioned coupling convergence, field differences on dissimilar meshes, staged loading/prestress, fracture benchmarks, free-surface/inundation benchmarks, particle/large-deformation validation, ROM validity maps, uncertainty/sensitivity, bounded calibration with held-out validation, adaptive experiment selection, reusable quantities of interest, benchmark-card replay checks, manuscript stale-evidence scans, manifest search/migration, claim-evidence audits, dependency-lock/offline-replay audit, selective-transfer planning, build-identity/checkout acceptance, portable workspace-profile reopening, regression bisection, storage-retention/restore verification, evidence-grounded literature reviews, multi-file manuscript diagnostics, reviewer response letters, archival RO-Crate audits, case-implementation traces, component-registration previews, multi-file refactor plans, cross-project link repairs, paper-library citation reconciliation, PDF evidence/OCR anchoring audits, lab notebook/decision history, cluster-array/restart-checkpoint plans, reviewed patch application previews, isolated agent experiment comparisons, runtime-installer audits, release self-test audits, child-process environment audits, Python/native debug session plans, trusted SSH development-root plans, Git remote/worktree plans, authenticated team-session audits, remote companion plans, figure/table recipe audits, contact/friction/joint verification, live MPI/scheduler verification, accessibility and display-scaling acceptance, remote-client acceptance, macOS signing, streamed-desktop acceptance, update-channel planning, container/GPU acceptance and Tauri host feasibility from explicit inputs, reports session usage and provider quota, and exports a reviewed redacted record. Conversations are saved and listed, so nothing is lost on quit.
  - icon: 🧰
    title: Built-in workbench
    details: An embedded terminal (node-pty + xterm.js) for launching Kratos runs, a CodeMirror text editor for input files and scripts, and in-app update checks against GitHub Releases.
  - icon: 📦
    title: Cross-platform
    details: Windows, macOS, and Linux installers built and published automatically on every release tag — with in-place auto-update on Windows and the Linux AppImage.
---

## The two modes at a glance

| 🔷 Pre-Processing | 🔶 Post-Processing |
| --- | --- |
| ![CAD mode — STEP model with parts, edits and FE meshing panels](/screenshots/cad-viewer.png) | ![Mesh mode — MDPA model with outline, edit history and mesh modification](/screenshots/mesh-viewer.png) |

## Quick start

Section Designer reads signed shear and bending diagrams for static two-node CrLinear beams. Re-run older spatial portal cases to correct the sample locations.

KKSS 4.6.0 includes CAD 4.10.0 and Mesh 6.12.0. Loop nesting in CAD and beam section calculations in Mesh work offline with the bundled geometry kernel.

1. Grab the installer for your platform and architecture from the [download page](/download) (AppImage/deb, NSIS installer, or dmg).
2. Launch **KKSS** and pick a task on the home screen — **🔷 Pre-Processing** (CAD), **🔶 Post-Processing** (mesh/results), or the text editor. The toolbar switches screens at any time (`Ctrl+0` returns Home).
3. Press `Ctrl+O` (or click **Open…**) and pick a model: CAD files open in Pre-Processing mode, `.mdpa`/VTK files in Post-Processing mode.

See [Getting Started](/guide/getting-started) for a tour of both modes. Something not working? See [Troubleshooting](/guide/troubleshooting) and [Known limitations](/guide/known-limitations).
