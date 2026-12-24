# AI companion: run the structural cantilever

This walkthrough drives the same cantilever as the [manual structural tutorial](/guide/tutorial-structural) through KKSS's chat panel. CAD and mesh calls go to the bundled MCP servers. **Every path sent to a tool must be absolute**; set a project folder in **File → Open Folder…** and ask the assistant to confirm destinations before it writes. The local solver interpreter must import Kratos 10.4.3 and StructuralMechanicsApplication; configure it in **Settings → Simulation → kratos.pythonPath** and use **Check environment** before starting.

The transcript below is labelled as a scripted capture. Its local OpenAI-compatible provider returns fixed responses so the chat is reproducible; KKSS still executes the real CAD/mesh tools and the real Kratos solver. The capture uses a temporary workspace, contains no API key, and is reopened through the app's normal conversation history.

## Prepare a workspace

Download the [structural case](/examples/tutorials/structural.zip), extract it in a project folder, and make a working copy of `cantilever.stp`. Keep that copy and its sidecars together. In the prompts below, replace `/absolute/path/to/cantilever.stp` and `/absolute/path/to/mesh.mdpa` with the full paths on your computer. Do not type `$WORK` literally: tools do not expand shell variables.

The copied STEP starts from the shipped 3 × 4 × 5 mm block. The case is 18 × 4 × 5 mm after the sixfold X scale. Its named parts are `Solid` (body), `Support` (`face-3`, fixed) and `Load` (`face-1`, loaded). The mesh export uses **metres**. The structural properties are E = 210 GPa and ν = 0.3; the fixed displacement is zero and the pressure is 100 kPa in −Z. The state uses a 1 s end time and 0.125 s step.

## Prompts to copy

1. Inspect the absolute STEP path. Ask the assistant to use `cad__load_model`, report the bounding box and face ids, and make no changes.
2. Ask it to preview scaling `solid-0` by `[6, 1, 1]` about the origin using `cad__apply_edit_ops`. In the approval card, choose **Validate (dry run)**. Read the validation report, then choose **Deny**. A dry run validates the requested operation without writing; denying leaves the source and sidecars unchanged.
3. Repeat the same scale prompt. Review the arguments and choose **Allow**. Ask it to create the three named parts using `cad__set_part`, then request `cad__render_snapshot` so the four labelled model views appear in chat.
4. Ask it to export `/absolute/path/to/mesh.mdpa` from the CAD file using `cad__export_mesh`, `mdpaElements`, first-order 3D Gmsh elements at 0.8 mm, and unit `m`. Approve the export. Then ask `mesh__problemtype_describe` for the structural defaults and `mesh__case_write_state` to save the case values above on the exported mesh.
5. Ask it to call `mesh__case_generate` and show the generated inputs. Review and approve the write. Before running, use `mesh__case_validate` if the generated sidecar or material assignments need a check.
6. Ask it to run `mesh__case_run` with the absolute Python interpreter path, `extraEnv: {"OMP_NUM_THREADS":"2"}`, and `waitSeconds: 0`. This returns promptly while the solver runs. Ask it to poll `mesh__case_status` until the run finishes; the returned `logFile` path can be opened in a terminal or editor to inspect the solver output. A process launch by itself does not establish a successful solve.
7. Ask it to use `mesh__case_evaluate_quantity` on the final VTK file with the run id from `mesh.kratosrun.json`, field `DISPLACEMENT`, kind `Nodal`, component `z`, reduction `max`, time 1 s and unit `mm`. The published result is about +0.000589 mm under this pressure/normal convention. Compare its magnitude with the 0.000600 mm beam reference and the 25% tolerance in the [structural result check](/guide/tutorial-structural#verified-result). Open results, select `DISPLACEMENT` in **Field**, enable **Deformed**, keep **Deform by** on `DISPLACEMENT`, and use **Warp scale** 1000× to see the scaled shape. Select `VON_MISES_STRESS` to inspect stress. For histories and signed support reactions, build a plot from your own run in the [scientific plots](scientific-plots) builder.
8. Follow up with the new review tools. Ask it to run `mesh__case_validate` on the mesh and report the structured error/warning/info findings (a fresh generation with physical density is clean; the published structural archive already carries the physical steel density of 7850 kg/m³, so only a non-positive `DENSITY` produces the `DENSITY must be greater than zero` error). Ask it to read `mesh__case_convergence` (finished runs carry `kkss-convergence-v2.jsonl` with a conservative verdict; older archives answer `status:"none"` as unavailable) and to list `mesh__case_monitors` with `action:"list"` (older archives list empty until a monitor is set). For batch work, ask it to plan `mesh__mesh_batch_transform` with `dryRun:true` over the mesh — the plan names the output and manifest without writing anything. For compressed geometry, ask it to `cad__load_model` on `cad/examples/GLTF/cube-draco.glb` or `cube-meshopt.glb`: both open as a 12-triangle boundary surface.
9. Open the final VTK file in Post-Processing and ask **“Show me the von Mises stress on the result that is open.”** The assistant calls `app__view_field`, which sets the field on screen (it can also take a component and a colour range) and changes no file.

   ![The open result coloured by von Mises stress after asking the assistant](/screenshots/tutorial-ai-show.png)

The real tool names are `cad__load_model`, `cad__apply_edit_ops`, `cad__set_part`, `cad__render_snapshot`, `cad__export_mesh`, `mesh__problemtype_describe`, `mesh__case_write_state`, `mesh__case_generate`, `mesh__case_validate`, `mesh__case_run`, `mesh__case_status`, `mesh__case_evaluate_quantity`, `mesh__case_convergence`, `mesh__case_monitors`, `mesh__mesh_batch_transform` and `app__view_field`. CAD mesh generation and Kratos runs can take time; use the Jobs panel for Kratos MCP server jobs, or the mesh case sidecar and log for `mesh__case_run`. They are separate run systems.

To use a different local model, replace the geometry path and ask the assistant to inspect its current entity inventory before making Parts or operations. For a fluid, thermal, potential-flow or shallow-water case, use the corresponding [manual tutorial](/guide/tutorial-geometry-to-results) as the source of truth for boundary conditions and values.

## Scripted local-provider capture

The following conversation is produced by the reproducible local fixture and checked against a real solve. Paths are shortened to `$WORK` here; the provider itself uses a temporary absolute directory. Tool-call cards include the actual arguments in KKSS, and the approval decisions are persisted in the conversation.

![The scripted cantilever conversation reopened from chat history](/screenshots/tutorial-ai-chat.png)

Read the [full scripted transcript](/guide/tutorial-ai-transcript), including the recorded checks and measured result.

> **User:** Inspect `$WORK/cantilever.stp`, preview the sixfold X scale, then let me decide.
>
> **Assistant:** The model is 3 × 4 × 5 mm. The scale operation validates without writing. You denied the proposed call, so the geometry and sidecars are unchanged.
>
> **User:** Apply that scale, make `Solid`, `Support` and `Load`, and show me a snapshot.
>
> **Assistant:** The 18 × 4 × 5 mm cantilever and three named parts are ready. The snapshot shows the model from four labelled views.
>
> **User:** Export a 0.8 mm first-order tetrahedral mesh to metres, write the structural case, generate it and start the solver in the background.
>
> **Assistant:** The MDPA mesh and generated case are ready. The run was started with two OpenMP threads; I am checking the run receipt and log.
>
> **User:** Evaluate the maximum Z displacement at the final time.
>
> **Assistant:** The published solver result is +0.000589 mm, versus a 0.000600 mm beam reference magnitude (1.79% relative error). `VON_MISES_STRESS` is also present in the solver output.
>
> **User:** Show me the von Mises stress on the result that is open.
>
> **Assistant:** The open result is now coloured by von Mises stress.

The scripted provider does not import a chat transcript. To reopen the saved conversation, use the chat header's **Conversations** button; after an app restart, select the saved entry from the same history list. Restoring it displays the prior tool cards and decisions without rerunning them.
