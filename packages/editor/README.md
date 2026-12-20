# @opendox/editor

A document editor for the browser in the Google Docs class: pages, print-exact layout,
real-time collaboration, comments, footnotes, tables, images, Word import and export, PDF
export. Layout runs in a Rust engine compiled to WebAssembly, so every browser (and the
server, for PDFs) breaks lines and pages identically.

```sh
npm install @opendox/editor
```

## Quick start

```html
<main id="doc"></main>
<script type="module">
  import { createEditor } from "@opendox/editor/engine";

  const { view } = await createEditor(document.getElementById("doc"));
  view.focusEditor();
</script>
```

That's a complete editor. `createEditor` loads the engine (about 5 MB, 2 MB compressed) and
the bundled Noto fonts, and adds everything around the pages:

- the toolbar (just before the element): Open a Word file, Download as PDF or Word, undo,
  zoom, styles, fonts, formatting, colours, links, lists, spacing, tables, pictures,
  footnotes, header and footer, page setup;
- comment cards beside the pages (a drawer in narrow windows), with replies and resolve;
- the outline, floating left of the pages where there's room;
- the Page setup dialog; the bar and Image options panel for a selected picture; the bubble
  under a link; the right-click menu in tables.

Every part can be switched off (`comments: false`…), placed in your own element, translated
and restyled. Labels come in English and Macedonian (`language: "mk"`). It returns the parts
it made: `{ editor, view, toolbar, comments, outline, … , fontsLoaded, destroy }`.

Give the element room to scroll: pages stack inside it.

```css
#doc { display: flex; flex-direction: column; align-items: center; gap: 24px; padding: 24px; }
```

### Bundlers

The engine and fonts are found with `new URL("…", import.meta.url)`, which Vite, webpack 5,
Rollup and esbuild (with its file loader) copy into your build. If yours doesn't, copy
`node_modules/@opendox/editor/wasm` and `/fonts` to your public folder and pass their
URLs:

```ts
await createEditor(el, {
  wasm: "/opendox/opendox_wasm_bg.wasm",
  fonts: ["/opendox/fonts/NotoSans-Regular.ttf", "/opendox/fonts/NotoSansArabic-Regular.ttf"],
});
```

Only plain ES modules in the browser are tested (no bundler).

### Fonts

Two text fonts ship with the package: Noto Sans and Noto Serif. Others come from your app's
font library, which you keep and serve:

```ts
const { view } = await createEditor(el, {
  fontLibrary: {
    // Loaded after the bundled fonts and listed in the font menu.
    all: async () => {
      const urls = await (await fetch("/api/fonts")).json();
      return Promise.all(urls.map(async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer())));
    },
    // Shows an Add font button: people drop or pick TTF/OTF files.
    add: async ({ file, data, families }) => {
      await fetch("/api/fonts", { method: "POST", body: data }); // keep it for everyone
    },
  },
});
// A font someone else added while this editor is open:
view.addFont(bytes);
```

Fonts for scripts the bundled ones don't cover (Chinese, Japanese, Korean) can load only when a
document needs them: `fallbackFonts: [{ family: "Noto Sans JP", url, needs: /[\u3040-\u30ff]/ }]`.

A document stores a font's name, not the file, so everyone editing it needs the same files:
otherwise they see a stand-in font with different line and page breaks.

## Collaboration

Run the sync server (see the repository's `docs/self-hosting.md`; Docker image and
binaries) and connect:

```ts
await createEditor(el, {
  collaborate: {
    url: `wss://docs.example.com/doc/${docId}`,
    name: user.name,
    token, // signed by your backend; see self-hosting.md
  },
  offline: docId, // optional: keeps offline edits on this device
});
```

People on the document, the connection state and whether this device's copy is saved show at
the end of the toolbar. `Collaboration` and `LocalCopy` can also be used directly.

Documents live in your PostgreSQL, MySQL/MariaDB or SQLite database, never with us.

## What's in the box

| | |
|---|---|
| `createEditor`, `loadEngine`, `Editor`, `BUNDLED_FONTS` | `@opendox/editor/engine`: the bundled engine and fonts, and the whole editor in one call |
| `EditorView` | the editor: pages, caret, selection, keyboard, mouse, IME, clipboard, commands |
| `Toolbar` | the toolbar |
| `Comments`, `Outline`, `PageSetup`, `ImageTools`, `LinkBubble`, `TableMenu`, `DocumentFiles`, `Presence` | the other ready-made parts, for apps that put them together themselves |
| `EDITOR_STRINGS`, `EDITOR_STRINGS_MK`, `ACCESSIBILITY_MK` | every label, in English and Macedonian |
| `Collaboration` | real-time sync with the opendox server, remote carets |
| `LocalCopy` | the document on this device (IndexedDB), for offline edits |
| `DocxError` | why a Word file couldn't be opened |
| `FontError` | why a font file couldn't be added (`"web-font"`, `"not-a-font"`) |
| `ScreenReader` | the screen-reader layer every `EditorView` has |

Every part goes through `EditorView`'s public methods, so an app can replace any of them with
its own. The full API is in
[docs/api.md](https://github.com/Boca77/OpenWebDox/blob/main/docs/api.md).

### Exports

```ts
const pdf = editor.export_pdf("Title");   // Uint8Array, print-exact
const docx = editor.export_docx("Title"); // Uint8Array
const warnings = view.importDocx(await file.arrayBuffer()); // throws DocxError
```

## Accessibility

The pages are canvases, so every `EditorView` keeps a hidden HTML copy of the document for
screen readers (headings, lists, tables, links, image alt text, notes) and speaks what the
caret lands on while editing. Its phrases are English, or Macedonian with `language: "mk"`;
pass `{ view: { accessibility: { strings, characterNames } } }` for other languages. It has been
checked against the browser's accessibility tree, not yet with every screen reader.

## Theming

The editor's own marks (caret, selection, image handles) read `--opendox-accent`,
`--opendox-selection`, `--opendox-selection-blurred` and `--opendox-caret`. Variables' pills read
`--opendox-variable-ink`, `--opendox-variable-fill` and `--opendox-variable-active` (`#rrggbb`),
once when the view starts. The toolbar and
the other parts read `--opendox-ui-font`, `--opendox-ui-surface`, `--opendox-ui-text`,
`--opendox-ui-muted`, `--opendox-ui-line`, `--opendox-ui-hover` and `--opendox-ui-danger`
(light defaults: set them for a dark theme). Every part has its own `opendox-*` class; the
default look has zero specificity, so your rules win. `classes` adds your own classes to
shared parts (buttons, menus, fields, dialogs), and `theme: false` leaves the look entirely
to you.

## Licence

MIT. The bundled Noto fonts are under the SIL Open Font License 1.1 (`fonts/OFL.txt`).
