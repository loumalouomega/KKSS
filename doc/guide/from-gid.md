# Coming from GiD

Most Kratos users arrive with a GiD habit: a problemtype whose `.bas` templates define groups and conditions, entities assigned by group, a mesh generated in GiD, and `.post.*` results read back into GiD on its own timeline. KKSS covers the same decisions with different names — geometry and meshing in Pre-Processing, case setup and results in Post-Processing, and the guided study queue on Home when you want the whole chain as one plan.

<!-- reference:migration-gid:begin -->

| There | Here | Reference |
| --- | --- | --- |
| Groups (gid problemtype `.bas` groups) | SubModelParts in Post-Processing, Parts in CAD | [mesh-mode § problemtypes-kratos-case-setup](/guide/mesh-mode#problemtypes-kratos-case-setup) |
| Conditions assigned per group/entity | Problemtype Conditions on SubModelParts | [mesh-mode § problemtypes-kratos-case-setup](/guide/mesh-mode#problemtypes-kratos-case-setup) |
| GiD materials (`.mat`, problemtype-defined) | Mesh material presets and CAD Part material/density | `mesh__material_preset_list` |
| Mesh generation (GiD mesher) | FE Mesh panel (Gmsh, octree, meshcad, meshiopp engines) | `cad__generate_mesh` |
| `.post.msh` / `.post.res` results | Meshio++ readers and the timeline/Field panel | [mesh-mode § timeline-discovery](/guide/mesh-mode#timeline-discovery) |
| Animation (time-step playback) | Timeline scrubber, frame cache and recording | `kratos.preview.frameCacheMb` |
| Custom problemtype (`.tcl`, GiD scripting) | Workspace `.js`/`.py` problemtypes (sandboxed / Pyodide) | [problemtypes § assistant-and-mcp](/guide/problemtypes#assistant-and-mcp) |
| Batch execution outside the GUI | Guided queue and `kkss --headless study run` | [getting-started § guided-simulation-work](/guide/getting-started#guided-simulation-work) |
| GiD macros | CAD saved macros and mesh op recipes | [cad-mode § sidecar-files](/guide/cad-mode#sidecar-files) |
| Solving with another solver from GiD | Not offered — KKSS generates and verifies Kratos cases only | [Known limitations](/guide/known-limitations) |

<!-- reference:migration-gid:end -->

Two differences worth knowing up front:

- **A group is a SubModelPart, not a GiD group.** Assignments in the Post-Processing sidebar (conditions, materials, loads) attach to SubModelParts you create from selections, properties, formulas or rules. Rules re-derive membership after mesh operations; named parts ride the sidecars listed in [Sidecar files](/guide/cad-mode#sidecar-files).
- **Results are read from the solver's own output processes**, not a GiD postprocess file: configure VTK/XDMF/GiD output in the case (the generated cases do this for you), and KKSS discovers the entrypoints and timelines itself — see [Timeline discovery](/guide/mesh-mode#timeline-discovery).

If you are choosing a solver setup rather than translating one, start from [Which problemtype for which problem](/guide/choosing-a-problemtype).
