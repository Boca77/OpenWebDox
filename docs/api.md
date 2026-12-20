# @opendox/editor API

Every export of `@opendox/editor` and `@opendox/editor/engine`. Types are in the package's
`.d.ts` files, each with its doc comment; this page is the map.

**Positions** are flat positions: one number per caret position, through body text and table
cells in reading order, then the header, footer and footnotes. They count grapheme-safe
caret stops, not bytes or UTF-16 units. **Lengths** are points (1/72 inch).

## `@opendox/editor/engine`

| Export | |
|---|---|
| `createEditor(container, options?)` | Loads the engine and fonts and puts a complete editor in `container`: the `EditorView`, the `Toolbar` and every ready-made component below. Returns `{ editor, view, toolbar, comments, outline, pageSetup, imageTools, linkBubble, tableMenu, pageCounter, files, presence, collaboration, localCopy, fontLibrary, fontsLoaded, destroy() }` (parts switched off are `null`). |
| `loadEngine(wasm?)` | Loads the WebAssembly once per page. Needed before `new Editor()` if you don't use `createEditor`. |
| `Editor` | The engine: one document replica, layout, sync, import and export. |
| `BUNDLED_FONTS` | URLs of the fonts in the package. |
| `DEFAULT_FAMILIES` | `"Noto Sans, Noto Sans Arabic, Noto Emoji"`. |

`createEditor` options:

- **Look and language**: `language` (`"en"` or `"mk"`; default `"mk"` when the page's `lang`
  is Macedonian: every label and the screen-reader layer), `strings` (over the language's),
  `locale` (numbers and dates), `classes` (`UiClasses`: extra classes for the components'
  shared parts), `idPrefix` (ids for every part; leave it out for none), `theme` (`false`: no
  default look).
- **Parts**, each on by default; `false` turns one off: `comments` (or `{ author, colorOf,
  host, formatTime }`), `outline` (or `{ host }`: your sidebar instead of the floating
  column), `pageSetup` (or `{ papers, units }`), `imageTools` (or `{ panelTop, units }`), `linkBubble`,
  `tableMenu`, `pageCounter`, `files` (Open and Download; or `{ title, fileName, onOpened }`), `zoom` (or the
  zooms to offer).
- **Fonts**: `fonts` (URLs, replacing the bundled ones), `startupFonts` (how many load before
  the editor shows, default 2), `extraFonts` (URLs or bytes, added after the bundled ones and
  listed in the font menu; one that fails is skipped with a console warning), `fontLibrary`
  (your `FontLibrary`: loaded at start, and the Add font button keeps new fonts there; no
  library, no button), `fallbackFonts` (`{ family, url, needs }`: fetched only when the
  document has characters in `needs` that nothing loaded can draw), `family`, `size`
  (default 11).
- **Content and sync**: `text`, `prepare(editor)` (builds the starting document before it
  shows; not undoable), `offline` (a document id: keep a `LocalCopy` on this device),
  `collaborate` (`{ url, name, color?, token? }`: connect with `Collaboration`), `presence`
  (where people, sync and saved state show: default the end of the toolbar, or `false`).
- `toolbar` (an element, or `false`), `toolbarOptions` (over what `createEditor` sets), `view`
  (see `EditorView`), `wasm`.

### `Editor` (selected)

The view calls most of `Editor` for you. What apps call directly:

| Method | |
|---|---|
| `register_font(bytes)` | Adds a font file (TTF/OTF) without listing it anywhere; for the fonts your page always loads. Call `view.relayout()` after. Fonts people add go through `view.addFont`. |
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
| `on("edit" \| "remote" \| "selection" \| "fonts" \| "layout", fn)` | Listen; returns a function that stops listening. `"layout"`: pages laid out and drawn again for any reason (zoom, fonts arriving, remote edits). |
| `on("variable", fn)` | A click on a variable's pill (which selects it), or in a preview on a value: `fn({ name, pos, rect, preview })`, `rect` in client pixels, for your own bubble or field. |
| `element`, `zoom` | The element the pages are in; the zoom `setZoom` last set. |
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

**Variables** (named placeholders, drawn as pills; filled in when the document is used):
`insertVariable(name)` (at the caret, or the selection within one paragraph becomes one),
`variables()` (`{ name, pos }` in reading order), `findText(text)`, `textToVariable(text,
name)` (every place, one undo step), `renameVariable(from, to)`, `removeVariable(name)` (names
compared without case or spacing), `setVariableColors({ ink, fill, active })` (or
`--opendox-variable-ink`, `-fill`, `-active` on the container, read at start). The preview:
`fillPreview(values)` shows the document filled in (`{ name: value }`; none is `________`),
read-only and without `"edit"` events, its values tinted; call it again as values change,
`setActiveVariable(name | null)` tints one more strongly, `endPreview()` goes back,
`previewing`. Downloads write variables as `________`, or a preview's values without the tint.
On the bare `Editor` the same is `fill_preview(json)`, `end_preview()`, then `export_pdf` /
`export_docx`, for filling documents without a view.

**Word files**: `importDocx(bytes)` replaces the document (one undo step, for everyone
editing) and returns a list of `DocxWarning` keys for what had to change. It throws a
`DocxError` with `code` `"not-docx" | "old-or-encrypted" | "damaged" | "too-large"`.

**Advanced**: `renderer` (the `PageRenderer`: `pages`, `cssPerPt`, `paintAll()`),
`remoteSelections`, `applyRemote(anchor, focus, docChanged)` (used by `Collaboration`),
`screenReader`.

## Fonts

The package ships two text fonts, Noto Sans and Noto Serif (four faces each), plus Noto Sans
Arabic, Noto Emoji and Noto Sans Symbols 2 (list bullets) for what they lack. Any other font
comes from **your app's font library**: you keep the files (on your server, per organisation
or per user) and give them to every editor.

- At start: `createEditor(el, { extraFonts: [...urls] })`, or `view.addFont(bytes)` for each.
- While open: call `view.addFont(bytes)` when your library gains a font (someone else added
  one), so it reaches people already editing.
- From people: `Toolbar`'s `onAddFont` shows an Add font button beside the font menu. Files
  dropped on it, dropped in its panel or picked in its file dialog are checked, then handed to
  `onAddFont({ file, data, families })` to keep; once that returns they're added and listed.
  Throw to refuse one: your message is shown.

`view.addFont(bytes)` returns the font's family names (`["Roboto"]`) and fires the view's
`"fonts"` event; the toolbar's menu lists every family added this way. `view.fontFamilies(bytes)`
reads the names without adding. `view.fontFamilyNames` lists what was added. Both throw a
`FontError` (`code`: `"web-font"` for WOFF/WOFF2, which must be converted to TTF/OTF first;
`"not-a-font"`). Adding a file twice changes nothing.

**A document stores a font's name, not the file.** Someone without the file sees the next
font in the list instead, with different line and page breaks. That's why added fonts belong
in your library rather than one person's browser. For server-side PDF exports, put the same
files in the server's `--fonts` folder. Check a font's licence lets you share it with your
users before keeping it.

## `Toolbar`

`new Toolbar(view, element, options?)`; `destroy()`, `refresh()`, `control(name)`,
`openLinkEditor()`, `linkEditorOpen`, `element`.

Options: `strings` (over `TOOLBAR_STRINGS`), `locale`, `fonts`, `sizes`, `defaultSize`,
`colors`, `idPrefix`, `classes` (every part, see `ToolbarClasses`), `theme` (`false` for no
default look), `onOpen`, `onDownload(format)`, `onComment` and `onPageSetup` (show those
buttons), `zoom` (`true` or the zooms: shows the zoom menu), `onAddFont` (shows Add font; see
Fonts), `onImageError`. On a view-only document every control is disabled except Download and
zoom.

## Ready-made components

`createEditor` makes all of these; apps that build the view themselves can make any of them.
Each takes `{ classes, idPrefix, theme, language, strings }` (see `createEditor`) plus its own
options, and has `destroy()`. They use only the view's public methods.

| Component | |
|---|---|
| `new Comments(view, editor, options?)` | Cards beside the first page at their text's height, never overlapping; a drawer at the bottom right where there's no room (or a side panel is open). New comment (`start()`, Ctrl+Alt+M, the toolbar's button) on the selection or the word at the caret; reply, resolve, delete. Options: `author` (a name or a function), `colorOf`, `host`, `locale`, `formatTime`. |
| `new Outline(view, options?)` | Titles and headings, the caret's one marked; a click goes there. Floats left of the pages where there's room, or fills `host`. |
| `new PageSetup(view, options?)` | The Page setup dialog (paper, orientation, margins); `open()`, `trigger`. Options: `papers` (default `PAPER_SIZES`), `units` (`"in"` or `"cm"`; default centimetres in Macedonian, else inches), `locale`. |
| `new ImageTools(view, options?)` | The bar under a selected picture (wrapping, options, delete) and the Image options panel (size, rotation, wrapping, position, recolour, adjustments, alt text); `openPanel()`, `closePanel()`. Options: `panelTop()`, `units` (`"in"` or `"cm"`; default centimetres in Macedonian, else inches). |
| `new LinkBubble(view, editor, options?)` | Under a link at the caret: where it goes, Edit (`onEdit`) and Remove. |
| `new TableMenu(view, options?)` | Right-click in a table: insert and delete rows and columns, delete the table. |
| `new PageCounter(view, options?)` | "3 of 12" beside the scrollbar while the pages scroll, gone a moment after they stop (`linger`, default 1000 ms); hidden for a one-page document. The page is the one in the middle of the window. Screen readers skip it. |
| `new DocumentFiles(view, editor, options?)` | `open()` (asks for a Word file), `openFile(file)`, `download("pdf" \| "docx")`; lists what Word had that couldn't be kept, and says why a file can't be opened. Options: `title`, `fileName`, `ready`, `onOpened`. |
| `new Presence(host, options?)` | People on the document and the connection state (`collaboration`, `name`, `color`), and whether this device's copy is saved (`localCopy`). |
| `openBrowserFontLibrary(name?)` | A `FontLibrary` in this browser (IndexedDB, shared between tabs). For demos: nobody else sees its fonts (D32). |

`FontLibrary` is `{ all(), add(font), onAdded?(fn) }`: your server's library implements it.

**Strings**: `EDITOR_STRINGS` (English: the toolbar's `TOOLBAR_STRINGS` plus `UI_STRINGS`),
`EDITOR_STRINGS_MK` (Macedonian, every key), `ACCESSIBILITY_MK` (the screen-reader layer in
Macedonian), `stringsFor(language, own?)`.

**Look**: every part has its own `opendox-*` class. The default look is injected at zero
specificity, so any app rule wins, and reads `--opendox-accent`, `--opendox-ui-font`,
`--opendox-ui-surface`, `--opendox-ui-text`, `--opendox-ui-muted`, `--opendox-ui-line`,
`--opendox-ui-hover`, `--opendox-ui-danger` and `--opendox-sticky-top` (where the floating
outline stops under a sticky header). With `theme: false` only the rules the parts need to
work are injected (closed things stay closed, popups are placed).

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
