# Coming from Salome

Salome's shape (geometry workbench → SMESH groups and mesh → a study that runs an external solver → VISU post-processing) is the shape KKSS has, with the workbenches renamed: CAD-Preview for geometry, the mesh viewer's FE Mesh and problemtype panels for meshing and solver setup, and the guided study queue when you want geometry → mesh → case → solve → review as one approved plan. MED is a first-class citizen on both sides through meshio++.

<!-- reference:migration-salome:begin -->

| There | Here | Reference |
| --- | --- | --- |
| Geometry builder (primitives, booleans, sewing) | CAD edit ops: booleans, primitives, feature modeling | [cad-mode § reading-the-window-at-a-glance](/guide/cad-mode#reading-the-window-at-a-glance) |
| SMESH meshing (Netgen/Gmsh) | FE Mesh panel engines incl. meshcad/meshiopp | `cad__generate_mesh` |
| MED files (mesh and field) | Meshio++ MED reader/writer | `mesh__mesh_convert` |
| XAO geometry with groups | Opens with its groups as Parts; any B-rep model exports back to XAO | `cad__export_brep` |
| Groups of elements/nodes | SubModelParts and named selection sets | `mesh__mesh_select` |
| Study/post-processing (VISU) | Field panel, timelines and the case/queue review | [mesh-mode § selection-properties-and-line-probes](/guide/mesh-mode#selection-properties-and-line-probes) |
| Code_Aster study workbench | Kratos problemtypes and the guided queue (no second solver) | [getting-started § guided-simulation-work](/guide/getting-started#guided-simulation-work) |
| Salome Python console / scripts | Headless CLI and the assistant's MCP tools | [getting-started § ai-assistant](/guide/getting-started#ai-assistant) |
| Export to UNV/Medit/CGNS | Meshio++ writers in Mesh Convert | `mesh__mesh_convert` |

<!-- reference:migration-salome:end -->

## Bring your geometry or mesh {#bring-a-study}

Choose the file that holds what you want to keep.

- **Geometry, to mesh here.** In SALOME, export the shape with its groups as **XAO**, with the shape inside the file. Open it in Pre-Processing, or pick it in **New simulation**. Each group becomes a Part with the same name, ready for supports, loads and materials.
- **A finished mesh.** Export it from SMESH as **MED** and open it in Post-Processing. Its groups become SubModelParts, and a case can start from it directly. MED files up to version 4.1 open; for a newer one, KKSS says so, and you can export it again as MED 4.1.

Both routes keep the group names, but the solver files write a space as an underscore ("Fixed end" becomes `Fixed_end`). Check the length unit: XAO states none, and CAD mode reads millimetres.

One cantilever, written as XAO and as MED by Gmsh and solved in Kratos through its two groups, moved 0.1904 mm and 0.1905 mm. Beam theory gives 0.192 mm.

SALOME's own study file (`.hdf`) does not open here.

The one real difference: there is no second solver. Salome studies often end in Code_Aster; KKSS generates and verifies Kratos cases only — the queue can run any command a user's own case script starts, without KKSS claiming its results (see [Known limitations](/guide/known-limitations)). For picking the Kratos setup that matches a physics question, see [Which problemtype for which problem](/guide/choosing-a-problemtype).
