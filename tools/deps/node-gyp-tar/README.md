# node-gyp tar compatibility shim

`package.json`'s `overrides.node-gyp.tar` points here. It is build-time only and
never ships in the packaged app.

**Why.** node-pty's install script runs `node-gyp rebuild` from
`node_modules/.bin`, i.e. the node-gyp that `@electron/rebuild` hoists. Every
node-gyp release still downloads the Node headers and pipes the response into
`tar.extract({cwd, strip, filter, onwarn})` with no `file`. tar 8 removed that
form (`extract needs input or file`), and every tar 7 release is affected by
the advisories tar 8 fixed, so pinning node-gyp to tar 7 kept the Dependabot
alerts open.

**What.** `index.js` re-exports tar 8 unchanged and wraps `extract`/`x`: with
`file` or `input` the call goes straight to tar 8; with neither it returns a
Writable whose chunks feed tar 8's `extract({input})` as an async iterable, and
whose `finish` waits for the extraction to complete (so node-gyp's `pipeline()`
resolves only once the headers are on disk). All extraction, including path and
symlink containment, is tar 8's own.

**Remove it** when node-gyp moves to tar 8 (delete this folder, the override
row and the Dockerfile `COPY` line). `test/nodeGypTarShim.test.ts` covers it.
