/**
 * A ready-made formatting toolbar wired to an {@link EditorView}: undo/redo, paragraph style,
 * font and size, bold/italic/underline/strikethrough, text and highlight colour, links,
 * alignment, lists and indents, line and paragraph spacing, tables, images, footnotes, header
 * and footer with page numbers, and (when the app supplies them) comments, page setup and
 * adding fonts.
 *
 * Apps that build their own UI don't need it: everything here goes through the view's public
 * methods. It renders into an element the app places; labels can be translated, every part
 * can carry the app's own classes, and its default look can be switched off.
 */

import { FontError } from "./fonts.js";
import type { Alignment, EditorView, FormatState, ListType, ParagraphStyleName } from "./view.js";

/**
 * Every label the toolbar shows or reads out. `table.cell` may use `{rows}` and `{cols}`; the
 * `font.*` messages `{file}`, `{families}`, `{mb}` and `{reason}` as their English text does.
 */
export const TOOLBAR_STRINGS = {
  "toolbar.label": "Formatting",
  undo: "Undo",
  redo: "Redo",
  "style.label": "Paragraph style",
  "style.normal": "Normal text",
  "style.title": "Title",
  "style.subtitle": "Subtitle",
  "style.h1": "Heading 1",
  "style.h2": "Heading 2",
  "style.h3": "Heading 3",
  "style.h4": "Heading 4",
  "style.h5": "Heading 5",
  "style.h6": "Heading 6",
  "font.label": "Font",
  "size.label": "Font size",
  "font.add": "Add font",
  "font.drop": "Drop TTF or OTF font files here, or choose files",
  "font.added": "Added {families}.",
  "font.webFont": "{file}: web fonts (WOFF, WOFF2) can't be used. Add the TTF or OTF file.",
  "font.notAFont": "{file} isn't a font file.",
  "font.tooLarge": "{file} is over {mb} MB.",
  "font.failed": "{file} wasn't added: {reason}",
  bold: "Bold",
  italic: "Italic",
  underline: "Underline",
  strike: "Strikethrough",
  "color.text": "Text colour",
  "color.highlight": "Highlight colour",
  "color.panel": "Colour",
  "color.swatches": "Colours",
  "color.default": "Default",
  "color.none": "None",
  "color.custom": "Custom colour",
  link: "Link",
  "link.insert": "Insert link",
  "link.apply": "Apply",
  "link.remove": "Remove link",
  "link.invalid": "Enter a web or email address",
  "comment.add": "Comment",
  "align.label": "Alignment",
  "align.left": "Left",
  "align.center": "Centre",
  "align.right": "Right",
  "align.justify": "Justify",
  "lists.label": "Lists",
  "list.bullet": "Bulleted list",
  "list.number": "Numbered list",
  "list.check": "Checklist",
  "indent.less": "Decrease indent",
  "indent.more": "Increase indent",
  spacing: "Spacing",
  "spacing.line": "Line spacing",
  "spacing.before": "Space before",
  "spacing.after": "Space after",
  "spacing.single": "Single",
  "spacing.double": "Double",
  "insert.label": "Insert",
  "table.insert": "Insert table",
  "table.size": "Table size",
  "table.cell": "{rows} × {cols} table",
  "image.insert": "Insert image",
  "footnote.insert": "Insert footnote",
  "page.label": "Page",
  margins: "Header and footer",
  "margins.header": "Header",
  "margins.footer": "Footer",
  "margins.numbers": "Page numbers",
  "margins.pageNumber": "Page number",
  "margins.pageCount": "Page count",
  setup: "Page setup",
};

export type ToolbarStringKey = keyof typeof TOOLBAR_STRINGS;

/**
 * Extra classes for the toolbar's parts, added to its own `opendox-tb-*` classes, so an app's
 * stylesheet can style the toolbar like the rest of its UI.
 */
export interface ToolbarClasses {
  /** The toolbar element itself. */
  root?: string;
  /** A run of related controls. */
  group?: string;
  /** The rule between groups. */
  separator?: string;
  /** Icon buttons. */
  button?: string;
  /** The icon inside a button. */
  icon?: string;
  /** Wrapper that positions a button's panel. */
  anchor?: string;
  /** Panels opened by a button. */
  popover?: string;
  /** A panel that opens towards the left, for buttons at the end of the bar. */
  popoverRight?: string;
  /** The row of buttons at the bottom of a panel. */
  popoverActions?: string;
  /** Rows in a panel that act like menu items. */
  menuItem?: string;
  menuSeparator?: string;
  /** A panel's main button (Apply). */
  primary?: string;
  /** A panel's other buttons. */
  secondary?: string;
  /** Text fields. */
  field?: string;
  /** A horizontal row in a panel. */
  row?: string;
  /** The colour buttons (an icon over a bar showing the colour). */
  swatchTool?: string;
  /** The bar under a colour button's icon. */
  colorBar?: string;
  /** A checkbox row. */
  check?: string;
  /** The area font files are dropped on (a button that also opens the file picker). */
  dropZone?: string;
  /** A panel's line saying what just happened (fonts added, files refused). */
  status?: string;
}

/** A font file someone added with the toolbar, for the app to keep in its font library. */
export interface AddedFont {
  file: File;
  /** The file's bytes, as {@link EditorView.addFont} takes them. */
  data: Uint8Array;
  /** The families it brings, as the font menu and documents name them. */
  families: string[];
}

export interface ToolbarOptions {
  /** Labels, merged over {@link TOOLBAR_STRINGS}. */
  strings?: Partial<Record<ToolbarStringKey, string>>;
  /** Language for numbers such as 1.15 (default: the page's `lang`). */
  locale?: string;
  /** The font menu: a label and the family it sets (`null` = the document's default). */
  fonts?: readonly { label: string; family: string | null }[];
  /** The size menu, in points. */
  sizes?: readonly number[];
  /** The document's default size, which the size menu shows for text without a size. */
  defaultSize?: number;
  /** Text and highlight colours offered, as CSS hex colours. */
  colors?: readonly string[];
  /**
   * Gives each control an id: `idPrefix` + its name (`bold`, `para-style`, `link-url`…).
   * Leave it out for no ids, which lets one page hold several toolbars.
   */
  idPrefix?: string;
  classes?: ToolbarClasses;
  /** Inject the default look (default true). Turn it off to style the toolbar yourself. */
  theme?: boolean;
  /** Shows a Comment button that calls this (the app opens its new-comment box). */
  onComment?: () => void;
  /** Shows a Page setup button that calls this (the app opens its page setup dialog). */
  onPageSetup?: () => void;
  /** An image the user picked couldn't be read (default: logged). */
  onImageError?: (error: unknown) => void;
  /**
   * Shows an Add font button beside the font menu: people drop or pick TTF/OTF files, and
   * each one that is a usable font comes here before it is added. Keep it in the app's font
   * library, so everyone who opens the document gets it (their editors call
   * `view.addFont`). Throw (or reject) to refuse the file; the error's message is shown.
   */
  onAddFont?: (font: AddedFont) => void | Promise<void>;
}

const STYLE_NAMES: readonly ParagraphStyleName[] = ["normal", "title", "subtitle", "h1", "h2", "h3", "h4", "h5", "h6"];
const ALIGNS: readonly Alignment[] = ["left", "center", "right", "justify"];
const LISTS: readonly Exclude<ListType, "none">[] = ["bullet", "number", "check"];
const LINE_SPACINGS = [1, 1.15, 1.5, 2];
const PARAGRAPH_SPACINGS = [0, 6, 12, 24];
const TABLE_GRID = 10;
const DEFAULT_COLORS = [
  "#f28b82", "#fbbc04", "#fff475", "#ccff90", "#a7ffeb", "#cbf0f8", "#aecbfa", "#d7aefb",
  "#5f6368", "#c5221f", "#e8710a", "#f9ab00", "#188038", "#1967d2", "#9334e6", "#b31412",
];
const IMAGE_TYPES = "image/png,image/jpeg,image/gif,image/webp,image/bmp";
const FONT_TYPES = ".ttf,.otf,.ttc,.otc,font/ttf,font/otf,font/collection";
/** Larger files are refused before they're read (the largest CJK fonts are about 20 MB). */
const MAX_FONT_MB = 50;

/*
 * Icon paths from Lucide (https://lucide.dev), ISC License, Copyright (c) Lucide Contributors
 * 2022; the footnote and spacing marks are drawn in the same style. 24 × 24, stroke 2.
 */
const ICONS: Record<string, string> = {
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  bold: '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>',
  italic: '<path d="M19 4h-9"/><path d="M14 20H5"/><path d="M15 4 9 20"/>',
  underline: '<path d="M6 4v6a6 6 0 0 0 12 0V4"/><path d="M4 20h16"/>',
  strike: '<path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><path d="M4 12h16"/>',
  letter: '<path d="m5 20 7-16 7 16"/><path d="M7.6 14h8.8"/>',
  highlighter: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  unlink: '<path d="m18.84 12.25 1.72-1.71a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="m5.17 11.75-1.71 1.71a5 5 0 0 0 7.07 7.07l1.71-1.71"/><path d="M8 2v3"/><path d="M2 8h3"/><path d="M16 19v3"/><path d="M19 16h3"/>',
  comment: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6"/><path d="M9 10h6"/>',
  "align-left": '<path d="M21 6H3"/><path d="M15 12H3"/><path d="M17 18H3"/>',
  "align-center": '<path d="M21 6H3"/><path d="M17 12H7"/><path d="M19 18H5"/>',
  "align-right": '<path d="M21 6H3"/><path d="M21 12H9"/><path d="M21 18H7"/>',
  "align-justify": '<path d="M3 6h18"/><path d="M3 12h18"/><path d="M3 18h18"/>',
  "list-bullet": '<path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/>',
  "list-number": '<path d="M10 6h11"/><path d="M10 12h11"/><path d="M10 18h11"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
  "list-check": '<rect x="3" y="5" width="6" height="6" rx="1"/><path d="m3 17 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
  outdent: '<path d="M21 6H11"/><path d="M21 12H11"/><path d="M21 18H11"/><path d="m7 8-4 4 4 4"/>',
  indent: '<path d="M21 6H11"/><path d="M21 12H11"/><path d="M21 18H11"/><path d="m3 8 4 4-4 4"/>',
  spacing: '<path d="m3 7 3-3 3 3"/><path d="m3 17 3 3 3-3"/><path d="M6 4v16"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
  table: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M12 3v18"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
  footnote: '<path d="m4 19 8-8"/><path d="m12 19-8-8"/><path d="M20 12h-4c0-1.5.44-2 1.5-2.5S20 8.33 20 7c0-.47-.17-.93-.48-1.29a2.1 2.1 0 0 0-2.62-.44c-.42.24-.74.61-.9 1.06"/>',
  margins: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M4 7h16"/><path d="M4 17h16"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  // A T with a plus, in the same style.
  "font-add": '<path d="M3 7V4h12v3"/><path d="M9 4v16"/><path d="M6 20h6"/><path d="M19 12v8"/><path d="M15 16h8"/>',
  "page-setup": '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="10" height="10" rx="1"/>',
  ban: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
};

const STYLE_ID = "opendox-toolbar-style";
/*
 * The default look, at zero specificity (`:where`) so any app rule wins. Themed with the
 * editor's custom properties plus --opendox-ui-surface (#fff), --opendox-ui-text (#2b2f36),
 * --opendox-ui-line (#d5d9e0) and --opendox-ui-hover (#eef1f6).
 */
const STYLES = `
:where(.opendox-toolbar, .opendox-toolbar *) { box-sizing: border-box; }
:where(.opendox-toolbar) {
  display: flex; flex-wrap: wrap; align-items: center; gap: 2px; padding: 4px 8px;
  font: 13px/1.3 var(--opendox-ui-font, system-ui); color: var(--opendox-ui-text, #2b2f36);
  background: var(--opendox-ui-surface, #fff); border-bottom: 1px solid var(--opendox-ui-line, #d5d9e0);
}
:where(.opendox-tb-group) { display: flex; align-items: center; gap: 2px; }
:where(.opendox-tb-sep) { width: 1px; height: 20px; margin: 0 6px; background: var(--opendox-ui-line, #d5d9e0); }
:where(.opendox-tb-anchor) { position: relative; }
:where(.opendox-tb-button) {
  display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px;
  padding: 0; color: inherit; background: none; border: 1px solid transparent; border-radius: 4px; cursor: pointer;
  transition: background-color 120ms cubic-bezier(0.2, 0, 0, 1), border-color 120ms cubic-bezier(0.2, 0, 0, 1);
}
:where(.opendox-tb-button:hover, .opendox-tb-button[aria-expanded="true"]) { background: var(--opendox-ui-hover, #eef1f6); }
:where(.opendox-tb-button[aria-pressed="true"]) {
  color: var(--opendox-accent, #2f5bd3);
  background: color-mix(in srgb, var(--opendox-accent, #2f5bd3) 12%, transparent);
  border-color: color-mix(in srgb, var(--opendox-accent, #2f5bd3) 40%, transparent);
}
:where(.opendox-tb-button:disabled) { opacity: 0.45; cursor: not-allowed; background: none; }
:where(.opendox-toolbar :focus-visible) { outline: 2px solid var(--opendox-accent, #2f5bd3); outline-offset: 1px; }
:where(.opendox-tb-icon) { width: 18px; height: 18px; }
:where(.opendox-tb-swatch-tool) { flex-direction: column; gap: 1px; }
:where(.opendox-tb-swatch-tool .opendox-tb-icon) { width: 15px; height: 15px; }
:where(.opendox-tb-color-bar) { width: 16px; height: 3px; border-radius: 1px; box-shadow: inset 0 0 0 1px rgb(43 47 54 / 0.25); }
:where(.opendox-toolbar select) {
  height: 32px; padding: 0 6px; font: inherit; color: inherit; background: var(--opendox-ui-surface, #fff);
  border: 1px solid var(--opendox-ui-line, #d5d9e0); border-radius: 4px;
}
:where(.opendox-tb-popover) {
  position: absolute; z-index: 50; top: calc(100% + 6px); left: 0; padding: 10px;
  background: var(--opendox-ui-surface, #fff); border: 1px solid var(--opendox-ui-line, #d5d9e0);
  border-radius: 8px; box-shadow: 0 8px 24px rgb(30 41 59 / 0.14);
}
:where(.opendox-tb-popover-right) { left: auto; right: 0; }
:where(.opendox-tb-popover-actions) { display: flex; justify-content: space-between; gap: 8px; margin-top: 10px; }
:where(.opendox-tb-row) { display: flex; gap: 8px; }
:where(.opendox-tb-field) { min-width: 0; flex: 1; height: 32px; padding: 0 8px; font: inherit; border: 1px solid var(--opendox-ui-line, #d5d9e0); border-radius: 4px; }
:where(.opendox-tb-primary, .opendox-tb-secondary) {
  display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px; font: inherit; font-weight: 500;
  border-radius: 4px; cursor: pointer; border: 1px solid var(--opendox-ui-line, #d5d9e0);
  background: var(--opendox-ui-surface, #fff); color: inherit;
}
:where(.opendox-tb-primary) { color: #fff; background: var(--opendox-accent, #2f5bd3); border-color: transparent; }
:where(.opendox-tb-secondary .opendox-tb-icon) { width: 16px; height: 16px; }
:where(.opendox-tb-menu-item) {
  display: flex; align-items: center; gap: 10px; width: 100%; min-height: 32px; padding: 6px 8px; font: inherit;
  color: inherit; text-align: left; white-space: nowrap; background: none; border: 0; border-radius: 4px; cursor: pointer;
}
:where(.opendox-tb-menu-item:hover) { background: var(--opendox-ui-hover, #eef1f6); }
:where(.opendox-tb-menu-item:disabled) { opacity: 0.45; cursor: not-allowed; background: none; }
:where(.opendox-tb-menu-sep) { height: 1px; margin: 4px 0; background: var(--opendox-ui-line, #d5d9e0); }
:where(.opendox-tb-margins) { display: grid; gap: 2px; min-width: 220px; padding: 6px; }
:where(.opendox-tb-spacing) { display: grid; gap: 8px; width: 240px; }
:where(.opendox-tb-spacing label) { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
:where(.opendox-tb-swatches) { display: grid; grid-template-columns: repeat(8, 26px); gap: 6px; }
:where(.opendox-tb-swatches button) { width: 26px; height: 26px; padding: 0; border: 1px solid rgb(43 47 54 / 0.15); border-radius: 50%; cursor: pointer; }
:where(.opendox-tb-swatches button[aria-pressed="true"]) { box-shadow: 0 0 0 2px #fff, 0 0 0 4px var(--opendox-accent, #2f5bd3); }
:where(.opendox-tb-custom) { position: relative; }
:where(.opendox-tb-custom input) { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
:where(.opendox-tb-grid) { display: grid; grid-template-columns: repeat(${TABLE_GRID}, 22px); gap: 2px; }
:where(.opendox-tb-grid button) { width: 22px; height: 22px; padding: 0; background: none; border: 1px solid var(--opendox-ui-line, #d5d9e0); border-radius: 3px; cursor: pointer; }
:where(.opendox-tb-grid button.on) { background: color-mix(in srgb, var(--opendox-accent, #2f5bd3) 15%, transparent); border-color: var(--opendox-accent, #2f5bd3); }
:where(.opendox-tb-grid-size) { margin: 8px 0 0; text-align: center; font-variant-numeric: tabular-nums; }
:where(.opendox-tb-link) { width: 300px; }
:where(.opendox-tb-fonts) { width: 280px; }
:where(.opendox-tb-drop) {
  display: block; width: 100%; min-height: 88px; padding: 16px; font: inherit; color: inherit; text-align: center;
  background: none; border: 1px dashed color-mix(in srgb, var(--opendox-ui-text, #2b2f36) 55%, transparent);
  border-radius: 6px; cursor: pointer;
}
:where(.opendox-tb-drop:hover) { background: var(--opendox-ui-hover, #eef1f6); }
:where(.opendox-tb-drop[data-drag], .opendox-tb-button[data-drag]) {
  border: 1px solid var(--opendox-accent, #2f5bd3); background: color-mix(in srgb, var(--opendox-accent, #2f5bd3) 10%, transparent);
}
:where(.opendox-tb-status) { margin: 8px 0 0; overflow-wrap: anywhere; }
:where(.opendox-tb-status:empty) { display: none; }
/* Closed panels stay closed whatever display their own rules (or the app's) give them. */
.opendox-toolbar [hidden] { display: none !important; }
@media (pointer: coarse) {
  :where(.opendox-tb-button) { width: 44px; height: 44px; }
  :where(.opendox-toolbar select) { height: 44px; }
}
@media (prefers-reduced-motion: reduce) {
  :where(.opendox-tb-button) { transition: none; }
}
`;

const SVG_NS = "http://www.w3.org/2000/svg";

/** A panel opened by a toolbar button. */
interface Panel {
  isOpen(): boolean;
  owner(): HTMLElement;
  open(focus: HTMLElement | null, by?: HTMLElement): void;
  close(refocus: boolean): void;
}

/**
 * The toolbar. Create it once the view exists; it keeps itself in step with the caret and
 * the document. Call {@link destroy} before throwing the view away.
 */
export class Toolbar {
  /** The element the toolbar was rendered into. */
  readonly element: HTMLElement;
  private readonly s: Record<ToolbarStringKey, string>;
  private readonly cls: ToolbarClasses;
  private readonly controls = new Map<string, HTMLElement>();
  private readonly cleanups: (() => void)[] = [];
  private readonly refreshers: ((s: FormatState) => void)[] = [];
  private readonly numbers: Intl.NumberFormat;
  private readonly defaultSize: number;
  private linkPanel: Panel | null = null;
  private openLinkPanel: (() => void) | null = null;
  private readonly linkRequest = () => this.openLinkEditor();
  /** Controls were disabled because the document is view-only. */
  private locked = false;
  private destroyed = false;

  constructor(
    private readonly view: EditorView,
    container: HTMLElement,
    private readonly options: ToolbarOptions = {},
  ) {
    this.element = container;
    this.s = { ...TOOLBAR_STRINGS, ...options.strings };
    this.cls = options.classes ?? {};
    this.defaultSize = options.defaultSize ?? 11;
    this.numbers = new Intl.NumberFormat(options.locale ?? (document.documentElement.lang || undefined));
    if (options.theme !== false && !document.getElementById(STYLE_ID)) {
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = STYLES;
      document.head.append(style);
    }
    container.classList.add("opendox-toolbar", ...classList(this.cls.root));
    container.setAttribute("role", "toolbar");
    container.setAttribute("aria-label", this.s["toolbar.label"]);
    // Clicking a toolbar button mustn't take focus from the text (and hide the caret).
    this.listen(container, "pointerdown", (e) => {
      const target = e.target as Element;
      if (target.closest("button") && !target.closest(".opendox-tb-popover")) e.preventDefault();
    });
    this.build();
    const refresh = () => this.refresh();
    view.on("selection", refresh);
    view.on("edit", refresh);
    // Ctrl+K opens this toolbar's link editor, unless the app handles it.
    if (!view.onLinkRequest) view.onLinkRequest = this.linkRequest;
    this.refresh();
  }

  /**
   * A control by name (`bold`, `para-style`, `font`, `font-size`, `color-trigger`, `link-url`,
   * `insert-table`…: the names {@link ToolbarOptions.idPrefix} turns into ids), for apps that
   * want to restyle or replace one.
   */
  control(name: string): HTMLElement | undefined {
    return this.controls.get(name);
  }

  /** Opens the link editor for the selection, or the link at the caret (what Ctrl+K does). */
  openLinkEditor(): void {
    this.openLinkPanel?.();
  }

  /** Brings every control up to date. Runs by itself on edits and caret moves. */
  refresh(): void {
    if (this.destroyed) return;
    const all = () => this.element.querySelectorAll<HTMLButtonElement | HTMLSelectElement>("button, select");
    // A view-only document: editing controls do nothing, so they say so.
    if (this.view.readOnly) {
      for (const el of all()) el.disabled = true;
      this.locked = true;
      return;
    }
    if (this.locked) {
      for (const el of all()) el.disabled = false;
      this.locked = false;
    }
    const state = this.view.formatState();
    for (const r of this.refreshers) r(state);
  }

  /** Removes the toolbar's content and listeners. */
  destroy(): void {
    this.destroyed = true;
    for (const c of this.cleanups) c();
    this.cleanups.length = 0;
    this.refreshers.length = 0;
    this.element.replaceChildren();
    this.element.classList.remove("opendox-toolbar", ...classList(this.cls.root));
    if (this.view.onLinkRequest === this.linkRequest) this.view.onLinkRequest = undefined;
  }

  // ── Building ──

  private build(): void {
    const sep = () => this.el("span", "opendox-tb-sep", this.cls.separator, { "aria-hidden": "true" });
    const parts = [
      this.history(),
      this.textStyle(),
      this.characterFormats(),
      this.alignment(),
      this.lists(),
      this.inserts(),
      this.page(),
    ].filter((g): g is HTMLElement => g !== null);
    parts.forEach((g, i) => {
      if (i > 0) this.element.append(sep());
      this.element.append(g);
    });
    this.element.append(this.colorPanel());
  }

  private history(): HTMLElement {
    const g = this.group();
    const undo = this.button("undo", "undo", this.s.undo, () => this.view.undo());
    const redo = this.button("redo", "redo", this.s.redo, () => this.view.redo());
    g.append(undo, redo);
    this.refreshers.push((s) => {
      undo.disabled = !s.canUndo;
      redo.disabled = !s.canRedo;
    });
    return g;
  }

  private textStyle(): HTMLElement {
    const g = this.group();
    const style = this.select(
      "para-style",
      this.s["style.label"],
      STYLE_NAMES.map((n) => [n, this.s[`style.${n}` as ToolbarStringKey]]),
      (v) => this.view.setParagraphStyle(v as ParagraphStyleName),
    );
    const fonts = this.options.fonts ?? [
      { label: "Noto Sans", family: null },
      { label: "Noto Serif", family: "Noto Serif" },
    ];
    const font = this.select(
      "font",
      this.s["font.label"],
      fonts.map((f) => [f.family ?? "", f.label]),
      (v) => this.view.setFont(v || null),
    );
    // Fonts the app added (its font library, or a file someone dropped) join the menu.
    const listFamilies = () => {
      for (const family of this.view.fontFamilyNames) {
        const there = [...font.options].find((o) => o.value === family);
        if (there) delete there.dataset.extra;
        else font.add(new Option(family, family), font.querySelector<HTMLOptionElement>("[data-extra]"));
      }
    };
    listFamilies();
    const stop = this.view.on("fonts", () => {
      if (!this.destroyed) listFamilies();
    });
    this.cleanups.push(stop);
    const sizes = this.options.sizes ?? [8, 9, 10, 11, 12, 14, 18, 24, 30, 36];
    const size = this.select(
      "font-size",
      this.s["size.label"],
      sizes.map((n) => [String(n), this.numbers.format(n)]),
      (v) => this.view.setFontSize(Number(v) === this.defaultSize ? null : Number(v)),
    );
    g.append(style, font);
    if (this.options.onAddFont) g.append(this.fontAdder(this.options.onAddFont));
    g.append(size);
    this.refreshers.push((s) => {
      style.value = s.style;
      // A font not in the list (from an opened file or pasted text) is added for as long as
      // it's shown, so the menu says what the text asks for.
      const family = s.font ?? "";
      if (![...font.options].some((o) => o.value === family)) {
        font.querySelector("[data-extra]")?.remove();
        const extra = new Option(family, family);
        extra.dataset.extra = "";
        font.add(extra);
      }
      font.value = family;
      // A size not in the list (a heading's 20 pt, say) is added for as long as it's shown.
      const current = String(Math.round((s.size ?? this.defaultSize) * 10) / 10);
      if (![...size.options].some((o) => o.value === current)) {
        size.querySelector("[data-extra]")?.remove();
        const extra = new Option(this.numbers.format(Number(current)), current);
        extra.dataset.extra = "";
        size.add(extra, [...size.options].find((o) => Number(o.value) > Number(current)) ?? null);
      }
      size.value = current;
    });
    return g;
  }

  private characterFormats(): HTMLElement {
    const g = this.group();
    const toggles: [string, string, string, () => void, (s: FormatState) => boolean][] = [
      ["bold", "bold", this.s.bold, () => this.view.toggleBold(), (s) => s.bold],
      ["italic", "italic", this.s.italic, () => this.view.toggleItalic(), (s) => s.italic],
      ["underline", "underline", this.s.underline, () => this.view.toggleUnderline(), (s) => s.underline],
      ["strike", "strike", this.s.strike, () => this.view.toggleStrikethrough(), (s) => s.strikethrough],
    ];
    for (const [name, icon, label, run, on] of toggles) {
      const b = this.button(name, icon, label, run);
      b.setAttribute("aria-pressed", "false");
      g.append(b);
      this.refreshers.push((s) => b.setAttribute("aria-pressed", String(on(s))));
    }
    g.append(this.colorButton("color", "letter", this.s["color.text"]));
    g.append(this.colorButton("highlight", "highlighter", this.s["color.highlight"]));
    g.append(this.linkControl());
    if (this.options.onComment) {
      const onComment = this.options.onComment;
      g.append(this.button("comment-trigger", "comment", this.s["comment.add"], onComment, false));
    }
    return g;
  }

  private alignment(): HTMLElement {
    const g = this.group(this.s["align.label"]);
    for (const a of ALIGNS) {
      const b = this.button(null, `align-${a}`, this.s[`align.${a}` as ToolbarStringKey], () => this.view.setAlign(a));
      b.dataset.align = a;
      b.setAttribute("aria-pressed", "false");
      g.append(b);
      this.refreshers.push((s) => b.setAttribute("aria-pressed", String(s.align === a)));
    }
    return g;
  }

  private lists(): HTMLElement {
    const g = this.group(this.s["lists.label"]);
    for (const l of LISTS) {
      const b = this.button(null, `list-${l}`, this.s[`list.${l}` as ToolbarStringKey], () => this.view.toggleList(l));
      b.dataset.list = l;
      b.setAttribute("aria-pressed", "false");
      g.append(b);
      this.refreshers.push((s) => b.setAttribute("aria-pressed", String(s.list === l)));
    }
    const outdent = this.button("outdent", "outdent", this.s["indent.less"], () => this.view.indent(false));
    const indent = this.button("indent", "indent", this.s["indent.more"], () => this.view.indent(true));
    g.append(outdent, indent, this.spacingControl());
    this.refreshers.push((s) => {
      outdent.disabled = s.list === "none" && s.indentStart <= 0;
      indent.disabled = false;
    });
    return g;
  }

  private inserts(): HTMLElement {
    const g = this.group(this.s["insert.label"]);
    g.append(this.tablePicker());
    const input = this.el("input", null, undefined, { type: "file", accept: IMAGE_TYPES, hidden: "" }) as HTMLInputElement;
    this.name(input, "image-file");
    const image = this.button("insert-image", "image", this.s["image.insert"], () => input.click(), false);
    this.listen(input, "change", async () => {
      const file = input.files?.[0];
      input.value = "";
      if (!file) return;
      try {
        await this.view.insertImageFile(file);
      } catch (err) {
        if (this.options.onImageError) this.options.onImageError(err);
        else console.error(err);
      }
      this.view.focusEditor();
    });
    const footnote = this.button("insert-footnote", "footnote", this.s["footnote.insert"], () => this.view.insertFootnote());
    // Notes go in body or table text only, as in Google Docs.
    this.refreshers.push((s) => {
      footnote.disabled = s.region !== "body";
      image.disabled = false;
    });
    g.append(image, input, footnote);
    return g;
  }

  private page(): HTMLElement {
    const g = this.group(this.s["page.label"]);
    g.append(this.marginsControl());
    if (this.options.onPageSetup) {
      const b = this.button("page-setup-trigger", "page-setup", this.s.setup, this.options.onPageSetup, false);
      b.setAttribute("aria-haspopup", "dialog");
      b.setAttribute("aria-expanded", "false");
      g.append(b);
    }
    return g;
  }

  // ── Panels ──

  /** Text colour and highlight share one panel, placed under whichever button opened it. */
  private colorTriggers: HTMLButtonElement[] = [];
  private colorButton(target: "color" | "highlight", icon: string, label: string): HTMLElement {
    const b = this.button(`${target}-trigger`, icon, label, null);
    b.classList.add("opendox-tb-swatch-tool", ...classList(this.cls.swatchTool));
    b.dataset.target = target;
    b.setAttribute("aria-haspopup", "dialog");
    b.setAttribute("aria-expanded", "false");
    this.name(b, `${target}-trigger`);
    const bar = this.el("span", "opendox-tb-color-bar", this.cls.colorBar);
    this.name(bar, `${target}-bar`);
    b.append(bar);
    this.refreshers.push((s) => {
      bar.style.background = target === "color" ? (s.color ?? "currentColor") : (s.highlight ?? "transparent");
    });
    this.colorTriggers.push(b);
    return b;
  }

  private colorPanel(): HTMLElement {
    const panel = this.popoverEl("color-panel", this.s["color.panel"]);
    panel.setAttribute("role", "dialog");
    const grid = this.el("div", "opendox-tb-swatches", undefined, { role: "group", "aria-label": this.s["color.swatches"] });
    this.name(grid, "swatches");
    const triggers = this.colorTriggers;
    for (const t of triggers) controls(t, panel);
    const pop = this.panel(triggers[0], panel);
    const target = () => pop.owner().dataset.target;
    const apply = (color: string | null) => {
      if (target() === "color") this.view.setTextColor(color);
      else this.view.setHighlight(color);
      pop.close(false);
      this.view.focusEditor();
    };
    for (const c of this.options.colors ?? DEFAULT_COLORS) {
      const b = this.el("button", null, undefined, { type: "button", "aria-label": c, "aria-pressed": "false" });
      b.dataset.color = c;
      b.style.background = c;
      this.listen(b, "click", () => apply(c));
      grid.append(b);
    }
    const actions = this.el("div", "opendox-tb-popover-actions", this.cls.popoverActions);
    const none = this.el("button", "opendox-tb-secondary", this.cls.secondary, { type: "button" });
    this.name(none, "color-none");
    const noneLabel = this.el("span", null);
    none.append(this.icon("ban"), noneLabel);
    this.listen(none, "click", () => apply(null));
    const custom = this.el("label", "opendox-tb-secondary", this.cls.secondary);
    custom.classList.add("opendox-tb-custom");
    const picker = this.el("input", null, undefined, { type: "color" }) as HTMLInputElement;
    this.name(picker, "color-custom");
    this.listen(picker, "change", () => apply(picker.value));
    const customLabel = this.el("span", null);
    customLabel.textContent = this.s["color.custom"];
    custom.append(this.icon("plus"), customLabel, picker);
    actions.append(none, custom);
    panel.append(grid, actions);

    let state: FormatState | null = null;
    const mark = () => {
      const current = target() === "color" ? state?.color : state?.highlight;
      for (const b of grid.children) b.setAttribute("aria-pressed", String((b as HTMLElement).dataset.color === current));
      const mode = target() === "color" ? "default" : "none";
      none.dataset.mode = mode;
      noneLabel.textContent = mode === "default" ? this.s["color.default"] : this.s["color.none"];
    };
    for (const t of triggers) {
      this.listen(t, "click", () => {
        if (pop.isOpen() && pop.owner() === t) return pop.close(false);
        pop.open(null, t);
        // Under this button, measured from the panel's positioned ancestor.
        const at = t.getBoundingClientRect();
        const base = (panel.offsetParent ?? document.body).getBoundingClientRect();
        panel.style.left = `${at.left - base.left}px`;
        panel.style.top = `${at.bottom - base.top + 4}px`;
        keepInWindow(panel);
        mark();
        ((grid.querySelector('[aria-pressed="true"]') ?? grid.firstElementChild) as HTMLElement | null)?.focus();
      });
    }
    this.refreshers.push((s) => {
      state = s;
      if (pop.isOpen()) mark();
    });
    return panel;
  }

  /** Links: a URL field for the selection (or the link at the caret). */
  private linkControl(): HTMLElement {
    const anchor = this.anchor();
    const trigger = this.button("link-trigger", "link", this.s["link.insert"], null, false);
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.setAttribute("aria-expanded", "false");
    const form = this.popoverEl("link-panel", this.s.link, "form");
    form.classList.add("opendox-tb-link");
    form.setAttribute("role", "dialog");
    const row = this.el("div", "opendox-tb-row", this.cls.row);
    const input = this.el("input", "opendox-tb-field", this.cls.field, {
      type: "text",
      inputmode: "url",
      autocomplete: "off",
      spellcheck: "false",
      "aria-label": this.s.link,
    }) as HTMLInputElement;
    this.name(input, "link-url");
    const apply = this.el("button", "opendox-tb-primary", this.cls.primary, { type: "submit" });
    apply.textContent = this.s["link.apply"];
    this.name(apply, "link-apply");
    row.append(input, apply);
    // A refused address stays marked until it's edited.
    this.listen(input, "input", () => {
      input.setCustomValidity("");
      input.removeAttribute("aria-invalid");
    });
    const actions = this.el("div", "opendox-tb-popover-actions", this.cls.popoverActions);
    const remove = this.el("button", "opendox-tb-secondary", this.cls.secondary, { type: "button" });
    this.name(remove, "link-remove");
    const removeLabel = this.el("span", null);
    removeLabel.textContent = this.s["link.remove"];
    remove.append(this.icon("unlink"), removeLabel);
    actions.append(remove);
    form.append(row, actions);
    anchor.append(trigger, form);
    controls(trigger, form);

    const pop = this.panel(trigger, form);
    const open = () => {
      this.view.selectLink();
      input.value = this.view.formatState().link ?? "";
      pop.open(input);
      input.select();
    };
    this.linkPanel = pop;
    this.openLinkPanel = open;
    this.listen(trigger, "click", () => (pop.isOpen() ? pop.close(false) : open()));
    this.listen(form, "submit", (e) => {
      e.preventDefault();
      if (input.value.trim() && !this.view.linkTarget(input.value)) {
        // Not an address (or a script): say so in the field and keep it open.
        input.setCustomValidity(this.s["link.invalid"]);
        input.setAttribute("aria-invalid", "true");
        input.reportValidity();
        return;
      }
      if (input.value.trim()) this.view.setLink(input.value);
      pop.close(false);
      this.view.focusEditor();
    });
    this.listen(remove, "click", () => {
      this.view.setLink("");
      pop.close(false);
      this.view.focusEditor();
    });
    return anchor;
  }

  /**
   * Add font: a panel with a drop zone (which also opens the file picker). Files can be
   * dropped on the button itself too. Each usable file goes to the app, then into the editor.
   */
  private fontAdder(keep: (font: AddedFont) => void | Promise<void>): HTMLElement {
    const anchor = this.anchor();
    const trigger = this.button("font-add", "font-add", this.s["font.add"], null, false);
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.setAttribute("aria-expanded", "false");
    const panel = this.popoverEl("font-panel", this.s["font.add"]);
    panel.classList.add("opendox-tb-fonts");
    panel.setAttribute("role", "dialog");
    const input = this.el("input", null, undefined, { type: "file", accept: FONT_TYPES, multiple: "", hidden: "" }) as HTMLInputElement;
    this.name(input, "font-file");
    const zone = this.el("button", "opendox-tb-drop", this.cls.dropZone, { type: "button" });
    zone.textContent = this.s["font.drop"];
    this.name(zone, "font-drop");
    const status = this.el("p", "opendox-tb-status", this.cls.status, { role: "status" });
    this.name(status, "font-status");
    panel.append(zone, status, input);
    anchor.append(trigger, panel);
    controls(trigger, panel);
    const pop = this.panel(trigger, panel);
    const open = () => {
      status.textContent = "";
      pop.open(zone);
    };
    this.listen(trigger, "click", () => (pop.isOpen() ? pop.close(false) : open()));
    this.listen(zone, "click", () => input.click());
    this.listen(input, "change", () => {
      const files = [...(input.files ?? [])];
      input.value = "";
      void add(files);
    });

    let busy = Promise.resolve();
    const add = (files: File[]) => (busy = busy.then(() => this.addFonts(files, keep, status)));
    for (const target of [trigger, zone]) {
      const carriesFiles = (e: Event) => (e as DragEvent).dataTransfer?.types.includes("Files") ?? false;
      const over = (e: Event) => {
        if (this.locked || !carriesFiles(e)) return;
        e.preventDefault();
        (e as DragEvent).dataTransfer!.dropEffect = "copy";
        target.dataset.drag = "";
      };
      this.listen(target, "dragenter", over);
      this.listen(target, "dragover", over);
      this.listen(target, "dragleave", () => delete target.dataset.drag);
      this.listen(target, "drop", (e) => {
        delete target.dataset.drag;
        if (this.locked || !carriesFiles(e)) return;
        e.preventDefault();
        // Dropped on the button: the panel shows what became of the files.
        if (!pop.isOpen()) open();
        void add([...((e as DragEvent).dataTransfer?.files ?? [])]);
      });
    }
    return anchor;
  }

  /** Checks each file, hands the usable ones to the app, adds them, and says what happened. */
  private async addFonts(files: File[], keep: (font: AddedFont) => void | Promise<void>, status: HTMLElement): Promise<void> {
    const problems: string[] = [];
    const added: string[] = [];
    for (const file of files) {
      const say = (key: ToolbarStringKey, extra: Record<string, string> = {}) =>
        problems.push(fill(this.s[key], { file: file.name, ...extra }));
      if (file.size > MAX_FONT_MB * 1024 * 1024) {
        say("font.tooLarge", { mb: this.numbers.format(MAX_FONT_MB) });
        continue;
      }
      const data = new Uint8Array(await file.arrayBuffer());
      let families: string[];
      try {
        families = this.view.fontFamilies(data);
      } catch (e) {
        say(e instanceof FontError && e.code === "web-font" ? "font.webFont" : "font.notAFont");
        continue;
      }
      try {
        await keep({ file, data, families });
      } catch (e) {
        say("font.failed", { reason: e instanceof Error ? e.message : String(e) });
        continue;
      }
      if (this.destroyed) return;
      this.view.addFont(data);
      for (const f of families) if (!added.includes(f)) added.push(f);
    }
    if (this.destroyed) return;
    const done = added.length ? [fill(this.s["font.added"], { families: added.join(", ") })] : [];
    status.textContent = [...done, ...problems].join(" ");
  }

  /** Whether the link editor is open (an app's link bubble hides while it is). */
  get linkEditorOpen(): boolean {
    return this.linkPanel?.isOpen() ?? false;
  }

  /** One button for line spacing and space before/after, so the bar stays one row. */
  private spacingControl(): HTMLElement {
    const anchor = this.anchor();
    const trigger = this.button("spacing-trigger", "spacing", this.s.spacing, null, false);
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.setAttribute("aria-expanded", "false");
    const panel = this.popoverEl("spacing-panel", this.s.spacing);
    panel.classList.add("opendox-tb-spacing");
    panel.setAttribute("role", "dialog");
    const field = (name: string, label: string, options: [string, string][]) => {
      const l = this.el("label", null);
      const span = this.el("span", null);
      span.textContent = label;
      const select = this.el("select", null) as HTMLSelectElement;
      this.name(select, name);
      for (const [value, text] of options) select.add(new Option(text, value));
      l.append(span, select);
      panel.append(l);
      return select;
    };
    const line = field(
      "line-spacing",
      this.s["spacing.line"],
      LINE_SPACINGS.map((n) => [String(n), n === 1 ? this.s["spacing.single"] : n === 2 ? this.s["spacing.double"] : this.numbers.format(n)]),
    );
    const points = PARAGRAPH_SPACINGS.map((n): [string, string] => [String(n), `${this.numbers.format(n)} pt`]);
    const before = field("space-before", this.s["spacing.before"], points);
    const after = field("space-after", this.s["spacing.after"], points);
    anchor.append(trigger, panel);
    controls(trigger, panel);
    const pop = this.panel(trigger, panel);
    this.listen(trigger, "click", () => (pop.isOpen() ? pop.close(false) : pop.open(line)));
    const run = (fn: () => void) => () => {
      fn();
      this.view.focusEditor();
    };
    this.listen(line, "change", run(() => this.view.setLineSpacing(Number(line.value))));
    const spacing = run(() => this.view.setParagraphSpacing(Number(before.value), Number(after.value)));
    this.listen(before, "change", spacing);
    this.listen(after, "change", spacing);
    this.refreshers.push((s) => {
      line.value = String(s.lineSpacing);
      before.value = String(s.spaceBefore);
      after.value = String(s.spaceAfter);
    });
    return anchor;
  }

  /** Insert ▸ Table: hover or arrow through a 10 × 10 grid, click or Enter to insert. */
  private tablePicker(): HTMLElement {
    const anchor = this.anchor();
    const trigger = this.button("insert-table", "table", this.s["table.insert"], null, false);
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.setAttribute("aria-expanded", "false");
    const picker = this.popoverEl("picker", this.s["table.size"]);
    picker.setAttribute("role", "dialog");
    const grid = this.el("div", "opendox-tb-grid");
    this.name(grid, "grid");
    const label = this.el("p", "opendox-tb-grid-size", undefined, { "aria-live": "polite" });
    this.name(label, "size");
    picker.append(grid, label);
    anchor.append(trigger, picker);
    controls(trigger, picker);
    const cells: HTMLButtonElement[] = [];
    for (let r = 1; r <= TABLE_GRID; r++) {
      for (let c = 1; c <= TABLE_GRID; c++) {
        const b = this.el("button", null, undefined, { type: "button", tabindex: "-1" }) as HTMLButtonElement;
        b.dataset.r = String(r);
        b.dataset.c = String(c);
        b.setAttribute("aria-label", this.s["table.cell"].replace("{rows}", String(r)).replace("{cols}", String(c)));
        cells.push(b);
        grid.append(b);
      }
    }
    const at = (r: number, c: number) => cells[(r - 1) * TABLE_GRID + (c - 1)];
    const highlight = (rows: number, cols: number) => {
      for (const b of cells) b.classList.toggle("on", +b.dataset.r! <= rows && +b.dataset.c! <= cols);
      label.textContent = `${rows} × ${cols}`;
    };
    const open = () => {
      picker.hidden = false;
      keepInWindow(picker);
      trigger.setAttribute("aria-expanded", "true");
      highlight(1, 1);
      at(1, 1).tabIndex = 0;
      at(1, 1).focus();
    };
    const close = (refocus: boolean) => {
      picker.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
      for (const b of cells) b.tabIndex = -1;
      if (refocus) trigger.focus();
    };
    this.listen(trigger, "click", () => (picker.hidden ? open() : close(false)));
    this.listen(grid, "pointerover", (e) => {
      const b = (e.target as Element).closest<HTMLElement>("button");
      if (b) highlight(+b.dataset.r!, +b.dataset.c!);
    });
    this.listen(grid, "focusin", (e) => {
      const b = e.target as HTMLElement;
      if (b.dataset.r) highlight(+b.dataset.r, +b.dataset.c!);
    });
    this.listen(grid, "click", (e) => {
      const b = (e.target as Element).closest<HTMLElement>("button");
      if (!b) return;
      close(false);
      this.view.insertTable(+b.dataset.r!, +b.dataset.c!);
      this.view.focusEditor();
    });
    this.listen(picker, "keydown", (e) => {
      const ke = e as KeyboardEvent;
      const b = document.activeElement as HTMLElement | null;
      if (ke.key === "Escape") return close(true);
      if (!b?.dataset.r) return;
      let [r, c] = [+b.dataset.r, +b.dataset.c!];
      if (ke.key === "ArrowRight") c = Math.min(TABLE_GRID, c + 1);
      else if (ke.key === "ArrowLeft") c = Math.max(1, c - 1);
      else if (ke.key === "ArrowDown") r = Math.min(TABLE_GRID, r + 1);
      else if (ke.key === "ArrowUp") r = Math.max(1, r - 1);
      else return;
      ke.preventDefault();
      b.tabIndex = -1;
      at(r, c).tabIndex = 0;
      at(r, c).focus();
    });
    this.listen(document, "pointerdown", (e) => {
      if (!picker.hidden && !picker.contains(e.target as Node) && !trigger.contains(e.target as Node)) close(false);
    });
    return anchor;
  }

  /**
   * Header and footer: turn them on or off, add page numbers (a right-aligned number in the
   * footer, as Google Docs does), or insert a page number or count at the cursor.
   */
  private marginsControl(): HTMLElement {
    const anchor = this.anchor();
    const trigger = this.button("margins-trigger", "margins", this.s.margins, null, false);
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.setAttribute("aria-expanded", "false");
    const panel = this.popoverEl("margins-panel", this.s.margins);
    panel.classList.add("opendox-tb-margins", "opendox-tb-popover-right", ...classList(this.cls.popoverRight));
    panel.setAttribute("role", "dialog");
    const check = (name: string, text: string) => {
      const l = this.el("label", "opendox-tb-menu-item", this.cls.menuItem);
      l.classList.add(...classList(this.cls.check));
      const box = this.el("input", null, undefined, { type: "checkbox" }) as HTMLInputElement;
      this.name(box, name);
      const span = this.el("span", null);
      span.textContent = text;
      l.append(box, span);
      panel.append(l);
      return box;
    };
    const item = (name: string, icon: string, text: string) => {
      const b = this.el("button", "opendox-tb-menu-item", this.cls.menuItem, { type: "button" }) as HTMLButtonElement;
      this.name(b, name);
      const span = this.el("span", null);
      span.textContent = text;
      b.append(this.icon(icon), span);
      panel.append(b);
      return b;
    };
    const header = check("has-header", this.s["margins.header"]);
    const footer = check("has-footer", this.s["margins.footer"]);
    panel.append(this.el("div", "opendox-tb-menu-sep", this.cls.menuSeparator, { role: "separator" }));
    const numbers = item("add-page-numbers", "list-number", this.s["margins.numbers"]);
    const pageNumber = item("insert-page-number", "plus", this.s["margins.pageNumber"]);
    const pageCount = item("insert-page-count", "plus", this.s["margins.pageCount"]);
    anchor.append(trigger, panel);
    controls(trigger, panel);
    const pop = this.panel(trigger, panel);
    const update = () => {
      const s = this.view.formatState();
      header.checked = s.hasHeader;
      footer.checked = s.hasFooter;
      const inMargin = s.region === "header" || s.region === "footer";
      pageNumber.disabled = !inMargin;
      pageCount.disabled = !inMargin;
    };
    this.listen(trigger, "click", () => {
      if (pop.isOpen()) return pop.close(false);
      update();
      pop.open(header);
    });
    const done = () => {
      pop.close(false);
      this.view.focusEditor();
    };
    this.listen(header, "change", () => {
      this.view.setMargin("header", header.checked);
      done();
    });
    this.listen(footer, "change", () => {
      this.view.setMargin("footer", footer.checked);
      done();
    });
    this.listen(numbers, "click", () => {
      this.view.setMargin("footer", true);
      this.view.setAlign("right");
      this.view.insertField("page");
      done();
    });
    for (const [b, kind] of [
      [pageNumber, "page"],
      [pageCount, "pages"],
    ] as const) {
      // Keep the caret where it is: it says where the field goes.
      this.listen(b, "pointerdown", (e) => e.preventDefault());
      this.listen(b, "click", () => {
        this.view.insertField(kind);
        done();
      });
    }
    return anchor;
  }

  // ── Pieces ──

  /** Registers a control under `name`, giving it an id if the app asked for ids. */
  private name(el: HTMLElement, name: string): void {
    this.controls.set(name, el);
    if (this.options.idPrefix !== undefined) el.id = this.options.idPrefix + name;
  }

  private listen(target: EventTarget, type: string, fn: (e: Event) => void): void {
    target.addEventListener(type, fn);
    this.cleanups.push(() => target.removeEventListener(type, fn));
  }

  private el(tag: string, own: string | null, extra?: string, attrs: Record<string, string> = {}): HTMLElement {
    const e = document.createElement(tag);
    if (own) e.classList.add(own);
    e.classList.add(...classList(extra));
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  }

  private icon(name: string): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "18");
    svg.setAttribute("height", "18");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("opendox-tb-icon", ...classList(this.cls.icon));
    svg.innerHTML = ICONS[name] ?? "";
    return svg;
  }

  private group(label?: string): HTMLElement {
    const g = this.el("div", "opendox-tb-group", this.cls.group);
    if (label) {
      g.setAttribute("role", "group");
      g.setAttribute("aria-label", label);
    }
    return g;
  }

  private anchor(): HTMLElement {
    return this.el("div", "opendox-tb-anchor", this.cls.anchor);
  }

  private popoverEl(name: string, label: string, tag = "div"): HTMLElement {
    const p = this.el(tag, "opendox-tb-popover", this.cls.popover, { "aria-label": label });
    p.hidden = true;
    this.name(p, name);
    return p;
  }

  /**
   * An icon button. `run` (if given) runs on click and gives the text its focus back;
   * `named` buttons are registered under `name`.
   */
  private button(name: string | null, icon: string, label: string, run: (() => void) | null, refocus = true): HTMLButtonElement {
    const b = this.el("button", "opendox-tb-button", this.cls.button, { type: "button", "aria-label": label, title: label }) as HTMLButtonElement;
    b.append(this.icon(icon));
    if (name) this.name(b, name);
    if (run) {
      this.listen(b, "click", () => {
        run();
        if (refocus) this.view.focusEditor();
      });
    }
    return b;
  }

  private select(name: string, label: string, options: [string, string][], change: (value: string) => void): HTMLSelectElement {
    const s = this.el("select", "opendox-tb-select", undefined, { "aria-label": label }) as HTMLSelectElement;
    for (const [value, text] of options) s.add(new Option(text, value));
    this.name(s, name);
    this.listen(s, "change", () => {
      change(s.value);
      this.view.focusEditor();
    });
    return s;
  }

  /**
   * A panel opened by a button: Escape closes it and returns focus to the button, a click
   * anywhere else closes it. The owning button may change (one panel serving two buttons).
   */
  private panel(trigger: HTMLElement, panel: HTMLElement): Panel {
    let owner = trigger;
    const api: Panel = {
      isOpen: () => !panel.hidden,
      owner: () => owner,
      open(focus, by = trigger) {
        if (owner !== by) owner.setAttribute("aria-expanded", "false");
        owner = by;
        panel.hidden = false;
        keepInWindow(panel);
        owner.setAttribute("aria-expanded", "true");
        focus?.focus();
      },
      close(refocus) {
        panel.hidden = true;
        owner.setAttribute("aria-expanded", "false");
        if (refocus) owner.focus();
      },
    };
    this.listen(panel, "keydown", (e) => {
      if ((e as KeyboardEvent).key === "Escape") api.close(true);
    });
    this.listen(document, "pointerdown", (e) => {
      const t = e.target as Node;
      if (api.isOpen() && !panel.contains(t) && !owner.contains(t)) api.close(false);
    });
    return api;
  }
}

/**
 * Slides a panel just opened sideways if it runs past the window's edge, as panels of buttons
 * late in the bar (or on a wrapped row) do. Uses `translate`, leaving `left`/`right` to CSS.
 */
function keepInWindow(panel: HTMLElement): void {
  const GAP = 8;
  panel.style.translate = "";
  const r = panel.getBoundingClientRect();
  const over = r.right - (document.documentElement.clientWidth - GAP);
  // The left edge wins when the panel is wider than the window.
  const dx = Math.max(over > 0 ? -over : 0, GAP - r.left);
  if (dx !== 0 && (over > 0 || r.left < GAP)) panel.style.translate = `${dx}px 0`;
}

/** Points `button` at the panel it opens, when the panel has an id to point at. */
function controls(button: HTMLElement, panel: HTMLElement): void {
  if (panel.id) button.setAttribute("aria-controls", panel.id);
}

/** Puts values into a label's `{name}` slots. */
function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => values[name] ?? slot);
}

function classList(names: string | undefined): string[] {
  return names ? names.split(/\s+/).filter(Boolean) : [];
}
