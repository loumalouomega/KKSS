# Coming from ParaView

ParaView's pipeline — reader, filter, filter, render — maps onto KKSS differently: there is no filter graph to build, because the mesh submodule's viewer carries the common operations itself (field colouring, clipping, selection, streamlines) and its mesh operations cover the rest as recipes you can run from the sidebar, the command line, or the assistant. Opening a result file lands you in Post-Processing with its timeline ready; nothing needs to be connected to anything.

<!-- reference:migration-paraview:begin -->

| There | Here | Reference |
| --- | --- | --- |
| Clip / Slice filters | Clip plane or a round or box cut in the viewer; slice as a mesh operation | `mesh__mesh_derive` |
| Contour filter | Field colouring with range/threshold in the Field panel | [mesh-mode § import-meshes-and-work-with-field-units](/guide/mesh-mode#import-meshes-and-work-with-field-units) |
| Threshold filter | Selection by field window (formula sets) | `mesh__mesh_select` |
| Calculator filter | Derived fields (Variables panel / mesh_derive) | `mesh__mesh_derive` |
| Glyph filter | Vector/sphere/beam rendering in the Field panel | [mesh-mode § reading-the-window-at-a-glance](/guide/mesh-mode#reading-the-window-at-a-glance) |
| Stream Tracer | Streamlines panel (seeded traces, worker-traced; also lines along the principal stress) | [mesh-mode § reading-the-window-at-a-glance](/guide/mesh-mode#reading-the-window-at-a-glance) |
| Programmable Filter (Python) | Not offered — mesh operations and the meshio companion probe instead | [Known limitations](/guide/known-limitations) |
| Animation timeline | Timeline scrubber with frame cache | `kratos.preview.frameCacheMb` |
| Spreadsheet / data table view | Data-table export and the plot builder's tables | `mesh__mesh_export_table` |
| Save/export (CGNS, Exodus, VTK…) | Mesh Convert across the meshio++ format list | `mesh__mesh_convert` |

<!-- reference:migration-paraview:end -->

The honest gaps, also in the table above: there is no programmable filter and no Python shell inside the viewer (the [Known limitations](/guide/known-limitations) page lists what else is not carried over). Work that needs a custom derived field belongs in a mesh operation (`mesh__mesh_derive` and friends run headlessly too), not in a script. For choosing the solver setup that produces the data in the first place, see [Which problemtype for which problem](/guide/choosing-a-problemtype).
