/**
 * Which MCP tools the assistant may run without asking.
 *
 * Pure — no `electron`, no `node:*` — so `test/` imports it directly (the same
 * rule as transcript.ts and transcriptStoreCore.ts). The approval *mode* is
 * passed in rather than read from stateStore, which would drag Electron in.
 *
 * **The classification is KKSS's, not the servers'.** MCP's `Tool.annotations`
 * (`readOnlyHint`, `destructiveHint`, …) look like exactly what this needs, and
 * are deliberately not used: the SDK's own type declarations say *"Clients
 * should never make tool use decisions based on ToolAnnotations received from
 * untrusted servers"*, and as of cad 1.13.0 / mesh 3.21.0 no bundled tool
 * declares any anyway. Two other shortcuts are rejected for the same reason:
 *
 * - **No name-prefix heuristic** (`list_*`/`get_*` ⇒ read). Inferring "safe"
 *   from a name the server chose is the same untrusted input, with worse
 *   evidence — and `problemtype_list` is precisely the counter-example.
 * - **No description scraping.** Several tools say "Read-only." in prose; a
 *   reworded description must not silently change a safety class.
 *
 * So: unlisted ⇒ `unknown` ⇒ ask. The external `kratos-mcp-server` is resolved
 * by uvx at runtime and is not in this tree, so its rows are pinned to
 * `KRATOS_MCP_VERSION` (reviewed from the published package's tool functions);
 * a newer or different server's extra tools stay `unknown` and ask.
 *
 * ## Judgment calls
 *
 * These are the rows a reviewer will question, so the reasoning lives here:
 *
 * - `cad__search_standard_parts` — **read**, and the only tool that reaches the
 *   network. It writes nothing; `download_standard_part` is where bytes land,
 *   and that is write.
 * - `cad__generate_mesh` — **read**. It returns statistics only and its
 *   `options` are documented "for this call only (not persisted)". Slow is not
 *   the same as destructive; `CALL_TIMEOUT_MS` is what bounds cost.
 * - `cad__fit_mesh_region` — **write**, despite reading like a pure fit: an
 *   opt-in `store:"plane"` writes `<model>.planes.json`, and
 *   `store:"cylinder"/"sphere"` appends an op to `<model>.edits.json`.
 * - `cad__decompose_to_primitives` — **write** for the same reason: an optional
 *   `outputPath` writes a B-rep and `saveScript.libraryPath` writes the script
 *   library.
 * - `mesh__mesh_export_table`, `mesh__mesh_field_series`, `mesh__mesh_select`,
 *   `mesh__mesh_probe`, `mesh__mesh_contact_pairs` — **write**. They write only
 *   *when* `outputPath` is given, but this table is keyed by name and cannot
 *   see arguments, so the conservative class wins.
 * - `mesh__problemtype_list`, `mesh__problemtype_describe` — **write**, which is
 *   the least obvious row here. Given `workspaceDirs` they load workspace
 *   problemtypes, and loading *executes* them (`node:vm` for `.js`, pyodide for
 *   `.py`). AGENTS.md's `workspaceFolders` invariant already treats exactly
 *   that as a safety decision rather than a read.
 * - `mesh__case_stop` — **write**. Not a file write; it signals a process.
 * - `mesh__mesh_pack_series` (mesh 3.21.0) — **write**, and not a conservative
 *   guess like `mesh_export_table`/`mesh_field_series` above: `outputPath` is
 *   required, so it unconditionally writes the packed XDMF plus its sibling
 *   `.h5` companions.
 * - `mesh__mesh_resample`, `mesh__mesh_periodic`, `mesh__mesh_flow_balance`,
 *   and `mesh__mesh_compare` — **write** because each accepts an output path;
 *   this table cannot distinguish report-only calls from file writes.
 *   `mesh__mesh_derive`, `mesh__mesh_split`, `mesh__mesh_batch_transform`,
 *   `mesh__case_material_assign` and `mesh__material_preset_import` always
 *   create or update files. Their read-only siblings remain `read`.
 * - `cad__measure_mesh_deviation` — **write** because its optional deviation
 *   mesh path writes a PLY; `cad__generate_prep_report` and `cad__batch_export`
 *   always create output files. Diagnostic and inventory tools stay `read`.
 * - `cad__check_printability` (cad 3.18.0) — **read**: a facts-only report
 *   (overhang statistics, sampled wall thickness) over the welded triangles,
 *   plus overlay buffers handed to the webview. It writes nothing.
 * - `cad__check_draft` (cad 3.28.0) — **read**: the same shape for draft and
 *   undercut facts, with a per-corner overlay. It writes nothing.
 * - `mesh__plot_run_resolve` (mesh 5.12.0) — **read**: resolves run/image
 *   references against what is on disk; a pure lookup.
 * - `mesh__case_export_results` (mesh 5.12.0) — **write**: converts a run's
 *   result frames into other meshio++ formats under `folder` (default
 *   `converted`).
 * - `mesh__wind_tunnel_plan` (mesh 5.15.0) — **read**: measures a body surface
 *   and returns the tunnel extents, boundary-layer numbers, sizes and an
 *   estimate without meshing anything (its own description says "Read-only").
 * - `mesh__wind_tunnel_generate` (mesh 5.15.0) — **write**: builds the graded
 *   tunnel mesh, the placed body, the recipe, the case state and — with
 *   `generateCase` — the solver files, all under `outputFolder`.
 * - `mesh__case_compare` (mesh 5.16.0) — **read**: compares two saved
 *   isolated run directories (or their `.kkss-execution.json`) by receipt +
 *   preparation manifest. `left`/`right` only, never writes.
 * - `cad__solve_sketch` (cad 4.0.0) — **write**, and not because of an output
 *   path: on a clean solve it writes the solved coordinates back into the op
 *   stack and persists them to `<model>.edits.json`. `cad__check_curvature`,
 *   `cad__find_symmetry` and `cad__inspect_step_pmi` are the facts-only
 *   siblings and stay `read`.
 * - `cad__naca_section`, `cad__wing_from_sections` (cad 4.0.0) — **write**:
 *   append ops to the edits sidecar (the wing also names Parts); the wake
 *   region writes the mesh options and the `.geo` script.
 *
 * - `kratos__results_time_history`, `kratos__results_compare`,
 *   `kratos__study_results` — **write**: each takes an optional `csv_file`.
 *   `kratos__results_render` / `results_animate` always write a PNG / GIF.
 * - `kratos__kratos_get_process_defaults` and the `kratos__kratos_list_*` tools — **read**: they
 *   parse the Kratos source tree or registry and execute nothing.
 *
 * The tool this whole feature exists for is `mesh__mesh_transform`, whose own
 * description carries "WARNING: when `outputPath` is omitted the input file is
 * overwritten".
 */

/** What a tool does to state outside the process. */
export type ToolAccess = "read" | "write";
/** `unknown` = this table has no row for it, which always means "ask". */
export type ToolClass = ToolAccess | "unknown";
export type ApprovalMode = "askOnWrite" | "askAlways" | "never";
/** `allowScoped` = allow, and keep allowing this tool while its paths stay
 *  inside the explicit project folder (see toolPaths.ts). */
export type ApprovalDecision = "allow" | "allowAlways" | "allowScoped" | "deny";
export type ToolGate = "auto" | "ask";

/**
 * The `KRATOS_MCP_VERSION` whose tool list the `kratos__*` rows above were
 * reviewed against. `test/chatToolPolicy.test.ts` fails when the pin moves
 * without this (and the rows) being re-reviewed.
 */
export const KRATOS_TOOLS_REVIEWED_VERSION = "0.10.0";

/** Same contract for the `pdf__*` rows and `PDF_MCP_VERSION`. */
export const PDF_TOOLS_REVIEWED_VERSION = "0.2.1";

export const DEFAULT_APPROVAL_MODE: ApprovalMode = "askOnWrite";

export function isApprovalMode(value: unknown): value is ApprovalMode {
  return value === "askOnWrite" || value === "askAlways" || value === "never";
}

/**
 * Full **namespaced** tool name → access class.
 *
 * Namespaced, because that is the form both `chatTools()` and `callTool()`
 * speak; re-deriving the server/tool split here would be a second
 * implementation of `splitToolName` to keep in sync.
 *
 * Anything absent is `unknown` — see the module comment. `test/chatToolPolicy.
 * test.ts` pins the exact key set, so adding or removing a row is a deliberate,
 * reviewed edit rather than a silent change in what runs unasked.
 */
export const TOOL_ACCESS: Readonly<Record<string, ToolAccess>> = {
  // App-owned guided simulation workflow. Preview/report operations are reads;
  // selecting, navigating, creating, and duplicating alter user-visible state.
  app__check_simulation_environment: "read",
  app__skill_load: "read",
  // The Output panel's Messages/Log/Progress tabs, read-only (outputTools.ts).
  app__materials_list: "read",
  app__messages_tail: "read",
  app__session_journal: "read",
  app__study_list: "read",
  app__study_open: "write",
  app__study_attach_mesh: "write",
  app__study_journal_export: "read",
  app__study_parameters: "read",
  app__study_parameters_set: "write",
  app__study_assumptions_set: "write",
  app__study_prediction_set: "write",
  app__pack_remove: "write",
  app__pack_install: "write",
  app__pack_export: "write",
  app__study_shaft_set: "write",
  app__study_crack_set: "write",
  app__study_cracked_copy: "write",
  app__study_zoom: "write",
  app__study_uncertainty_set: "write",
  app__run_verification_bundle: "write",
  app__study_turned_copy: "write",
  app__project_runnable_content: "read",
  app__verification_status: "read",
  app__study_limits_set: "write",
  app__study_report_definition_set: "write",
  app__study_replay_preview: "read",
  app__study_region_references: "read",
  app__study_region_rename: "write",
  app__study_copy_source_into_project: "write",
  app__study_import_run: "write",
  app__study_relink_source: "write",
  app__study_relink_reference: "write",
  app__study_import_handoff: "write",
  app__variants_create: "write",
  app__variants_compare_export: "write",
  app__run_review: "read",
  app__run_summary: "read",
  // mesh 5.17.0's run comparison on study runs: the shared compareRuns core
  // rendered as Markdown — facts only, never a judgement. Read: both run
  // directories are only read.
  app__run_compare: "read",
  app__study_calibrate: "write",
  app__sensor_mark: "write",
  app__run_compare_scale: "write",
  app__study_assimilate: "write",
  app__study_highlight_load: "write",
  app__result_formula: "read",
  app__study_formula_save: "write",
  app__study_shrink_failure: "write",
  app__run_compare_reference: "write",
  app__runs_list: "read",
  app__view_snapshot: "read",
  app__view_commands: "read",
  app__view_command: "read",
  app__view_field: "read",
  app__studio_selection: "read",
  app__studio_build: "write",
  app__vault_search: "read",
  app__vault_note: "write",
  app__hub_list: "read",
  app__hub_install: "write",
  app__project_tree: "read",
  app__run_quantity_table: "read",
  app__run_fatigue_assessment: "read",
  app__run_wake_statistics: "read",
  app__run_experimental_alignment: "read",
  app__run_scaling_report: "read",
  app__run_dimensional_audit: "read",
  app__run_flow_budget: "read",
  app__run_thermal_budget: "read",
  app__run_refinement_study: "read",
  app__run_change_review: "read",
  app__run_load_resultants: "read",
  app__run_solver_comparison: "read",
  app__run_scalar_transport: "read",
  app__run_restraint_audit: "read",
  app__run_error_budget: "read",
  app__run_near_wall_audit: "read",
  app__run_adjoint_gradient: "read",
  app__run_stress_recovery: "read",
  app__run_material_point_bench: "read",
  app__run_nonlinear_iteration_inspector: "read",
  app__run_time_step_policy: "read",
  app__run_mode_tracking: "read",
  app__run_design_limits: "read",
  app__run_section_cuts: "read",
  app__run_load_combinations: "read",
  app__run_manufactured_solution: "read",
  app__run_buckling_path: "read",
  app__run_nonmatching_interface: "read",
  app__run_partitioned_coupling: "read",
  app__run_field_differences: "read",
  app__run_staged_loading: "read",
  app__run_fracture_benchmark: "read",
  app__run_free_surface_benchmark: "read",
  app__run_particle_validation: "read",
  app__run_rom_validity: "read",
  app__run_uncertainty_sensitivity: "read",
  app__run_calibration_validation: "read",
  app__run_experiment_selection: "read",
  app__run_quantity_interest: "read",
  app__run_benchmark_card_check: "read",
  app__run_manuscript_staleness: "read",
  app__search_simulation_manifests: "read",
  app__run_claim_evidence: "read",
  app__run_dependency_lock: "read",
  app__plan_selective_transfer: "read",
  app__run_build_identity_check: "read",
  app__run_workspace_profile_check: "read",
  app__run_regression_bisection: "read",
  app__run_storage_retention_audit: "read",
  app__run_literature_review: "read",
  app__run_manuscript_diagnostics: "read",
  app__run_reviewer_response: "read",
  app__run_archival_package: "read",
  app__run_case_implementation_trace: "read",
  app__plan_component_registration: "read",
  app__plan_multi_file_refactor: "read",
  app__plan_link_repair: "read",
  app__run_paper_library_reconcile: "read",
  app__run_pdf_evidence_audit: "read",
  app__run_lab_notebook: "read",
  app__plan_cluster_arrays: "read",
  app__run_patch_review: "read",
  app__run_agent_experiments: "read",
  app__run_runtime_installer_audit: "read",
  app__run_release_self_test_audit: "read",
  app__run_child_env_audit: "read",
  app__plan_debug_session: "read",
  app__plan_ssh_dev_roots: "read",
  app__plan_git_worktrees: "read",
  app__run_team_session_audit: "read",
  app__plan_remote_companion: "read",
  app__run_figure_recipes: "read",
  app__run_contact_verification: "read",
  app__run_mpi_verification_audit: "read",
  app__run_scheduler_verification_audit: "read",
  app__run_accessibility_acceptance_audit: "read",
  app__run_display_scaling_acceptance: "read",
  app__run_remote_client_acceptance: "read",
  app__run_macos_signing_audit: "read",
  app__run_streamed_desktop_acceptance: "read",
  app__plan_update_channels: "read",
  app__run_container_gpu_acceptance: "read",
  app__run_tauri_feasibility_probe: "read",
  app__convert_units: "read",
  app__tutorial_list: "read",
  app__tutorial_fetch: "write",
  app__session_usage: "read",
  app__session_record_export: "write",
  app__run_review_export: "write",
  app__run_quantity_evaluate: "write",
  app__run_quantity_reevaluate: "write",
  app__run_refinement_set: "write",
  app__study_create: "write",
  app__study_templates: "read",
  app__study_template_save: "write",
  app__study_template_apply: "write",
  app__study_snapshots: "read",
  app__study_snapshot: "write",
  app__study_snapshot_restore: "write",
  app__study_bind_parameter: "write",
  app__study_select: "write",
  app__study_set_settings: "write",
  app__study_duplicate: "write",
  app__goal_seek_next: "read",
  app__goal_seek_iterates: "read",
  app__study_next_step: "read",
  app__study_preflight: "read",
  app__pack_inspect: "read",
  app__pack_list: "read",
  app__sensor_placement: "read",
  app__run_field_rebuild: "write",
  app__turn_changes: "read",
  app__run_turned_check: "read",
  app__run_probe_check: "read",
  app__tutorial_progress: "read",
  app__run_explain_difference: "read",
  app__study_map: "read",
  app__shaft_check: "read",
  app__run_check: "read",
  app__run_doubled_loads_check: "read",
  app__run_planted_mistakes_score: "write",
  app__study_transient_from_steady: "write",
  app__study_from_cut: "write",
  app__queue_planted_mistakes_preview: "read",
  app__study_region_summary: "read",
  app__study_check_the_checks: "read",
  app__run_diagnose: "read",
  app__queue_derived_retry_preview: "read",
  app__queue_difference_preview: "read",
  app__queue_doubled_loads_preview: "read",
  app__project_pack: "write",
  app__project_unpack: "write",
  app__variants_preview: "read",
  app__variants_compare: "read",
  app__variants_sensitivity: "read",
  app__queue_plan_preview: "read",
  // Adaptive preview builds a concrete multi-cycle plan (fresh solver work on
  // approval); roadmap item: adaptive-refinement study classifies it write.
  app__queue_adaptive_preview: "write",
  app__queue_variants_preview: "read",
  app__queue_parameter_sweep_preview: "read",
  app__queue_probe_preview: "read",
  app__queue_geometry_sweep_preview: "read",
  app__queue_retry_variant_preview: "read",
  app__queue_inspect: "read",
  app__queue_enqueue: "write",
  app__queue_reorder: "write",
  app__queue_pause: "write",
  app__queue_resume: "write",
  app__queue_resume_row: "write",
  app__queue_cancel: "write",
  // ---- cad-preview (135) --------------------------------------------------
  cad__describe_capabilities: "read",
  cad__load_model: "read",
  cad__get_mass_properties: "read",
  cad__generate_bom: "read",
  cad__inspect: "read",
  cad__measure: "read",
  cad__measure_exact: "read",
  cad__check_tolerance: "read",
  cad__check_interference: "read",
  cad__check_interference_all: "read",
  cad__resolve_selector: "read",
  // cad 3.45.0: face grow / similar selection, facts only.
  cad__select_entities: "read",
  cad__synthesize_selector: "read",
  cad__render_snapshot: "read",
  cad__render_ops_prefix: "read",
  cad__search_standard_parts: "read",
  cad__compare_models: "read",
  cad__compare_part_revision: "read",
  cad__check_mesh_health: "read",
  cad__check_brep_health: "read",
  // cad 3.17.0: two meshio++ facts-only tools — check_mesh_quality generates
  // the FE mesh in memory and grades it against the caller's thresholds,
  // segment_mesh_surface reads triangle soups. Neither writes (the deviation
  // map's optional PLY is what makes its sibling `write`).
  cad__check_mesh_quality: "read",
  cad__segment_mesh_surface: "read",
  // cad 3.18.0's printability facts: overhang statistics and sampled wall
  // thickness over the welded triangles, plus overlay buffers for the panel.
  // It writes nothing — the same read-shaped class as its siblings above.
  cad__check_printability: "read",
  // cad 3.28.0's Draft panel: the same facts-only kernel path as printability,
  // with per-corner draft values rendered as an overlay. Nothing is written.
  cad__check_draft: "read",
  // cad 3.19.0's mesh → analytic CAD: fit_mesh_to_cad writes a brand-new
  // AP214 STEP (and optionally the solid's .cad.json B-rep side channel) —
  // never the source mesh, but a file lands on disk. iga_refine likewise
  // always writes a new .cad.json; iga_sample and iga_evaluate are facts and
  // evaluations only.
  cad__fit_mesh_to_cad: "write",
  // cad 3.30.0's B-rep → conforming surface mesh (meshio++ meshCadSurface):
  // outputPath is required and a NEW mesh file always lands on disk.
  cad__mesh_cad_surface: "write",
  // cad 3.32.0 (meshio++ 17.23): project_to_cad snaps a surface mesh onto a
  // CAD file's exact faces and grow_prism_layers grows wedges over a closed
  // skin — both always write a NEW mesh at outputPath and never touch either
  // input. check_mesh_conformity only reports facts (read).
  cad__project_to_cad: "write",
  cad__grow_prism_layers: "write",
  cad__check_mesh_conformity: "read",
  // cad 3.34.0 (meshio++ 18): three facts-only surface analyses over a mesh
  // source (one `analyzeSurfaceMesh` kernel call). None takes an output path,
  // so all three are read — a thickness ray that hits nothing reports null
  // statistics, never zero.
  cad__find_mesh_intersections: "read",
  cad__measure_mesh_thickness: "read",
  cad__select_mesh_region: "read",
  // cad 3.35.0/3.36.0 (meshio++ 18.1): configurations are a revision-guarded
  // edit of the edits sidecar; the geodesic/UV/eigenmode analysis writes
  // nothing; the graph tool and ICP registration write a file only when an
  // outputPath is given, which is what makes them `write`.
  cad__set_configuration: "write",
  cad__analyze_surface_geometry: "read",
  // cad 3.37.0: a redacted issue draft as text (nothing written or opened);
  // set_edit_op_state suppresses/renames one op by rewriting the edits sidecar.
  cad__diagnostics_report: "read",
  cad__set_edit_op_state: "write",
  // cad 3.39.0: reorders one op in the stack (history drag); rewrites the edits sidecar.
  cad__move_edit_op: "write",
  // cad 3.41/3.42 (meshio++ 19/20): scan, metrology and surface-editing tools.
  // Read: facts only. Write: each takes an optional outputPath (or writes a
  // STEP/mesh) and is scoped to path/outputPath in toolPaths.ts.
  cad__check_tetrahedra: "read",
  cad__find_symmetry_plane: "read",
  cad__analyze_deviation: "write",
  cad__auto_align_scan: "write",
  cad__clip_mesh: "write",
  cad__constrain_primitives: "write",
  cad__fit_cad_iterate: "write",
  cad__fit_mesh_curves: "write",
  cad__measure_mesh: "write",
  cad__mesh_sections: "write",
  cad__mesh_silhouette: "write",
  cad__register_landmarks: "write",
  cad__flip_mesh_normals: "write",
  cad__offset_mesh_surface: "write",
  cad__profile_to_solid: "write",
  cad__remove_mesh_islands: "write",
  cad__write_step_elements: "write",
  cad__mesh_adjacency: "write",
  cad__register_meshes: "write",
  cad__iga_sample: "read",
  cad__iga_refine: "write",
  cad__iga_evaluate: "read",
  cad__recognize_primitives: "read",
  cad__list_workspace_models: "read",
  cad__get_state: "read",
  cad__list_parametric_scripts: "read",
  cad__screenshot_shape: "read",
  cad__hit_test: "read",
  cad__list_standard_hole_sizes: "read",
  cad__list_mesh_presets: "read",
  cad__list_sheet_templates: "read",
  cad__list_layers: "read",
  cad__list_scad_parameters: "read",
  cad__generate_mesh: "read",
  cad__measure_mesh_deviation: "write",
  cad__analyze_passages: "read",
  cad__estimate_mesh_budget: "read",
  cad__check_handoff_manifest: "read",
  cad__job_status: "read",
  cad__generate_hole_table: "read",
  cad__inspect_meshio_fields: "read",
  cad__download_standard_part: "write",
  cad__batch_export: "write",
  cad__save_sheet_template: "write",
  cad__generate_prep_report: "write",
  cad__export_tessellated_stl: "write",
  cad__transform_mesh: "write",
  cad__decompose_to_primitives: "write",
  cad__fit_mesh_region: "write",
  cad__promote_mesh_to_brep: "write",
  cad__diagnose_mesh: "read",
  cad__repair_mesh_surface: "write",
  cad__repair_mesh: "write",
  cad__export_technical_drawing: "write",
  cad__export_svg_silhouette: "write",
  cad__export_drawing_sheet: "write",
  cad__import_svg: "write",
  cad__pin_annotation: "write",
  cad__save_model: "write",
  cad__apply_edit_ops: "write",
  cad__run_parametric_script: "write",
  cad__remove_edit_op: "write",
  cad__save_parametric_script: "write",
  cad__run_saved_script: "write",
  cad__set_variables: "write",
  cad__import_variables: "write",
  cad__feature_sizes: "read",
  cad__check_hex_readiness: "read",
  cad__check_sketch: "read",
  cad__find_variable_range: "read",
  cad__find_waterline: "read",
  cad__set_part: "write",
  cad__carry_parts: "write",
  cad__set_plane: "write",
  cad__set_layer: "write",
  cad__assign_layer: "write",
  cad__set_mesh_options: "write",
  cad__export_frame_mesh: "write",
  cad__export_mesh: "write",
  cad__remesh_mesh: "write",
  cad__convert_scad: "write",
  cad__job_cancel: "write",
  cad__export_brep: "write",
  cad__save_preprocess: "write",
  // cad 2.7.0: presets write the folder's library file (save) or the model's
  // mesh options + .geo (apply); the refinement sweep can write per-run mesh
  // files and, with applyIndex, persist one run's options.
  cad__save_mesh_preset: "write",
  cad__apply_mesh_preset: "write",
  cad__compare_mesh_refinement: "write",
  cad__load_preprocess: "write",
  // cad 4.0.0: constrained sketches (the solve writes solved coordinates back
  // into the ops and the edits sidecar), NACA sections and wings (op stack +
  // Parts sidecar), and the wake region (mesh options + .geo). The three fact
  // tools take a path and return numbers only.
  cad__check_curvature: "read",
  cad__find_symmetry: "read",
  cad__inspect_step_pmi: "read",
  cad__inspect_fem_setup: "read",
  cad__solve_sketch: "write",
  cad__naca_section: "write",
  cad__wing_from_sections: "write",
  cad__create_wake_region: "write",
  // Both write a NEW file at outputPath (never the source): the flow volume a
  // STEP plus its Parts sidecar, the sheet-metal flat pattern a DXF. The
  // unfold is read-shaped until it is given outputPath; the name-keyed table
  // cannot see arguments, so the conservative class wins.
  cad__extract_flow_volume: "write",
  cad__unfold_sheet_metal: "write",

  // ---- cad 4.2.0–4.4.0 ----------------------------------------------------
  // Facts-only readers: coexisting interfaces, small-feature inventory, pose
  // sweeps, inline MCP App preview data and handoff-manifest recommended size.
  cad__check_pose_sweep: "read",
  cad__find_interfaces: "read",
  cad__find_small_features: "read",
  cad__rebuild_brep_from_surface: "write",
  cad__recommended_mesh_size: "read",
  cad__show_preview: "read",
  // Sidecar-persisting CAD tools (parts poses/joints and sketch edits).
  cad__add_text: "write",
  cad__delete_joint: "write",
  cad__delete_named_pose: "write",
  cad__set_joint: "write",
  cad__set_named_pose: "write",
  cad__trim_extend_sketch: "write",

  // ---- cad 4.5.0–4.8.0 ----------------------------------------------------
  // Facts-only frame-profile listing; the cut list writes a DXF only at
  // outputPath, while the symmetry half-cut, DXF import, shrinkwrap output and
  // sketch dimension persist sidecar/op changes (or a new mesh at outputPath).
  cad__list_frame_profiles: "read",
  cad__sweep_variables: "read",
  cad__cut_to_symmetry_half: "write",
  cad__frame_join_review: "read",
  cad__frame_cut_list: "write",
  cad__import_dxf: "write",
  cad__shrinkwrap_mesh: "write",
  cad__sketch_dimension: "write",

  // Design rules in the parts sidecar, and the tolerance analysis of the
  // variables, which rebuilds the model in memory and writes nothing.
  cad__set_design_rule: "write",
  cad__delete_design_rule: "write",
  cad__check_design_rules: "read",
  cad__check_part_removal: "read",
  cad__plan_disassembly: "read",
  cad__add_pipe_network: "write",
  cad__sketch_from_face: "write",
  cad__sketch_use_edge: "write",
  cad__set_exploded_view: "write",
  cad__delete_exploded_view: "write",
  cad__analyze_tolerances: "read",

  // ---- kratos-mdpa (76) ---------------------------------------------------
  mesh__mesh_resample: "write",
  mesh__mesh_periodic: "write",
  mesh__mesh_info: "read",
  mesh__mesh_capabilities: "read",
  mesh__industrial_portal: "read",
  mesh__beam_section: "read",
  mesh__steel_member_check: "write", // Optional CSV table.
  mesh__plot_table_read: "read",
  mesh__plot_dataset: "write", // Optional CSV/provenance export.
  // mesh 5.10.0: a named preset (sectionComparison/volumeTotal/
  // tensorComponents/heatFluxBalance/tableRelationship). Read-shaped until
  // it is given evaluate/threshold/differences, and outputPath writes a CSV —
  // the same call shape as plot_dataset above, so the same conservative class.
  // No row in toolPaths.ts: `params` is opaque (tableRelationship carries a
  // table path in it), so a project-folder grant could not account for every
  // path. Unlisted ⇒ it asks, exactly like plot_dataset.
  mesh__plot_preset: "write",
  mesh__plot_runs: "read",
  mesh__plot_run_bind: "read",
  mesh__plot_time_cursor: "read",
  mesh__plot_run_target: "read",
  // mesh 5.12.0's plot_run_resolve: run/image references resolved against what
  // is on disk — a pure lookup beside the bind/time-cursor rows.
  mesh__plot_run_resolve: "read",
  mesh__mesh_quality: "read",
  mesh__mesh_field_integrate: "read",
  mesh__mesh_formula_preview: "read",
  mesh__mesh_flow_balance: "write",
  mesh__mesh_curvature: "read",
  // mesh 5.28.0: each accepts an optional output path (a mesh or a .csv), so
  // all four are write-shaped like mesh_flow_balance above.
  mesh__mesh_recover_flux: "write",
  mesh__mesh_crack_intensity: "write",
  mesh__mesh_ale_quality: "write",
  mesh__mesh_fit_primitives: "write",
  mesh__case_run_quantity: "write",
  // mesh 5.29.0: reports where a surface meets itself (or a second surface);
  // facts and ids only, no output path (mesh_derive findIntersections is the
  // writing twin and is already `write`).
  mesh__mesh_intersections: "read",
  // mesh 5.31.0: the connectivity graph; optional METIS/Scotch file => write.
  mesh__mesh_graph: "write",
  // mesh 5.38/5.39 (meshio++ 19/20): tetrahedron check, metrology and symmetry
  // are facts only; the iterative CAD fit writes a solid at outputPath (options
  // can carry a stepPath, so it stays unscoped).
  mesh__mesh_check_tetrahedra: "read",
  mesh__mesh_flow_scorecard: "read",
  mesh__mesh_measure: "read",
  mesh__mesh_mass_properties: "read",
  mesh__mesh_geodesic_path: "read",
  mesh__mesh_critical_points: "read",
  mesh__mesh_zoom_check: "read",
  mesh__mesh_symmetry_plane: "read",
  mesh__mesh_fit_cad_iterate: "write",
  // mesh 5.40.0 (meshio++ 20.1): pairs slave nodes to master facets; the reply
  // is read-only until outputPath writes every pair as .json/.csv.
  mesh__mesh_contact_pairs: "write",
  mesh__mesh_compare: "write",
  mesh__mesh_derive: "write",
  mesh__mesh_size: "read",
  mesh__mesh_split: "write",
  mesh__mesh_batch_transform: "write",
  mesh__mesh_find_entity: "read",
  mesh__case_validate: "read",
  mesh__case_status: "read",
  // mesh 5.5.0 convergence history is read-only except its optional .csv
  // export — like mesh_select/mesh_probe, the conservative class wins.
  mesh__case_convergence: "write",
  // mesh 5.5.0 saved monitors: list/evaluate read, but set/remove write the
  // sidecar and evaluate can write a .csv — same conservative rule.
  mesh__case_monitors: "write",
  // mesh 5.11.0 optimization progress is read-only except its optional .csv
  // export — the same conservative outputPath rule as case_convergence above.
  mesh__case_optimization: "write",
  // mesh 5.11.0 ROM results: bounded lists only, no output path — pure read.
  mesh__case_rom: "read",
  // mesh 5.12.0's result conversion: frames into other meshio++ formats under
  // `folder` (default "converted", relative to the case folder) — the same
  // tools the File menu's Convert Results item calls.
  mesh__case_export_results: "write",
  // mesh 5.14.0's Export Optimized Geometry as CAD: the final design-field
  // frame through mesh's own .step pipeline (auto-fit + .cad.json companion)
  // beside the exported STEP — write-shaped like every mesh__* file target.
  mesh__case_optimization_cad: "write",
  mesh__case_compare: "read",
  mesh__case_evaluate_quantity: "read",
  mesh__case_estimate_timestep: "read",
  mesh__mesh_select: "write",
  mesh__mesh_probe: "write",
  // mesh 5.43.0: the first two write a .csv only when given an outputPath;
  // mesh_combine always writes the combined mesh.
  mesh__mesh_section_resultant: "write",
  mesh__mesh_linearize_stress: "write",
  mesh__mesh_combine: "write",
  mesh__mesh_transform: "write",
  mesh__mesh_convert: "write",
  mesh__mesh_extract_submodelpart: "write",
  mesh__mesh_extract_skin: "write",
  mesh__mesh_export_table: "write",
  mesh__mesh_field_series: "write",
  mesh__mesh_pack_series: "write",
  mesh__problemtype_list: "write",
  mesh__problemtype_describe: "write",
  mesh__case_write_state: "write",
  mesh__case_material_assign: "write",
  mesh__case_generate: "write",
  mesh__case_run: "write",
  mesh__case_stop: "write",
  mesh__problem_pack: "write",
  mesh__problem_unpack: "write",
  mesh__material_preset_list: "read",
  mesh__material_preset_import: "write",
  // mesh 5.15.0's virtual wind tunnel: the plan is pure measurement, the
  // generate writes the mesh, the placed body, the recipe and the case files.
  mesh__wind_tunnel_plan: "read",
  mesh__wind_tunnel_generate: "write",
  // mesh 5.44.0's headless view rendering: always writes a PNG at outputPath
  // (required), so `write` by the outputPath rule — and deliberately unscoped
  // in toolPaths.ts: viewPath/workspaceDirs are arbitrary paths a project
  // grant could not account for, the mesh_combine precedent.
  mesh__view_render: "write",

  // ---- mesh 5.46.0–6.0.0 ---------------------------------------------------
  // case_modes and mesh_frequency_response are read-only until an optional
  // .csv outputPath is given — the conservative outputPath rule used by every
  // mesh__* row above. mesh_adapt always writes the adapted mesh (outputPath is
  // required) and optionally a CAD size map.
  mesh__case_modes: "write",
  mesh__mesh_frequency_response: "write",
  // Writes a mesh only when outputPath is given.
  mesh__mesh_free_motions: "write",
  mesh__mesh_adapt: "write",

  // ---- mesh 6.6.0 companion operations ------------------------------------
  // Optional Python companion: export/convert write their output files;
  // compare_prediction only reads a solver result and a prediction.
  mesh__companion_export_dataset: "write",
  mesh__companion_mesh_convert: "write",
  mesh__companion_compare_prediction: "read",

  // ---- the aggregation layer's own synthetic tools (4) --------------------
  // Served in-process by McpManager.callMetaTool; they only ever list or read.
  mcp__list_resources: "read",
  mcp__read_resource: "read",
  mcp__list_prompts: "read",
  mcp__get_prompt: "read",


  // ---- pdf-insight-mcp (12), reviewed at PDF_TOOLS_REVIEWED_VERSION --------
  // All read-only: every tool takes a `file_path` and returns text/JSON; none
  // writes (the image tools return base64 in the result, not files).
  pdf__get_pdf_info: "read",
  pdf__read_pdf_as_text: "read",
  pdf__read_pdf_as_images: "read",
  pdf__get_pdf_outline: "read",
  pdf__search_pdf_text: "read",
  pdf__extract_pdf_tables: "read",
  pdf__extract_pdf_images: "read",
  pdf__get_pdf_page_info: "read",
  pdf__extract_pdf_links: "read",
  pdf__get_pdf_annotations: "read",
  pdf__get_pdf_text_stats: "read",
  pdf__compare_pdf_pages: "read",

  // ---- kratos-mcp-server (113), reviewed at KRATOS_TOOLS_REVIEWED_VERSION ---
  // Read: inspection, listing, validation and job/study/session status only.
  // The three 0.10.0 DeepWiki lookups are read: they write nothing locally, and
  // the server only forwards a question when KRATOS_MCP_ENABLE_DEEPWIKI=1 was set
  // in its own environment (KKSS never sets it).
  kratos__kratos_docs_structure: "read",
  kratos__kratos_docs_read: "read",
  kratos__kratos_docs_ask: "read",
  kratos__kratos_check_installation: "read",
  kratos__kratos_list_applications: "read",
  kratos__kratos_list_elements: "read",
  kratos__kratos_list_conditions: "read",
  kratos__kratos_list_constitutive_laws: "read",
  kratos__kratos_list_variables: "read",
  kratos__kratos_list_solvers: "read",
  kratos__kratos_list_processes: "read",
  kratos__kratos_get_process_defaults: "read",
  kratos__kratos_get_solver_defaults: "read",
  kratos__kratos_get_variable_info: "read",
  kratos__explain_project_parameters: "read",
  kratos__mdpa_inspect: "read",
  kratos__mdpa_validate: "read",
  kratos__mdpa_get_nodes: "read",
  kratos__mdpa_get_entities: "read",
  kratos__mdpa_get_data_blocks: "read",
  kratos__mdpa_select_nodes: "read",
  kratos__mdpa_quality: "read",
  kratos__materials_check: "read",
  kratos__materials_get: "read",
  kratos__project_get_setting: "read",
  kratos__project_list_processes: "read",
  kratos__results_list: "read",
  kratos__results_summary: "read",
  kratos__results_probe: "read",
  kratos__results_convergence: "read",
  kratos__list_templates: "read",
  kratos__list_material_presets: "read",
  kratos__list_linear_solver_presets: "read",
  kratos__validate_project_parameters: "read",
  kratos__validate_case: "read",
  kratos__job_status: "read",
  kratos__job_list: "read",
  kratos__job_logs: "read",
  kratos__job_checkpoints: "read",
  kratos__study_status: "read",
  kratos__study_list: "read",
  kratos__session_list: "read",
  kratos__session_status: "read",
  kratos__session_field_summary: "read",
  kratos__session_get_parameters: "read",
  kratos__session_inspect_element: "read",
  kratos__session_inspect_node: "read",
  kratos__session_model_info: "read",
  // Write: scaffolding, solver/job/session control, pip install, and every tool that
  // writes an output file (rendering and animation always; the time-history,
  // compare and study-result tools when `csv_file` is given — the table cannot
  // see arguments, so the conservative class wins). The mdpa_* editors and the
  // materials/project setters write in place or to `output`, so they are write
  // even when the write is optional.
  kratos__kratos_install: "write",
  kratos__run_simulation: "write",
  kratos__job_cancel: "write",
  kratos__job_rerun: "write",
  kratos__job_resume: "write",
  kratos__configure_checkpoints: "write",
  kratos__study_start: "write",
  kratos__study_cancel: "write",
  kratos__study_resume: "write",
  kratos__create_project: "write",
  kratos__create_multistage_project: "write",
  kratos__create_cosim_project: "write",
  kratos__create_fsi_project: "write",
  kratos__create_project_parameters: "write",
  kratos__create_materials: "write",
  kratos__materials_set_property: "write",
  kratos__materials_remove_property: "write",
  kratos__add_boundary_condition: "write",
  kratos__add_output_process: "write",
  kratos__add_remeshing_process: "write",
  kratos__project_add_process: "write",
  kratos__project_set_setting: "write",
  kratos__project_delete_setting: "write",
  kratos__project_remove_process: "write",
  kratos__project_update_process: "write",
  kratos__project_update_solver: "write",
  kratos__mdpa_create_structured_mesh: "write",
  kratos__mdpa_create_geometry_mesh: "write",
  kratos__mdpa_add_nodes: "write",
  kratos__mdpa_move_nodes: "write",
  kratos__mdpa_delete_nodes: "write",
  kratos__mdpa_add_entities: "write",
  kratos__mdpa_delete_entities: "write",
  kratos__mdpa_set_entity_properties: "write",
  kratos__mdpa_create_sub_model_part: "write",
  kratos__mdpa_edit_sub_model_part: "write",
  kratos__mdpa_set_sub_model_part_data: "write",
  kratos__mdpa_transform: "write",
  kratos__mdpa_merge: "write",
  kratos__mdpa_renumber: "write",
  kratos__mdpa_extract: "write",
  kratos__mdpa_extrude: "write",
  kratos__mdpa_convert_cells: "write",
  kratos__mdpa_extract_boundary: "write",
  kratos__mdpa_set_properties: "write",
  kratos__mdpa_set_nodal_data: "write",
  kratos__mdpa_set_elemental_data: "write",
  kratos__mdpa_set_table: "write",
  kratos__mdpa_delete_table: "write",
  kratos__mesh_import: "write",
  kratos__mesh_export: "write",
  kratos__mesh_generate_gmsh: "write",
  kratos__mesh_remesh: "write",
  kratos__session_start: "write",
  kratos__session_advance: "write",
  kratos__session_close: "write",
  kratos__session_exec_python: "write",
  kratos__session_set_nodal_values: "write",
  kratos__export_case_to_flowgraph: "write",
  kratos__import_flowgraph_to_case: "write",
  kratos__results_render: "write",
  kratos__results_animate: "write",
  kratos__results_time_history: "write",
  kratos__results_compare: "write",
  kratos__study_results: "write",
};

/**
 * Tools that can be asked to validate without persisting.
 *
 * Drives the approval prompt's **Validate (dry run)** button. The semantics
 * question this table used to record — "what does the model believe happened,
 * once we hand it a result for a call it never made?" — was answered by not
 * creating the situation: a dry run does not settle the approval and its report
 * never enters the transcript, so it is a check for the human and the model
 * sees nothing. See `dryRunArgs` and ChatService's `dryRunTool` handler.
 *
 * What it actually checks is narrower than "preview": cad gates the OCCT replay
 * on `!dryRun` too, so the report says which ops parse and are legal, never what
 * the geometry would become. The button and its result block say so.
 */
export const DRY_RUN_PARAM: Readonly<Record<string, string>> = {
  cad__apply_edit_ops: "dryRun",
  cad__run_parametric_script: "dryRun",
  cad__run_saved_script: "dryRun",
  cad__import_svg: "dryRun",
  app__project_pack: "dryRun",
};

/**
 * The model's own arguments, rewritten to ask for a validation-only run — or
 * `null` when this call cannot be dry-run at all, which is also what decides
 * whether the button is offered.
 *
 * Returns `null` for: a tool with no row, unparseable JSON, a payload that is
 * not a plain object (`"[]"`, `"3"`, `"null"` would otherwise take a property),
 * and a call the model already marked `dryRun: true` — where the button would
 * be a no-op. An explicit `dryRun: false` is *overridden*, since the user asking
 * to validate outranks the model's default.
 *
 * Never mutates its input: the user approves the arguments they were shown, and
 * the chip renders that exact string.
 */
export function dryRunArgs(namespaced: string, argsJson: string): string | null {
  const param = DRY_RUN_PARAM[namespaced];
  if (!param) return null;
  let parsed: unknown;
  try {
    parsed = argsJson ? JSON.parse(argsJson) : {};
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const args = parsed as Record<string, unknown>;
  if (args[param] === true) return null;
  return JSON.stringify({ ...args, [param]: true });
}

export function classifyTool(namespaced: string): ToolClass {
  return TOOL_ACCESS[namespaced] ?? "unknown";
}

export interface GateOptions {
  mode: ApprovalMode;
  /** Tools the user chose "always allow" for, in this conversation. */
  allowed: ReadonlySet<string>;
  /**
   * "Always allow in the project folder" grants for this conversation, plus the
   * check that *this* call's paths lie inside the explicit project root. The
   * check is injected so this module stays free of `node:*`; it is only asked
   * when the tool is a granted `write` tool.
   */
  scoped?: { granted: ReadonlySet<string>; inside(): boolean };
  /**
   * Classification override. Defaults to the built-in table; ChatService passes
   * `makeClassifier(marks)` so a user-configured server's tools take the marks
   * the user set in the MCP manager (built-in names still resolve to this table).
   */
  classify?: (namespaced: string) => ToolClass;
}

/**
 * Whether this call runs straight away or has to be approved.
 *
 * Precedence, in order — the first two are deliberate:
 * 1. `never` wins over everything, including `unknown`. It is an explicit,
 *    dialog-confirmed opt-out; half-honouring it would be worse than not
 *    offering it.
 * 2. An "always allow" grant beats `askAlways`. A user who said *always allow
 *    this one, in this conversation* meant it, and re-asking would train them
 *    to stop reading the prompt.
 * 3. A project-folder grant behaves the same way, but only for a `write` tool
 *    and only while every path in the call is inside the project root; any
 *    other call falls through to the normal rules and asks.
 */
export function gateFor(namespaced: string, options: GateOptions): ToolGate {
  const classify = options.classify ?? classifyTool;
  if (options.mode === "never") return "auto";
  if (options.allowed.has(namespaced)) return "auto";
  if (
    options.scoped &&
    options.scoped.granted.has(namespaced) &&
    classify(namespaced) === "write" &&
    options.scoped.inside()
  ) {
    return "auto";
  }
  if (options.mode === "askAlways") return "ask";
  return classify(namespaced) === "read" ? "auto" : "ask";
}

/**
 * Advertised tools this table has no row for — the seam a submodule or
 * `KRATOS_MCP_VERSION` bump is noticed through.
 *
 * An unclassified tool is safe (it asks), but a tree of them quietly degrades
 * into "ask about everything", which is how an approval gate stops being read.
 * `ChatService` logs this once per turn so a maintainer sees exactly which
 * names a bump introduced.
 */
export function unclassifiedTools(tools: readonly { name: string }[]): string[] {
  return tools.filter((tool) => classifyTool(tool.name) === "unknown").map((tool) => tool.name);
}
