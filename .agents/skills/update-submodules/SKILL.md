---
name: update-submodules
description: Integrate new CAD-Preview (cad) and VSCode-MDPA-Preview (mesh) submodule releases into KKSS — audit the diff, port the host seams, reconcile settings and MCP policy, stage new artifacts, update docs/version/changelog, verify, and open the PR.
---

# Integrating new cad and mesh releases

Both submodules are vendored gitlinks on their `kkss.dev` integration branches
(`cad` → CAD-Preview, `mesh` → VSCode-MDPA-Preview). A bump is an app
integration, not a `git submodule update`: upstream can add settings, commands,
webview markup, MCP tools, WASM artifacts and build contracts that KKSS must
carry or explicitly refuse.

The canonical checklist is **`doc/guide/development.md` → Submodule release
maintenance**; this skill is the operational wrapper around it. Follow both.

### Shared Problemtypes revision

Initialise submodules recursively. Only KKSS pins `problemtypes`. Publish shared sources first, then update that top-level gitlink. CAD reads the sibling checkout directly. Run `npm run mesh:stage` to validate the integration patch and assemble `mesh-host/` outside Mesh. Update viewer gitlinks only when their code changes. Run `npm run problemtypes:check` and `npm test --prefix problemtypes`. Edit the shared sources rather than the generated copies under `mesh-host/`.

### Shared KKSS-Common package

When viewers need a new `kkss-common` version, publish it first (KKSS-Common `doc/releasing.md`). Open the dependent pull requests once `npm pack kkss-common@<x.y.z>` downloads it: until then `npm ci` fails with a 404 in every repository. CAD, Mesh, Problemtypes, the host and KKSS must pin the same version, which `test/styleTokens.test.ts` checks.

## 1. Record the current state

```bash
git status --short
git submodule status                    # old gitlinks
git -C cad describe --tags --always
git -C mesh describe --tags --always
grep -n "meshioplusplus/wasm" cad/package.json mesh/package.json   # shared tree
grep -n "meshio++ (extended mesh formats)" -A3 AGENTS.md          # pin prose
```

Note the current app version (`package.json`), the last integration entry in
`AGENTS.md` (**Verified submodule integration**), and the previous integration
commit (`git log --oneline --grep="integrate CAD"`). Use it as the exemplar.

## 2. Move the gitlinks and install

```bash
git -C cad fetch --tags origin
git -C mesh fetch --tags origin
git -C cad checkout <cad-tag-or-kkss.dev-sha>
git -C mesh checkout <mesh-tag-or-kkss.dev-sha>
npm run submodules:install              # npm ci in both submodules
```

Prefer the `kkss.dev` tip (or a tag plus its integration commits), not a bare
upstream release tag: the branch carries the MCP contracts and downstream
changes KKSS depends on. Record both SHAs and the tags they describe.

## 3. Audit the diff for app-facing changes

```bash
git -C cad log --oneline <old>..<new>
git -C mesh log --oneline <old>..<new>
git -C cad diff --stat <old>..<new>
git -C mesh diff --stat <old>..<new>
```

Read the upstream `CHANGELOG.md` for both. Classify each change:

- **Host seam** — a new message field, document event, command, provider hook,
  worker, or runtime asset the app must forward/stage. Search the submodule for
  the producer (`postMessage`, `executeCommand`, `__dirname`, `dist/`).
- **Setting** — new `contributes.configuration` entry. It needs a registry row
  with matching type/enum/default, or `NOT_APPLICABLE` with a reason in
  `test/settingsRegistry.test.ts`.
- **MCP tool/argument** — new names need a `toolPolicy.ts` row (read/write and
  path scopes); new arguments of existing tools usually need only prompt text.
  New response fields need no policy row.
- **Webview markup** — compare `mesh/src/webviewChrome.ts` fragments against
  `tools/webviewMarkup.ts` and the anchors pinned in `webviewPages.test.ts`.
- **Build artifact** — new `dist/` tree or WASM that the bundle resolves beside
  `out/main.js`; add a preflight and a `copyArtifacts()` copy in `esbuild.mjs`,
  plus a `tools/flatpak-probe.mjs` entry.
- **Format** — new reader/writer keys or suffixes; update counts, routing and
  `electron-builder.yml` associations.
- **Upstream defect** — CSS/markup repairs (`tools/lib/cssRepair.mjs`) stay
  until the gitlink moves past the fix; verify against the new tree.

Run these cheap gates **right after the gitlink move**, before reading further
diffs; together they find most of the work:

```bash
node tools/check-theme-vars.mjs   # new --vscode-* / --ds-* variables
npx vitest run settingsRegistry chatToolPolicy webviewPages
```

The tool-name test reads `cad/src/mcpServer.ts` and `mesh/src/mcp/register.ts`,
so it names every unclassified tool. Do not count new tools from the changelog:
it can omit some.

Before adding a shim case for a new command, check it is **reachable**: commands
registered only in the submodule's `activate()` are never run here, and their
menu buttons usually act inside the webview.

Also read the changelog for contracts that unblock `doc/roadmap.md` items marked
*needs upstream*, and ask whether to include them in the same PR.

## 4. Port the host seams

- **CAD** (`app/main/cadHost.ts`): forward new fields from the compute result;
  anything keyed by kernel op index must be re-based by `currentBakedThrough`
  the same way `opOutcomes`/`opBuckets` are. New viewer defaults go into
  `sendViewerDefaults()`.
- **Mesh** (`app/main/mesh/meshHost.ts`): provider messages arrive through
  `FakeWebviewPanel`; use its `onPost` hook for host-side state the provider no
  longer reports through `onDidChangeCustomDocument`. Add `revertDocument()`
  when the provider starts using `workbench.action.files.revert`.
- **Shim** (`app/main/vscodeShim.ts`, `app/main/index.ts`): every reachable
  command needs a hook, a default stub, a `case`, and an implementation. Keep
  unsupported commands loud. A command that addresses the active editor routes
  to the active host, not a path.
- **Packaging** (`esbuild.mjs`): add the new artifact to `required` (with the
  exact build command that produces it) and copy it to the `__dirname`-relative
  location the loader expects. Then add it to `tools/flatpak-probe.mjs`.
- **Prompt** (`app/main/services/chat/chatService.ts`): describe new tool
  arguments/results in the capability text.

## 5. Reconcile settings, policy and formats

- Run `test/settingsRegistry.test.ts` early; it fails on any contributed
  setting that is neither wired nor excused.
- List the copied servers' live tools (`serverSpecs()` environment) and compare
  names against `toolPolicy.ts`. The pinned test checks the table, not upstream,
  so missing **and** obsolete names must be fixed by hand. State the resulting
  row arithmetic explicitly (CAD + mesh + mcp + app + kratos + pdf).
- Re-run `npm run package --prefix mesh-host` after the bump so `out/meshio/` is the
  new version, and check the full artifact pair (eight files) is present.

## 6. Docs, version and changelog

Update, in this order:

1. `README.md` and `doc/index.md` feature blurbs.
2. `doc/guide/cad-mode.md` / `doc/guide/mesh-mode.md` for user-visible changes;
   `doc/guide/development.md` for staging checks, CSS notes and version skew.
3. `AGENTS.md`: the meshio++ pin sentence and a new **Verified submodule
   integration** entry above the previous one, naming the host seams, policy
   arithmetic and any retained workaround.
4. `npm version <x.y.z> --no-git-tag-version` (minor for an integration bump),
   then add `## [x.y.z] - YYYY-MM-DD` and the compare link to `CHANGELOG.md`.

## 7. Verify

```bash
npm run build          # submodules first: stages new artifacts
npm run typecheck
npm test
npm run check:packaging
npm run smoke          # env -u ELECTRON_RUN_AS_NODE; needs a display or xvfb-run
npm run e2e
npm run docs:build
```

`npm run build` must precede `build:app`/tests that load `out/`; the esbuild
preflight now refuses a tree missing the new artifacts. Exercise the release's
new operations with upstream fixtures and temporary outputs, and drive the
actual UI for anything visible (see the `verify` skill). Regenerate
screenshots with `npm run docs:screenshots` if viewer markup changed.

## 8. Commit and PR

```bash
git status --short; git -C cad status --short; git -C mesh status --short
git add -A
git commit -m "feat: integrate CAD-Preview <cad> and mesh <mesh> (meshio++ <ver>)"
git push -u origin feat/submodules-cad-<a>-mesh-<b>
gh pr create --fill
```

The commit includes both gitlinks, the app changes, the skill/docs and the
version bump. Link the session to the PR with the openchamber tool.

## Pitfalls seen in past bumps

- Rebasing only `opOutcomes` and forgetting the new op-indexed list (sketch
  rows) leaves rows misaligned after the first save bakes the prefix.
- Forwarding a provider's `documentInfo.dirty` **and** relying on
  `onDidChangeCustomDocument` double-counts; the reporter is authoritative once
  the provider stops firing on the clean transition.
- A new beside-`main.js` tree that is copied but not preflighted fails only at
  runtime (or silently falls back to TypeScript) — assert the reported backend
  in `test/meshMcpRuntime.test.ts`.
- `npm run submodules:install` must follow the gitlink move, or the build
  silently uses the old `node_modules`.
- A capability string asserted in `test/meshMcpRuntime.test.ts` can be renamed or
  merged upstream; check the kernel is still there before changing the pattern.
- `test/docsReference.test.ts` fails after any settings or policy change until
  `UPDATE_DOCS_REFERENCE=1 npx vitest run docsReference` regenerates the page.
- A shell `echo` containing `->` redirects into a stray file inside the
  submodule; check `git -C cad status` and `git -C mesh status` before staging.
- A tag bump without `npm run package --prefix mesh-host` leaves the old
  `out/meshio/` in place and the MCP runtime tests keep passing against it.
