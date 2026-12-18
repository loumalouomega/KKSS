# Code and research

Open **File ▸ Code and research** or the code brackets in the Project sidebar. KKSS Studio opens in its own window. Use the left rail to switch between Files, Search, Code, Build, Debug, Git and Research. The top toolbar keeps Save, Split, Preview and Output available in every view. Keep CAD, the results viewer, the terminal and the assistant available in the main window. **Edit** still opens the lightweight single-file editor.

## Connect a workspace

1. Open a simulation folder in KKSS. For a first case, [create the cantilever from Hub](./project-hub.md#start-a-simulation) and open the resulting folder.
2. In Studio, choose **Add folder** and select a local Kratos checkout containing `CMakeLists.txt`, `kratos` and `applications`. Add as many other folders as you need, for example a private application or a collection of benchmarks.
3. Choose **Link vault** and select a Markdown directory. You can use an existing Obsidian vault. Link the vault once and reuse it across projects. Separate private notes from source trees that you grant to development tools.
4. Expand any root in **Files**. The folder selector sets the working root for builds, Git, new files and research. The active document independently selects the script or manuscript. You can open a simulation driver, then select the Kratos checkout in the dropdown and build against that checkout.
5. The minus button removes a folder from Studio after you close its tabs. Files stay on disk. Roots, open tabs and build profiles are saved on this computer. Opening a different simulation in the main window changes the active study. Reopen Studio from the menu to bring that project into the workspace.

Only trust folders you know. Git helpers, build configuration, compilers, language servers, debug adapters and the code you launch can execute programs. Studio asks for trust before running tools. Review the selected root, profile and driver. Closing Studio ends its tool processes and clears session permissions.

## Edit, navigate and review

- Open a file in a tab. Double-click the tab to pin it. **Split** shows a second open document. Click a pane to edit it. The breadcrumb shows which file you are editing.
- **Ctrl+P** opens name search. Keep the leading `>` for filenames, type a fragment and press Enter. **Search** also finds text across roots. **Replace** applies literal, case-sensitive replacements to editor buffers in the selected root after a file-list review. Check the changes before saving.
- **Ctrl+S** saves the active document. **Save all** writes dirty tabs. Changes to a file on disk block a stale save. Use **Save a copy** to keep both versions. Dirty tabs have local recovery checkpoints. Save or discard them before closing the window.
- **Code ▸ Start language server** connects the current C++ file to `clangd` or Python file to `pyright-langserver` on PATH. Start each language once per root. The server provides diagnostics, completion, hover help, references, definitions and formatting where supported. Symbol edits are made in buffers. Review before saving. For C++ use a generator producing `compile_commands.json`, such as Ninja.
- **Code ▸ Kratos component** previews a header, source, binding fragment and Python registration test for a Process, Element, Condition or ConstitutiveLaw. Choose an existing output directory. Complete the numerical implementation, add the source to the application's build, integrate the binding fragment and adjust the test import. The generated examples do not register a solver component automatically.
- **Git ▸ Read repository** selects the repository at the active root. Review the diff, stage or unstage individual paths and commit the index. Use **Branch** to create and switch. Save and close affected files first. See [team Git setup](./project-hub.md#develop-together-with-git) for authentication and remote operations.

The tree lists directories on demand. Search skips hidden folders, links and common output directories. It examines up to 50,000 entries or 96 MiB of text with a 2 MiB limit per indexed file and 500 hits. The editor accepts UTF-8 files up to 20 MiB and the reader accepts PDFs and common raster images up to 64 MiB.

## Configure and build Kratos

Install a compiler, CMake and a compatible Python including its development headers. Follow the [Kratos installation instructions](https://github.com/KratosMultiphysics/Kratos/wiki/Installation) for application-specific dependencies. Launch KKSS from an environment in which the compiler and libraries are available. For MSVC this can be a Developer Command Prompt. **Build ▸ Check tools** prints tool discovery output. An unavailable optional program affects its own feature.

Choose the checkout in the folder selector and open **Build ▸ Build profile**. Change the name to create another profile. Saving with an existing name updates that profile. Use separate build and install directories per configuration.

| Field | Example and meaning |
| --- | --- |
| name, config | `Local mechanics`, `Release`. For native debugging use a build with symbols such as `RelWithDebInfo`. |
| build, install | `build/Release`, `bin/Release`. Relative paths resolve from the selected root. The install directory should contain `KratosMultiphysics` and the compiled libraries after installation. |
| generator, compiler | `Ninja` and `g++`, or leave empty for CMake defaults. Set the compiler before configuring a new build tree. |
| python | Absolute path to the Python interpreter matching the build. Otherwise the profile starts with the configured interpreter or the system default. |
| applications | `StructuralMechanicsApplication;LinearSolversApplication`. Bare names expand under `applications`. Paths can point to external applications. Include the dependencies your checkout requires. |
| jobs | Start with `2` and lower it to `1` on memory-constrained machines. |
| preset, options | Optional configure preset name and a JSON array such as `["-DUSE_MPI=OFF"]`. Explicit profile build and install paths take precedence over preset defaults. |
| env | JSON object such as `{"OMP_NUM_THREADS":"2"}`. Values are strings. Profiles are local plain data. Keep credentials out. |
| program, args | Native executable path and JSON argument array. Python uses the active script. An example argument list is `["ProjectParameters.json"]`. |

1. **Configure** runs CMake and sets the Kratos application list, Python and build type. **Build** compiles. **Install** builds the install target. No automatic cleaning takes place.
2. **List tests** shows discovered CTest tests. **Test** accepts a regular expression or an empty filter for all tests. **Retry failed** reruns CTest failures. Open a Python test driver and choose **Run Python** for script-based suites.
3. **Verify** imports Kratos and each selected application with the chosen Python. Check the printed module locations. A module loaded from outside the install directory fails verification. If you have an existing build you can start at this step.
4. To use the result in the main simulation UI, select **Use build**. Confirm the global change. Only a successful verification updates `kratos.installPath` and `kratos.pythonPath`. Review existing **Kratos ▸ Extra Environment** overrides and run **Home ▸ Check environment**. The assistant's uv-managed runtime is checked independently. Restart its server after changing installations.
5. For a direct run open `MainKratos.py`, select the checkout again and use **Build and run**. Studio builds the install target, verifies imports and launches the script in its own directory. **Run Python** skips build and verification. Use a working copy because scripts can overwrite results. **Stop** cancels the running task. **Output ▸ Problems** extracts navigable compiler locations.
6. Successful direct runs print the path to a local JSON record with profile, driver, installation, output tail and Git revision information if you have enabled Git for that root. For managed studies, queueing, comparisons and archived results use the [guided simulation workflow](./getting-started.md#guided-simulation-work).

## Interactive debugging

![Python breakpoint, stack frames and local values in Studio](/screenshots/studio-debug.png)

Install `debugpy` in the profile's Python environment, for example with `python -m pip install debugpy`. For C++ install LLVM's `lldb-dap` and make the executable available under that name on PATH. Use a compatible compiler, debug symbols and matching source files.

1. Save your changes. Click the narrow gutter to the left of the line numbers. A dot marks the breakpoint.
2. Select **Debug ▸ Python** to launch the active Python script. For **Debug ▸ C++**, set **program** in the profile to the compiled executable. To debug native Kratos code called from Python, use the Python executable as **program** and set **args** to include the driver path. The native working directory is the profile root.
3. When paused, select a stack frame and expand scopes or variables. Use **Step over**, **Step into**, **Step out**, **Continue**, **Pause** and **Stop debugging**. Open source folders must contain the selected frame. A pending breakpoint can bind when its shared library loads.

These are separate local adapter sessions. Restart after changing profiles or rebuilding native libraries. For remote jobs see [SSH sessions](./remote-sessions.md).

## Research vault

![Markdown source, linked notes, citations and a rendered equation](/screenshots/studio-research.png)

[View the research workspace in dark mode](/screenshots/studio-research-dark.png)

Select the vault and choose **Research**. The index is derived from Markdown and BibTeX files. It parses YAML front matter (`title`, `aliases`/`alias`, `tags`/`tag`, `status`, `unread` and other properties), inline `#tags`, headings, wiki links and embeds, Markdown links and attachments, and BibTeX citation keys, then resolves backlinks and attachment existence (ambiguous wiki targets and missing attachments stay unresolved rather than guessed). KKSS leaves Obsidian configuration alone. Reopen Research to refresh after offline or external edits and deletions.

The index is a rebuildable local cache, never note text: metadata and file stats live under `<userData>/vault-index/<root-digest>.json` and the file reuses unchanged notes by modification time and size, re-parses edits and additions, and removes deleted files. A corrupt or older cache is ignored and rebuilt. Hidden files and folders, symlinks and common output folders (`build`, `bin`, `dist`, `out`, `venv`, `node_modules`, `__pycache__`) are skipped. Indexing is capped at 100,000 files, 2 MiB per note and 256 MiB of total note text; reaching a cap sets a truncated flag and a warning instead of silently dropping entries. Removing the vault from Studio deletes its cache and saved queries; you can also delete `<userData>/vault-index/` at any time to force a clean rebuild. Use **New note**, **Daily note**, **Paper**, **Experiment** or **Article** to start a document.

- Link notes with `[[Wake refinement]]` or `[[Methods/Wake|method]]`. Use a path for duplicate titles. Backlinks list referring notes, including links through a unique alias. **Graph** and **Local graph** draw up to 100 notes. Click a node to open it. **Files ▸ Move** offers to update referring wiki links in tabs for Markdown renames within a vault.
- Filter by metadata or free terms in the research filter box. The syntax combines filters and terms with AND: `tag:turbulence` (or `#turbulence`; a tag also matches its `/` children), `status:unread`, `unread:true` / `unread:false`, `property:year=2024` (case-insensitive property key/value match; omit `=value` to require the key), `alias:wake` (alias substring), `attachment:mesh` (attachment target or resolved path substring), `path:Papers` (file path substring) and quoted phrases. Free terms match note metadata (path, title, aliases, tags, headings and property keys/values), not note contents; use workspace **Search** for file contents. **Save query** stores the current non-empty filter as a named saved query and **Delete saved query** removes one (names and queries are 1–80 and 1–400 characters, duplicates replace by case-insensitive name, up to 20 per vault, stored locally in `state.json` under `studio.vaultQueries.<root-digest>`); saved-query buttons apply the filter. **Preview** renders Markdown tables, KaTeX formulas, Mermaid code fences and embedded local figures such as `![[Figures/mesh.png]]`. Keep YAML front matter in the source for Obsidian and Pandoc.
- Open a PDF from **Files**. Search its text, move between pages, then use **Annotate** to record a quotation and comment. Notes go into a neighbouring `.pdf.md` file with a page link. Save changes to existing annotations. Scanned pages require external OCR.
- Keep a `.bib` file in the vault. To add a reference, open that file and place the cursor, then select **DOI**. This sends the identifier to the DOI resolver. Review the returned BibTeX before insertion. After saving, click a citation key in Research to insert a Markdown or LaTeX citation into the active manuscript.
- **Experiment** reads the current KKSS project's study runs. Choose one to capture its saved settings, revisions, artifact references and recorded evidence in a Markdown note. Inspect it before sharing because it can contain paths and logs. The snapshot does not change when a simulation is rerun.

### Compile a manuscript

For Markdown, install Pandoc and choose **Build ▸ HTML**, **DOCX**, **PDF** or **TeX**. PDF export also needs a TeX engine. The article template points to `References.bib` beside the manuscript.

For full LaTeX install `latexmk`, pdfLaTeX and BibTeX or Biber. Save this example as `paper.tex` beside a `refs.bib` containing the key `flow`.

```tex
\documentclass{article}
\begin{document}
\section{Validation}\label{sec:validation}
See Section~\ref{sec:validation} and \cite{flow}.
\bibliographystyle{plain}
\bibliography{refs}
\end{document}
```

Open the root manuscript and select **Build ▸ LaTeX**. Confirm output replacement. Latexmk runs the necessary passes for citations and cross-references. Studio disables shell escape and local latexmk startup files. Only compile trusted manuscripts. Open the PDF through **Files ▸ Refresh**. Reopen the PDF after a rebuild.

## AI and sharing

**Research ▸ Allow AI search** enables one vault for the current Studio session. After confirmation, connected assistant tools can request up to 30 matching Markdown excerpts per search: plain text queries search note contents, while metadata filters (`tag:`, `status:`, `unread:`, `property:`, `alias:`, `attachment:`, `path:`, `#tag`) use the same index and return matching excerpts (or the first non-empty line when no free terms are given). Exclusions and the session grant are enforced on every query, checked before and after it runs, and **Disable AI search** or closing Studio revokes access immediately. A proposed new note requires a local confirmation, even with automatic tool approvals. Existing files are protected against replacement.

**Code ▸ Share selection** provides a snapshot of the selected source text. Use **Clear selection** when finished. With a saved profile the assistant can request a locally confirmed configure, build or test for this source root. Check **Output** for the result. Sharing with connected tools can disclose data to the configured provider.

**Copy to project** copies a selected saved note, manuscript, bibliography or figure into the active simulation project after confirmation. Use **Hub ▸ Choose extra inputs** to include that copy in a [reviewed team package](./project-hub.md#hand-off-a-complete-simulation). Review rights, private data and every selected file. Linking a vault does not publish it.
