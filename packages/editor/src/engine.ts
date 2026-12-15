/**
 * The engine and fonts that ship with the package, and {@link createEditor}, which puts an
 * editor on a page in one call.
 *
 * A separate entry point (`@opendox/editor/engine`) so that apps building the engine
 * themselves don't download this one: everything in the main entry takes any engine.
 */

import init, { Editor } from "../wasm/opendox_wasm.js";
import { Toolbar, type ToolbarOptions } from "./toolbar.js";
import { EditorView, type EditorViewOptions } from "./view.js";

export { Editor };

/**
 * The bundled fonts (Noto, SIL Open Font License 1.1). Each URL is written out in full so
 * bundlers see and copy the files.
 */
export const BUNDLED_FONTS = {
  sans: new URL("../fonts/NotoSans-Regular.ttf", import.meta.url),
  sansBold: new URL("../fonts/NotoSans-Bold.ttf", import.meta.url),
  sansItalic: new URL("../fonts/NotoSans-Italic.ttf", import.meta.url),
  sansBoldItalic: new URL("../fonts/NotoSans-BoldItalic.ttf", import.meta.url),
  serif: new URL("../fonts/NotoSerif-Regular.ttf", import.meta.url),
  serifBold: new URL("../fonts/NotoSerif-Bold.ttf", import.meta.url),
  serifItalic: new URL("../fonts/NotoSerif-Italic.ttf", import.meta.url),
  serifBoldItalic: new URL("../fonts/NotoSerif-BoldItalic.ttf", import.meta.url),
  arabic: new URL("../fonts/NotoSansArabic-Regular.ttf", import.meta.url),
  /** List bullets and checkboxes (● ○ ■ ☐ ☑). */
  symbols: new URL("../fonts/NotoSansSymbols2-Regular.ttf", import.meta.url),
  /** Emoji, in black and white (colour emoji can't be drawn yet). */
  emoji: new URL("../fonts/NotoEmoji-Regular.ttf", import.meta.url),
};

/** The default font list: Noto Sans, with Arabic and emoji for what it lacks. */
export const DEFAULT_FAMILIES = "Noto Sans, Noto Sans Arabic, Noto Emoji";

let ready: Promise<unknown> | null = null;

/**
 * Loads the engine's WebAssembly once per page (about 5 MB, 2 MB compressed). Later calls
 * wait for the first.
 *
 * @param wasm Where to fetch it from, if not next to the package's JavaScript (a CDN, or a
 *   path your bundler gave it).
 */
export function loadEngine(wasm?: string | URL): Promise<unknown> {
  ready ??= init(wasm === undefined ? undefined : { module_or_path: wasm });
  return ready;
}

export interface CreateEditorOptions {
  /**
   * Where the package's toolbar goes, or `false` for none. Default: a new element just
   * before `container`.
   */
  toolbar?: HTMLElement | false;
  toolbarOptions?: ToolbarOptions;
  view?: EditorViewOptions;
  /**
   * Font files to load, replacing {@link BUNDLED_FONTS}. The first ones load before the
   * editor shows; see {@link CreateEditorOptions.startupFonts}.
   */
  fonts?: (string | URL)[];
  /** How many of the fonts load before the editor shows (default 2: Noto Sans and Arabic). */
  startupFonts?: number;
  /**
   * Fonts from the app's font library, added after the built-in ones (or `fonts`) and listed
   * in the toolbar's font menu: URLs, or the files' bytes. One that can't be fetched or read
   * is skipped with a console warning. More can be added later with `view.addFont`.
   */
  extraFonts?: (string | URL | ArrayBuffer | Uint8Array)[];
  /** The default font as a family list (default {@link DEFAULT_FAMILIES}). */
  family?: string;
  /** The default size in points (default 11). */
  size?: number;
  /** Text to start with (not undoable). */
  text?: string;
  /** Where the engine's WebAssembly is, if not next to the package (see {@link loadEngine}). */
  wasm?: string | URL;
}

/** What {@link createEditor} made. */
export interface CreatedEditor {
  editor: Editor;
  view: EditorView;
  toolbar: Toolbar | null;
  /** Resolves once every font, `extraFonts` included, has loaded (the editor works before that). */
  fontsLoaded: Promise<void>;
  /** Removes the editor from the page and frees the engine. */
  destroy(): void;
}

/**
 * Puts an editor in `container` with the bundled engine, fonts and toolbar:
 *
 * ```ts
 * import { createEditor } from "@opendox/editor/engine";
 * const { view } = await createEditor(document.getElementById("doc")!);
 * ```
 *
 * The rest of the fonts stream in after it shows; text in a face that hasn't arrived yet is
 * drawn in the regular face, then reflows.
 */
export async function createEditor(container: HTMLElement, options: CreateEditorOptions = {}): Promise<CreatedEditor> {
  await loadEngine(options.wasm);
  const editor = new Editor();
  const fonts = options.fonts ?? [
    BUNDLED_FONTS.sans,
    BUNDLED_FONTS.arabic,
    BUNDLED_FONTS.sansBold,
    BUNDLED_FONTS.sansItalic,
    BUNDLED_FONTS.sansBoldItalic,
    BUNDLED_FONTS.serif,
    BUNDLED_FONTS.serifBold,
    BUNDLED_FONTS.serifItalic,
    BUNDLED_FONTS.serifBoldItalic,
    BUNDLED_FONTS.symbols,
    BUNDLED_FONTS.emoji,
  ];
  // All downloads start now; faces register in list order, so font ids never depend on
  // which file arrived first.
  const downloads = fonts.map((url) => fetchFont(url));
  const first = Math.min(options.startupFonts ?? 2, fonts.length);
  for (const bytes of await Promise.all(downloads.slice(0, first))) editor.register_font(bytes);
  editor.set_default_font(options.family ?? DEFAULT_FAMILIES, options.size ?? 11);
  if (options.fonts === undefined) editor.set_symbol_font("Noto Sans Symbols 2");
  if (options.text) editor.insert(0, options.text);
  editor.clear_history();

  const view = new EditorView(editor, container, options.view);
  let toolbar: Toolbar | null = null;
  let toolbarHost: HTMLElement | null = null;
  if (options.toolbar !== false) {
    toolbarHost = options.toolbar ?? document.createElement("div");
    if (!options.toolbar) container.before(toolbarHost);
    toolbar = new Toolbar(view, toolbarHost, options.toolbarOptions);
  }
  let destroyed = false;
  const extras = (options.extraFonts ?? []).map((font) =>
    typeof font === "string" || font instanceof URL ? fetchFont(font) : Promise.resolve(new Uint8Array(font)),
  );
  // A library font that fails mustn't keep the others (or `fontsLoaded`) from arriving.
  for (const e of extras) e.catch(() => {});
  const fontsLoaded = (async () => {
    for (const bytes of downloads.slice(first)) {
      const data = await bytes;
      if (destroyed) return;
      editor.register_font(data);
      view.relayout();
    }
    for (const [i, bytes] of extras.entries()) {
      try {
        const data = await bytes;
        if (destroyed) return;
        view.addFont(data);
      } catch (e) {
        console.warn(`opendox: extra font ${i} skipped:`, e);
      }
    }
  })();
  return {
    editor,
    view,
    toolbar,
    fontsLoaded,
    destroy() {
      destroyed = true;
      toolbar?.destroy();
      if (toolbarHost && !options.toolbar) toolbarHost.remove();
      view.destroy();
      editor.free();
    },
  };
}

async function fetchFont(url: string | URL): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`opendox: font ${String(url)}: HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}
