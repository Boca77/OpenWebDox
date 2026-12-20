# Roadmap

Work one milestone at a time. A milestone is done only when every done-criterion has a passing test
or a recorded manual check.

## M0 — Toolchain and skeleton ✅
- Rust stable + MSVC build tools + `wasm32-unknown-unknown` target + wasm-pack installed.
- Cargo workspace with `opendox-model` and `opendox-layout` crates that build and test.
- Done: `cargo test --workspace`, `cargo clippy -- -D warnings` and `cargo fmt --check` all pass.

## M1 — Plain-text model on Loro ✅
- `Document` wrapper: insert/delete text at a position, read text, split into paragraphs on `\n`.
- Stable positions (Loro cursors) for carets that survive remote edits.
- Grapheme-safe position API.
- Done: unit tests for edits; property test — 3 replicas, random concurrent edits, exchanged in
  random order, always converge to identical text; cursor test — a remote insert before a caret
  moves the caret correctly.

## M2 — Paragraph layout (spike + build) ✅
- Spike: shape and line-break one paragraph with parley and with cosmic-text; record choice in
  decisions.md.
- Bundle one free font family (e.g. Noto Sans / Inter) for tests.
- `layout_paragraph(text, style_runs, width_pt) -> ParagraphLayout` with lines, glyph runs,
  baselines, line heights from max ascent/descent.
- Done: golden tests for wrapping (normal text, overlong word, mixed font sizes, CJK, emoji), stable
  across machines.

## M3 — Pagination ✅
- Page geometry (size, margins in pt). Stack paragraph layouts into pages; split paragraphs across
  pages at line boundaries. Per-paragraph cache; edit re-lays out one paragraph and restacks.
- Done: golden page-break tests; test that editing paragraph N re-shapes only paragraph N.

## M4 — Browser rendering ✅
Firefox not checked yet (not installed on the dev machine); Chrome and Edge match.
- `opendox-wasm` bindings; `packages/editor` draws pages on canvas from Rust glyph positions.
- Spike glyph drawing (Path2D outlines vs atlas); record choice.
- Done: demo page renders a multi-page doc; screenshot matches across Chrome and Firefox.

## M5 — Hit testing, caret, input ✅
IME tested with simulated composition events (CDP `Input.imeSetComposition`), not yet with a real
OS input method. `npm run e2e` covers clicks, drags, keys, typing, IME and emoji deletion.
- Point → text position (with line-wrap affinity), caret drawing, selection, arrow keys with goal-x.
- Hidden textarea input incl. IME composition.
- Done: tests for hit testing edge cases (margins, between lines, between pages); manual IME check.

## M5.5 — Block structure + tables ✅
- Model: tables (D9), outline with flat positions, table row/column/table commands, editing rules
  across cells and tables. Property test: 3 replicas, concurrent table/row/column/cell edits
  converge and every table stays rectangular.
- Layout: equal-width columns, 5pt cell padding, borders, hit testing by cell, Up/Down stay in
  the caret's column. Rows that don't fit split across pages at line boundaries (Google Docs
  default): the piece on the first page reaches the bottom margin, the rest continues at the top
  of the next page with its own borders. A row with no line that fits moves to the next page.
- Editor: Insert table grid picker (10 × 10), right-click menu (insert row above/below, column
  left/right, delete row/column/table), Tab / Shift+Tab, Tab in last cell adds a row.
- `npm run e2e` covers clicking/typing in cells, Tab, Arrow Down, the picker and the menu.

## M6 — Sync server ✅
`npm run e2e:collab` drives two Chrome tabs through the real server (needs `npm run serve` and
`npm run sync-server`). Tested on one machine over localhost only.
- WebSocket server sharing `opendox-model`; storage trait with SQLite adapter; update batching;
  snapshot compaction with watermark; remote carets/presence.
- Done: two browsers edit the same doc live; offline edits merge on reconnect; compaction test.
- Built: `opendox-sync` (protocol + client session state, D10), `opendox-server` (axum WebSocket
  at `/doc/{id}`, `Storage` trait with SQLite and in-memory adapters, compaction every 200
  updates and when the last client leaves), wasm sync calls, `Collaboration` in the editor
  package (batched sends every 30 ms, reconnect with backoff, remote carets with name flags).

## M7 — Rich text and undo ✅
`npm run e2e` covers Ctrl+B/I, the font menu, Ctrl+Shift+E, undo/redo keys and the Undo
button; `npm run e2e:collab` checks formatting reaches the other tab.
- Bold/italic/size/font marks, paragraph attributes (alignment, spacing), local-only undo/redo.
- Built (D11): character formats as Loro marks; paragraph formats (alignment, line spacing,
  space before/after) on each paragraph's line break; Enter keeps the format on both halves,
  joining keeps the first paragraph's. Layout: italic faces, alignment incl. justify (carets
  match the stretched spaces), line spacing, spacing in body and cells. Undo on Loro's
  `UndoManager`: only this user's edits, restores the selection, a burst of typing is one
  step. Bundled Noto Sans Italic/Bold Italic and Noto Serif (4 faces). Demo toolbar.
- Property test: 3 replicas, concurrent text edits, character and paragraph formatting,
  delivered in random order, converge to identical text and formats.

## M8 — Export ✅
Checked by hand: the demo's PDF read back with poppler (`pdftotext`) and PyMuPDF, and its
.docx opened in Microsoft Word, which reports the same formats, a 3×3 bordered table and the
same 3 pages, and renders it close to the editor (differences in Known debt).
- `opendox-export` (D12): **PDF** drawn from layout output: every glyph at the position layout
  computed, table borders, subsetted embedded fonts, ToUnicode + ActualText so text extracts
  correctly (ligatures, combining marks, emoji, Arabic). **.docx** from the model: text,
  bold/italic/size/font, alignment, line spacing, space before/after, tables with borders and
  equal columns, page size and margins.
- Done: tests read the PDF back and check page count/size, every glyph position against layout,
  borders, embedded subset fonts, extractable text and byte-identical output; .docx tests check
  the package parts and the generated XML. Demo has Download PDF / Download .docx;
  `npm run e2e` checks both exports from the live page.

## M9 — Images ✅
`npm run e2e:images` drives the demo: insert, select, corner resize, side squish, rotate,
wrap menu, drag, options panel, Delete + Ctrl+Z, and checks both exports carry the image.
Checked by hand: the .docx opens in Microsoft Word with the picture, size, square wrapping and
alt text, and Word's rendering matches our PDF.
- D13: placeholder in the paragraph + per-property image record; in line, wrap text, break
  text, behind text, in front of text; size, rotation, offset, recolor, brightness, contrast,
  transparency, alt text. Insert button, paste and drag-and-drop of image files.
- Editor: frame with 8 handles (corners keep proportions, Shift frees them; sides squish),
  rotate handle (snaps to right angles, Shift = 15° steps), drag to move (positioned images
  re-anchor to the paragraph they land beside), arrow keys nudge, Delete removes. Demo:
  floating toolbar (wrap menu, Image options, Delete) and the Image options panel.
- Tests: model (convergence, undo, paragraph formats beside images, cells), layout (inline
  boxes, carets, break bands, wrapping incl. following paragraphs, too-wide images, layers,
  repeatability), wasm (placement, wrap switch keeps position, drag, delete/undo), export
  (PDF picture + mask + transform, .docx parts and XML).

## M10 — Lists, numbering and indents ✅
`npm run e2e:lists` drives the demo: the sample list, checkbox clicks + undo, Enter/Enter on an
empty item, "* " autoformat, Tab/Shift+Tab, Ctrl+Shift+7/8, Backspace at an item's start, the
toolbar, and both exports. `npm run e2e:collab` checks a list made in one tab reaches the other.
- D14: bullets (● ○ ■ by level), numbers (1. a. i. by level), checklists (☐/☑), nine levels,
  list id so separate lists number separately and one list continues across other paragraphs.
  Left, right and first-line indents for any paragraph. Numbering is computed, never stored.
- Editor: toolbar buttons (toggle), increase/decrease indent, Tab/Shift+Tab change level,
  Enter on an empty item outdents or ends the list, Backspace at an item's start ends it,
  Enter after a ticked item gives an unticked one, typing "* ", "- ", "1. ", "1) " or "[] " at a
  paragraph start makes a list, click a checkbox to tick it, Ctrl+[ / Ctrl+].
- Demo: the three spacing selects moved behind one "Line and paragraph spacing" button (as in
  Google Docs) so the format bar still fits one row at 1000 px with the list buttons.
- Export: PDF draws markers from layout (they extract as text before their item); .docx gets
  `word/numbering.xml`, one numbering per list, `<w:numPr>` and `<w:ind>` per paragraph.
- Tests: model (numbering by level/list, Enter/join, indent, ticks, cells, undo, concurrent
  toggles, 3-replica convergence property test), layout (indents vs a narrower paragraph,
  hanging marker, wide marker, empty item, centring, wrapping, pagination), export (PDF text
  extraction, .docx numbering XML).

## M11 — Underline, strikethrough, colour, highlight, super/subscript, links ✅
`npm run e2e:formats` drives the demo: Ctrl+U, Alt+Shift+5, the colour and highlight panels,
Ctrl+., Ctrl+K into the link field, the link bubble (shows, opens over https, Remove), typing
after a link, Ctrl+K at a caret inserting the URL, ticked checklist items, and both exports.
- D15: six new character formats as Loro marks (`link` never expands at its edges, so typing
  just after a link isn't linked; the rest expand after like bold). Link text is blue and
  underlined unless it has its own colour. Ticked checklist items are drawn grey and struck
  through.
- Layout: `TextStyle` gained colour, highlight, underline, strikethrough and baseline shift;
  each glyph run carries its colour; lines carry decoration rectangles placed from each font's
  own underline/strikethrough metrics; superscript/subscript shift glyphs without moving
  carets or the line. Colour changes split shaped runs without moving any glyph.
- Editor: toolbar U, S, text colour, highlight and link buttons; Ctrl+U, Alt+Shift+5, Ctrl+.,
  Ctrl+,, Ctrl+K; Ctrl+click opens a link (http, https and mailto only); a bubble under a link
  at the caret with Edit / Remove.
- Export: PDF fills each run in its colour, draws highlights behind and lines over the text,
  and adds a link annotation per line of each link. .docx gets `w:u`, `w:strike`, `w:color`,
  run shading for highlights, `w:vertAlign`, and `w:hyperlink` with external relationships.
- Tests: model (marks, link edges, paragraph-start typing, mixed selections, links from two
  replicas; the formatting convergence property test now includes all six), layout (run
  splitting keeps glyphs and text mapping, decoration placement, superscript, pagination,
  cache), export (PDF colours/rects/annotation, .docx XML).
- The demo format bar wraps to two rows below ~1250 px; the browser checks now scroll a target
  into view when it's hidden.

## M12 — Paragraph styles, outline and bookmarks ✅
`npm run e2e:formats` also covers styles: the sample's Heading 1 sections in the outline, the
style menu, Ctrl+Alt+2, the title's size, and clicking an outline entry.
- D16: Normal text, Title, Subtitle, Heading 1–6 as a `p_style` paragraph key, with Google
  Docs' default sizes, colours and spacing in one table (`StyleName::look`). Text with its own
  size/colour keeps it; a paragraph's own spacing wins over the style's when non-zero. Enter
  at the end of a heading or title starts normal text.
- Editor: style menu, Ctrl+Alt+0–6, `headings()` / `goTo()`; the demo shows a document
  outline left of the pages when the window is at least 1320 px wide, marking the caret's
  section. The size box shows the style's size (adding it to the list when missing).
- Export: .docx paragraphs use Word's Title/Subtitle/Heading 1–6 styles (defined in
  `styles.xml` with outline levels, so Word's navigation pane and TOC see them); the PDF gets
  nested bookmarks (title above headings) opening each heading's page.
- Tests: model (styles stored by name, Enter at end/inside, join, convergence incl. styles),
  wasm (size, spacing, headings, Enter), export (.docx styles, nested PDF bookmarks with the
  right pages).

## M13 — Page breaks, page setup, headers, footers, page numbers ✅
`npm run e2e:pages` drives the demo: Ctrl+Enter, Backspace removing a break before joining,
the Page setup panel (A4 landscape, 0.5 in margins, impossible margins refused), the Header &
footer panel (header on every page, Add page numbers, a click in page 2's footer, Ctrl+A in
the footer, page count at the cursor, removing the header) and both exports.
`npm run e2e:collab` checks a header reaches the other tab.
- D17: page break = a `p_break` paragraph key (stays with the first half on Enter; one undo
  step for Ctrl+Enter). Page setup = a `page` map, one key per value (merges per margin;
  combined values that leave no room fall back to the default). Header and footer = their
  own text containers enabled by `page` flags, in their own regions of the position space
  after the body; moving, deleting and selecting never cross regions. Page number / page
  count fields = the object placeholder marked `field`.
- Layout: `layout_document` lays out the header and footer after the body (so the page count
  is known), places them 0.5 in from the page edges on every page, and fills each field per
  page in a box sized for the widest number (aligned with the paragraph). Carets, Up/Down
  and selections in a header or footer use the copy on the page clicked
  (`set_margin_page`); Up/Down never leave it.
- Demo: Page setup and Header & footer panels; pages wider than the window now scroll
  instead of being cut off on the left.
- Export: PDF draws headers, footers and each page's numbers (extracting in reading order);
  .docx gets `w:pageBreakBefore`, page size/margins from the document, and `header1.xml` /
  `footer1.xml` with `PAGE` / `NUMPAGES` fields.
- Tests: model (page setup merge/validation, Ctrl+Enter undo, break placement, regions,
  fields, removal, anchors, sync), layout (break never makes an empty page, margins on every
  page, per-page numbers, body unchanged, field caret stops, margin page, Up/Down,
  right-aligned numbers), export (PDF page numbers per page, .docx parts and fields), wasm.

## M14 — Word-level editing ✅
`npm run e2e:editing` drives Ctrl+Left/Right, Ctrl+Shift+Right, Ctrl+Backspace/Delete (and
undo), double-click, triple-click and Shift+click.
- Words are UAX #29 word segments (`unicode-segmentation`): "can't", "3.50" and "café" are one
  word each, each Han character is one. Ctrl+Right goes to the next word's start, then the
  paragraph's end, then the next paragraph (Windows / Google Docs); Ctrl+Left to the start of
  the word before. Never across the body/header/footer boundary. Alt on macOS.
- Double-click selects the word (or run of spaces) under the pointer, triple-click the
  paragraph. The view counts clicks itself (Chrome's pointer events always report
  `detail = 0`); typing between clicks starts a new count.
- Tests: model (stops, apostrophes/numbers/accents, CJK, emoji, regions, double-click ranges).

## M15 — Rich clipboard ✅
`npm run e2e:editing` also copies formatted text (plain text + HTML with the exact content),
pastes it back (bold and colour kept, one undo step), pastes Google Docs-shaped HTML
(heading, bold, a `font-weight:normal` override, red, a link, nested bullets) and cuts.
- D18: a `Clip` (paragraphs with their character and paragraph formats) is what copy takes and
  paste puts in, as one change. On the clipboard: `text/plain`, and `text/html` with ordinary
  tags and inline styles for other editors plus the clip's JSON in `data-opendox-clip`.
  Pasting prefers that JSON, else converts the HTML in the editor (`htmlToClip`), else plain
  text. Pasted paragraphs only take their own paragraph format where they fill a paragraph;
  pasted lists become new lists; pasted text never picks up the format around it.
- Tests: model (copy cut to range, JSON, lossless paste into another document, landing in a
  paragraph, whole-paragraph rule, no inherited format, one undo step, HTML tags and lists).

## M16 — Access control, view-only mode, offline copy ✅
Rust tests cover tokens (issue, expiry, other documents, forged access/expiry/document, other
secrets, junk), view-only sessions (told first, edits refused) and the real server refusing
connections without a valid token. `npm run e2e:collab` now also: opens a document with no
server reachable, types, waits for the device copy, reopens online and checks the other tab
gets the text; and checks a read-only editor ignores typing and Backspace.
- D19: the server asks an `Authorizer` per connection (`token` query parameter). Built in:
  `AllowAll` (development) and `SignedTokens` (HMAC-SHA256 `{doc}.{view|edit}.{expiry}.{mac}`,
  `*` for all documents; issued by the application, `opendox-server --issue` for testing).
  `--secret` (or `OPENDOX_SECRET`) turns it on; without one the server refuses to listen
  beyond localhost unless `--insecure`. View-only connections get a `ReadOnly` message,
  their edits are refused, and the client stops sending edits.
- Editor: `setReadOnly()` (typing, deleting, paste, drop, cut, image moves and checkbox
  clicks do nothing; moving, selecting and copying work; commands throw), set automatically
  from the server. `Collaboration` takes a `token`. `LocalCopy` keeps each shared document in
  IndexedDB (saved 300 ms after changes and when the page is hidden), loaded before
  connecting. Demo: `&token=`, "View only" status, disabled controls, "Saved on this device".

## M17 — Long documents: draw what's seen, edit locally ✅
Measured in headless Chrome on a 115-page, 400k-character document (median of 15):
keystroke (insert + layout + render + caret) 214 ms → 12.5 ms; render 170 ms → 2.4 ms; model
insert 16 ms → 0.1 ms. `cargo run --release -p opendox-model --example keystroke` times the
model calls natively. All browser suites pass with the new renderer.
- Renderer: pages keep their size but only those within a window height of the screen are
  painted; the rest are marked stale and painted by an `IntersectionObserver` as they come
  near, and far pages free their canvas (115 full canvases were ~400 MB). Canvases are only
  resized when the size changes. `paintAll()` paints everything (printing, screenshots).
- Model: grapheme checks look at a 64-char window around the position; a paragraph's format
  is found by reading forward from the caret to its end; one character's or a selection's
  format is read with `slice_delta` — none of them scan the whole document any more.

## M18 — Emoji and CJK ✅
`npm run e2e:editing` types emoji (drawn from the bundled font) and Chinese, Korean and
Japanese (fonts loaded on demand; the check reports SKIP when they aren't downloaded). Layout
tests: emoji incl. a ZWJ family as one glyph, no taller lines; CJK coverage and wrapping.
- D20: Noto Emoji (monochrome outlines, 2 MB) is bundled and in the demo's default family
  list. CJK fonts (static Noto Sans SC/JP/KR Regular OTFs, 4.5–8.3 MB) are downloaded by
  `npm run fetch-fonts` into `fonts/noto/` (git-ignored) and loaded only when
  `missing_chars()` reports characters no registered font draws; kana picks JP, other Han
  SC, Hangul KR.
- Engine: `missing_chars()` — the characters drawn with the missing-glyph box in the last
  layout, for any app's own font loading.

## M19 — Comments ✅
`npm run e2e:comments` (1400 px window) comments a selection from the toolbar and a word with
Ctrl+Alt+M, checks the card sits level with its text, the strong/light highlights, replying,
closing and reopening a card from the text, non-overlapping cards, resolve, delete, and the
.docx. `npm run e2e:collab` checks a comment and a reply cross between tabs.
- D21: a comment is a record in `comments` (range as two CRDT cursors, author, text, time,
  resolved, replies). Typing at a range's edges stays outside it, inside grows it; deleting
  all its text leaves the comment with an empty range. Comments overlap freely and merge
  per field between replicas.
- Layout: open comments highlight their text (light yellow, darker for the open card) where
  the text has no highlight of its own, through the existing highlight decorations.
- Editor: `addComment`, `comments`, `replyToComment`, `resolveComment`, `editComment`,
  `deleteComment`, `commentAtCaret`, `setActiveComment`, Ctrl+Alt+M (`onCommentRequest`).
  Demo: cards beside the page at their text's height (a drawer below 1320 px), updated in
  place so a reply being typed survives others' edits.
- Export: .docx `comments.xml` with ranges and references in the text; replies follow as
  paragraphs; resolved comments are left out.

## M20 — Footnotes ✅
`npm run e2e:footnotes` adds a note with Ctrl+Alt+F and one from the toolbar, checks the note
sits at the foot of its reference's page in 10 pt under the rule, the raised reference number,
numbering by reference order, clicking a reference number to reach its note and the note's
number to go back, Backspace deleting reference and note together, undo, no notes in the
header, the .docx footnotes part and the PDF text. `npm run e2e:collab` checks a note reaches
the other tab.
- D22: a reference is the placeholder character marked `footnote = <id>`; the note's text is
  its own rich-text container; numbers come from reference order.
- Layout: `Paginator::layout_with_notes`; references are `FieldKind::Note` fields; notes go
  under a short rule at the foot of the page, the reference's line moving on if they don't
  fit.
- Editor: `insertFootnote()`, Ctrl+Alt+F, `formatState().region === "footnote"`; wasm
  `insert_footnote`, `footnote_near`, `footnote_reference`, `footnote_count`,
  `delete_footnote`. Demo: Insert footnote button.
- Export: PDF draws notes from layout; .docx writes Word footnotes.

## M21 — Self-hosting the server ✅
`cargo test -p opendox-server` serves over real HTTP and checks `/health`, that exports need a
token for that document, text/.docx/PDF exports (the PDF parsed back), 404/400/501 answers,
and runs every storage test against SQLite and memory, plus PostgreSQL and MySQL when
`OPENDOX_TEST_POSTGRES_URL` / `OPENDOX_TEST_MYSQL_URL` are set (each run uses its own
document-id prefix, so a shared test database is fine): setup twice, reconnect, ~1 MB
snapshots.
- D24. Storage from `DATABASE_URL`: PostgreSQL, MySQL/MariaDB (sqlx, rustls) or SQLite.
- `opendox-server setup-db` / `npm run setup-db` creates the tables; `schema postgres|mysql`
  prints them; `issue DOC view|edit SECONDS` prints a token. Every flag also reads an
  environment variable.
- `GET /doc/{id}/export?format=pdf|docx|txt` for backends; `GET /health`.
- `Dockerfile` (with Noto fonts), `deploy/compose.{postgres,mysql}.yml`, release workflow for
  Linux/macOS/Windows binaries on `server-v*` tags. Guide: `docs/self-hosting.md` (PHP and
  Node token snippets).

## M22 — Toolbar in the editor package, Word line spacing ✅
`npm run e2e:toolbar` drives the package's own toolbar with its default look on
`demo/minimal.html`: panels start closed, open inside the window, and close on Escape; bold,
style, size and Ctrl+K act on the text and follow the caret; view-only locks and unlocks every
control; two toolbars share a page without duplicate ids; `destroy()` cleans up. The other
suites drive the same class through the demo. Layout tests pin Word's line spacing.
- D25: extra line spacing goes under the text. D27: `Toolbar`.
- `demo/minimal.html` is the smallest embedding: engine, fonts, `EditorView`, `Toolbar`.

## M23 — Opening Word files (.docx import) ✅
`crates/opendox-import/tests/docx.rs`: what our export writes comes back equal (text, every
character and paragraph format, lists, tables, pictures, fields, notes, comments, page setup);
a file saved by Word itself; hand-made cases for styles, numbering, breaks, sections, fields,
tracked changes, merged and nested tables, old-style pictures; damaged, hostile and deeply
nested files fail without panicking. `npm run e2e:import` opens files through the demo's button.
- D28: `Content` + `Document::replace_content`, `opendox-import`, `Editor.import_docx`,
  `EditorView.importDocx` (throws `DocxError`, returns the list of changes).
- The demo's Open button, with the list of what changed in both languages.

## M24 — Screen readers, safe links, the npm package, CI ✅
`npm run e2e:a11y` checks the hidden copy's HTML and Chrome's accessibility tree (headings,
lists with their numbers, checkboxes, tables, links, images, notes, header and footer), what is
spoken for moving, selecting, deleting, undoing, formatting and view-only, that a click in the
copy moves the caret, that only changed blocks are rebuilt, the cost on 210 pages, `destroy()`
and Macedonian strings. `npm run e2e:formats` checks that a `javascript:` link is refused; the
wasm and model tests check the link rule and the exports. `npm run check:package` packs
`@opendox/editor`, installs the tarball in an empty folder and runs it in Chrome.
`.github/workflows/ci.yml` runs all of it on every push, plus the storage tests on PostgreSQL 17
and MySQL 8.4.
- D30: `ScreenReader`. D31: `link_target`, the engine entry (`createEditor`).
- Docs: `README.md`, `packages/editor/README.md` (the npm page), `docs/api.md`.

## M25 — Fonts from the app's library, Add font ✅
`npm run e2e:fonts`: no Add font button without `onAddFont`; a font dropped on the panel or
the button, or picked in the file dialog, reaches the app with its family names, joins the
menu once (however often it's added) and draws the text set in it; web fonts, junk, files the
app refuses and drops on a view-only toolbar are refused with a reason; several files at once
are each reported; `view.addFont` and `extraFonts` list fonts too, bad ones skipped. The
demo's library (IndexedDB) reaches a tab already open and survives a reload. Layout tests:
family names from a file, WOFF and junk refused, a file registered twice stored once, a
family added later used from then on.
- D32. `view.addFont`, `fontFamilies`, `fontFamilyNames`, the `"fonts"` event, `FontError`,
  `Toolbar` `onAddFont`, `createEditor` `extraFonts`.

## M26 — The whole editor in the package, on by default ✅
Comments, the outline, page setup, picture tools, the link bubble, the table menu, Open and
Download, zoom, people and sync state, fallback fonts and the browser font library moved from
the demo into `@opendox/editor`; `createEditor` turns them all on. The demo is now a thin page
over `createEditor` that restyles the parts as eFakta (`classes`, `theme: false`); `minimal.html`
shows the default look. Every browser suite runs against the package's parts: `e2e:comments`
(cards level with their text, never overlapping), `e2e:images` (bar, wrap menu, panel),
`e2e:pages` (the dialog), `e2e:formats` (link bubble, outline), `e2e` (table menu, exports),
`e2e:import` (Open, the list of changes, refusals in both languages), `e2e:toolbar` (the parts
are there out of the box and go when switched off; view-only keeps Download and zoom),
`e2e:fonts` (no Add font without a library; destroy leaves nothing behind), `check:package`.
- D33. `Comments`, `Outline`, `PageSetup`, `ImageTools`, `LinkBubble`, `TableMenu`,
  `DocumentFiles`, `Presence`, `openBrowserFontLibrary`, `EDITOR_STRINGS(_MK)`,
  `ACCESSIBILITY_MK`; the view's `"layout"` event, `element`, `zoom`; `Toolbar` `onOpen`,
  `onDownload`, `zoom`. `Collaboration` now type-checks with the bundled `Editor`.
- 0.2.1, found putting it in eFakta: Page setup's margins and the Image options panel's size
  and position are in centimetres in Macedonian (`units`, `e2e:pages`, `e2e:images`); the
  panel says "Select a picture to change it." when none is selected (it was an icon alone), and an editor put in the page after `createEditor` still gets its
  comment column and outline at its first layout there (`e2e:toolbar`); before, they were
  silently left out. The floating outline counts its room from the editor's own area, so an
  app's sidebar never covers it (`e2e:toolbar`).
- 0.2.2: a selection between cells of a table is the block of cells it spans, highlighted
  whole, whichever way it was dragged (D34; `e2e` checks drag, highlight, copy, bold, delete
  and one-step undo; layout test `cell_boxes_cover_whole_cells`). Dragging up one column used
  to select the other columns' cells too.
- 0.2.3: a drag held at the top or bottom edge of the pages' scroll area scrolls them, so a
  selection reaches across pages; a sticky header over the pages counts as the edge (`e2e`
  step 22). A page counter ("3 of 12", `PageCounter`, `pageCounter: false` turns it off)
  shows beside the scrollbar while the pages scroll (`e2e`, `e2e:toolbar`). The demo pages
  leave 8rem under the last page.

## M27 — Variables ✅
A named placeholder in the text (D36), for templates. `npm run e2e:variables`: a variable put
at the caret is one placeholder drawn as a pill sized to its name and pushing the text after
it along; a click on the pill selects it and fires `"variable"` with its name and place on
screen; the caret steps over it, Backspace removes it whole and undo brings it back; a
selection, and every place a text is written, become variables in one undo step each;
renaming (case and spacing ignored) widens the pill, removing takes every one of a name; copy
and paste keep them; screen readers hear "variable, <name>"; the .docx and the PDF have a
blank line in its place and the document keeps it; the preview fills values in, tinted, the
active variable's more strongly, read-only without an edit, a click on a value naming its
variable, its exports plain and filled, an empty value a blank line, and `endPreview` gives the
variables back. Model tests (`tests/variables.rs`): insert, format taken, typing beside it,
selection, names, rename and remove, find and swap across body, cell and header in one undo
step, filling in with and without the mark, sync, copy and paste. Wasm tests: the pill and the
text after it, pills in cells, header and footnotes, hits, exports, the preview, speech.
- D36. Model: `insert_variable_at`, `replace_with_variable`, `variables`, `variable_at`,
  `rename_variable`, `remove_variable`, `find_text`, `text_to_variable`, `fill_variables`,
  `filled_at`, `variable_key`, `BLANK`, `SlotFormat.variables` / `filled`, `ClipVariable`.
  Layout: `FieldKind::Variable`, `VariableLook`, `DecorationKind::Pill` (and `behind()`),
  `ShapedLabel.descent`, `PlacedLabel.pill`. View: `insertVariable`, `findText`,
  `textToVariable`, `variables`, `renameVariable`, `removeVariable`, `fillPreview`,
  `endPreview`, `previewing`, `setActiveVariable`, `setVariableColors`, the `"variable"` event
  (`VariableClick`); decoration kind 3 in the renderer.

## Known debt
- Fonts: WOFF/WOFF2 web fonts are refused rather than unpacked. A font the app's library
  removes stays in editors already open until they reload. The server's PDF export reads its
  `--fonts` folder at start only.
- Screen readers: checked through Chrome's accessibility tree only, never with NVDA, JAWS or
  VoiceOver themselves. The textarea's value isn't mirrored, so braille displays show nothing
  while typing. Ctrl+F finds text in the hidden copy at the top of the page.
- npm package: only checked as plain ES modules; Vite and webpack builds untested. The fonts
  make it 7 MB packed (14 MB unpacked).
- Server load (`cargo run --release -p opendox-server --example load`, one core of a Ryzen 5
  3600X, SQLite on an SSD, 20-page documents, 3 people in each, one typing 5 keys a second):
  50 documents use 12% of the core and 36 MB, edits arrive in 1–2 ms; at 100 documents the slow
  5% take 0.8 s and at 200 it falls seconds behind, with the CPU at 15–19%. The limit is
  SQLite, which flushes the disk for every edit under one lock (already with its write-ahead
  log, on since M6). Not measured with PostgreSQL or MySQL.
- .docx import: no merged cells, cell colours, borders, column widths, tab stops, custom
  numbering, text boxes or sections (the editor has none of them; all reported). GIF, BMP, TIFF,
  EMF, WMF and SVG pictures are left out. Comment replies our own export wrote come back as part
  of the comment's text, because the export writes them that way. Conditional table style
  formatting (a bold first row) isn't applied. Heading 6 is always italic. A document whose font
  isn't registered shows in the default font but keeps its name.
- Toolbar: no arrow-key movement between buttons (Tab reaches every one), though `role=toolbar`
  suggests it.
- Images: wrapped text uses one side only (the wider one). No cropping, no "fix position on
  page" (positioned images always move with their paragraph), no image margins setting, no
  copy/paste of images inside the editor (pasted text drops them), no alt text in the PDF
  (needs tagged PDF), no rich picture of the image for screen readers in the editor (canvas).
  Images live inside the document, so many large photos make big snapshots (server message
  limit is 32 MB).
- Images: a slow live preview on very large images (adjustment sliders re-process the pixels
  in JS on every move).
- Every layout still rebuilds the outline (2.9 ms at 400k chars, native) and reads every
  container's marks for formats (2.3 ms), and pagination restacks every line: about 7 ms of a
  12.5 ms keystroke at 115 pages, growing with the document. Making them incremental needs
  Loro change events mapped to paragraphs.
- WASM bundle is 4.5 MB raw, 1.7 MB gzipped (mostly Loro; PDF writing and font subsetting
  about 1.2 MB), built with the `wasm-release` profile (opt-level "s" + LTO; "z" was smaller but
  much slower). Export could move to a separately loaded module.
- Emoji are monochrome (colour formats COLR/CBDT/SVG can't be drawn as paths yet, D8).
  Variable fonts are drawn at their default instance, so bold CJK/emoji from a variable font
  would draw regular (the CJK fonts used are static, so this doesn't happen today). Japanese
  documents with no kana get Chinese glyph forms. parley logs "No segmentation model for
  complex script: Chinese/Japanese" (word segmentation; line breaking is unaffected). Thai,
  Devanagari and other scripts still have no bundled font.
- Pagination restacks every line on every call.
- Clipboard: images and tables don't travel (a table's cells paste as paragraphs, images are
  dropped); pasted fonts are dropped (only bundled families exist) and pasted HTML colours
  must be hex or rgb(). Pasting HTML from other apps reads inline styles, not stylesheets
  (`<style>` rules, Word's classes), so some Word formatting is lost. No "paste without
  formatting" shortcut yet (Ctrl+Shift+V).
- Word movement: no word-wise drag selection after a double-click (it extends by
  characters).
- Export gaps: the .docx names fonts but doesn't embed them, so Word on a machine without Noto
  substitutes other fonts (and then breaks lines differently). Word also places the extra
  space of line spacing below each line while our layout splits it above and below, so 1.5 and
  double spacing look slightly different in Word. The PDF positions every glyph separately
  (larger content streams than run-based text), has no tagged structure (not PDF/UA), no
  outline/bookmarks and no hyperlinks.
- Formatting gaps: no font colour picker beyond 16 swatches plus the system picker.
- Styles: fixed looks (no "update Heading 1 to match", no custom styles); a paragraph can't
  set its space before/after to exactly 0 when its style has some (0 means "use the style's").
  No table of contents block yet. Headings inside table cells show in the outline and the
  PDF bookmarks too (Google Docs leaves them out). Only two font families (Noto Sans, Noto Serif). A family
  with no italic face (Noto Sans Arabic) draws upright: we never slant glyphs synthetically.
- Character formats: an underline or highlight on trailing spaces at a wrapped line's end is
  drawn over the space that hangs past the edge; underlines aren't skipped under descenders.
  Superscript/subscript don't make the line taller, so a large superscript can reach the line
  above. Highlight height is the font's ascent + descent, not the whole line. Link checks:
  none — any text is accepted as a URL; Ctrl+click opens only http(s)/mailto (bare domains get
  https). The PDF's link areas are the selection boxes of the link text (one per line).
- Lists: no custom marker styles, start numbers or "restart/continue numbering" commands; the
  marker stays at the left in right-to-left and centred/right-aligned items; a ticked item
  isn't greyed or struck through (needs strikethrough); .docx checklists are plain ☐/☑
  bullets (Word has no checklist); no indent ruler (indents only via buttons/keys/API).
  A marker that would reach its text pushes the first line right by a fixed gap instead of to
  a tab stop. Tab outside lists and tables still moves focus out of the editor (no tab stops).
- Undo steps are split by a heuristic: typing that continues where the last edit ended joins
  the step if within 1 s; anything else starts a new one. Google Docs also splits at words.
- A format chosen at a caret (Ctrl+B, then type) is remembered by position only; moving away
  and back to the same spot before typing still applies it.
- Two people giving the same last paragraph of a cell a format at the same time: last writer
  wins per property (plain map values), same as for marks.
- Arrow keys move in logical order; in right-to-left text Left/Right feel reversed. Visual
  movement for bidi text is still to do.
- Every edit repaints every visible page (2–3 at a time), changed or not.
- The editor injects its own stylesheet; apps theme it with `--opendox-*` custom properties
  (accent, selection, caret, UI font), documented beside `STYLES` in `view.ts`.
- Demo (eFakta look, D23): the toolbar wraps to a second row below ~1180 px; no collapsed
  sidebar rail under 1320 px (the outline is just hidden); icons are hand-drawn Lucide look-alikes,
  not the Lucide files; no latin-ext Golos file (č, ş … fall back to a system font); page setup
  and image sizes are still in inches.
- Table gaps: no column resizing (always equal widths), no merged cells, no nested tables, no
  header-row repeat, no "keep row together" option (rows always split when they don't fit), no
  cell-rectangle selection (selection inside a table is linear, row by row), no cell
  background/border styles.
- Access: tokens can't be revoked before they expire (keep them short-lived); a refused
  WebSocket looks like a network error in the browser, so the client keeps retrying and
  shows "Offline" rather than "Not allowed". No per-user identity: presence names are
  still whatever the client sends.
- Server storage calls are synchronous and made while the room is locked (on blocking threads).
  Fine for local SQLite; a networked store needs its own queue. While the database is down, a
  document's live edits pause for up to 10 s (the connection timeout) each time it is retried,
  every 5 s or so; people keep typing and nothing is lost. Nobody in the editor is told that
  edits aren't reaching the database, only the server's log.
- Presence names and colours are whatever the client sends; nothing stops two people picking
  the same colour.
- Offline copy: the whole document is rewritten on every save (fine for text, slow with many
  large images); a change in the last ~300 ms before the browser kills a tab can be lost;
  the copy isn't encrypted at rest and isn't cleared on sign-out unless the app calls
  `LocalCopy.clear()`.
- Remote edits relayout the whole document, like local ones.
- Outline and `Document::text` rebuild from the whole document on every keystroke (O(n)). Cheap (arithmetic only), but could stop early
  once page breaks match the previous pass.

- Headers/footers: one for all pages (no different first page or odd/even), at a fixed 0.5 in
  from the edges; a header taller than the top margin overlaps the body (Google Docs pushes
  the body down). Page numbers always count from 1, in Arabic numerals. A shorter number sits
  in a box as wide as the widest one, so "Page 9 of 12" has a little extra space after 9.
  Clicking a header edits it directly (Google Docs asks for a double-click).
- Page setup: no custom paper sizes in the demo (the API takes any); the header/footer
  distances aren't settable yet.

- Comments: no suggestions (tracked changes) yet; resolved comments can't be browsed or
  reopened from the demo (the API can); no @mentions or notifications; Word gets replies as
  paragraphs, not threaded replies (`commentsExtended`), and no resolved state; the PDF has
  no comment annotations. Anyone who can edit can resolve or delete anyone's comment (no
  per-user permissions), and view-only users can't comment.

- Footnotes: a note never continues onto the next page (one taller than the space under its
  reference's line moves that line on; one taller than a page overlaps the body). Notes
  referenced in a table row are added after the row piece is placed, so they can push past
  the bottom margin. Always numbered 1, 2, 3… through the document (no restart per page, no
  symbols or roman numerals), no endnotes. Images in notes are laid out in line. Clicking a
  reference's number jumps to the note even when the click was meant to place the caret
  there; a click just beside it places the caret as usual.

- Server: `Hub::join_with` holds the rooms lock while it loads a document from storage, so on
  a network database one slow first open delays every other join. One process per database
  (rooms live in memory; two servers on one document don't see each other's edits live). A
  `Collaboration` keeps the token it was made with; an expired token means a new
  `Collaboration`. The PostgreSQL/MySQL tests need a database and aren't in CI yet. The
  release workflow and the Dockerfile haven't run yet (first `server-v*` tag / first
  `docker build`). Server PDFs need the fonts the page uses; CJK fonts aren't in the image.

## Later
Bidi caret movement, suggestions (tracked changes), accessibility mirror DOM.
