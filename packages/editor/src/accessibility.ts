/**
 * The screen-reader layer. The pages are canvases, which assistive technology can't read, so
 * the editor keeps two things beside them:
 *
 * - **A hidden copy of the document** as ordinary HTML (headings, paragraphs, lists, tables,
 *   links, images by their alt text, header, footer and footnotes), rebuilt shortly after the
 *   document changes. Screen readers browse and search it like any web page; activating a
 *   paragraph in it puts the caret there.
 * - **Spoken feedback** through a live region while editing: the character, word or line the
 *   caret lands on, what was selected or deleted, where the caret went (a heading, a list item,
 *   a table cell, a footnote), and formatting turned on or off by shortcut.
 *
 * Every phrase comes from {@link ACCESSIBILITY_STRINGS}, so apps can translate them.
 */

import type { EditorEngine } from "./view.js";

/** Every phrase the screen-reader layer says. `{name}` parts are filled in. */
export const ACCESSIBILITY_STRINGS = {
  /** The hidden copy of the document. */
  document: "Document contents",
  /** The editing field the caret lives in. */
  editor: "Document text",
  blank: "blank",
  space: "space",
  tab: "tab",
  lineBreak: "paragraph break",
  selected: "{text} selected",
  unselected: "{text} unselected",
  selectedCount: "{count} characters selected",
  unselectedCount: "{count} characters unselected",
  deleted: "{text} deleted",
  deletedCount: "{count} characters deleted",
  undone: "Undone",
  redone: "Redone",
  nothingToUndo: "Nothing to undo",
  image: "image",
  imageNamed: "image, {alt}",
  link: "link",
  linkTo: "link, {text}",
  footnoteReference: "footnote {n}",
  variable: "variable, {name}",
  pageNumber: "page number",
  pageCount: "page count",
  body: "document text",
  header: "header",
  footer: "footer",
  footnote: "footnote {n}",
  title: "title",
  subtitle: "subtitle",
  heading: "heading {level}",
  bullet: "bullet",
  numbered: "{marker}",
  checked: "checked",
  unchecked: "not checked",
  listLevel: "level {level}",
  table: "table, {rows} rows, {cols} columns",
  cell: "row {row}, column {col}",
  outOfTable: "out of table",
  comment: "has comment",
  on: "{format} on",
  off: "{format} off",
  bold: "bold",
  italic: "italic",
  underline: "underline",
  strikethrough: "strikethrough",
  superscript: "superscript",
  subscript: "subscript",
  alignLeft: "aligned left",
  alignCenter: "centred",
  alignRight: "aligned right",
  alignJustify: "justified",
  normalText: "normal text",
  pageBreak: "page break",
  viewOnly: "view only",
  /** The rotate handle's tooltip on a selected image. */
  rotate: "Rotate (Shift: 15° steps)",
};

export type AccessibilityStringKey = keyof typeof ACCESSIBILITY_STRINGS;

/**
 * Names for characters screen readers often stay quiet about when they come alone, as when
 * the caret moves onto one. Apps translate them with `characterNames`.
 */
export const CHARACTER_NAMES: Record<string, string> = {
  ".": "period",
  ",": "comma",
  ";": "semicolon",
  ":": "colon",
  "!": "exclamation mark",
  "?": "question mark",
  "'": "apostrophe",
  '"': "quote",
  "(": "left paren",
  ")": "right paren",
  "[": "left bracket",
  "]": "right bracket",
  "{": "left brace",
  "}": "right brace",
  "-": "dash",
  "–": "en dash",
  "—": "em dash",
  "/": "slash",
  "\\": "backslash",
  "&": "and",
  "*": "star",
  "@": "at",
  "#": "number sign",
  "%": "percent",
  "+": "plus",
  "=": "equals",
  "_": "underscore",
  "…": "ellipsis",
  "“": "left quote",
  "”": "right quote",
  "‘": "left single quote",
  "’": "right single quote",
};

/** Options for the screen-reader layer. */
export interface AccessibilityOptions {
  /** Phrases, merged over {@link ACCESSIBILITY_STRINGS}. */
  strings?: Partial<Record<AccessibilityStringKey, string>>;
  /** Character names, merged over {@link CHARACTER_NAMES}. */
  characterNames?: Record<string, string>;
  /** How long after the last change the hidden copy is rebuilt, in ms (default 400). */
  delayMs?: number;
}

/** How the caret got where it is, which decides how much is read out. */
export type CaretMove = "char" | "word" | "line";

/** A part of spoken text, as `Editor.speech_parts` returns it. */
type Part =
  | string
  | { t: string; u: string }
  | { alt: string }
  | { note: number }
  | { var: string }
  | { field: "page" | "pages" };

/** A block of the hidden copy, as `Editor.structure` describes it. */
type Block =
  | { s: number; r: Part[] }
  | { list: { k: number; l: number; c: boolean; m?: string; r: Part[] }[] }
  | { rows: Block[][][] }
  | { region: "header" | "footer" | "footnote"; n: number; blocks: Block[] };

/** Where the caret is, for saying only what changed when it moves. */
interface Context {
  region: number;
  note: number | undefined;
  table: string | undefined;
  cell: string | undefined;
  paragraph: number;
  style: number;
  list: string;
  link: boolean;
  comment: boolean;
}

/** What the layer needs from the view. */
export interface AccessibilityHost {
  readonly engine: EditorEngine;
  /** The element pages live in; the hidden copy goes first in it. */
  readonly container: HTMLElement;
  readonly selection: { anchor: number; focus: number };
  /** Puts the caret at a position (from the hidden copy). */
  goTo(pos: number): void;
}

const STYLES = `
.opendox-a11y {
  position: absolute; top: 0; left: 0; width: 1px; height: 1px; overflow: hidden;
  clip-path: inset(50%); white-space: nowrap; pointer-events: none;
}
`;
const STYLE_ID = "opendox-a11y-style";

/** The screen-reader layer of one {@link EditorView}. */
export class ScreenReader {
  private readonly strings: typeof ACCESSIBILITY_STRINGS;
  private readonly names: Record<string, string>;
  private readonly delayMs: number;
  /** The hidden copy. */
  readonly mirror: HTMLElement;
  /** Where spoken feedback goes. */
  readonly live: HTMLElement;
  /** The hidden copy's blocks: their JSON (to spot changes) and paragraph positions. */
  private blocks: { key: string; positions: number[] }[] = [];
  private timer = 0;
  private context: Context | null = null;
  /** Alternates, so the same words said twice in a row are still announced. */
  private flip = false;

  constructor(
    private readonly host: AccessibilityHost,
    options: AccessibilityOptions = {},
  ) {
    this.strings = { ...ACCESSIBILITY_STRINGS, ...options.strings };
    this.names = { ...CHARACTER_NAMES, ...options.characterNames };
    this.delayMs = options.delayMs ?? 400;
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = STYLES;
      document.head.append(style);
    }
    this.mirror = document.createElement("div");
    this.mirror.className = "opendox-a11y";
    this.mirror.setAttribute("role", "document");
    this.mirror.setAttribute("aria-label", this.strings.document);
    this.mirror.setAttribute("aria-readonly", "true");
    // Activating a paragraph in browse mode (a screen reader's click) moves the caret there.
    this.mirror.addEventListener("click", (e) => this.onClick(e));
    this.mirror.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.live = document.createElement("div");
    this.live.className = "opendox-a11y";
    this.live.setAttribute("aria-live", "assertive");
    this.live.setAttribute("aria-atomic", "true");
    host.container.prepend(this.mirror, this.live);
  }

  /** The label for the editing field. */
  get editorLabel(): string {
    return this.strings.editor;
  }

  /** Rebuilds the hidden copy soon (call after every change). */
  changed(): void {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.update(), this.delayMs);
  }

  /** Rebuilds the hidden copy now, replacing only the blocks that changed. */
  update(): void {
    clearTimeout(this.timer);
    this.timer = 0;
    const next = this.host.engine.structure().split("\n").filter(Boolean).map((line) => {
      const tab = line.indexOf("\t");
      const positions = line.slice(0, tab).split(",").filter(Boolean).map(Number);
      return { key: line.slice(tab + 1), positions };
    });
    const old = this.blocks;
    let head = 0;
    while (head < old.length && head < next.length && old[head].key === next[head].key) head++;
    let tail = 0;
    while (
      tail < old.length - head &&
      tail < next.length - head &&
      old[old.length - 1 - tail].key === next[next.length - 1 - tail].key
    ) {
      tail++;
    }
    const kids = this.mirror.children;
    for (let i = old.length - tail - 1; i >= head; i--) kids[i]?.remove();
    const before = kids[head] ?? null;
    const fresh = document.createDocumentFragment();
    for (const b of next.slice(head, next.length - tail)) {
      fresh.append(this.render(JSON.parse(b.key) as Block));
    }
    this.mirror.insertBefore(fresh, before);
    this.blocks = next;
  }

  /** Says something now, interrupting what was being said. */
  say(text: string): void {
    if (!text) return;
    this.flip = !this.flip;
    // A changed text node is what screen readers announce; the trailing space makes a repeat
    // of the same words a change too.
    this.live.textContent = this.flip ? text : `${text} `;
  }

  /** After the caret moved without the text changing: what it moved onto, where it is. */
  moved(how: CaretMove, before: { anchor: number; focus: number }): void {
    const { anchor, focus } = this.host.selection;
    if (anchor !== focus || before.anchor !== before.focus) {
      this.selectionChanged(before, { anchor, focus });
      return;
    }
    const e = this.host.engine;
    const where = this.whereChanged();
    let what: string;
    if (how === "char") {
      // The character after the caret; at a paragraph's end there is none.
      const [, end] = e.paragraph_range(focus);
      what = focus === end ? this.strings.blank : this.character(focus, e.move_right(focus));
    } else if (how === "word") {
      const [a, b] = e.word_range(focus);
      what = this.speak(a, b).trim() || this.strings.blank;
    } else {
      what = this.lineText(focus);
    }
    this.say([where, what].filter(Boolean).join(", "));
  }

  /** After an edit that moved the caret somewhere new (Enter, a table, a footnote): where. */
  arrived(): void {
    const where = this.whereChanged();
    if (where) this.say(where);
  }

  /** After the caret moved to a new line by other means (a click, a jump): the line. */
  readLine(): void {
    const where = this.whereChanged();
    this.say([where, this.lineText(this.host.selection.focus)].filter(Boolean).join(", "));
  }

  /** The range in words, before it's deleted: a character's name, or its text. */
  describe(a: number, b: number): string {
    if (a === b) return "";
    const count = [...this.host.engine.slice(a, b)].length;
    if (count === 1) return this.character(a, b);
    if (count > 80) return fill(this.strings.deletedCount, { count: String(count) });
    return fill(this.strings.deleted, { text: this.speak(a, b).replace(/\n/g, ", ") });
  }

  /** After a deletion: what went (from {@link describe}). */
  deleted(words: string): void {
    this.context = null;
    this.whereChanged();
    this.say(words);
  }

  /** Undo or redo: which, then the line the caret is on. */
  history(redo: boolean, happened: boolean): void {
    if (!happened) {
      this.say(this.strings.nothingToUndo);
      return;
    }
    this.context = null;
    this.say(`${redo ? this.strings.redone : this.strings.undone}, ${this.lineText(this.host.selection.focus)}`);
  }

  /** A format turned on or off by a shortcut. */
  toggled(format: "bold" | "italic" | "underline" | "strikethrough" | "superscript" | "subscript", on: boolean): void {
    this.say(fill(on ? this.strings.on : this.strings.off, { format: this.strings[format] }));
  }

  /** A paragraph change by shortcut (alignment, style, list): its new description. */
  paragraphChanged(what: string): void {
    this.context = null;
    this.say(what);
  }

  /** The words for an alignment, a style or a list, for {@link paragraphChanged}. */
  phrase(key: AccessibilityStringKey, vars: Record<string, string> = {}): string {
    return fill(this.strings[key], vars);
  }

  /** Describes the paragraph style and list at the caret, e.g. after Ctrl+Alt+2. */
  paragraphDescription(): string {
    const ctx = this.contextAt(this.host.selection.focus);
    return [this.styleWords(ctx.style) || this.strings.normalText, this.listWords(ctx.list)].filter(Boolean).join(", ");
  }

  /** Removes the layer's elements. */
  destroy(): void {
    clearTimeout(this.timer);
    this.mirror.remove();
    this.live.remove();
  }

  // --- speech ------------------------------------------------------------------------------

  private selectionChanged(before: { anchor: number; focus: number }, now: { anchor: number; focus: number }): void {
    const lo = (s: { anchor: number; focus: number }) => Math.min(s.anchor, s.focus);
    const hi = (s: { anchor: number; focus: number }) => Math.max(s.anchor, s.focus);
    let added: [number, number] | null = null;
    let removed: [number, number] | null = null;
    if (before.anchor === now.anchor && before.anchor !== before.focus) {
      // The same selection, one end moved: say the difference.
      const [b, n] = [before.focus, now.focus];
      const grew = Math.abs(n - now.anchor) > Math.abs(b - now.anchor) && Math.sign(n - now.anchor) === Math.sign(b - now.anchor);
      const crossed = Math.sign(n - now.anchor) !== Math.sign(b - now.anchor);
      if (crossed) {
        removed = [Math.min(b, now.anchor), Math.max(b, now.anchor)];
        added = [lo(now), hi(now)];
      } else if (grew) {
        added = [Math.min(b, n), Math.max(b, n)];
      } else {
        removed = [Math.min(b, n), Math.max(b, n)];
      }
    } else if (now.anchor !== now.focus) {
      added = [lo(now), hi(now)];
    } else {
      removed = [lo(before), hi(before)];
    }
    const words: string[] = [];
    if (removed && removed[0] !== removed[1]) words.push(this.selectionWords(removed, false));
    if (added && added[0] !== added[1]) words.push(this.selectionWords(added, true));
    if (now.anchor === now.focus) words.push(this.lineText(now.focus));
    this.say(words.join(", "));
  }

  private selectionWords([a, b]: [number, number], selected: boolean): string {
    const text = this.speak(a, b);
    const count = [...this.host.engine.slice(a, b)].length;
    if (count > 80) {
      return fill(selected ? this.strings.selectedCount : this.strings.unselectedCount, { count: String(count) });
    }
    const said = count === 1 ? this.character(a, b) : text.replace(/\n/g, ", ");
    return fill(selected ? this.strings.selected : this.strings.unselected, { text: said });
  }

  /** One character's name, or the character. */
  private character(a: number, b: number): string {
    const parts = this.parts(a, b).map((p) => (typeof p !== "string" && "t" in p ? p.t : p));
    const only = parts.length === 1 ? parts[0] : null;
    if (typeof only !== "string") return this.partsText(parts);
    if (only === " ") return this.strings.space;
    if (only === "\t") return this.strings.tab;
    if (only === "\n") return this.strings.lineBreak;
    return this.names[only] ?? only;
  }

  /** The visual line holding `pos`, with its list marker if it's an item's first line. */
  private lineText(pos: number): string {
    const e = this.host.engine;
    const start = e.line_start(pos, false)?.[0] ?? e.paragraph_range(pos)[0];
    const end = e.line_end(pos, false)?.[0] ?? e.paragraph_range(pos)[1];
    const text = this.speak(start, end).trim();
    const [first] = e.paragraph_range(pos);
    const marker = start === first ? e.list_marker(pos) : undefined;
    const said = text || this.strings.blank;
    return marker && /[0-9a-z]/i.test(marker) ? `${marker} ${said}` : said;
  }

  private speak(a: number, b: number): string {
    return this.partsText(this.parts(a, b));
  }

  private parts(a: number, b: number): Part[] {
    if (a === b) return [];
    return JSON.parse(this.host.engine.speech_parts(a, b)) as Part[];
  }

  private partsText(parts: Part[]): string {
    return parts
      .map((p) => {
        if (typeof p === "string") return p;
        if ("t" in p) return `${p.t} (${this.strings.link})`;
        if ("alt" in p) return ` ${p.alt ? fill(this.strings.imageNamed, { alt: p.alt }) : this.strings.image} `;
        if ("note" in p) return ` ${fill(this.strings.footnoteReference, { n: String(p.note) })} `;
        if ("var" in p) return ` ${fill(this.strings.variable, { name: p.var })} `;
        return ` ${p.field === "page" ? this.strings.pageNumber : this.strings.pageCount} `;
      })
      .join("")
      .replace(/ {2,}/g, " ");
  }

  // --- where the caret is ------------------------------------------------------------------

  private contextAt(pos: number): Context {
    const e = this.host.engine;
    const region = e.region(pos);
    const t = e.table_info(pos);
    const f = e.paragraph_format(pos);
    const listKind = f[7];
    const marker = listKind ? e.list_marker(pos) ?? "" : "";
    return {
      region,
      note: region === 3 ? e.footnote_reference(pos) : undefined,
      table: t ? `${t[2]}x${t[3]}` : undefined,
      cell: t ? `${t[0] + 1},${t[1] + 1}` : undefined,
      paragraph: e.paragraph_range(pos)[0],
      style: f[10],
      list: listKind ? `${listKind}|${f[8]}|${f[9]}|${marker}` : "",
      link: e.link_at(pos) !== undefined,
      comment: e.comment_at(pos) !== undefined,
    };
  }

  /** Words for what changed about where the caret is since last time; "" if nothing did. */
  private whereChanged(): string {
    const now = this.contextAt(this.host.selection.focus);
    const was = this.context;
    this.context = now;
    const words: string[] = [];
    const s = this.strings;
    if (!was || was.region !== now.region || was.note !== now.note) {
      if (now.region === 1) words.push(s.header);
      else if (now.region === 2) words.push(s.footer);
      else if (now.region === 3) words.push(fill(s.footnote, { n: String(this.noteNumber(now.note)) }));
      else if (was) words.push(s.body);
    }
    if (now.table && (!was || was.table !== now.table || !was.cell)) {
      const [rows, cols] = now.table.split("x");
      words.push(fill(s.table, { rows, cols }));
    } else if (!now.table && was?.table) {
      words.push(s.outOfTable);
    }
    if (now.cell && (!was || was.cell !== now.cell)) {
      const [row, col] = now.cell.split(",");
      words.push(fill(s.cell, { row, col }));
    }
    if (!was || was.paragraph !== now.paragraph) {
      const style = this.styleWords(now.style);
      if (style) words.push(style);
      if (now.list && (!was || was.list !== now.list || was.paragraph !== now.paragraph)) {
        words.push(this.listWords(now.list));
      }
    }
    if (now.link && !was?.link) words.push(s.link);
    if (now.comment && !was?.comment) words.push(s.comment);
    return words.join(", ");
  }

  /** The number of the footnote whose reference ends at `after`. */
  private noteNumber(after: number | undefined): number {
    if (!after) return 1;
    for (const p of this.parts(after - 1, after)) {
      if (typeof p !== "string" && "note" in p) return p.note;
    }
    return 1;
  }

  private styleWords(style: number): string {
    const s = this.strings;
    if (style === 1) return s.title;
    if (style === 2) return s.subtitle;
    if (style >= 3) return fill(s.heading, { level: String(style - 2) });
    return "";
  }

  private listWords(list: string): string {
    if (!list) return "";
    const [kind, level, checked, marker] = list.split("|");
    const s = this.strings;
    const words: string[] = [];
    if (kind === "1") words.push(s.bullet);
    else if (kind === "2") words.push(fill(s.numbered, { marker }));
    else words.push(checked === "1" ? s.checked : s.unchecked);
    if (Number(level) > 0) words.push(fill(s.listLevel, { level: String(Number(level) + 1) }));
    return words.join(", ");
  }

  // --- the hidden copy ---------------------------------------------------------------------

  private onClick(e: MouseEvent): void {
    const target = (e.target as HTMLElement).closest<HTMLElement>("[data-p]");
    if (!target) return;
    const top = [...this.mirror.children].find((c) => c.contains(target));
    const index = top ? [...this.mirror.children].indexOf(top) : -1;
    const block = this.blocks[index];
    if (!top || !block) return;
    const nth = [...top.querySelectorAll("[data-p]")].indexOf(target);
    const pos = block.positions[nth];
    if (pos !== undefined) this.host.goTo(pos);
  }

  private render(block: Block): HTMLElement {
    if ("rows" in block) {
      const table = document.createElement("table");
      // Without headers browsers take a table for layout and hide its rows and cells.
      table.setAttribute("role", "table");
      for (const row of block.rows) {
        const tr = table.insertRow();
        for (const cell of row) {
          const td = tr.insertCell();
          for (const b of cell) td.append(this.render(b));
        }
      }
      return table;
    }
    if ("region" in block) {
      const section = document.createElement("section");
      const s = this.strings;
      const label = block.region === "header" ? s.header : block.region === "footer" ? s.footer : fill(s.footnote, { n: String(block.n) });
      section.setAttribute("aria-label", label);
      if (block.region === "footnote") section.setAttribute("role", "note");
      for (const b of block.blocks) section.append(this.render(b));
      return section;
    }
    if ("list" in block) return this.renderList(block.list);
    const tag = block.s === 1 ? "h1" : block.s >= 3 ? `h${Math.min(6, block.s - 2)}` : "p";
    const el = document.createElement(tag);
    el.dataset.p = "";
    this.renderParts(el, block.r);
    return el;
  }

  /** List items, nested by level into `ul`/`ol` as the screen reader expects. */
  private renderList(items: { k: number; l: number; c: boolean; m?: string; r: Part[] }[]): HTMLElement {
    const make = (k: number) => {
      const list = document.createElement(k === 2 ? "ol" : "ul");
      if (k === 3) list.setAttribute("role", "list");
      return list;
    };
    const root = make(items[0]?.k ?? 1);
    const stack: { level: number; list: HTMLElement }[] = [{ level: items[0]?.l ?? 0, list: root }];
    for (const item of items) {
      while (stack.length > 1 && item.l < stack[stack.length - 1].level) stack.pop();
      let top = stack[stack.length - 1];
      if (item.l > top.level) {
        const nested = make(item.k);
        (top.list.lastElementChild ?? top.list).append(nested);
        stack.push({ level: item.l, list: nested });
        top = stack[stack.length - 1];
      }
      const li = document.createElement("li");
      li.dataset.p = "";
      if (item.k === 3) {
        li.setAttribute("role", "listitem");
        const box = document.createElement("span");
        box.setAttribute("role", "checkbox");
        box.setAttribute("aria-checked", String(item.c));
        box.setAttribute("aria-readonly", "true");
        box.setAttribute("aria-label", item.c ? this.strings.checked : this.strings.unchecked);
        li.append(box, " ");
      } else if (item.k === 2 && item.m) {
        // Our numbering can differ from what `ol` would count (levels, continued lists).
        li.setAttribute("value", String(Number.parseInt(item.m, 10) || 1));
      }
      this.renderParts(li, item.r);
      top.list.append(li);
    }
    return root;
  }

  private renderParts(el: HTMLElement, parts: Part[]): void {
    for (const p of parts) {
      if (typeof p === "string") {
        el.append(p);
      } else if ("t" in p) {
        const a = document.createElement("span");
        a.setAttribute("role", "link");
        a.setAttribute("aria-description", p.u);
        a.textContent = p.t;
        el.append(a);
      } else if ("alt" in p) {
        const img = document.createElement("span");
        img.setAttribute("role", "img");
        img.setAttribute("aria-label", p.alt || this.strings.image);
        el.append(img);
      } else if ("note" in p) {
        const sup = document.createElement("sup");
        sup.textContent = String(p.note);
        sup.setAttribute("aria-label", fill(this.strings.footnoteReference, { n: String(p.note) }));
        el.append(sup);
      } else if ("var" in p) {
        const v = document.createElement("span");
        v.setAttribute("aria-label", fill(this.strings.variable, { name: p.var }));
        v.textContent = p.var;
        el.append(v);
      } else {
        el.append(` ${p.field === "page" ? this.strings.pageNumber : this.strings.pageCount} `);
      }
    }
    if (parts.length === 0) el.append(document.createElement("br"));
  }
}

function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
}
