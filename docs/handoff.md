# Handoff — what's next (2026-12-21)

Read `CLAUDE.md`, then `docs/roadmap.md` (milestones + Known debt) and `docs/decisions.md`
(D1–D36) before changing anything. This file is the short version: where things stand, what to
do next, and the traps.

## Where things stand

Milestones M0–M27 are done: the v1 list (D26) is built, since M26 (D33) the package ships
the whole editor (`createEditor` turns every part on), and M27 (D36) added variables. At the
last stop everything was green locally: `cargo test --workspace` (373 tests), clippy, fmt,
every browser suite (494 checks in 14 suites) and `check:package`.
`.github/workflows/ci.yml` runs the same on GitHub, plus the storage tests on real PostgreSQL
and MySQL.

| Area | State |
|---|---|
| Model (`opendox-model`) | Loro CRDT: text, tables, char marks, paragraph formats, local undo |
| Layout (`opendox-layout`) | parley shaping, UAX #14 breaking, pagination, tables split across pages, alignment/justify, spacing |
| Sync (`opendox-sync`, `opendox-server`) | WebSocket hub, storage in PostgreSQL/MySQL/SQLite + compaction, offline merge, remote carets, export endpoint |
| Editor (`packages/editor`) | canvas renderer, IME, selection, formatting shortcuts, collaboration |
| Export (`opendox-export`) | print-exact PDF from layout; .docx from the model |
| Import (`opendox-import`) | .docx into the model, with a list of what had to change |

Images (M9, D13) are built: in line / wrap / break / behind / in front, resize, squish,
rotate, drag, recolor, adjustments, alt text, PDF and .docx export. `npm run e2e:images`.

Lists (M10, D14) are built: bullets, numbers, checklists, nine levels, indents, autoformat,
PDF and Word numbering. `npm run e2e:lists`.

Character formats (M11, D15) are built: underline, strikethrough, text colour, highlight,
superscript/subscript, links (toolbar, shortcuts, link bubble, PDF annotations, Word
hyperlinks). `npm run e2e:formats`.

Paragraph styles (M12, D16) are built: Title, Subtitle, Heading 1–6, style menu,
Ctrl+Alt+0–6, document outline in the demo, Word heading styles, PDF bookmarks.

Page layout (M13, D17) is built: Ctrl+Enter page breaks, page setup (size, orientation,
margins), header and footer with page number / page count fields. `npm run e2e:pages`.

Word-level editing (M14) and the rich clipboard (M15, D18) are built: Ctrl+Arrow,
Ctrl+Backspace/Delete, double/triple-click, copy/paste with formatting (to and from other
apps). `npm run e2e:editing`.

Access control and the offline copy (M16, D19) are built: signed tokens, view-only mode,
IndexedDB copy of shared documents. Run the server with `--secret` (or `OPENDOX_SECRET`) and
issue tokens with `opendox-server issue DOC view|edit SECONDS`.

Emoji and CJK (M18, D20) render: Noto Emoji bundled; CJK fonts via `npm run fetch-fonts`
(git-ignored), loaded on demand by the demo from `missing_chars()`.

Comments (M19, D21) are built: add, reply, resolve, delete, highlights, sidebar cards in the
demo, Word export. `npm run e2e:comments`.

Footnotes (M20, D22) are built: Ctrl+Alt+F and Insert footnote, notes at the foot of the page
in 10 pt, click a reference number to reach its note (and the note's number to go back), PDF
and Word footnotes. `npm run e2e:footnotes`.

The demo wears the eFakta design system (D23, `DESIGN-SYSTEM.md` from the eFakta team, kept
outside the repo): Golos Text, light/dark (`?theme=dark`, or the moon button, stored in
`localStorage.darkMode`), Macedonian by default (`?lang=en`). Strings live in `demo/i18n.js`;
selects are drawn as menus by `demo/ui.js` over hidden native selects, which stay the source of
truth (tests set their `value` directly). Tests read state attributes (`data-state`,
`data-mode`), not translated words; `e2e:comments` runs with `?lang=en`.

Self-hosting (M21, D24) is built: the server stores documents in the adopter's PostgreSQL,
MySQL/MariaDB or SQLite (`DATABASE_URL`), `setup-db` creates the tables, every flag has an
environment variable, `/doc/{id}/export` gives backends PDF/.docx/text, Dockerfile and compose
examples in `deploy/`. Guide: `docs/self-hosting.md`. The SQL stores were only tested against
real databases if `OPENDOX_TEST_POSTGRES_URL` / `OPENDOX_TEST_MYSQL_URL` were set (see M21).

The toolbar (M22, D27) is `Toolbar` in `packages/editor`; the demo uses it with its own classes
(`theme: false`), `demo/minimal.html` shows the default look. `npm run e2e:toolbar`.

Opening Word files (M23, D28) is built: `EditorView.importDocx(bytes)`, the demo's Open button.
`npm run e2e:import`. `tests/files/word.docx` in the crate was saved by Word with personal
details removed; check `docProps` and comment authors before adding others.

Screen readers (M24, D30): `ScreenReader` in `packages/editor` keeps a hidden HTML copy of the
document and speaks moves and changes; on by default in `EditorView`, strings in
`ACCESSIBILITY_STRINGS` (the demo has Macedonian). `npm run e2e:a11y`.

Links (D31) pass `link_target` everywhere: http(s), mailto, tel only.

Fonts (M25, D32): two text fonts ship (Noto Sans, Noto Serif); more come from the app's font
library through `extraFonts`, `view.addFont` and the toolbar's Add font button (`onAddFont`).
The demo's library lives in IndexedDB and reaches other tabs. `npm run e2e:fonts`.

The npm package (M24, D31) ships the wasm engine and fonts; `createEditor` from
`@opendox/editor/engine` is the one-call setup of the complete editor (D33): `demo/minimal.html`
shows its default look, and the demo (`demo/main.js`) is a thin page over it that restyles
every part as eFakta. A new UI part belongs in `packages/editor/src`, never in the demo. **0.1.0 is
published on npm** (2026-12-16, owner `bocaa77`, organisation `opendox`): versions are
permanent, so every change ships as a new version. Releasing is automatic (D35): bump
`packages/editor/package.json` (and the lock) and push to main. Once CI passes there,
`.github/workflows/editor-release.yml` sees the version isn't on npm, builds, runs
`check:package` and publishes through npm trusted publishing (no token, no two-factor prompt;
needs setting up once on the package's npm settings page for that workflow file). Don't bump
the version on main until it should go out. Up to 0.2.3 the owner ran `npm publish` and
approved it on their phone. `npm run check:package` installs the
packed tarball and runs it; `-- --from-npm[=VERSION]` checks the published one instead.

Variables (M27, D36) are built for eFakta's templates: a named placeholder drawn as a pill,
inserted at the caret or from a selection or every place a text is written, renamed and
removed by name, kept by copy and paste; `fillPreview` shows the document filled in
(read-only, values tinted) and downloads write values, or `________` without a preview.
`npm run e2e:variables`. What a template is (its documents, their shared variables, the
values form) is the app's.

Not built: suggestions (tracked changes), bidi caret movement, colour emoji.

## How to run and verify

```
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
npm run build && npm run serve        # demo at http://127.0.0.1:5174/demo/
npm run e2e                           # needs serve
npm run sync-server                   # separate terminal; rebuild it after model changes
npm run e2e:collab                    # needs serve + sync-server
npm run check:package                 # packs and installs @opendox/editor, runs it in Chrome
```

CI (`.github/workflows/ci.yml`) runs all of this on Linux; watch it with `gh run watch`.

Checking exports by hand (not in CI):
- PDF text: `pdftotext -enc UTF-8 file.pdf -` (poppler ships with Git for Windows).
- PDF render: `pip install --target <scratch dir> pymupdf`, then render with `pymupdf`.
- .docx: Microsoft Word is installed; drive it from PowerShell with
  `New-Object -ComObject Word.Application` (open read-only, inspect, `ExportAsFixedFormat` to
  PDF). Always quit in a `finally`, as `$w.Quit([ref]0)`: a plain `Quit(0)` throws and leaves
  Word running unseen.

## Next, in priority order

The v1 list (D26) is built and `@opendox/editor` 0.1.0 is on npm. Still the owner's to
trigger: a `server-v0.1.0` tag for the server binaries. Crates stay `publish = false`. Before
announcing: try the package in a Vite and a webpack app, and the mirror with NVDA (see Known
debt). The export follow-ups below still stand.

### 1. Export follow-ups (owner flagged export as important)
- Embed fonts in the .docx so Word shows Noto everywhere: obfuscated `.odttf` parts +
  `w:embedRegular/Bold/Italic/BoldItalic` in `fontTable.xml`. Costs ~0.6 MB per font face;
  embed only faces actually used.
- Bundle size (5.5 MB raw, ~2.0 MB gzip): load export as a separate wasm module on first
  Download click; try `opt-level = "z"` + LTO for release wasm.
- Hyperlinks/bookmarks/tagged PDF come with links and headings.

### 2. Remaining performance debt (see Known debt)
M17 took a 115-page keystroke from 214 ms to 12.5 ms (only visible pages are painted; model
edits no longer scan the document). What's left is the per-layout outline/formats rebuild and
restack (~7 ms at 115 pages).

## Traps that cost time before

- **Shell + non-ASCII:** never round-trip source through PowerShell `Get-Content`/`Set-Content`
  (garbles UTF-8). In Git Bash heredocs, `\\n` inside inline Python got turned into real
  newlines once: for scripted multi-line edits, write the script to a file and run it.
- **Undo merging** is decided per edit by `History::before_edit(.., merge)`; Loro's
  `record_new_checkpoint` does *not* stop the next edit merging into the previous step.
- **Paragraph formats** live on the paragraph's `\n` (or table placeholder); the last paragraph
  of a container keeps its format beside it (`body_tail` map / `<column id>|p_*` row keys). Split
  copies, join keeps the first. Read D11 before touching insert/delete.
- **Paragraph indices** in layout = `Outline::slots` order (body and cell paragraphs in reading
  order). The wasm layer and PDF export both rely on this.
- The demo clears undo history after seeding the sample text (`clear_history`); do the same
  after any programmatic document setup.
- **Fallback fonts change line heights.** A character no bundled font has (emoji) is drawn
  with the missing-glyph box of the *last* family in the list, using that font's metrics.
  Adding Noto Sans Symbols 2 to the text's family list made such lines taller and moved page
  breaks, so it's only given to list markers (`set_symbol_font`).
- **Browser checks click at fixed coordinates** without scrolling: anything that makes the
  demo header taller (a toolbar wrapping to a second row at 1000 px) pushes targets off-screen
  and fails a dozen unrelated checks. Measure the header if many clicks fail at once.
- **Synthetic Enter doesn't submit forms.** A CDP `rawKeyDown` for Enter has no text, so the
  browser never fires the implicit form submit; send `keyDown` with `text: "\r"` when the
  focus is in a form field.
- **`len()` is the body only.** Positions run on into the header and footer; clamp with
  `end()`, and use `region_bounds()` for "start/end of document" behaviour.
- **Click counting is the view's.** Pointer events report `detail = 0`, so double/triple
  clicks are counted by time and distance; browser checks must pause ~600 ms between
  separate click gestures at one spot, or they become one multi-click.
- **Pages off screen aren't painted.** A test reading pixels of a page far below the window
  must scroll to it or call `view.renderer.paintAll()` first.
- **Toolbar popovers sit under the format bar** unless they have a `z-index`; the table
  picker had none and the e2e table checks failed for a while because a click on the grid
  landed on Undo. Popovers anchored to the right of their button can also leave the window
  when buttons are added before them: check at 1000 px.
- After `git stash` experiments, rebuild (`npm run build`): `pkg/` keeps whatever was built
  last, and a demo calling a newer wasm API fails at startup with `window.opendox` undefined.
- **Git Bash's `tar` reads `C:` in a path as a host name** ("Cannot connect to C:"): run it
  with relative paths from the right folder.
- `.cargo/config.toml` is local and untracked (target dir outside OneDrive, LLVM for wasm).
  CRLF warnings on commit are harmless.
- **On Linux** (the eFakta machine is Fedora): `.cargo/config.toml` only needs `[env]`
  `CC_wasm32_unknown_unknown = "clang"` and `AR_wasm32_unknown_unknown = "llvm-ar"`; run the
  browser checks with `CHROME=/usr/bin/chromium-browser` and `TEMP` set (the older scripts
  build their profile paths from it). wasm-pack 0.13 passes `--release` with `--profile` and
  cargo refuses it: use 0.14 or later (`cargo install wasm-pack --locked`).

## Open questions for the owner
1. Is ~0.6 MB per embedded font acceptable in .docx files?
2. Confirm the order after publishing: export follow-ups → performance.
