/**
 * The engine and fonts that ship with the package, and {@link createEditor}, which puts a
 * complete editor on a page in one call.
 *
 * A separate entry point (`@opendox/editor/engine`) so that apps building the engine
 * themselves don't download this one: everything in the main entry takes any engine.
 */

import init, { Editor } from "../wasm/opendox_wasm.js";
import { Collaboration, type CollaborationOptions } from "./collab.js";
import { Comments, type CommentsOptions } from "./comments.js";
import { DocumentFiles, type DocumentFilesOptions } from "./files.js";
import type { FontLibrary } from "./font-library.js";
import { ImageTools } from "./image-tools.js";
import { LinkBubble } from "./link-bubble.js";
import { PageCounter } from "./page-counter.js";
import { LocalCopy } from "./offline.js";
import { Outline } from "./outline.js";
import { PageSetup, type PaperSize } from "./page-setup.js";
import { Presence } from "./presence.js";
import { ACCESSIBILITY_MK, stringsFor, type EditorLanguage, type EditorStrings } from "./strings.js";
import { TableMenu } from "./table-menu.js";
import { Toolbar, type ToolbarOptions } from "./toolbar.js";
import { colorOf, Kit, toast, type ComponentOptions, type UiClasses } from "./ui.js";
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

/**
 * A font fetched only when the document has characters nothing loaded can draw (Chinese,
 * Japanese or Korean, say: fonts too big to load for everyone). It joins the default font list.
 */
export interface FallbackFont {
  family: string;
  url: string | URL;
  /** Characters it's for: it's fetched when one of them has no font yet. */
  needs: RegExp;
}

/** One of the ready-made components: `true` (the default), `false`, or its options. */
type Part<T> = boolean | T;

export interface CreateEditorOptions {
  /**
   * Where the package's toolbar goes, or `false` for none. Default: a new element just
   * before `container`.
   */
  toolbar?: HTMLElement | false;
  /** The toolbar's own options, over what `createEditor` sets up. */
  toolbarOptions?: ToolbarOptions;
  view?: EditorViewOptions;
  /**
   * The built-in language of every label and of the screen-reader layer: `"en"` or `"mk"`
   * (default: `"mk"` when the page's `lang` is Macedonian, else `"en"`).
   */
  language?: EditorLanguage;
  /** Labels of the toolbar and the components, over the language's. */
  strings?: Partial<EditorStrings>;
  /** Language for numbers and dates (default: the page's `lang`). */
  locale?: string;
  /** Extra classes for the components' shared parts (buttons, menus, fields, dialogs). */
  classes?: UiClasses;
  /** Gives every part an id: `idPrefix` + its name. Leave it out for no ids. */
  idPrefix?: string;
  /** Inject the default look (default true). `false` to style everything yourself. */
  theme?: boolean;

  /** Comment cards beside the pages, and the toolbar's Comment button (default on). */
  comments?: Part<Pick<CommentsOptions, "author" | "colorOf" | "host" | "formatTime">>;
  /** The list of headings: floating left of the pages, or in `host` (default on). */
  outline?: Part<{ host?: HTMLElement }>;
  /** The Page setup dialog and its toolbar button (default on). */
  pageSetup?: Part<{ papers?: readonly PaperSize[]; units?: "in" | "cm" }>;
  /** The bar under a selected picture and the Image options panel (default on). */
  imageTools?: Part<{ panelTop?: () => number; units?: "in" | "cm" }>;
  /** The bubble under a link at the caret (default on). */
  linkBubble?: boolean;
  /** "3 of 12" beside the scrollbar while the pages scroll (default on). */
  pageCounter?: boolean;
  /** Row and column commands on right-click in a table (default on). */
  tableMenu?: boolean;
  /** Open a Word file and Download as PDF or Word, in the toolbar (default on). */
  files?: Part<Pick<DocumentFilesOptions, "title" | "fileName" | "onOpened">>;
  /** The toolbar's zoom menu (default on): `true`, `false`, or the zooms to offer. */
  zoom?: boolean | readonly number[];

  /**
   * Your app's font library: its fonts load after the bundled ones, and the toolbar's Add font
   * button (shown only with a library) keeps new ones there. Keep it on your server so everyone
   * opening a document gets its fonts (D32); `openBrowserFontLibrary` is for demos.
   */
  fontLibrary?: FontLibrary | false;
  /** Fonts fetched only when the document needs them (see {@link FallbackFont}). */
  fallbackFonts?: readonly FallbackFont[];

  /**
   * Edits with others through an opendox server: its WebSocket URL for this document, and
   * how this user appears. People and the connection state show in the toolbar (or `presence`).
   */
  collaborate?: { url: string } & Omit<CollaborationOptions, "color"> & { color?: string };
  /** Keeps a copy of document `offline` on this device, so offline edits survive a reload. */
  offline?: string;
  /** Where people, sync and saved state show (default: the end of the toolbar), or `false`. */
  presence?: HTMLElement | false;

  /**
   * Font files to load, replacing {@link BUNDLED_FONTS}. The first ones load before the
   * editor shows; see {@link CreateEditorOptions.startupFonts}.
   */
  fonts?: (string | URL)[];
  /** How many of the fonts load before the editor shows (default 2: Noto Sans and Arabic). */
  startupFonts?: number;
  /**
   * More fonts, added after the built-in ones (or `fonts`) and listed in the toolbar's font
   * menu: URLs, or the files' bytes. One that can't be fetched or read is skipped with a
   * console warning. More can be added later with `view.addFont`.
   */
  extraFonts?: (string | URL | ArrayBuffer | Uint8Array)[];
  /** The default font as a family list (default {@link DEFAULT_FAMILIES}). */
  family?: string;
  /** The default size in points (default 11). */
  size?: number;
  /** Text to start with (not undoable). */
  text?: string;
  /** Builds the starting document in the engine before it shows (not undoable). */
  prepare?: (editor: Editor) => void | Promise<void>;
  /** Where the engine's WebAssembly is, if not next to the package (see {@link loadEngine}). */
  wasm?: string | URL;
}

/** What {@link createEditor} made. Components switched off are `null`. */
export interface CreatedEditor {
  editor: Editor;
  view: EditorView;
  toolbar: Toolbar | null;
  comments: Comments | null;
  outline: Outline | null;
  pageSetup: PageSetup | null;
  imageTools: ImageTools | null;
  linkBubble: LinkBubble | null;
  pageCounter: PageCounter | null;
  tableMenu: TableMenu | null;
  files: DocumentFiles | null;
  presence: Presence | null;
  collaboration: Collaboration | null;
  localCopy: LocalCopy | null;
  fontLibrary: FontLibrary | null;
  /** Resolves once every font, library fonts included, has loaded (the editor works before that). */
  fontsLoaded: Promise<void>;
  /** Removes the editor and everything it added from the page, and frees the engine. */
  destroy(): void;
}

/**
 * Puts a complete editor in `container`: the bundled engine and fonts, the toolbar, comments,
 * the outline, page setup, picture tools, the link bubble, the table menu, opening Word files
 * and downloading PDF and Word. Every part can be switched off or restyled.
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
  const language = options.language ?? (/^mk\b/i.test(document.documentElement.lang) ? "mk" : "en");
  const strings = stringsFor(language, options.strings);
  const shared: ComponentOptions & { language: EditorLanguage; strings: EditorStrings; locale?: string } = {
    classes: options.classes,
    idPrefix: options.idPrefix,
    theme: options.theme,
    language,
    strings,
    locale: options.locale,
  };
  const family = options.family ?? DEFAULT_FAMILIES;
  const size = options.size ?? 11;

  // All downloads start now; faces register in list order, so font ids never depend on
  // which file arrived first.
  const downloads = fonts.map((url) => fetchFont(url));
  for (const d of downloads) d.catch(() => {});
  const library = options.fontLibrary || null;
  const first = Math.min(options.startupFonts ?? 2, fonts.length);
  for (const bytes of await Promise.all(downloads.slice(0, first))) editor.register_font(bytes);
  editor.set_default_font(family, size);
  if (options.fonts === undefined) editor.set_symbol_font("Noto Sans Symbols 2");

  // A shared document starts from what this device kept, then what the server has.
  const localCopy = options.offline ? await LocalCopy.open(editor, options.offline) : null;
  if (options.text) editor.insert(0, options.text);
  await options.prepare?.(editor);
  editor.clear_history();

  const viewOptions: EditorViewOptions = { ...options.view };
  if (language === "mk" && viewOptions.accessibility === undefined) viewOptions.accessibility = ACCESSIBILITY_MK;
  const view = new EditorView(editor, container, viewOptions);
  const kit = new Kit(shared);
  const on = <T extends object>(part: Part<T> | undefined): T | null => (part === false ? null : part === true || part === undefined ? ({} as T) : part);

  const commentsOpts = on(options.comments);
  const comments = commentsOpts
    ? new Comments(view, editor, { ...shared, ...commentsOpts, author: commentsOpts.author ?? options.collaborate?.name })
    : null;
  const outlineOpts = on(options.outline);
  const outline = outlineOpts ? new Outline(view, { ...shared, ...outlineOpts }) : null;
  const setupOpts = on(options.pageSetup);
  const pageSetup = setupOpts ? new PageSetup(view, { ...shared, ...setupOpts }) : null;
  const tableMenu = options.tableMenu === false ? null : new TableMenu(view, shared);
  const filesOpts = on(options.files);
  const files = filesOpts ? new DocumentFiles(view, editor, { ...shared, ...filesOpts }) : null;

  let toolbar: Toolbar | null = null;
  let toolbarHost: HTMLElement | null = null;
  if (options.toolbar !== false) {
    toolbarHost = options.toolbar ?? document.createElement("div");
    if (!options.toolbar) container.before(toolbarHost);
    toolbar = new Toolbar(view, toolbarHost, {
      strings,
      locale: options.locale,
      defaultSize: size,
      idPrefix: options.idPrefix,
      theme: options.theme,
      zoom: options.zoom ?? true,
      onOpen: files ? () => files.open() : undefined,
      onDownload: files ? (format) => void files.download(format) : undefined,
      onComment: comments ? () => comments.start() : undefined,
      onPageSetup: pageSetup ? () => pageSetup.open() : undefined,
      onAddFont: library ? (font) => library.add(font) : undefined,
      onImageError: (err) => {
        console.error(err);
        toast(kit, strings["image.unreadable"], "danger");
      },
      ...options.toolbarOptions,
      ...(options.toolbarOptions?.strings ? { strings: { ...strings, ...options.toolbarOptions.strings } } : {}),
    });
  }
  if (pageSetup) pageSetup.trigger = toolbar?.control("page-setup-trigger");

  const imageOpts = on(options.imageTools);
  const imageTools = imageOpts
    ? new ImageTools(view, { ...shared, panelTop: imageOpts.panelTop ?? (() => toolbarHost?.getBoundingClientRect().bottom ?? 0) })
    : null;
  const linkBubble =
    options.linkBubble === false
      ? null
      : new LinkBubble(view, editor, {
          ...shared,
          onEdit: toolbar ? () => toolbar?.openLinkEditor() : undefined,
          editing: () => toolbar?.linkEditorOpen ?? false,
        });
  const pageCounter = options.pageCounter === false ? null : new PageCounter(view, shared);

  let collaboration: Collaboration | null = null;
  const collab = options.collaborate;
  if (collab) {
    const { url, ...user } = collab;
    collaboration = new Collaboration(editor, view, url, { ...user, color: user.color ?? colorOf(user.name) });
  }
  localCopy?.attach(view);
  const presenceHost = options.presence === false ? null : (options.presence ?? toolbarHost);
  const presence =
    presenceHost && (collaboration || localCopy)
      ? new Presence(presenceHost, {
          ...shared,
          collaboration: collaboration ?? undefined,
          name: collab?.name,
          color: collab ? (collab.color ?? colorOf(collab.name)) : undefined,
          localCopy: localCopy ?? undefined,
          onReadOnly: () => toolbar?.refresh(),
        })
      : null;

  let destroyed = false;
  const extras = (options.extraFonts ?? []).map((font) =>
    typeof font === "string" || font instanceof URL ? fetchFont(font) : Promise.resolve(new Uint8Array(font)),
  );
  // A font that fails mustn't keep the others (or `fontsLoaded`) from arriving.
  for (const e of extras) e.catch(() => {});
  const addFont = (data: Uint8Array, what: string) => {
    try {
      view.addFont(data);
    } catch (e) {
      console.warn(`opendox: ${what} skipped:`, e);
    }
  };
  let stopLibrary: (() => void) | undefined;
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
        addFont(data, `extra font ${i}`);
      } catch (e) {
        console.warn(`opendox: extra font ${i} skipped:`, e);
      }
    }
    if (library) {
      for (const data of await library.all().catch(() => [])) {
        if (destroyed) return;
        addFont(data, "a library font");
      }
      // Fonts another tab adds from now on.
      stopLibrary = library.onAdded?.((data) => addFont(data, "a library font"));
    }
  })();
  // A PDF made before every face is in would embed stand-in glyphs.
  if (files) files.ready = fontsLoaded;

  // Characters still drawn as boxes once the fonts are in: fetch a font that covers them.
  const fallback = fallbackLoader(editor, view, family, size, options.fallbackFonts ?? []);
  const stopFallback = [view.on("edit", fallback), view.on("remote", fallback)];
  void fontsLoaded.then(fallback);

  collaboration?.connect();

  return {
    editor,
    view,
    toolbar,
    comments,
    outline,
    pageSetup,
    imageTools,
    linkBubble,
    pageCounter,
    tableMenu,
    files,
    presence,
    collaboration,
    localCopy,
    fontLibrary: library,
    fontsLoaded,
    destroy() {
      destroyed = true;
      stopLibrary?.();
      for (const stop of stopFallback) stop();
      collaboration?.disconnect();
      for (const part of [presence, pageCounter, linkBubble, imageTools, toolbar, files, tableMenu, pageSetup, outline, comments]) part?.destroy();
      kit.dispose();
      if (toolbarHost && !options.toolbar) toolbarHost.remove();
      view.destroy();
      editor.free();
    },
  };
}

/**
 * Loads a fallback font when the layout reports characters no registered font can draw and
 * that font covers them, adds its family to the default list and lays out again. A font that
 * can't be fetched is tried once and left; those characters stay boxes.
 */
function fallbackLoader(editor: Editor, view: EditorView, family: string, size: number, fonts: readonly FallbackFont[]): () => Promise<void> {
  const families = [family];
  const tried = new Set<string>();
  let busy = false;
  return async () => {
    if (busy || fonts.length === 0) return;
    busy = true;
    try {
      for (const f of fonts) {
        // Asked again each time: a font just loaded may cover more than its own script.
        if (tried.has(f.family) || !f.needs.test(editor.missing_chars())) continue;
        tried.add(f.family);
        const data = await fetchFont(f.url).catch((e: unknown) => {
          console.info(`opendox: fallback font ${f.family} unavailable:`, e);
          return null;
        });
        if (!data) continue;
        editor.register_font(data);
        families.push(f.family);
        editor.set_default_font(families.join(", "), size);
        view.relayout();
      }
    } finally {
      busy = false;
    }
  };
}

async function fetchFont(url: string | URL): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`opendox: font ${String(url)}: HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}
