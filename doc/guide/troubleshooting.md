# Troubleshooting

Symptom → likely causes → what to do. For what is *not supported*, see [Known limitations](/guide/known-limitations).

## Generate is refused, or Run is disabled

- The environment check failed: open Home ▸ **Check environment**. A missing interpreter or Kratos application disables the Problemtype Run action and guided launches; fix **Settings ▸ Kratos ▸ Python Path** and check again, or use Home's **Install Kratos solver…** to let KKSS build a verified runtime of its own.
- Required fields of the problemtype are empty: the refusal lists them.

## A run reads *uncertain*

KKSS could not confirm the outcome (the launcher died, fewer MPI ranks started than requested, or the app quit mid-launch). It is **never** resubmitted automatically. Inspect the run directory and the solver log, then start a new run deliberately.

## A solve never converges

Exit code 0 does not mean convergence. Open the run review: the convergence monitor shows the solver-published residuals, or says why none are available. Reduce the time step, tighten the mesh, or check boundary conditions.

## Results do not appear

- Output settings in the generated `ProjectParameters.json` decide the format; a missing or unsafe configured output is reported as a finding.
- XDMF/HDF5 output cannot be read back yet (see limitations); switch to VTK or GiD.

## The assistant's Kratos tools are missing

The Kratos server runs through `uvx`. If uv is missing the chat shows a setup banner with an **Install** button; use it, or install uv yourself and press retry. CAD and mesh tools stay available meanwhile.

## A view goes blank (graphics context lost)

A CAD view whose WebGL context was lost stays open but blank — the document is untouched. KKSS shows a toast with **Restore view**, which reloads the document in that tab (view state such as the camera resets; your edits are on disk in the sidecars). This is most common with SwiftShader (the streamed web deployment) on very large models. The mesh viewer has no equivalent detection yet: reload its tab from **File ▸ Reload** equivalents (close and reopen the file) if it stays blank. Oversized CAD files ask before tessellation starts, using the same size threshold as the mesh summary view (**Settings ▸ Mesh Viewer ▸ Large-Mesh Summary Threshold**); set it to 0 to always open in full. Mesh files whose header declares point/cell counts (legacy VTK, VTU/VTP family, Gmsh) get the same courtesy from the declared counts: when the rough in-viewer estimate (about 96 bytes per point plus 64 per cell) exceeds a quarter of machine memory (capped at 2 GB), KKSS asks before opening — a compressed file can be small on disk and still be too large for one renderer. Renderer views run with a 4 GB JS heap ceiling (override `KKSS_RENDERER_HEAP_MB`; Export Diagnostics records the effective value).

## A remote host cannot be reached
Run `ssh -o BatchMode=yes <host> true` in a terminal: it must succeed without any prompt. Fix keys or the agent, then retry. A host that only accepts a password works differently: open **View ▸ New Remote Shell…**, sign in there, and batch operations reuse that session (see [Remote Sessions](/guide/remote-sessions)).

## Reporting a problem

**Help ▸ Export Diagnostics…** writes one zip you choose the location of: app, Electron and Kratos MCP versions, platform, every setting (secrets reduced to *set / not set*), the MCP server statuses, the selected run's receipt, environment report and solver-log tails, and a `manifest.json` listing each file. Home and temporary paths are replaced by placeholders and nothing is sent anywhere; review it, then attach it. **Help ▸ Report an Issue…** instead drafts a short GitHub issue (version and platform facts only, paths scrubbed) for you to review in a dialog; nothing is sent — and nothing is attached — until you choose **Open on GitHub**, which opens the prefilled page in your browser. Also attach the app version (Help ▸ About), the generated case folder, the solver log and, if the app crashed, the renderer-crash toast text. Home paths in logs may identify you; remove them before sharing. If the app itself crashed, Chromium's crash handler leaves a native dump on this computer (never uploaded; there is no crash-report server). When you export diagnostics and dumps exist, the app asks whether to include the newest few (at most 5 and 20 MB); the default is **Don't include**, because a dump is a memory snapshot that can contain file paths and fragments of open documents. `crash-dumps.json` in the bundle lists them either way.

## Coming from GiD

| GiD | KKSS |
| --- | --- |
| Problemtype | Kratos Problemtype (mesh-mode sidebar) |
| Condition | Boundary condition card bound to a SubModelPart |
| Group / layer | SubModelPart / view layer |
| `.post.bin` | Result file opened in Post-Processing mode |

## A solver or `uv` behaves differently inside the packaged app

KKSS removes variables the packager sets for itself (`LD_LIBRARY_PATH`, `APPDIR`, `APPIMAGE`, `PYTHONHOME`, Electron switches, AppImage `PATH` entries) from the environment of Python, Kratos, uv and the terminal. If a tool still loads the wrong library, run `env` in the terminal panel and include it in your report.
