# Evaluating a migration from Electron to Tauri 2

**Status — proposed experiment.** Keep Electron as the release target while evaluating the [Tauri host feasibility probe](./roadmap.md#queued). This assessment is based on KKSS 3.1.0 source inspection. No prototype or benchmark results are available yet.

The viewers already communicate through a small compatibility layer. That makes a Tauri host plausible. The deciding questions are whether the three operating systems can render real engineering models reliably and whether the benefits justify maintaining a Rust host alongside Node.js. Start with Linux graphics before investing in the rest of the port.

## What would justify the change?

Electron ships Chromium, so releases control the browser version. Tauri uses the [system webview](https://v2.tauri.app/reference/webview-versions/). Removing bundled Chromium could cut installer size and idle memory. Measure the complete package, including Node, WASM and any webview prerequisites. Large models still need geometry buffers, solver data, WASM heaps and GPU memory. Rendering speed and peak memory could improve or regress.

A longer-term benefit is direct access to Rust libraries for file parsing and numerical work. Evaluate those gains separately. KKSS can continue developing its existing Rust/WASM cores under Electron. If installer size is the only motivation, keep Electron unless measurements show savings worth the ongoing platform and testing costs.

| Area | Feasibility | Main work |
| --- | --- | --- |
| HTML, CSS, TypeScript and esbuild | Excellent | Keep the interface, themes, translations, CodeMirror and xterm.js. |
| CAD-Preview | High | Adapt the host bridge and preserve the viewer protocol. |
| MDPA-Preview | Good | Retain the VS Code provider shim, workers and shared Flowgraph process. |
| Rust/WASM cores | Excellent | Test the staged binaries and check which crates can also compile natively. |
| OpenCascade and Gmsh | Good | Preserve worker isolation for blocking tessellation and meshing. |
| Kratos Python and files | High | Verify interpreter selection, process cancellation, file watching and access restrictions. |
| IPC, terminal, AI and MCP | Good, substantial effort | Replace preload APIs, route messages per document and preserve tool approvals. |
| Tabs and split views | Challenging | Preserve independent viewer state, focus, layout and resource cleanup. |
| Cross-platform 3D | Unverified | Test WebGL, WASM and GPU drivers on each supported platform. |
| Distribution | High | Rebuild installers, signing, associations, updates and acceptance tests. |

## Build the smallest useful prototype

Add a disposable `src-tauri/` beside `app/`, `cad/`, `mesh/` and `crates/`. Reuse the generated webview bundles and [existing architecture](./guide/development.md). Keep the Electron build working so the same revision and data can be tested side by side.

1. Launch Home and both viewers. Keep `acquireVsCodeApi()` in `app/renderer/view/shim.ts` and the message contracts in `app/main/ipc.ts`. Replace the preload transport, including synchronous initial state. Supply theme and mode before viewer startup.
2. Run `CadHost`, `MeshHost`, the VS Code shim and `McpHub` in a bundled [Node.js sidecar](https://v2.tauri.app/develop/sidecar/). Extract Electron imports behind adapters. Keep the OCCT and Gmsh worker in `app/main/cadCompute.worker.ts` off the UI thread.
3. Open a STEP model, generate a mesh, load an MDPA file and animate a VTK series. Split two documents, switch modes, visit Home and return. Verify camera, selection, edits and undo history. Close one tab and confirm the other still works.
4. Automate the same checks against packaged builds on all three platforms. Record failures, versions and measurements before deciding whether to proceed.

### Window layout

Begin with one webview per tab to match `app/main/windows.ts`. Electron uses a `BaseWindow` with multiple `WebContentsView` instances for documents and panels. At the time of review, Tauri's [child webview API](https://docs.rs/tauri/latest/tauri/window/struct.Window.html#method.add_child) requires the desktop `unstable` feature. Check its status again before starting.

If child webviews prove impractical, investigate a single application webview containing the toolbar, Home, tab manager, editor, terminal and chat, with isolated CAD and results iframes. This could simplify layout and future browser deployment. Test origin isolation, message validation, focus, shortcuts, inactive tabs, GPU context limits and crash behavior. Document any change in isolation and review it explicitly before accepting this alternative as equivalent.

### Host and data transfer

The current path runs from the viewer through the VS Code shim and Electron IPC to a TypeScript host. The prototype would route the same messages through Tauri to Rust and then to the Node service. Preserve document identity at every boundary. Restrict privileged commands to the appropriate views through [Tauri capabilities](https://v2.tauri.app/security/capabilities/). Keep filesystem checks and assistant approval policy in the trusted host.

| Approach | Reuse and cost | Trade-off |
| --- | --- | --- |
| Tauri with a Node sidecar | High TypeScript reuse, moderate initial cost | Ship and supervise Node per target. Handle startup, cancellation, crashes and shutdown. |
| Native Rust services | Less backend reuse, high initial cost | Direct library access and potentially smaller packages. Replace Node dependencies individually. |

Use JSON for settings and small commands, channels for progress and streaming logs, and binary buffers for coordinates, connectivity and result arrays. Test [Tauri binary responses](https://v2.tauri.app/develop/calling-rust/) using `tauri::ipc::Response`. Measure copies across the entire Node–Rust–webview path. For large datasets, compare file-backed access under the existing allowed-root policy.

## Acceptance checks

Run Linux first with WebKitGTK on Wayland and X11, then macOS with WKWebView and Windows with WebView2. Cover integrated and discrete GPUs where available. Record OS, architecture, webview, driver, hardware, commit, input hashes and build flags. Recheck after system webview updates.

- **Graphics and computation.** Check WebGL 2 extensions, shaders, picking, simultaneous contexts, GPU memory, WASM limits, blob workers and VTK-wasm JavaScript Promise Integration (JSPI). Verify rendered fields and mesh counts against Electron.
- **Security and resources.** Match `app/main/protocol.ts`. Preserve the separate `kkss://app` and `kkss://docs` origins and restrict `kkss-file://local` to registered roots. Test allowed and rejected paths. Preserve the content security policy, including `worker-src blob:` and `'wasm-unsafe-eval'`.
- **Desktop integration.** Exercise file associations, external `kkss` links, the updater, file drops and session recovery. Confirm a Kratos job can start, stream output and stop without leaving child processes.
- **Automation.** Use `npm run smoke`, `npm run e2e` and `npm run perf` for the Electron baseline. Inspect `tools/perf/run.mjs` and port the scenarios that depend on Electron. Demonstrate an automated acceptance run on each OS.

Use identical release settings, models and camera paths. Separate cold and warm runs, repeat each case and record medians and ranges. Include the whole process tree and report idle and peak memory separately. The following targets are proposals for the experiment.

| Measurement | Suggested acceptance target |
| --- | --- |
| STEP and large MDPA opening, measured separately to first usable frame | Each takes at most 110% of Electron time |
| VTK playback on the same field and time steps | At least 90% of Electron frames per second |
| Camera movement and picking | No noticeable regression, with frame times recorded |
| Split, hide, restore and close documents | No context loss or lost state |
| Idle memory | Reduction larger than run-to-run variation |
| Installer and installed size | Record absolute and percentage savings for each target |
| Linux rendering | All required workflows work on Wayland and X11 |

### Decision after the probe

- **Pass.** Every required behavior has an equivalent and the harness runs on all three systems. Review measured benefits and maintenance costs before scheduling a phased port. Start by moving host services such as terminal, cloud, workflows and chat out of the sidecar.
- **Partial.** Gaps are confined to one OS's webview. Record the failing cases and versions, keep Electron and repeat the probe yearly.
- **Fail.** Move the proposal to the roadmap's non-goals with the measurements and conditions that would justify reopening it.

The probe adds no user-facing capability. Any later migration must preserve assistant access and approvals. Follow the [Rust port review](./roadmap.md#rust-port-review) when considering further native work.

## If the probe passes

These rough planning ranges assume one full-time developer familiar with KKSS. Re-estimate from the probe results before committing to a schedule. The milestone ranges overlap.

| Phase | Indicative effort | Deliverable |
| --- | --- | --- |
| Feasibility | 1–2 weeks | Disposable prototype and a comparison with Electron |
| Desktop abstraction | 2–4 weeks | Shared interface with Electron and Tauri implementations |
| Desktop migration | 4–8 weeks | Windows, tabs, menus, associations, settings, Python jobs, terminal, AI, MCP, sidecar and watchers |
| Production readiness | 3–6 weeks | Cross-platform CI, regression tests, installers, signing, updates and crash recovery |
| Selective native services | Ongoing | Replace individual services where measurements justify the work |

Allow roughly 4–8 weeks in total for an experimental application and 3–5 months for production parity with a sidecar. A comprehensive native backend could take 6–12 months or longer. It would require a separate decision.

### Example runtime boundary

Put the interface in `app/runtime/desktopRuntime.ts` with adapters in `electronRuntime.ts` and `tauriRuntime.ts`. Start with a small surface and bind commands and payloads to the existing typed protocols as each service moves.

```ts
export interface DesktopRuntime {
    openFile(): Promise<string | null>;
    readFile(path: string): Promise<Uint8Array>;
    writeFile(path: string, data: Uint8Array): Promise<void>;
    invoke<T>(command: string, payload?: unknown): Promise<T>;
    subscribe<T>(
        event: string,
        callback: (data: T) => void
    ): Promise<() => void>;
}
```

Keep these adapters inside trusted application code. Expose only the specific operations each viewer needs. The abstraction remains useful even if Electron stays.

### Longer-term native options

KKSS already stages mesh `mdpa-core`, `cad-core` and its own `crates/kkss-core` for operations including convergence analysis. Keep the WASM targets working in VS Code. Where practical, test the same algorithms as native Rust libraries with identical fixtures.

Potential future crates alongside `kkss-core` include `kkss-geometry`, `kkss-mesh`, `kkss-simulation` and `kkss-io`, called from `src-tauri/src/main.rs`. Benchmark native VTK and MDPA parsing, memory-mapped result files, parallel numerical work with Rayon and mesh quality calculations. Treat native OpenCascade and Gmsh bindings as separate experiments with their own packaging, licensing and compatibility reviews. Keep the browser viewers and their TypeScript protocols intact.
