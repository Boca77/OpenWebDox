# @opendox/editor API

Every export of `@opendox/editor` and `@opendox/editor/engine`. Types are in the package's
`.d.ts` files, each with its doc comment; this page is the map.

**Positions** are flat positions: one number per caret position, through body text and table
cells in reading order, then the header, footer and footnotes. They count grapheme-safe
caret stops, not bytes or UTF-16 units. **Lengths** are points (1/72 inch).

## `@opendox/editor/engine`

| Export | |
|---|---|
| `createEditor(container, options?)` | Loads the engine and fonts, makes an `EditorView` and a `Toolbar`. Returns `{ editor, view, toolbar, fontsLoaded, destroy() }`. |
| `loadEngine(wasm?)` | Loads the WebAssembly once per page. Needed before `new Editor()` if you don't use `createEditor`. |
| `Editor` | The engine: one document replica, layout, sync, import and export. |
| `BUNDLED_FONTS` | URLs of the fonts in the package. |
| `DEFAULT_FAMILIES` | `"Noto Sans, Noto Sans Arabic, Noto Emoji"`. |

`createEditor` options: `toolbar` (an element, or `false`), `toolbarOptions`, `view` (see
`EditorView`), `fonts` (URLs, replacing the bundled ones), `startupFonts` (how many load
before the editor shows, default 2), `family`, `size` (default 11), `text`, `wasm`.

### `Editor` (selected)

The view calls most of `Editor` for you. What apps call directly:

| Method | |
|---|---|
| `register_font(bytes)` | Adds a font file (TTF/OTF). Call `view.relayout()` after. |
| `set_default_font(families, size)` | The document's default font, as a CSS-style family list. |
| `set_symbol_font(family)` | Font for list bullets and checkboxes. |
| `export_pdf(title)` / `export_docx(title)` | The document as file bytes. |
| `save_state()` / `load_state(bytes)` | The document with its edit history, as bytes; `load_state` merges them into the open document (as `LocalCopy` does). |
| `text()` | Plain text. |
| `missing_chars()` | Characters no loaded font can draw (to load one that can). |
| `clear_history()` | Forget undo steps (after building a document in code). |
| `free()` | Releases the engine's memory. |

## `EditorView`

`new EditorView(engine, container, options?)`. Options: `accessibility` (see
[Accessibility](#accessibility), or `false`).

**State and events**

| Member | |
|---|---|
| `selection` | `{ anchor, focus }`; equal for a caret. |
| `setSelection(anchor, focus)`, `goTo(pos)` | Select; move the caret there and scroll to it. |
| `formatState()` | Everything a toolbar shows: character and paragraph formats, region, undo state. |
| `on("edit" \| "remote" \| "selection", fn)` | Listen; returns a function that stops listening. |
| `onUpdate`, `onSelectionChange` | Single callbacks, for timings and toolbars. |
| `onLinkRequest`, `onCommentRequest` | Ctrl+K and Ctrl+Alt+M: open your link or comment box. |
| `readOnly`, `setReadOnly(on)` | View-only: moving, selecting and copying still work. |
| `focusEditor()`, `setZoom(z)`, `relayout()` | |
| `destroy()` | Removes everything the view added. The engine is yours to `free()`. |

**Text and paragraphs**

`insertText(text)`, `undo()`, `redo()`, `toggleBold()`, `toggleItalic()`,
`toggleUnderline()`, `toggleStrikethrough()`, `toggleScript("super" | "sub")`,
`setTextColor(hex | null)`, `setHighlight(hex | null)`, `setFont(family | null)`,
`setFontSize(pt | null)`, `setLink(url)`, `linkTarget(url)`, `selectLink()`,
`setParagraphStyle("normal" | "title" | "subtitle" | "h1"…"h6")`,
`setAlign("left" | "center" | "right" | "justify")`, `setLineSpacing(n)`,
`setParagraphSpacing(before, after)`, `setIndents(start, end, first)`, `indent(deeper)`,
`toggleList(type)`, `setList("none" | "bullet" | "number" | "check")`, `setChecked(on)`,
`headings()`.

`setLink` throws for anything but a web, mail or phone address. Links are stored as typed:
open them through `linkTarget(url)`, which gives the address to go to (`example.com` →
`https://example.com`) or `null`.

**Tables**: `insertTable(rows, cols)`, `tableInfo()`, `tableCommand("insertRowAbove" |
"insertRowBelow" | "insertColumnLeft" | "insertColumnRight" | "deleteRow" | "deleteColumn" |
"deleteTable")`.

**Pages**: `insertPageBreak()`, `pageSetup()`, `setPageSetup({ width, height, top, right,
bottom, left })` (points; throws if no room is left for text), `setMargin("header" |
"footer", on)`, `insertField("page" | "pages")`, `insertFootnote()`.

**Images**: `insertImageFile(blob)`, `insertImage(prepared)`, `selectedImage`,
`selectImage(id | null)`, `imageProps(id?)`, `imageAlt(id?)`, `setImageWrap("inline" |
"wrap" | "break" | "behind" | "front")`, `setImageSize(w, h)`, `setImageRotation(deg)`,
`setImageOffset(x, y)`, `setImageRecolor("none" | "grayscale" | "sepia" | "negative")`,
`setImageAdjustments(brightness, contrast, transparency)`, `setImageAlt(text)`,
`previewImageLook(look: ImageLook | null)`, `deleteImage()`, `imageClientRect()`. Helpers:
`prepareImage(blob)`, `adjust`, `RECOLORS`, `WRAP_MODES`.

**Comments**: `addComment(author, text)`, `comments()`, `replyToComment(id, author, text)`,
`resolveComment(id, resolved?)`, `editComment(id, text)`, `deleteComment(id)`,
`commentAtCaret()`, `setActiveComment(id | null)`. The cards beside the page are app UI (the
demo's `setUpComments` is one).

**Word files**: `importDocx(bytes)` replaces the document (one undo step, for everyone
editing) and returns a list of `DocxWarning` keys for what had to change. It throws a
`DocxError` with `code` `"not-docx" | "old-or-encrypted" | "damaged" | "too-large"`.

**Advanced**: `renderer` (the `PageRenderer`: `pages`, `cssPerPt`, `paintAll()`),
`remoteSelections`, `applyRemote(anchor, focus, docChanged)` (used by `Collaboration`),
`screenReader`.

## `Toolbar`

`new Toolbar(view, element, options?)`; `destroy()`, `refresh()`, `control(name)`,
`openLinkEditor()`, `linkEditorOpen`, `element`.

Options: `strings` (over `TOOLBAR_STRINGS`), `locale`, `fonts`, `sizes`, `defaultSize`,
`colors`, `idPrefix`, `classes` (every part, see `ToolbarClasses`), `theme` (`false` for no
default look), `onComment` and `onPageSetup` (show those buttons), `onImageError`.

## `Collaboration`

`new Collaboration(engine, view, url, { name, color, token?, flushMs?, presenceMs? })`;
`connect()`, `disconnect()`, `connectionState` (`"offline" | "connecting" | "connected"`),
`peers()`, `onStatus(state, peers)`, `onReadOnly()`.

Edits apply locally at once and go out in batches; dropped connections reconnect with
backoff and exchange what each side missed. A token is checked when each connection opens:
when it expires, make a new `Collaboration`.

## `LocalCopy`

`await LocalCopy.open(engine, id, delayMs?)` merges the copy saved on this device (IndexedDB)
and returns a `LocalCopy`, or `null` where IndexedDB isn't available. `attach(view)` saves
after changes and when the page is hidden; `save()`; `clear()` (on sign-out); `onSaved(ok)`.

## Accessibility

Every `EditorView` has a `ScreenReader` (`view.screenReader`) unless created with
`accessibility: false`:

- a hidden HTML copy of the document (headings, lists, tables, links, image alt text, header,
  footer, footnotes), rebuilt 400 ms after changes; activating a paragraph in it moves the
  caret there;
- spoken feedback through a live region: the character, word or line the caret lands on,
  selections, deletions, where the caret is (heading, list item, table cell, header,
  footnote, link, comment), formats turned on or off by shortcut.

Options: `strings` (over `ACCESSIBILITY_STRINGS`), `characterNames` (over
`CHARACTER_NAMES`: how punctuation is read alone), `delayMs`. `screenReader.say(text)`
announces anything else your app wants said.

## Lower level

`PageRenderer`, `GLYPH_STRIDE`, `DECORATION_STRIDE`, `RULE_STRIDE`, `OBJECT_STRIDE` and the
`LayoutSource` / `EditorEngine` / `SyncEngine` / `StateEngine` interfaces describe exactly what
each class needs from the engine, for tests with a fake or a custom engine build. `htmlToClip`
turns clipboard HTML into the engine's paste format.
