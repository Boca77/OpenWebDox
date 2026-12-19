# opendox

An open-source document editor library in the Google Docs class: paginated, print-exact
layout and real-time collaboration, to embed in your own application. Documents stay in your
database.

- **Layout you can print.** A Rust engine shapes text (bundled fonts, UAX #14 line breaking),
  breaks lines and pages and places every glyph; the browser only draws. Every browser, and
  the server's PDF export, lays a document out identically.
- **Collaboration.** Loro CRDT underneath: live editing with remote carets, offline edits that
  merge on reconnect, per-user undo.
- **A full editor.** Character and paragraph formats, headings and an outline, bullet,
  numbered and check lists, tables, images (wrap, rotate, adjust), links, comments with
  replies, footnotes, headers and footers with page numbers, page setup, copy and paste with
  formatting to and from other apps.
- **Word and PDF.** Open and save .docx; export PDF exactly as laid out.
- **Accessible.** A hidden HTML copy of the document and spoken feedback for screen readers.

## Parts

| | |
|---|---|
| [`@opendox/editor`](packages/editor) | The browser package: engine (WebAssembly), editor view, toolbar, collaboration. `npm install @opendox/editor` |
| `opendox-server` | The sync server: WebSockets, your PostgreSQL / MySQL / SQLite, exports for your backend. Docker or a single binary. |

```ts
import { createEditor } from "@opendox/editor/engine";
const { view } = await createEditor(document.getElementById("doc"));
```

- [Package guide](packages/editor/README.md): install, quick start, collaboration, theming
- [API reference](docs/api.md)
- [Self-hosting the server](docs/self-hosting.md): database, tokens, Docker, exports
- [Publishing](docs/publishing.md): releasing the editor to npm, and the server

## Try it

Needs Rust (stable), Node 20+, [wasm-pack](https://rustwasm.github.io/wasm-pack/) and
LLVM/clang (Loro compiles some C for WebAssembly).

```sh
npm install
npm run build          # engine (wasm) + package
npm run serve          # demo at http://127.0.0.1:5174/demo/
npm run sync-server    # in another terminal; then open /demo/?doc=any-id in two tabs
```

`demo/` is a full app built on the package (Macedonian by default, `?lang=en` for English);
`demo/minimal.html` is the smallest embedding.

## Repository

```
crates/
  opendox-model    document model on Loro (text, formats, tables, images, comments, notes)
  opendox-layout   shaping, line breaking, pagination, hit testing (no Loro)
  opendox-sync     sync protocol, no I/O
  opendox-export   PDF (from layout) and .docx
  opendox-import   .docx import
  opendox-wasm     the browser engine
  opendox-server   sync server and storage
packages/editor    the npm package (TypeScript)
demo/              the demo app
docs/              guides, API, roadmap, decisions
```

## Tests

```sh
cargo test --workspace                 # model convergence, layout goldens, sync, storage, import/export
npm run e2e                            # and e2e:images, e2e:lists, … e2e:a11y (need `npm run serve`)
npm run check:package                  # the packed npm package, installed and run in Chrome
```

Continuous integration runs all of them, plus the storage tests against real PostgreSQL and
MySQL.

## Status

Version 0.1. What's built and what isn't yet is in [docs/roadmap.md](docs/roadmap.md)
("Known debt" lists the gaps honestly). Notable: no suggestion mode (tracked changes) yet,
colour emoji draw in black and white, Chinese, Japanese and Korean fonts aren't bundled.

## Licence

MIT. Bundled Noto fonts: SIL Open Font License 1.1 (`fonts/noto/OFL.txt`).
